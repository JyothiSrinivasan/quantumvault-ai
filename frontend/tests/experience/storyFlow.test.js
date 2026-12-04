/**
 * Step 33C refinement — continuous cinematic narration: automatic scene and
 * chapter progression, narration independent of the stage's viewport
 * visibility, interaction checkpoints that wait for explicit, recorded user
 * actions (never automated), no fabricated outcomes, no duplicate or
 * restarted narration, safe cleanup and a final chapter that does not replay.
 * Run: npm.cmd run test:experience  (or npm.cmd test)
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { RECORDED_OUTCOMES, checkpointMet, storyStep } from '../../src/experience/storyFlow.js'
import { CHAPTERS } from '../../src/experience/chapters.js'
import { createNarrator } from '../../src/experience/narration/narrator.js'
import { initialPlayback, playbackReducer } from '../../src/components/NetworkVisualizer/playback.js'

const here = dirname(fileURLToPath(import.meta.url))
const read = (...p) => readFileSync(join(here, '..', '..', 'src', ...p), 'utf8')
const page = read('pages', 'ExperiencePage.jsx')
const flow = page.slice(page.indexOf('// ── Continuous story flow'), page.indexOf('// ── Navigation'))
const recorded = (k) => ({ [k]: { status: 'recorded' } })
const step = (over = {}) => storyStep({ finished: true, chapterIndex: 0, chapterCount: 6, met: true, ...over })

// ─── Progression rules ───────────────────────────────────────────────────────

test('story steps: advance after a finished chapter; nothing while playing, paused, hidden, narrating or manual', () => {
  assert.equal(step(), 'advance')
  assert.equal(step({ finished: false }), 'none', 'scenes advance by the scene clock and scene hold, not here')
  assert.equal(step({ paused: true }), 'none', 'an explicit pause is respected')
  assert.equal(step({ hidden: true }), 'none', 'a hidden tab waits')
  assert.equal(step({ narrating: true }), 'none', 'never cuts off narration')
  assert.equal(step({ offerResume: true }), 'none')
  assert.equal(step({ manual: true }), 'none', 'reduced motion keeps manual stepping')
  assert.equal(step({ met: false }), 'wait', 'missing evidence: wait at the checkpoint')
  assert.equal(step({ waitingHere: true, outcomeScene: true }), 'replayOutcome', 'evidence arrived: tell the outcome')
  assert.equal(step({ waitingHere: true, outcomeScene: false }), 'advance')
  assert.equal(step({ chapterIndex: 5 }), 'complete', 'the final chapter ends without replay')
  assert.equal(step({ chapterIndex: 5, waitingHere: true, outcomeScene: true }), 'replayOutcome')
})

test('checkpoints are satisfied only by recorded evidence of an explicit action', () => {
  assert.equal(checkpointMet(0, {}), false)
  assert.equal(checkpointMet(0, { items: recorded('tlsDiscovery') }), true)
  assert.equal(checkpointMet(0, { items: { tlsDiscovery: { status: 'unexecuted' } } }), false)
  assert.equal(checkpointMet(1, { items: recorded('hndl') }), true)
  assert.equal(checkpointMet(1, { hndlRecorded: true }), true, 'a recorded simulation reference (after a reload)')
  assert.equal(checkpointMet(2, { items: recorded('investigation') }), true)
  assert.equal(checkpointMet(2, { items: { investigation: { status: 'unavailable' } } }), false, 'backend down: never assumed')
  assert.equal(checkpointMet(3, { decision: null }), false)
  assert.equal(checkpointMet(3, { decision: 'APPROVED' }), true)
  assert.equal(checkpointMet(3, { decision: 'REJECTED' }), true)
  for (const o of ['NO_SESSION', 'IN_PROGRESS', 'AWAITING_APPROVAL', 'APPROVED_NOT_EXECUTED', 'VERIFY_NOT_LOADED']) {
    assert.equal(checkpointMet(4, { outcome: o }), false, `${o} is not a recorded outcome`)
  }
  for (const o of RECORDED_OUTCOMES) assert.equal(checkpointMet(4, { outcome: o }), true, o)
  assert.equal(checkpointMet(5, {}), false)
  assert.equal(checkpointMet(5, { reportSettled: true }), true)
  assert.equal(checkpointMet(5, { reportNotApplicable: true }), true, 'no report possible: the story ends with the incomplete conclusion')
})

// ─── Simulated runs ──────────────────────────────────────────────────────────

/** Drives the pure rules like the page: a chapter "finishes", then the step decides. */
function run({ evidenceAt = () => true, maxTicks = 40 } = {}) {
  const log = []
  let chapter = 0
  let waiting = null
  let replays = 0
  for (let tick = 0; tick < maxTicks; tick += 1) {
    const met = evidenceAt(chapter, tick)
    const s = storyStep({ finished: true, chapterIndex: chapter, chapterCount: CHAPTERS.length, met,
      waitingHere: waiting === chapter, outcomeScene: Boolean(CHAPTERS[chapter].scenes.at(-1).narrationVariants) })
    log.push(`${chapter}:${s}`)
    if (s === 'wait') waiting = chapter
    else if (s === 'replayOutcome') { waiting = null; replays += 1 }
    else if (s === 'advance') { waiting = null; chapter += 1 }
    else if (s === 'complete') return { log, chapter, replays, completed: true }
  }
  return { log, chapter, replays, completed: false }
}

test('continuous run: every chapter advances by itself and the story completes once, without replay', () => {
  const r = run()
  assert.deepEqual(r.log, ['0:advance', '1:advance', '2:advance', '3:advance', '4:advance', '5:complete'])
  assert.equal(r.completed, true)
  assert.equal(r.replays, 0)
})

test('checkpoints wait without looping and continue when the explicit action has been recorded', () => {
  // Discovery recorded at tick 3; the verification outcome at tick 9; the report at tick 12.
  const at = { 0: 3, 4: 9, 5: 12 }
  const r = run({ evidenceAt: (c, t) => t >= (at[c] ?? 0) })
  assert.equal(r.completed, true)
  assert.deepEqual(r.log.slice(0, 4), ['0:wait', '0:wait', '0:wait', '0:advance'], 'Chapter 1 waits, then continues (no outcome scene to replay)')
  assert.ok(r.log.includes('4:replayOutcome'), 'Chapter 5 tells its recorded outcome once it exists')
  assert.ok(r.log.includes('5:replayOutcome'), 'Chapter 6 tells its seal once the report is settled')
  assert.equal(r.log.at(-1), '5:complete')
  assert.equal(r.replays, 2)
})

test('a checkpoint that is never satisfied keeps waiting; it never advances or invents an outcome', () => {
  const r = run({ evidenceAt: (c) => c !== 3, maxTicks: 20 })
  assert.equal(r.chapter, 3, 'stops at the human decision')
  assert.equal(r.completed, false)
  assert.ok(r.log.slice(4).every((e) => e === '3:wait'))
})

test('shared playback reducer: the final scene ends as finished (no automatic replay); PLAY on finished is an explicit replay', () => {
  let s = playbackReducer(initialPlayback, { type: 'SET_TIMELINE', stageCount: 3, autoplay: true })
  s = playbackReducer(s, { type: 'STAGE_DONE' })
  s = playbackReducer(s, { type: 'STAGE_DONE' })
  s = playbackReducer(s, { type: 'STAGE_DONE' })
  assert.deepEqual([s.finished, s.playing, s.stageIndex], [true, false, 2])
  const replay = playbackReducer(s, { type: 'PLAY' })
  assert.equal(replay.stageIndex, 0, 'which is why the page never dispatches PLAY after the final chapter ends')
  const g = playbackReducer(playbackReducer(s, { type: 'GOTO', index: 2 }), { type: 'PLAY' })
  assert.deepEqual([g.stageIndex, g.playing, g.finished], [2, true, false], 'replayOutcome: GOTO then PLAY retells only the last scene')
})

// ─── Waiting narration ───────────────────────────────────────────────────────

test('every chapter has one short waiting line that explains the explicit action and never claims an outcome', () => {
  for (const c of CHAPTERS) {
    assert.ok(c.checkpoint, c.id)
    assert.equal(c.checkpoint.narration.length, 1)
    const l = c.checkpoint.narration[0]
    assert.equal(l.id, `c${c.number}-wait-1`)
    assert.match(l.text, /below/, 'points to the explicit control in the panel')
    assert.doesNotMatch(l.text, /\b(verified|succeeded|successful|approved|migrated|sealed)\b/i)
    if (l.say) assert.notEqual(l.say, l.text)
  }
  assert.match(CHAPTERS[3].checkpoint.narration[0].text, /Nothing happens until you choose/)
})

// ─── Narration is not interrupted by interaction ─────────────────────────────

class Utterance { constructor(t) { this.text = t } }
function setupNarrator() {
  let id = 0
  const pending = new Map()
  const timers = { setTimeout: (fn) => { id += 1; pending.set(id, fn); return id }, clearTimeout: (i) => pending.delete(i) }
  let current = null
  const spoken = []
  const speech = {
    getVoices: () => [{ name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true }],
    speak(u) { spoken.push(u); current = u }, cancel() { const c = current; current = null; c?.onerror?.({ error: 'interrupted' }) },
    end() { const c = current; current = null; c?.onend?.() },
  }
  return { n: createNarrator({ engine: null, speech, Utterance, timers, createAudioElement: () => null }), spoken, speech, flush: () => { for (const [k, f] of [...pending]) { pending.delete(k); f() } } }
}

test('a click while narration plays (page audio retry) never restarts or duplicates the line', () => {
  const h = setupNarrator()
  h.n.play([{ id: 'a', text: 'First line here.' }, { id: 'b', text: 'Second line here.' }])
  h.n.retry() // the page calls retry on the next pointer/key press when audio is not running
  h.n.retry()
  assert.equal(h.spoken.length, 1, 'no restart')
  assert.equal(h.spoken[0].voice.name, 'Microsoft David - English (United States)', 'the approved voice preference is unchanged')
  h.speech.end(); h.flush()
  assert.equal(h.spoken.length, 2, 'the story simply continues to the next line')
})

// ─── Page wiring ─────────────────────────────────────────────────────────────

test('narration and the story clock no longer depend on the stage being on screen; visuals still pause offscreen', () => {
  assert.doesNotMatch(page, /pausedByVisibility|activeRef|ActiveSync/, 'no offscreen pause of the story')
  assert.doesNotMatch(page, /if \(!active && playback\.state\.playing\)/)
  assert.match(page, /const pageHidden = usePageHidden\(\)/, 'only a hidden tab matters')
  assert.match(page, /isActive: \(\) => !pageHiddenRef\.current/)
  assert.match(page, /active=\{stageActive\}/, 'the stage visibility still drives the visuals')
  const shell = read('experience', 'CinematicShell.jsx')
  assert.match(shell, /<ChapterArt chapter=\{chapter\} active=\{active && \(playback\.playing \|\| playback\.finished\)\}/)
  assert.match(read('experience', 'experience.css'), /\.qvc3-art:not\(\.is-moving\) \.qvc3-glow, \.qvc3-art:not\(\.is-moving\) \.qvc3-motes \{ animation-play-state: paused; \}/)
  // The provider still suspends narration and soundscape in a hidden tab, and stops on leave.
  const p = read('experience', 'audio', 'CinematicAudioProvider.jsx')
  assert.match(p, /if \(document\.hidden\) narrator\.pause\(\)/)
  assert.match(p.slice(p.indexOf('const leave = useCallback'), p.indexOf('const retry = useCallback')), /narrator\.stop\(\)/)
})

test('the story flow never calls an operation, waits once per visit, and cleans up its timer', () => {
  assert.doesNotMatch(flow, /workflowApi|reportsApi|tlsApi|hndlApi|runOp|on(Discover|RecordTls|Assess|Investigate|Prepare|Approve|Reject|Execute|RecordOutcome|GenerateReport)\(/)
  assert.match(flow, /waitSpoken\.current\.add\(narrative\.chapter\) \/\/ once per chapter visit: never looped\s*\n\s*setLine\(null\)\s*\n\s*narrator\.play\(chapter\.checkpoint\.narration/)
  assert.match(flow, /goChapterRef\.current\(narrative\.chapter \+ 1\)/)
  // Race guard: right after a chapter change one render still says "finished"; every step is
  // deferred so the timeline reset cancels it (no waiting line over the next chapter's intro).
  assert.equal([...flow.matchAll(/\}, FLOW_SETTLE_MS\)/g)].length, 2, 'wait and replayOutcome are deferred')
  assert.match(flow, /\}, TIMING\.afterNarrationMs\)/, 'advance waits for the background to return')
  // A pause (or hidden tab) during a deferred step wins: the step re-checks when it fires.
  assert.equal([...flow.matchAll(/if \(userPaused\.current \|\| pageHiddenRef\.current\) return/g)].length, 3, 'wait, replayOutcome and advance respect a late pause')
  assert.equal([...flow.matchAll(/return \(\) => clearTimeout\(t\)/g)].length, 3, 'every deferred step is cancellable')
  assert.match(flow, /if \(step === 'complete'\) \{[^\n]*return undefined \} \/\/ the end: no automatic replay/)
  assert.doesNotMatch(flow.slice(flow.indexOf("if (step === 'complete')"), flow.indexOf("if (step === 'advance')")), /actions\.play|actions\.replay/)
  assert.match(flow, /narrating: Boolean\(narrator\?\.active\)/, 'never advances over narration')
  assert.match(flow, /paused: userPaused\.current, hidden: pageHidden/)
  // Checkpoints read recorded evidence only.
  assert.match(flow, /items: evidence\.items/)
  assert.match(flow, /reportSettled: report\.status === 'ready' && \(integrity\.status === 'done' \|\| integrity\.status === 'error'\)/)
  // A new chapter visit or a restart resets the waiting line.
  assert.match(page, /setWaitingFor\(null\) \/\/ a new chapter visit: its checkpoint line may be spoken once again\s*\n\s*waitSpoken\.current\.clear\(\)/)
  // Exact declaration (a bare prefix could match another declaration, e.g. goChapter / goChapterRef).
  const restartStart = page.indexOf('const restart = ')
  assert.ok(restartStart >= 0 && page.indexOf('const restart = ', restartStart + 1) === -1, 'restart is declared exactly once')
  const restart = page.slice(restartStart, page.indexOf('\n  }\n', restartStart))
  assert.match(restart, /waitSpoken\.current\.clear\(\)/)
})

test('manual navigation keeps playing; Next on the last scene goes on to the next chapter; the final chapter never replays', () => {
  assert.match(page, /if \(autoplay && !reducedMotion\) playback\.actions\.play\(\)/)
  assert.match(page, /if \(idx < lastScene\) \{ move\(idx \+ 1, playback\.actions\.next\); return \}/)
  assert.match(page, /if \(narrativeChapterRef\.current < CHAPTERS\.length - 1\) \{ goChapterRef\.current\(narrativeChapterRef\.current \+ 1\); return \}/)
  assert.match(page, /move\(idx, playback\.actions\.next, false, false\)/, 'final chapter: end without autoplay')
  assert.match(page, /goChapterRef\.current = goChapter/)
  // Explicit pause still stops everything and blocks automatic progression.
  assert.match(page, /pause: \(\) => \{ userPaused\.current = true; clearHold\(\); playback\.actions\.pause\(\); audio\?\.pause\(\) \}/)
  // No scroll is forced when the story progresses.
  assert.doesNotMatch(flow, /scrollIntoView|scrollTo/)
})

test('outcome narration never runs ahead of the backend: outcome scenes default to the non-success script', () => {
  for (const c of CHAPTERS) for (const s of c.scenes) if (s.narrationVariants) assert.equal(s.narration, s.narrationVariants.incomplete)
  assert.match(page, /narrator\.play\(scriptFor\(scene, narrationVariant\)/)
  assert.match(page, /useEffect\(\(\) => \{ setNarrationVariant\(variantNow\) \}, \[variantNow\]\)/)
})
