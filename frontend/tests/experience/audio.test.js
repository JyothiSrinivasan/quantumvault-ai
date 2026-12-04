/**
 * Step 33A — cinematic audio engine (fake AudioContext and timers; no browser).
 * Audible playback still needs the manual Chrome / Edge checklist.
 * Run: npm.cmd run test:experience  (or npm.cmd test)
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createAudioEngine } from '../../src/experience/audio/audioEngine.js'
import { CUES, LAYERS, PROFILES, cueAllowed } from '../../src/experience/audio/audioProfiles.js'
import { CHAPTERS } from '../../src/experience/chapters.js'
import { DEFAULT_PREFS, loadPrefs, sanitizePrefs, savePrefs } from '../../src/experience/progressStore.js'

const here = dirname(fileURLToPath(import.meta.url))
const read = (...p) => readFileSync(join(here, '..', '..', 'src', ...p), 'utf8')

// ─── Fakes ───────────────────────────────────────────────────────────────────

function param(v = 0) {
  const p = {
    value: v, target: null,
    cancelScheduledValues() { return p },
    setValueAtTime(x) { p.value = x; return p },
    linearRampToValueAtTime(x) { p.target = x; return p },
    exponentialRampToValueAtTime(x) { p.target = x; return p },
    setTargetAtTime(x) { p.target = x; return p },
  }
  return p
}

function fakeAudio({ allowResume = true } = {}) {
  const stats = { contexts: 0, resumeCalls: 0, live: 0, oscillators: 0, suspended: 0 }
  let resumeAllowed = allowResume
  const node = (extra = {}) => ({ connect() { return this }, disconnect() {}, ...extra })
  const source = () => {
    const n = node({ frequency: param(440), detune: param(0), playbackRate: param(1) })
    n.start = () => { stats.live += 1 }
    n.stop = () => { if (!n.done) { n.done = true; stats.live -= 1; n.onended?.() } }
    return n
  }
  function createContext() {
    stats.contexts += 1
    const ctx = {
      state: 'suspended', currentTime: 0, sampleRate: 8000, destination: node(),
      resume() { stats.resumeCalls += 1; if (resumeAllowed) ctx.state = 'running'; return Promise.resolve() },
      suspend() { stats.suspended += 1; ctx.state = 'suspended'; return Promise.resolve() },
      close() { ctx.state = 'closed'; return Promise.resolve() },
      createGain: () => node({ gain: param(1) }),
      createBiquadFilter: () => node({ frequency: param(350), Q: param(1), type: 'lowpass' }),
      createDynamicsCompressor: () => node({ threshold: param(0), ratio: param(1) }),
      createOscillator: () => { stats.oscillators += 1; return source() },
      createBufferSource: () => source(),
      createBuffer: (ch, len) => { const d = new Float32Array(len); return { getChannelData: () => d } },
    }
    stats.ctx = ctx
    return ctx
  }
  return { createContext, stats, allow: (v) => { resumeAllowed = v } }
}

function fakeTimers() {
  let id = 0
  const timeouts = new Map()
  const intervals = new Map()
  return {
    setTimeout: (fn) => { id += 1; timeouts.set(id, fn); return id },
    clearTimeout: (i) => timeouts.delete(i),
    setInterval: (fn) => { id += 1; intervals.set(id, fn); return id },
    clearInterval: (i) => intervals.delete(i),
    flush() { for (const [k, fn] of [...timeouts]) { timeouts.delete(k); fn() } },
    tick() { for (const fn of [...intervals.values()]) fn() },
    sizes: () => ({ timeouts: timeouts.size, intervals: intervals.size }),
  }
}

const setup = (opts) => {
  const audio = fakeAudio(opts)
  const timers = fakeTimers()
  const engine = createAudioEngine({ createContext: audio.createContext, timers })
  return { audio, timers, engine }
}
const tickMicro = () => new Promise((r) => setImmediate(r))

// ─── Defaults and preferences ────────────────────────────────────────────────

test('first-time visitors: audio enabled, not muted, ~45 % volume, captions on, narration on (Step 33B)', () => {
  assert.deepEqual({ ...DEFAULT_PREFS }, { v: 1, audioEnabled: true, muted: false, volume: 0.45, captions: true, narration: true })
  assert.deepEqual(sanitizePrefs(null), { ...DEFAULT_PREFS })
  assert.deepEqual(sanitizePrefs({ v: 99, muted: true }), { ...DEFAULT_PREFS }, 'unknown version → defaults')
})

test('an explicit mute and volume are remembered; invalid values are clamped', () => {
  const m = new Map()
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }
  savePrefs(storage, { muted: true, volume: 0.3, captions: false })
  assert.deepEqual(loadPrefs(storage), { v: 1, audioEnabled: true, muted: true, volume: 0.3, captions: false, narration: true })
  savePrefs(storage, { muted: false, volume: 0.3, captions: true, narration: false })
  assert.equal(loadPrefs(storage).narration, false, 'turning narration off is remembered')
  assert.equal(sanitizePrefs({ v: 1, volume: 7 }).volume, 1)
  assert.equal(sanitizePrefs({ v: 1, volume: 'loud' }).volume, 0.45)
  assert.equal(loadPrefs({ getItem() { throw new Error('denied') } }).audioEnabled, true)
})

// ─── User activation and lifecycle ───────────────────────────────────────────

test('unlock() creates and resumes the context synchronously, inside the gesture', async () => {
  const { audio, engine } = setup()
  assert.equal(audio.stats.contexts, 0, 'no context before the gesture')
  engine.unlock()
  assert.equal(audio.stats.contexts, 1)
  assert.equal(audio.stats.resumeCalls, 1, 'resume() called before any await')
  assert.equal(engine.status, 'starting')
  await tickMicro()
  assert.equal(engine.status, 'running')
  engine.unlock()
  engine.unlock()
  assert.equal(audio.stats.contexts, 1, 'one shared context, never duplicated')
})

test('Begin flow: unlock + opening soundscape in the same call, and no second soundscape on route entry', async () => {
  const { audio, engine } = setup()
  engine.unlock()
  assert.equal(engine.startProfile('vault'), true)
  const oscillators = audio.stats.oscillators
  await tickMicro()
  // The experience page later "enters" with the same profile: no duplicate.
  assert.equal(engine.startProfile('vault'), false)
  assert.equal(audio.stats.oscillators, oscillators)
  assert.equal(engine.debug().voice, 'vault')
})

test('blocked playback is reported as blocked (never as playing) and recovers on retry', async () => {
  const { audio, engine } = setup({ allowResume: false })
  engine.unlock()
  await tickMicro()
  assert.equal(engine.status, 'blocked')
  assert.equal(engine.playCue('transition').played, false)
  audio.allow(true)
  engine.unlock()
  await tickMicro()
  assert.equal(engine.status, 'running')
})

test('no Web Audio support → unavailable, and nothing throws', async () => {
  const engine = createAudioEngine({ createContext: () => null, timers: fakeTimers() })
  assert.equal(await engine.unlock(), 'unavailable')
  assert.equal(engine.startProfile('vault'), false)
  assert.equal(engine.playCue('transition').played, false)
})

test('chapter changes crossfade: the old soundscape is released, never stacked', async () => {
  const { audio, timers, engine } = setup()
  engine.unlock()
  await tickMicro()
  engine.startProfile('vault')
  const vaultLive = audio.stats.live
  engine.startProfile('harvest')
  assert.ok(audio.stats.live > vaultLive, 'both play only during the crossfade')
  timers.flush()
  const harvestNodes = PROFILES.harvest.drones.length + 1 /* lfo */ + 1 /* noise */ + 1 /* swell */
  assert.equal(audio.stats.live, harvestNodes)
  assert.equal(timers.sizes().intervals, 1, 'one pulse scheduler')
  // Rapid switching
  for (const id of ['awakening', 'frankenstein', 'transformation', 'seal', 'vault']) engine.startProfile(id)
  timers.flush()
  assert.equal(engine.debug().voice, 'vault')
  assert.equal(timers.sizes().intervals, 1)
  assert.equal(audio.stats.live, PROFILES.vault.drones.length + 2)
})

test('pause suspends smoothly; resume continues without duplicating the soundscape', async () => {
  const { audio, timers, engine } = setup()
  engine.unlock()
  await tickMicro()
  engine.startProfile('awakening')
  const live = audio.stats.live
  engine.pause()
  timers.flush()
  await tickMicro()
  assert.equal(engine.status, 'suspended')
  assert.equal(audio.stats.ctx.state, 'suspended')
  timers.tick() // pulses do not fire while paused
  assert.equal(audio.stats.live, live)
  await engine.resume()
  assert.equal(engine.status, 'running')
  assert.equal(engine.debug().voice, 'awakening')
  assert.equal(audio.stats.live, live)
})

test('mute and volume ramp the master gain; mute blocks cues', async () => {
  const { engine } = setup()
  engine.unlock()
  await tickMicro()
  engine.setVolume(0.8)
  assert.equal(engine.debug().volume, 0.8)
  engine.setMuted(true)
  assert.equal(engine.debug().muted, true)
  assert.equal(engine.playCue('transition').played, false)
  engine.setMuted(false)
  assert.equal(engine.playCue('transition').played, true)
  engine.setVolume(5)
  assert.equal(engine.debug().volume, 1)
})

test('leaving the experience fades out, releases every node and timer, and suspends the context', async () => {
  const { audio, timers, engine } = setup()
  engine.unlock()
  await tickMicro()
  engine.startProfile('seal')
  timers.tick()
  engine.leave()
  timers.flush()
  await tickMicro()
  assert.equal(engine.debug().voice, null)
  assert.equal(audio.stats.live, 0, 'no sound sources left')
  assert.equal(timers.sizes().intervals, 0)
  assert.equal(audio.stats.ctx.state, 'suspended')
  assert.equal(engine.status, 'idle')
  engine.dispose()
  assert.deepEqual(timers.sizes(), { timeouts: 0, intervals: 0 })
  assert.equal(engine.debug().contexts, 0)
})

// ─── Profiles and cues ───────────────────────────────────────────────────────

test('six distinct chapter profiles, one per chapter, with captions', () => {
  assert.deepEqual(Object.keys(PROFILES).sort(), ['awakening', 'frankenstein', 'harvest', 'seal', 'transformation', 'vault'])
  assert.deepEqual(CHAPTERS.map((c) => c.audioProfile), ['vault', 'harvest', 'awakening', 'frankenstein', 'transformation', 'seal'])
  const signatures = new Set(Object.values(PROFILES).map((p) => JSON.stringify([p.drones, p.filter, p.pulse])))
  assert.equal(signatures.size, 6)
  for (const [id, p] of Object.entries(PROFILES)) {
    assert.match(p.caption, /^\[.+\]$/, id)
    assert.ok(p.drones.every((d) => d.f <= 130), `${id}: low, warm drones`)
    assert.ok(p.drones.reduce((n, d) => n + d.g, 0) <= 0.75, `${id}: bounded drone gain`)
    assert.ok(!p.pulse || p.pulse.every >= 1.5, `${id}: no rapid pulses`)
  }
  assert.equal(LAYERS.length, 8)
  for (const c of Object.values(CUES)) assert.ok(LAYERS.includes(c.layer))
})

test('outcome cues never play without recorded evidence (no false success audio)', async () => {
  for (const [id, cue] of Object.entries(CUES)) {
    if (/verified|recorded|rejected/i.test(cue.caption || '')) assert.ok(cue.requires, `${id} must be evidence-gated`)
  }
  assert.equal(cueAllowed('migration_verified', {}).allowed, false)
  assert.equal(cueAllowed('migration_verified', { approvalRecorded: true }).allowed, false, 'approval is not migration')
  assert.equal(cueAllowed('migration_verified', { migrationVerified: true }).allowed, true)
  assert.equal(cueAllowed('integrity_verified', { tlsVerified: true }).allowed, false)
  assert.equal(cueAllowed('nope', {}).allowed, false)
  assert.notEqual(CUES.rollback_verified.notes.join(), CUES.migration_failed.notes.join(), 'distinct failure and rollback outcomes')
  assert.match(CUES.approval_recorded.caption, /not yet executed/)
  const { engine } = setup()
  engine.unlock()
  await tickMicro()
  assert.deepEqual(engine.playCue('migration_verified', {}).played, false)
  assert.equal(engine.playCue('migration_verified', { migrationVerified: true }).played, true)
})

test('the provider starts audio inside the click, survives routes, and suspends in hidden tabs', () => {
  const p = read('experience', 'audio', 'CinematicAudioProvider.jsx')
  const begin = p.slice(p.indexOf('const begin = useCallback'), p.indexOf('const enter = useCallback'))
  assert.match(begin, /engine\.unlock\(\)\s*\n\s*engine\.startProfile\(profile/)
  assert.doesNotMatch(begin, /await|then\(/, 'nothing asynchronous before unlock')
  assert.match(p, /visibilitychange/)
  assert.match(p, /if \(document\.hidden\) engine\.pause\(\)/)
  assert.match(p, /setMuted: \(m\) => updatePrefs\(\{ muted: Boolean\(m\) \}\)/)
  const main = read('main.jsx')
  assert.ok(main.indexOf('<CinematicAudioProvider>') < main.indexOf('<Routes>'), 'provider above the routes')
  const dash = read('pages', 'DashboardPage.jsx')
  assert.match(dash, /<Link to="\/experience" className="qvd-cta primary" onClick=\{beginExperience\}>/)
  assert.match(dash, /const beginExperience = useCallback\(\(\) => \{ audio\?\.begin\('vault'\) \}, \[audio\]\)/)
  const page = read('pages', 'ExperiencePage.jsx')
  assert.match(page, /return \(\) => audio\?\.leave\(\)/, 'audio stops when leaving the experience')
  assert.match(page, /window\.addEventListener\('pointerdown', once, \{ once: true \}\)/, 'retry on next interaction')
})
