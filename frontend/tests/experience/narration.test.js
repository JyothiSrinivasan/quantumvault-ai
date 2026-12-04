/**
 * Step 33B — narration controller, audio clarity policy (background silent
 * during speech, low background between segments), volume controls,
 * sequencing, chapter switching and cleanup. Fake speech, audio element,
 * AudioContext and timers; no browser.
 * Audible quality still needs the manual Chrome / Edge checklist.
 * Run: npm.cmd run test:experience  (or npm.cmd test)
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createNarrator, estimateMs, parseNarrationManifest, pickVoice, WORDS_PER_SECOND } from '../../src/experience/narration/narrator.js'
import { narrationStatusView } from '../../src/experience/narration/narrationStatus.js'
import { createAudioEngine } from '../../src/experience/audio/audioEngine.js'
import { LAYERS } from '../../src/experience/audio/audioProfiles.js'
import { BACKGROUND_LAYERS, EFFECT_LAYERS, FADE, MIX, SCENE_HOLD_AT, TIMING, VOICE, narratedSceneSeconds, shouldHoldScene } from '../../src/experience/audio/audioPolicy.js'
import { CHAPTERS } from '../../src/experience/chapters.js'

const here = dirname(fileURLToPath(import.meta.url))
const read = (...p) => readFileSync(join(here, '..', '..', 'src', ...p), 'utf8')
const micro = () => new Promise((r) => setImmediate(r))

// ─── Fakes ───────────────────────────────────────────────────────────────────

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

function fakeSpeech() {
  const spoken = []
  let cancels = 0
  let current = null
  const speech = {
    spoken,
    get cancels() { return cancels },
    getVoices: () => [{ name: 'Robot', lang: 'de-DE', localService: true }, { name: 'Daniel', lang: 'en-GB', localService: true }],
    speak(u) { spoken.push(u); current = u },
    // Real browsers report a cancelled utterance as an "interrupted" error.
    cancel() { cancels += 1; const c = current; current = null; c?.onerror?.({ error: 'interrupted' }) },
    end() { const c = current; current = null; c?.onend?.() },
    fail(error) { const c = current; current = null; c?.onerror?.({ error }) },
  }
  return speech
}

class Utterance { constructor(text) { this.text = text } }

/** Engine double: records the speech hold; returns fadeMs when the hold starts. */
function fakeEngine({ fadeMs = 0 } = {}) {
  return {
    held: false, holds: [], connected: [],
    holdForSpeech(on) { const was = this.held; this.held = Boolean(on); this.holds.push(this.held); return this.held && !was ? fadeMs : 0 },
    connectMediaElement(el) { this.connected.push(el); return true },
  }
}

/** mode: 'ok' | 'notallowed' | 'missing' (error event AND rejected play, as browsers do). */
function fakeElement() {
  const el = {
    mode: 'ok', src: '', plays: [], pauses: 0,
    pause() { el.pauses += 1 },
    play() {
      el.plays.push(el.src)
      if (el.mode === 'notallowed') return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }))
      if (el.mode === 'missing') {
        setImmediate(() => el.onerror?.())
        return Promise.reject(Object.assign(new Error('no source'), { name: 'NotSupportedError' }))
      }
      return Promise.resolve()
    },
  }
  return el
}

const MANIFEST = { version: 1, voice: { name: 'en_GB-test-medium', license: 'CC0-1.0', source: 'test' }, lines: { 'c1-a-1': 'c1-a-1.mp3' } }
const LINES = [{ id: 'c1-a-1', text: 'Signed with RSA.', say: 'Signed with R S A.' }, { id: 'c1-a-2', text: 'The second line of narration.' }]
const OTHER = [{ id: 'c2-b-1', text: 'A different scene speaks now.' }]

function harness({ speech = fakeSpeech(), manifest = null, fadeMs = 0, engine = fakeEngine({ fadeMs }) } = {}) {
  const timers = fakeTimers()
  const el = fakeElement()
  const n = createNarrator({ engine, createAudioElement: () => el, speech, Utterance: speech ? Utterance : null, timers, baseUrl: '/assets/narration/' })
  if (manifest) n.setManifest(manifest)
  const states = []
  n.subscribe((s) => states.push(s))
  return { n, timers, engine, el, speech, states }
}

// ─── Lifecycle ───────────────────────────────────────────────────────────────

test('lines play in order with a pause between them; captions get the written text, the voice gets the spoken form', () => {
  const h = harness()
  const seen = []
  let ended = 0
  h.n.play(LINES, { onLine: (l) => seen.push(l.text), onEnd: () => { ended += 1 } })
  assert.deepEqual([h.n.status, h.n.source], ['speaking', 'browser'])
  assert.equal(h.speech.spoken[0].text, 'Signed with R S A.', 'pronunciation help is spoken')
  assert.deepEqual(seen, ['Signed with RSA.'], 'captions show the written form')
  assert.equal(h.speech.spoken[0].voice.name, 'Daniel', 'an English voice is chosen')
  h.speech.end()
  assert.equal(h.speech.spoken.length, 1, 'a dramatic pause before the next line')
  assert.deepEqual(h.timers.delays(), [TIMING.lineGapMs])
  h.timers.flush()
  assert.equal(h.speech.spoken[1].text, 'The second line of narration.')
  h.speech.end()
  h.timers.flush()
  assert.deepEqual(seen, ['Signed with RSA.', 'The second line of narration.'])
  assert.equal(ended, 1)
  assert.equal(h.n.status, 'idle')
  assert.equal(h.timers.size(), 0)
})

test('the background is silent for the whole script, including the pauses between lines, and returns only after it ends', () => {
  const h = harness()
  h.n.play(LINES)
  assert.equal(h.engine.held, true)
  h.speech.end()
  assert.equal(h.engine.held, true, 'still silent between lines (no swell in the gap)')
  h.timers.flush()
  assert.equal(h.engine.held, true)
  h.speech.end()
  assert.equal(h.engine.held, true, 'not restored before the script has actually ended')
  h.timers.flush()
  assert.equal(h.engine.held, false, 'restored when the script ends')
  assert.deepEqual(h.engine.holds, [true, true, false], 'one hold per script, one release')
})

test('speech waits for the background fade-out; the caption appears with the voice', () => {
  const h = harness({ fadeMs: 900 })
  const seen = []
  h.n.play(LINES, { onLine: (l) => seen.push(l.id) })
  assert.equal(h.n.status, 'preparing')
  assert.equal(h.speech.spoken.length, 0, 'no voice while the background is still fading')
  assert.deepEqual(seen, [], 'no caption before the voice')
  assert.deepEqual(h.timers.delays(), [900])
  assert.equal(narrationStatusView({ status: 'preparing' }, true).label, 'Narration: starting (background fading out)')
  h.timers.flush()
  assert.deepEqual([h.n.status, h.speech.spoken.length, seen], ['speaking', 1, ['c1-a-1']])
  h.speech.end()
  h.timers.flush()
  assert.equal(h.speech.spoken.length, 2, 'later lines start straight after the gap (already silent)')
})

test('a new script cancels the old one: lines never overlap and stale events are ignored', () => {
  const h = harness()
  const seen = []
  h.n.play(LINES, { onLine: (l) => seen.push(l.id) })
  const stale = h.speech.spoken[0]
  h.n.play(OTHER, { onLine: (l) => seen.push(l.id) })
  assert.ok(h.speech.cancels >= 1, 'the previous voice is cancelled before the next speaks')
  assert.equal(h.speech.spoken.at(-1).text, OTHER[0].text)
  stale.onend?.() // a late end event from the cancelled line
  assert.equal(h.timers.size(), 0, 'the stale line does not advance anything')
  assert.deepEqual(seen, ['c1-a-1', 'c2-b-1'])
})

test('switching scripts or stopping during the fade cancels the pending line (no stale voice in another chapter)', () => {
  const h = harness({ fadeMs: 900 })
  const seen = []
  h.n.play(LINES, { onLine: (l) => seen.push(l.id) })
  h.n.play(OTHER, { onLine: (l) => seen.push(l.id) })
  h.timers.flush()
  assert.deepEqual(h.speech.spoken.map((u) => u.text), [OTHER[0].text], 'the first script never speaks')
  assert.deepEqual(seen, ['c2-b-1'])
  const s = harness({ fadeMs: 900 })
  s.n.play(LINES)
  s.n.stop()
  s.timers.flush()
  assert.deepEqual([s.speech.spoken.length, s.engine.held, s.n.status], [0, false, 'idle'], 'stop cancels the fade and restores the background')
})

test('pause stops the voice and keeps the background silent; resume restarts the current line once', () => {
  const h = harness()
  h.n.play(LINES)
  h.speech.end()
  h.timers.flush() // now on line 2
  h.n.pause()
  assert.equal(h.n.status, 'paused')
  assert.equal(h.engine.held, true, 'no background swell while paused (the engine master is paused too)')
  assert.equal(h.timers.size(), 0)
  const spoken = h.speech.spoken.length
  h.n.pause()
  h.n.resume()
  assert.equal(h.speech.spoken.length, spoken + 1, 'exactly one restart')
  assert.equal(h.speech.spoken.at(-1).text, LINES[1].text, 'the same line, not the first')
  assert.equal(h.n.status, 'speaking')
  h.n.resume()
  assert.equal(h.speech.spoken.length, spoken + 1, 'resume while speaking is a no-op')
})

test('pausing during the fade-out holds the line until resume', () => {
  const h = harness({ fadeMs: 900 })
  h.n.play(LINES)
  h.n.pause()
  h.timers.flush()
  assert.deepEqual([h.n.status, h.speech.spoken.length], ['paused', 0])
  h.n.resume()
  assert.equal(h.speech.spoken[0].text, LINES[0].say)
})

test('replay restarts the script from its first line', () => {
  const h = harness()
  h.n.play(LINES)
  h.speech.end()
  h.timers.flush()
  h.n.replay()
  assert.equal(h.speech.spoken.at(-1).text, LINES[0].say)
  assert.equal(h.n.index, 0)
})

test('stop (leaving the experience) silences everything, releases timers and restores the background', () => {
  const h = harness()
  h.n.play(LINES)
  const line = h.speech.spoken[0]
  h.n.stop()
  assert.deepEqual([h.n.status, h.n.source, h.engine.held, h.timers.size()], ['idle', 'none', false, 0])
  line.onend?.()
  assert.equal(h.timers.size(), 0)
  h.n.resume()
  assert.equal(h.speech.spoken.length, 1, 'nothing resumes after stop')
})

// ─── Sources and failures ────────────────────────────────────────────────────

test('bundled narration plays through the shared audio graph, then falls back per line', async () => {
  const h = harness({ manifest: MANIFEST })
  h.n.play(LINES)
  assert.deepEqual([h.n.status, h.n.source], ['speaking', 'bundled'])
  assert.equal(h.el.src, '/assets/narration/c1-a-1.mp3')
  assert.equal(h.engine.connected.length, 1, 'routed through the narration bus (master volume and mute apply)')
  assert.equal(h.speech.spoken.length, 0)
  assert.equal(h.engine.held, true)
  await micro()
  h.el.onended()
  h.timers.flush()
  assert.equal(h.n.source, 'browser', 'a line without a bundled file uses the browser voice')
  assert.equal(h.speech.spoken[0].text, LINES[1].text)
})

test('a missing bundled file falls back to the browser voice exactly once', async () => {
  const h = harness({ manifest: MANIFEST })
  h.el.mode = 'missing'
  h.n.play(LINES)
  await micro()
  await micro()
  assert.equal(h.speech.spoken.length, 1, 'error event + rejected play() never speak the line twice')
  assert.equal(h.speech.spoken[0].text, LINES[0].say)
  assert.equal(h.n.source, 'browser')
})

test('no voice at all: honest captions-only mode, advanced on reading time, background not silenced', () => {
  const h = harness({ speech: null })
  const seen = []
  h.n.play(LINES, { onLine: (l) => seen.push(l.id) })
  assert.deepEqual([h.n.status, h.n.source], ['captions', 'none'])
  assert.equal(h.engine.held, false, 'nothing speaks, so the atmosphere is not cut')
  assert.deepEqual(h.timers.delays(), [estimateMs(LINES[0].say)])
  h.timers.flush()
  h.timers.flush()
  assert.deepEqual(seen, ['c1-a-1', 'c1-a-2'], 'captions keep advancing without audio')
  assert.equal(h.n.browserAvailable, false)
})

test('blocked bundled playback is reported as blocked; captions continue; retry tries the voice again', async () => {
  const h = harness({ manifest: MANIFEST })
  h.el.mode = 'notallowed'
  h.n.play(LINES)
  await micro()
  assert.equal(h.n.status, 'blocked')
  assert.equal(h.speech.spoken.length, 0, 'no silent switch to another voice while blocked')
  assert.equal(h.engine.held, false, 'no voice → background released')
  assert.equal(h.timers.size(), 1, 'the caption timer keeps the story moving')
  h.el.mode = 'ok'
  h.n.retry()
  assert.deepEqual([h.n.status, h.n.source], ['speaking', 'bundled'])
  assert.equal(h.el.plays.length, 2)
  assert.equal(h.engine.held, true)
})

test('a browser voice refused with not-allowed is blocked, not playing', () => {
  const h = harness()
  const seen = []
  h.n.play(LINES, { onLine: (l) => seen.push(l.id) })
  h.speech.fail('not-allowed')
  assert.equal(h.n.status, 'blocked')
  h.timers.flush()
  h.timers.flush()
  assert.deepEqual(seen, ['c1-a-1', 'c1-a-2'])
  assert.equal(h.n.status, 'blocked', 'stays blocked until the user retries')
  assert.equal(h.speech.spoken.length, 1)
})

test('mute and narration off: the voice stops, captions continue, the background is not held; unmute speaks again', () => {
  const h = harness()
  h.n.play(LINES)
  h.n.setMuted(true)
  assert.equal(h.n.status, 'muted')
  assert.ok(h.speech.cancels >= 1, 'the browser voice is stopped (it does not follow the master gain)')
  assert.equal(h.engine.held, false)
  h.n.setMuted(false)
  assert.equal(h.n.status, 'speaking')
  assert.equal(h.engine.held, true)
  assert.equal(h.speech.spoken.at(-1).text, LINES[0].say)
  h.n.setEnabled(false)
  assert.equal(h.n.status, 'off')
  assert.equal(h.engine.held, false, 'narration off: the atmosphere plays normally')
  h.n.stop()
  h.n.setEnabled(true)
  h.n.setEnabled(false)
  assert.equal(h.n.status, 'off', 'off is reported even when idle')
})

test('browser voice volume follows the volume control and the narration level', () => {
  const h = harness()
  h.n.setVolume(0.6)
  h.n.play(LINES)
  assert.equal(h.speech.spoken[0].volume, Math.min(1, 0.6 * MIX.narration))
})

test('narration manifest: bundled audio requires a declared voice and licence; unsafe paths are dropped', () => {
  assert.equal(parseNarrationManifest(null).ok, false)
  assert.equal(parseNarrationManifest({ version: 1, voice: { name: 'x' }, lines: {} }).ok, false, 'licence required')
  assert.equal(parseNarrationManifest({ version: 1, voice: { name: 'x', license: ' ' }, lines: {} }).ok, false)
  assert.equal(parseNarrationManifest({ version: 2, voice: { name: 'x', license: 'MIT' }, lines: {} }).ok, false)
  const m = parseNarrationManifest({ version: 1, voice: { name: 'v', license: 'CC0-1.0' },
    lines: { 'c1-a-1': 'c1-a-1.mp3', 'c1-a-2': '../secret.mp3', 'c1-a-3': 'https://evil.example/a.mp3', 'BAD ID': 'a.mp3', 'c1-a-4': 'x.exe' } })
  assert.deepEqual(m.lines, { 'c1-a-1': 'c1-a-1.mp3' })
  assert.equal(m.voice.license, 'CC0-1.0')
  const h = harness({ manifest: { ...MANIFEST, voice: { name: 'v' } } })
  assert.equal(h.n.bundledAvailable, false)
  h.n.play(LINES)
  assert.equal(h.n.source, 'browser', 'an unlicensed manifest is ignored')
})

test('reading-time estimate', () => {
  assert.equal(WORDS_PER_SECOND, 2.3)
  assert.equal(estimateMs('one'), 1800, 'minimum hold')
  assert.equal(estimateMs(Array(23).fill('w').join(' ')), 10000)
})

test('browser fallback voice: on-device en-US / en-GB first, deeper male voices preferred, regional accents last', () => {
  assert.equal(pickVoice([{ name: 'A', lang: 'fr-FR' }]), null)
  assert.equal(pickVoice([]), null, 'no voice is assumed to be installed')
  // Cloud ("online") voices are an external runtime service: never chosen.
  assert.equal(pickVoice([{ name: 'Plain', lang: 'en-US', localService: true }, { name: 'Microsoft Ryan Online (Natural)', lang: 'en-GB', localService: false }]).name, 'Plain')
  assert.equal(pickVoice([{ name: 'Microsoft Guy Online (Natural)', lang: 'en-US', localService: false }]), null)
  // An Indian-English voice loses to any en-US / en-GB voice, even a plain one.
  const indian = { name: 'Microsoft Ravi - English (India)', lang: 'en-IN', localService: true }
  assert.equal(pickVoice([indian, { name: 'Microsoft Zira', lang: 'en-US', localService: true }]).name, 'Microsoft Zira')
  assert.equal(pickVoice([indian, { name: 'Karen', lang: 'en-AU', localService: true }]).name, 'Karen', 'other international English before regional variants')
  assert.equal(pickVoice([indian]).name, indian.name, 'used only as a last resort')
  assert.equal(pickVoice([{ name: 'Microsoft Zira', lang: 'en-US', localService: true }, { name: 'Microsoft David', lang: 'en-US', localService: true },
    { name: 'Microsoft George', lang: 'en-GB', localService: true }]).name !== 'Microsoft Zira', true, 'deeper male voices preferred')
  assert.equal(pickVoice([{ name: 'Daniel', lang: 'en_GB', localService: true }]).name, 'Daniel', 'underscore language tags')
})

test('browser voice: slower, lower delivery; voice and language always set; voices loaded asynchronously are used', () => {
  const speech = fakeSpeech()
  let list = []
  const handlers = {}
  speech.getVoices = () => list
  speech.addEventListener = (type, fn) => { handlers[type] = fn }
  const h = harness({ speech })
  h.n.play(LINES)
  const first = h.speech.spoken[0]
  assert.deepEqual([first.rate, first.pitch], [VOICE.rate, VOICE.pitch])
  assert.ok(VOICE.rate < 0.92 && VOICE.pitch < 1, 'slightly slower and deeper than before')
  assert.equal(first.voice, undefined, 'no voice list yet')
  assert.equal(first.lang, 'en-US', 'never left to an OS default with a regional accent')
  list = [{ name: 'Microsoft Ravi', lang: 'en-IN', localService: true }, { name: 'Microsoft David', lang: 'en-US', localService: true }]
  handlers.voiceschanged()
  h.n.replay()
  assert.equal(h.speech.spoken.at(-1).voice.name, 'Microsoft David')
  assert.equal(h.speech.spoken.at(-1).lang, 'en-US')
  assert.equal(narrationStatusView({ status: 'speaking', source: 'browser', voiceName: 'Microsoft David' }, true).label, 'Narration: browser voice (Microsoft David)')
  assert.equal(h.states.at(-1).voiceName, 'Microsoft David', 'the status names the voice actually chosen')
})

test('scene hold: the scene clock never cuts off a running script', () => {
  assert.equal(shouldHoldScene({ playing: true, progress: SCENE_HOLD_AT, narrationActive: true }), true)
  assert.equal(shouldHoldScene({ playing: true, progress: 0.5, narrationActive: true }), false)
  assert.equal(shouldHoldScene({ playing: true, progress: 0.99, narrationActive: false }), false, 'finished narration: the scene advances normally')
  assert.equal(shouldHoldScene({ playing: false, progress: 0.99, narrationActive: true }), false)
  assert.ok(SCENE_HOLD_AT < 1)
  const h = harness()
  assert.equal(h.n.active, false)
  h.n.play(LINES)
  assert.equal(h.n.active, true)
  h.speech.end()
  assert.equal(h.n.active, true, 'still active in the pause between lines')
  h.timers.flush()
  h.speech.end()
  h.timers.flush()
  assert.equal(h.n.active, false)
})

test('the status indicator never claims a voice that is not playing', () => {
  assert.equal(narrationStatusView({ status: 'speaking', source: 'bundled' }, true).label, 'Narration: bundled voice')
  assert.equal(narrationStatusView({ status: 'speaking', source: 'browser' }, true).label, 'Narration: browser voice')
  assert.match(narrationStatusView({ status: 'captions', source: 'none' }, true).label, /captions only/)
  assert.equal(narrationStatusView({ status: 'blocked' }, true).blocked, true)
  assert.equal(narrationStatusView({ status: 'speaking', source: 'browser' }, false).label, 'Narration: off')
  assert.match(narrationStatusView({ status: 'muted' }, true).label, /muted/)
})

// ─── Engine: levels, speech hold and cleanup (fake AudioContext) ─────────────

function fakeContext() {
  const gains = []
  const param = (v) => {
    const p = { value: v, target: v, ramp: null,
      cancelScheduledValues: () => p, setValueAtTime: (x) => { p.value = x; return p },
      setTargetAtTime: (x) => { p.target = x; p.ramp = 'target'; return p },
      linearRampToValueAtTime: (x, at) => { p.target = x; p.ramp = 'linear'; p.at = at; return p },
      exponentialRampToValueAtTime: (x) => { p.target = x; p.ramp = 'exp'; return p } }
    return p
  }
  const node = (extra = {}) => ({ connect() { return this }, disconnect() {}, ...extra })
  const media = []
  const ctx = {
    state: 'running', currentTime: 0, sampleRate: 8000, destination: node(),
    resume: () => Promise.resolve(), suspend: () => Promise.resolve(), close: () => Promise.resolve(),
    createGain: () => { const g = node({ gain: param(1) }); gains.push(g); return g },
    createBiquadFilter: () => node({ frequency: param(350), Q: param(1) }),
    createDynamicsCompressor: () => node({ threshold: param(0), ratio: param(1) }),
    createOscillator: () => node({ frequency: param(1), detune: param(0), start() {}, stop() {} }),
    createBufferSource: () => node({ start() {}, stop() {} }),
    createBuffer: (c, len) => { const d = new Float32Array(len); return { getChannelData: () => d } },
    createMediaElementSource: (el) => { media.push(el); return node() },
  }
  return { ctx, gains, media }
}

const noTimers = { setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {} }
async function realEngine() {
  const f = fakeContext()
  const engine = createAudioEngine({ createContext: () => f.ctx, timers: noTimers })
  engine.unlock()
  await micro()
  const bus = (layer) => f.gains[1 + LAYERS.indexOf(layer)].gain // gains[0] is the master
  return { f, engine, bus, master: f.gains[0].gain }
}

test('policy: background at 10–15 %, separate narration and effects levels, smooth fades', () => {
  assert.ok(MIX.background >= 0.1 && MIX.background <= 0.15, `background ${MIX.background}`)
  assert.equal(MIX.narration, 1)
  assert.ok(FADE.outSeconds >= 0.5 && FADE.inSeconds >= 1.5, 'gradual fades, never cut')
  assert.ok(TIMING.chapterIntroMs >= 2000 && TIMING.chapterIntroMs <= 3000, 'about 2–3 s of atmosphere at each chapter start')
  assert.deepEqual([...BACKGROUND_LAYERS, ...EFFECT_LAYERS, 'narration'].sort(), [...LAYERS].sort(), 'every bus has one role')
})

test('engine buses start at the policy levels: low background, full narration and effects', async () => {
  const { bus } = await realEngine()
  for (const l of BACKGROUND_LAYERS) assert.equal(bus(l).value, MIX.background, l)
  assert.equal(bus('narration').value, MIX.narration)
  for (const l of EFFECT_LAYERS) assert.equal(bus(l).value, MIX.effects, l)
})

test('speech hold fades the background linearly to complete silence and reports when it is silent', async () => {
  const { f, engine, bus } = await realEngine()
  assert.equal(engine.holdForSpeech(true), FADE.outSeconds * 1000)
  for (const l of BACKGROUND_LAYERS) {
    assert.deepEqual([bus(l).target, bus(l).ramp], [0, 'linear'], `${l}: true silence, smooth`)
    assert.equal(bus(l).at, FADE.outSeconds)
  }
  assert.equal(bus('narration').ramp, null, 'the voice bus is untouched')
  assert.equal(engine.holdForSpeech(true), FADE.outSeconds * 1000, 'repeat: remaining time of the same fade')
  f.ctx.currentTime = 2
  assert.equal(engine.holdForSpeech(true), 0, 'already silent: speak at once')
  assert.equal(engine.debug().speechHold, true)
  assert.equal(engine.holdForSpeech(false), 0)
  for (const l of BACKGROUND_LAYERS) assert.deepEqual([bus(l).target, bus(l).ramp, bus(l).at], [MIX.background, 'linear', 2 + FADE.inSeconds], `${l}: gradual return`)
  assert.equal(engine.speechHold, false)
})

test('no sound effects while narration speaks; effects return between segments', async () => {
  const { engine } = await realEngine()
  engine.holdForSpeech(true)
  const r = engine.playCue('transition')
  assert.equal(r.played, false)
  assert.match(r.reason, /Narration is speaking/)
  assert.equal(engine.playCue('tls_verified', { tlsVerified: true }).played, false)
  assert.equal(engine.playCue('migration_verified', {}).played, false, 'the evidence gate still applies first')
  engine.holdForSpeech(false)
  assert.equal(engine.playCue('transition').played, true)
})

test('separate level controls; the background stays silent while held; master volume and mute preserved', async () => {
  const { engine, bus, master } = await realEngine()
  engine.setLevels({ background: 0.15, narration: 0.9, effects: 0.5, bogus: 3 })
  assert.deepEqual(engine.levels, { background: 0.15, narration: 0.9, effects: 0.5 })
  assert.equal(bus('ambience').target, 0.15)
  assert.equal(bus('narration').target, 0.9)
  assert.equal(bus('outcome').target, 0.5)
  engine.holdForSpeech(true)
  engine.setLevels({ background: 0.2 })
  assert.equal(bus('ambience').target, 0, 'a level change never un-silences speech')
  engine.holdForSpeech(false)
  assert.equal(bus('ambience').target, 0.2)
  engine.setLevels({ background: 9 })
  assert.equal(engine.levels.background, 1, 'clamped')
  engine.setVolume(0.8)
  assert.ok(Math.abs(master.target - 0.8 * 0.55) < 1e-9, 'master volume')
  engine.setMuted(true)
  assert.ok(master.target < 0.001, 'master mute')
  engine.setMuted(false)
  assert.ok(Math.abs(master.target - 0.44) < 1e-9)
})

test('leaving releases the hold; dispose resets it; no audio support never blocks speech', async () => {
  const { engine, bus } = await realEngine()
  engine.holdForSpeech(true)
  engine.leave()
  assert.equal(engine.speechHold, false)
  assert.equal(bus('ambience').target, MIX.background)
  engine.holdForSpeech(true)
  engine.dispose()
  assert.equal(engine.speechHold, false)
  const none = createAudioEngine({ createContext: () => null, timers: noTimers })
  assert.equal(none.holdForSpeech(true), 0, 'without Web Audio the voice is not delayed')
  const el = {}
  const { engine: e2, f } = await realEngine()
  assert.equal(e2.connectMediaElement(el), true)
  assert.equal(e2.connectMediaElement(el), false, 'an element is routed once (a second source would throw)')
  assert.equal(f.media.length, 1)
})

test('sequence (engine + narrator): background fades out, then voice only, then the low background returns', async () => {
  const { f, engine, bus } = await realEngine()
  const h = harness({ engine })
  const seen = []
  h.n.play(LINES, { onLine: (l) => seen.push(l.id) })
  assert.equal(bus('ambience').target, 0, '1. background fading to silence')
  assert.deepEqual([h.n.status, h.speech.spoken.length], ['preparing', 0], '2. nothing speaks during the fade')
  assert.deepEqual(h.timers.delays(), [FADE.outSeconds * 1000])
  f.ctx.currentTime = FADE.outSeconds // the fade has completed
  h.timers.flush()
  assert.deepEqual([h.n.status, seen], ['speaking', ['c1-a-1']], '3. voice and caption start together')
  assert.equal(engine.playCue('transition').played, false, '4. no effects over the voice')
  h.speech.end()
  h.timers.flush()
  h.speech.end()
  assert.equal(bus('ambience').target, 0, '5. still silent until the script ends')
  h.timers.flush()
  assert.equal(h.n.status, 'idle')
  assert.equal(bus('ambience').target, MIX.background, '6. low background restored after narration')
  assert.equal(engine.playCue('transition').played, true, '7. effects allowed between segments')
})

// ─── Chapter timing and page wiring ──────────────────────────────────────────

test('narrated scenes last long enough for intro, fade, speech and the return of the background', () => {
  for (const c of CHAPTERS.slice(0, 3)) {
    c.scenes.forEach((s, i) => {
      const speech = s.narration.reduce((n, l) => n + estimateMs(l.say || l.text), 0)
      assert.ok(s.duration >= narratedSceneSeconds(speech, s.narration.length, i === 0), `${c.id}/${s.id}`)
    })
    assert.ok(!('opening' in c.scenes[0]), 'the opening flag is consumed, not stored')
  }
  const extra = narratedSceneSeconds(4000, 2, true) - narratedSceneSeconds(4000, 2, false)
  assert.ok(Math.abs(extra - (TIMING.chapterIntroMs - TIMING.sceneStartMs) / 1000) < 1e-9, 'an opening scene adds the chapter intro')
})

test('provider: one narrator, optional manifest, synced preferences, stopped on leave, paused in hidden tabs', () => {
  const p = read('experience', 'audio', 'CinematicAudioProvider.jsx')
  assert.match(p, /if \(narratorRef\.current === null\) narratorRef\.current = createNarrator\(\{ engine, baseUrl: NARRATION_BASE \}\)/)
  assert.match(p, /fetch\(`\$\{NARRATION_BASE\}manifest\.json`/)
  assert.match(p, /\.catch\(\(\) => \{ if \(live\) narrator\.setManifest\(null\) \}\)/, 'a missing manifest falls back honestly')
  assert.match(p, /narrator\.setMuted\(prefs\.muted \|\| !prefs\.audioEnabled\)/)
  assert.match(p, /narrator\.setEnabled\(prefs\.narration\)/)
  const leave = p.slice(p.indexOf('const leave = useCallback'), p.indexOf('const retry = useCallback'))
  assert.match(leave, /narrator\.stop\(\)/)
  assert.match(p, /if \(document\.hidden\) narrator\.pause\(\)/)
  assert.match(p, /BASE_URL/, 'works under a static-hosting base path')
})

test('page: chapter intro, one script per scene, cancellation on chapter change, replay, skip, restart and scene moves', () => {
  const page = read('pages', 'ExperiencePage.jsx')
  const eff = page.slice(page.indexOf('// ── Narration'), page.indexOf('// ── Progress persistence'))
  // Step 33C: outcome scenes add their recorded-outcome variant to the key (other scenes use '-').
  assert.match(eff, /const variant = scene\?\.narrationVariants \? narrationVariant : '-'/)
  assert.match(eff, /const key = `\$\{restarts\}:\$\{narrative\.chapter\}:\$\{playback\.state\.stageIndex\}:\$\{playback\.state\.epoch\}:\$\{variant\}`/)
  assert.match(eff, /onEnd: onScriptEnd/, 'the held scene continues only after the script ends')
  assert.match(eff, /shouldHoldScene\(\{ playing: true, progress: playback\.progressRef\.current, narrationActive \}\)/)
  assert.match(eff, /const onScriptEnd = \(\) => sceneHold\.current\.scriptEnded\(\)/, 'script end goes to the scene-hold controller')
  assert.match(eff, /sceneHold\.current\.hold\(\)\s*\n\s*playback\.actions\.pause\(\)/, 'holding pauses the scene clock')
  assert.match(read('experience', 'sceneHold.js'), /afterMs = TIMING\.afterNarrationMs/, 'the background returns before the next scene')
  assert.match(eff, /if \(lastNarrated\.current === key\) return/)
  assert.match(eff, /if \(userPaused\.current\) return/)
  // Both callbacks: captions follow each line, and the end of the script releases a scene hold.
  assert.match(eff, /narrator\.play\(scriptFor\(scene, narrationVariant\), \{ onLine: \(l\) => setLine\(l\), onEnd: onScriptEnd \}\)/)
  assert.equal([...eff.matchAll(/narrator\.play\(/g)].length, 1, 'one place starts narration')
  assert.match(eff, /opening \? TIMING\.chapterIntroMs : TIMING\.sceneStartMs/, 'each chapter opens with its soundscape alone')
  assert.match(eff, /return \(\) => clearTimeout\(t\)/, 'a pending start is cancelled')
  const chapterFx = page.slice(page.indexOf('const firstChapter = useRef(true)'), page.indexOf('// Blocked or not yet unlocked'))
  assert.ok(chapterFx.indexOf('audio?.narrator?.stop()') >= 0 && chapterFx.indexOf('audio?.narrator?.stop()') < chapterFx.indexOf("playCue('transition')"),
    'the old chapter is silenced before the transition cue')
  assert.match(page, /if \(target === idx\) \{ if \(replaySame\) n\?\.replay\(\) \} else n\?\.stop\(\)/)
  assert.match(page, /replay: \(\) => \{ unpause\(\); audio\?\.narrator\?\.stop\(\);/)
  // Skipping cancels pending narration and keeps the story playing (continuous playback).
  assert.match(page, /const onSkip = \(\) => \{ clearHold\(\); audio\?\.narrator\?\.stop\(\); skip\(\); if \(!reducedMotion\) playback\.actions\.play\(\) \}/)
  // The controller is wired to the page's refs; unmount disposes it. It follows the PAGE
  // visibility (hidden tab), never the stage's viewport visibility (continuous narration).
  assert.match(page, /isUserPaused: \(\) => userPaused\.current/)
  assert.match(page, /isActive: \(\) => !pageHiddenRef\.current/)
  assert.match(page, /onDefer: \(\) => \{ resumeOnVisible\.current = true \}/)
  assert.doesNotMatch(page, /pausedByVisibility|activeRef|ActiveSync/, 'the offscreen-stage pause is gone')
  assert.match(page, /useEffect\(\(\) => \(\) => sceneHold\.current\.dispose\(\), \[\]\)/)
  assert.match(page, /const unpause = \(\) => \{ userPaused\.current = false; clearHold\(\) \}/, 'play, replay and scene moves clear a hold')
  assert.match(page, /pause: \(\) => \{ userPaused\.current = true; clearHold\(\);/)
  assert.match(page, /onSkip=\{onSkip\}/)
  // Exact declarations only: a name prefix (e.g. `const goChapter` vs `const goChapterRef`) must
  // never select another declaration. Returns the one-line arrow, or the whole `{ … }` block.
  const declOf = (name) => {
    const head = `const ${name} = `
    const start = page.indexOf(head)
    assert.ok(start >= 0, `${name} is declared`)
    assert.equal(page.indexOf(head, start + 1), -1, `${name} is declared exactly once`)
    const firstLine = page.slice(start, page.indexOf('\n', start))
    if (!firstLine.trimEnd().endsWith('{')) return firstLine
    return page.slice(start, page.indexOf('\n  }\n', start) + 4)
  }
  const go = declOf('goChapter')
  assert.match(go, /^const goChapter = \(i\) => \{/, 'the goChapter function itself, not goChapterRef')
  assert.match(go, /audio\?\.narrator\?\.stop\(\)/)
  assert.match(go, /userPaused\.current = false\s*\n\s*clearHold\(\)\s*\n\s*audio\?\.narrator\?\.stop\(\)[^\n]*\n\s*dispatch\(\{ type: 'GOTO_CHAPTER', index: i \}\)/,
    'goChapter clears the hold and cancels stale narration before the chapter changes')
  const restart = declOf('restart')
  assert.match(restart, /audio\?\.narrator\?\.stop\(\)/)
  // Restart edge case: already on Chapter 1, scene 1 → it must still narrate again, from its intro.
  assert.match(restart, /setRestarts\(\(n\) => n \+ 1\)/)
  assert.match(restart, /lastNarratedChapter\.current = null/)
  assert.match(restart, /userPaused\.current = false/)
  assert.match(restart, /clearHold\(\)/)
  for (const name of ['goChapter', 'onSkip', 'restart']) {
    assert.match(declOf(name), /clearHold\(\)/, `const ${name} clears a scene hold`)
  }
  const shell = read('experience', 'CinematicShell.jsx')
  assert.match(shell, /const captionText = line\?\.text \|\| scene\?\.caption/)
  assert.doesNotMatch(shell, /line\?\.say|line\.say/, 'captions never show the phonetic form')
  for (const label of ['Turn narration off', 'Turn narration on', 'Resume narration']) assert.ok(shell.includes(label), label)
})
