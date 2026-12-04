/**
 * Step 33B — scene hold: the scene clock never cuts off narration.
 * Behavioural regression tests for timing races, stale callbacks,
 * pause / resume, chapter transitions, restart and hidden tabs (the page
 * wires isActive to page visibility, never to the stage's viewport), plus
 * the narrator's onEnd contract that drives it. Fake timers; no browser.
 * Run: npm.cmd run test:experience  (or npm.cmd test)
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { createSceneHold } from '../../src/experience/sceneHold.js'
import { createNarrator } from '../../src/experience/narration/narrator.js'
import { SCENE_HOLD_AT, TIMING, shouldHoldScene } from '../../src/experience/audio/audioPolicy.js'

function fakeTimers() {
  let id = 0
  const pending = new Map()
  return {
    setTimeout: (fn, ms) => { id += 1; pending.set(id, { fn, ms }); return id },
    clearTimeout: (i) => pending.delete(i),
    flush() { for (const [k, t] of [...pending]) { pending.delete(k); t.fn() } },
    delays: () => [...pending.values()].map((t) => t.ms),
    size: () => pending.size,
  }
}

function setup({ active = true, paused = false } = {}) {
  const timers = fakeTimers()
  const log = []
  const state = { active, paused }
  const hold = createSceneHold({
    timers,
    onContinue: () => log.push('continue'),
    onDefer: () => log.push('defer'),
    onChange: (on) => log.push(on ? 'held' : 'released'),
    isActive: () => state.active,
    isUserPaused: () => state.paused,
  })
  return { hold, timers, log, state }
}

test('hold → script ends → the background returns → the story continues exactly once', () => {
  const { hold, timers, log } = setup()
  assert.equal(hold.hold(), true)
  assert.equal(hold.holding, true)
  assert.equal(hold.hold(), false, 'repeated ticks do not re-hold')
  hold.scriptEnded()
  assert.deepEqual(timers.delays(), [TIMING.afterNarrationMs], 'waits for the gentle background return')
  hold.scriptEnded()
  assert.equal(timers.size(), 1, 'only one continuation can be pending')
  assert.deepEqual(log, ['held'], 'nothing continues before the wait')
  timers.flush()
  assert.deepEqual(log, ['held', 'released', 'continue'])
  assert.equal(hold.holding, false)
  timers.flush()
  assert.equal(log.filter((e) => e === 'continue').length, 1)
})

test('a script that ends before the scene time is up needs no hold (race: end before hold)', () => {
  const { hold, timers, log } = setup()
  hold.scriptEnded()
  assert.equal(timers.size(), 0)
  assert.deepEqual(log, [])
  // The page only holds while narration is active, so a later tick does not hold an ended script.
  assert.equal(shouldHoldScene({ playing: true, progress: 0.99, narrationActive: false }), false)
  assert.equal(shouldHoldScene({ playing: true, progress: SCENE_HOLD_AT, narrationActive: true }), true)
})

test('pause, scene moves, chapter changes, skip and restart (clear) cancel a pending continuation', () => {
  const { hold, timers, log } = setup()
  hold.hold()
  hold.scriptEnded()
  hold.clear()
  assert.deepEqual([hold.holding, hold.pending, timers.size()], [false, false, 0])
  timers.flush()
  assert.deepEqual(log, ['held', 'released'], 'no continuation after a clear')
})

test('stale callbacks: a continuation from before a clear never acts on the next hold', () => {
  const timers = fakeTimers()
  const log = []
  // A timer implementation whose clearTimeout cannot cancel (worst case): the generation guard must.
  const leaky = { setTimeout: timers.setTimeout, clearTimeout: () => {} }
  const hold = createSceneHold({ timers: leaky, onContinue: () => log.push('continue'), onChange: (on) => log.push(on ? 'held' : 'released') })
  hold.hold()
  hold.scriptEnded()      // continuation A pending
  hold.clear()            // e.g. chapter change
  hold.hold()             // the next scene is held, its script still running
  timers.flush()          // A fires late
  assert.equal(hold.holding, true, 'the new hold is untouched')
  assert.ok(!log.includes('continue'), 'the old scene cannot advance the new one')
  hold.scriptEnded()
  timers.flush()
  assert.deepEqual(log.slice(-2), ['released', 'continue'])
})

test('a user pause is never overridden by a continuation', () => {
  const { hold, timers, log, state } = setup()
  hold.hold()
  hold.scriptEnded()
  state.paused = true // the page also clears on pause; this guards any remaining path
  timers.flush()
  assert.ok(!log.includes('continue'))
})

test('hidden tab (isActive false): the continuation is deferred until the page is visible again', () => {
  const { hold, timers, log } = setup({ active: false })
  hold.hold()
  hold.scriptEnded()
  timers.flush()
  assert.deepEqual(log, ['held', 'released', 'defer'])
})

test('restart while held: clear, then a fresh hold works normally', () => {
  const { hold, timers, log } = setup()
  hold.hold()
  hold.clear()
  hold.dispose()
  assert.equal(hold.hold(), true, 'usable again after dispose (StrictMode remount)')
  hold.scriptEnded()
  timers.flush()
  assert.deepEqual(log.slice(-2), ['released', 'continue'])
})

// ─── The narrator's onEnd contract that drives the hold ──────────────────────

class Utterance { constructor(text) { this.text = text } }
function speechFake() {
  let current = null
  const spoken = []
  return {
    spoken,
    getVoices: () => [{ name: 'Microsoft David', lang: 'en-US', localService: true }],
    speak(u) { spoken.push(u); current = u },
    cancel() { const c = current; current = null; c?.onerror?.({ error: 'interrupted' }) },
    end() { const c = current; current = null; c?.onend?.() },
  }
}
const LINES = [{ id: 'c1-a-1', text: 'First line here.' }, { id: 'c1-a-2', text: 'Second line here.' }]
const narratorSetup = () => {
  const timers = fakeTimers()
  const speech = speechFake()
  const n = createNarrator({ engine: null, speech, Utterance, timers, createAudioElement: () => null })
  return { n, timers, speech }
}

test('onEnd fires once when a script actually finishes, and both callbacks are honoured', () => {
  const { n, timers, speech } = narratorSetup()
  const lines = []
  let ends = 0
  n.play(LINES, { onLine: (l) => lines.push(l.id), onEnd: () => { ends += 1 } })
  speech.end()
  timers.flush()
  assert.equal(ends, 0, 'not after the first line')
  speech.end()
  assert.equal(ends, 0, 'not before the final pause has elapsed')
  timers.flush()
  assert.deepEqual([lines, ends], [['c1-a-1', 'c1-a-2'], 1])
  timers.flush()
  assert.equal(ends, 1)
})

test('onEnd never fires for a stopped, replaced or paused script (no stale hold release)', () => {
  const { n, timers, speech } = narratorSetup()
  let ends = 0
  const onEnd = () => { ends += 1 }
  n.play(LINES, { onEnd })
  n.stop()                         // scene move, chapter change, skip, restart, exit
  timers.flush()
  assert.equal(ends, 0)
  n.play(LINES, { onEnd })
  n.play([{ id: 'c2-b-1', text: 'Another scene.' }], {}) // replaced by the next scene
  speech.end()
  timers.flush()
  assert.equal(ends, 0, 'the replaced script never reports an end')
  let pausedEnds = 0
  n.play(LINES, { onEnd: () => { pausedEnds += 1 } })
  n.pause()
  timers.flush()
  assert.equal(pausedEnds, 0, 'a paused script has not ended')
  n.resume()
  speech.end(); timers.flush(); speech.end(); timers.flush()
  assert.equal(pausedEnds, 1, 'after resume it ends exactly once')
})

test('an empty script (preview chapters 4–6) ends at once without holding anything', () => {
  const { n } = narratorSetup()
  let ends = 0
  n.play([], { onEnd: () => { ends += 1 } })
  assert.deepEqual([ends, n.active], [1, false])
  const { hold, timers } = setup()
  hold.scriptEnded()
  assert.equal(timers.size(), 0, 'no hold, so the immediate end has no effect')
})
