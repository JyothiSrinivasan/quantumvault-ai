/**
 * QuantumVault AI — cinematic audio engine (Step 33A).
 *
 * One shared AudioContext for the whole app, created lazily and only from
 * unlock(), which must run synchronously inside a trusted user gesture
 * (the "Begin the experience" click). The engine never tries to bypass
 * autoplay rules: if resume() does not reach "running", status is
 * "blocked" and the UI offers "Resume cinematic audio".
 *
 * Graph:  voice / cue sources → layer bus (8 layers) → master gain
 *         → low-pass 6 kHz → compressor → destination
 * Bus levels follow audioPolicy.MIX: background (ambience + environment)
 * at a low level, narration and effects separately. holdForSpeech()
 * fades the background to silence for narration and suppresses effects.
 * One ambience voice at a time; changing profile crossfades; starting the
 * same profile again is a no-op, so soundscapes never stack. Every
 * oscillator, buffer source, interval and timeout is tracked and released.
 *
 * Status: idle | starting | running | blocked | suspended | unavailable
 * (the actual playback state, separate from the user's audio preference).
 */

import { CUES, LAYERS, PROFILES, cueAllowed } from './audioProfiles.js'
import { BACKGROUND_LAYERS, EFFECT_LAYERS, FADE, MIX } from './audioPolicy.js'

const FLOOR = 0.0001
const HEADROOM = 0.55

const defaultTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (id) => clearInterval(id),
}

function defaultContext() {
  const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null
  return AC ? new AC({ latencyHint: 'playback' }) : null
}

export function createAudioEngine({ createContext = defaultContext, timers = defaultTimers } = {}) {
  let ctx = null
  let master = null
  const buses = {}
  let noiseBuffer = null
  let voice = null
  let status = 'idle'
  let volume = 0.45
  let muted = false
  let paused = false
  let speechHold = false // background silenced for narration
  let holdUntil = 0      // context time at which the background reaches silence
  const levels = { ...MIX }
  const routed = new WeakSet()
  const listeners = new Set()
  const sources = new Set()
  const intervals = new Set()
  const timeouts = new Set()

  const setStatus = (s) => { if (s !== status) { status = s; listeners.forEach((l) => l(s)) } }
  const later = (fn, ms) => {
    const id = timers.setTimeout(() => { timeouts.delete(id); fn() }, ms)
    timeouts.add(id)
    return id
  }

  function ensureContext() {
    if (ctx) return ctx
    try { ctx = createContext() } catch { ctx = null }
    if (!ctx) { setStatus('unavailable'); return null }
    const lowpass = ctx.createBiquadFilter()
    lowpass.type = 'lowpass'
    lowpass.frequency.value = 6000
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -20
    comp.ratio.value = 4
    master = ctx.createGain()
    master.gain.value = FLOOR
    master.connect(lowpass)
    lowpass.connect(comp)
    comp.connect(ctx.destination)
    for (const layer of LAYERS) {
      const g = ctx.createGain()
      g.gain.value = busTarget(layer)
      g.connect(master)
      buses[layer] = g
    }
    return ctx
  }

  // Separate gains: background (ambience + pulses), narration, effects.
  function busTarget(layer) {
    if (BACKGROUND_LAYERS.includes(layer)) return speechHold ? 0 : levels.background
    if (layer === 'narration') return levels.narration
    return levels.effects
  }

  // Linear ramps reach their target exactly (true silence), never cut abruptly.
  function rampBus(layer, target, seconds) {
    const g = buses[layer]?.gain
    if (!g || !ctx) return
    const t = ctx.currentTime
    g.cancelScheduledValues(t)
    g.setValueAtTime(g.value, t)
    g.linearRampToValueAtTime(target, t + Math.max(seconds, 0.05))
  }

  function applyMaster(seconds = 0.6) {
    if (!ctx || !master) return
    const now = ctx.currentTime
    const target = muted || paused ? FLOOR : Math.max(FLOOR, volume * HEADROOM)
    master.gain.cancelScheduledValues(now)
    master.gain.setValueAtTime(master.gain.value, now)
    master.gain.setTargetAtTime(target, now, Math.max(seconds, 0.05) / 3)
  }

  function noise() {
    if (noiseBuffer) return noiseBuffer
    const len = Math.floor(ctx.sampleRate * 2)
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = noiseBuffer.getChannelData(0)
    let last = 0
    for (let i = 0; i < len; i += 1) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; data[i] = last * 3.5 } // soft brown-ish noise
    return noiseBuffer
  }

  function track(node) {
    sources.add(node)
    node.onended = () => sources.delete(node)
    return node
  }

  function tone(dest, { f, type = 'sine', at, decay, g }) {
    const osc = track(ctx.createOscillator())
    osc.type = type
    osc.frequency.value = f
    const env = ctx.createGain()
    env.gain.value = FLOOR
    env.gain.setValueAtTime(FLOOR, at)
    env.gain.linearRampToValueAtTime(g, at + 0.04)
    env.gain.exponentialRampToValueAtTime(FLOOR, at + decay)
    osc.connect(env)
    env.connect(dest)
    osc.start(at)
    osc.stop(at + decay + 0.1)
    return osc
  }

  function buildVoice(id, fade) {
    const p = PROFILES[id]
    const now = ctx.currentTime
    const out = ctx.createGain()
    out.gain.value = FLOOR
    out.gain.setValueAtTime(FLOOR, now)
    out.gain.setTargetAtTime(1, now, fade / 3)
    if (p.tension) out.gain.linearRampToValueAtTime(p.tension.gain, now + fade + p.tension.seconds)
    out.connect(buses.ambience)

    const filter = ctx.createBiquadFilter()
    filter.type = p.filter.type
    filter.frequency.value = p.filter.f
    filter.Q.value = p.filter.q
    filter.connect(out)
    const owned = []

    for (const d of p.drones) {
      const osc = track(ctx.createOscillator())
      osc.type = d.type
      osc.frequency.value = d.f
      if (d.detune) osc.detune.value = d.detune
      const g = ctx.createGain()
      g.gain.value = d.g
      osc.connect(g)
      g.connect(filter)
      osc.start(now)
      owned.push(osc)
    }
    const lfo = track(ctx.createOscillator())
    lfo.frequency.value = p.lfo.rate
    const lfoGain = ctx.createGain()
    lfoGain.gain.value = p.lfo.depth
    lfo.connect(lfoGain)
    lfoGain.connect(filter.frequency)
    lfo.start(now)
    owned.push(lfo)

    if (p.noise) {
      const src = track(ctx.createBufferSource())
      src.buffer = noise()
      src.loop = true
      const nf = ctx.createBiquadFilter()
      nf.type = p.noise.filter.type
      nf.frequency.value = p.noise.filter.f
      if (p.noise.filter.q) nf.Q.value = p.noise.filter.q
      const ng = ctx.createGain()
      ng.gain.value = p.noise.g
      src.connect(nf)
      nf.connect(ng)
      ng.connect(out)
      src.start(now)
      owned.push(src)
      if (p.noise.swell) {
        const sw = track(ctx.createOscillator())
        sw.frequency.value = p.noise.swell.rate
        const sg = ctx.createGain()
        sg.gain.value = p.noise.swell.depth
        sw.connect(sg)
        sg.connect(ng.gain)
        sw.start(now)
        owned.push(sw)
      }
    }

    const pulseOut = ctx.createGain()
    pulseOut.gain.value = 1
    pulseOut.connect(buses.environment)
    let interval = null
    if (p.pulse) {
      interval = timers.setInterval(() => {
        if (!ctx || ctx.state !== 'running' || paused) return
        tone(pulseOut, { f: p.pulse.f, type: p.pulse.type, at: ctx.currentTime + 0.05, decay: p.pulse.decay, g: p.pulse.g })
      }, p.pulse.every * 1000)
      intervals.add(interval)
    }

    let stopped = false
    return {
      id,
      stop(seconds = 1.5) {
        if (stopped) return
        stopped = true
        if (interval !== null) { timers.clearInterval(interval); intervals.delete(interval) }
        const t = ctx.currentTime
        out.gain.cancelScheduledValues(t)
        out.gain.setValueAtTime(out.gain.value, t)
        out.gain.setTargetAtTime(FLOOR, t, Math.max(seconds, 0.05) / 4)
        pulseOut.gain.setTargetAtTime(FLOOR, t, Math.max(seconds, 0.05) / 4)
        later(() => {
          for (const node of owned) { try { node.stop() } catch { /* already stopped */ } sources.delete(node) }
          try { out.disconnect() } catch { /* ignore */ }
          try { pulseOut.disconnect() } catch { /* ignore */ }
        }, Math.round(seconds * 1000) + 120)
      },
    }
  }

  return {
    get status() { return status },
    get profile() { return voice?.id ?? null },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },

    /** Must be called synchronously from a trusted user gesture. */
    unlock() {
      const c = ensureContext()
      if (!c) return Promise.resolve('unavailable')
      applyMaster()
      if (c.state === 'running') { setStatus(paused ? 'suspended' : 'running'); return Promise.resolve(status) }
      setStatus('starting')
      let p
      try { p = c.resume() } catch (e) { p = Promise.reject(e) }
      return Promise.resolve(p).then(
        () => { setStatus(c.state === 'running' ? (paused ? 'suspended' : 'running') : 'blocked'); applyMaster(); return status },
        () => { setStatus('blocked'); return status }
      )
    },

    startProfile(id, { fade = 2.5 } = {}) {
      if (!PROFILES[id]) return false
      if (voice && voice.id === id) return false
      if (!ensureContext()) return false
      if (voice) voice.stop(fade)
      voice = buildVoice(id, fade)
      return true
    },

    stopProfile(fade = 1.5) {
      if (voice) { voice.stop(fade); voice = null }
    },

    setVolume(v) { volume = Math.min(Math.max(Number(v) || 0, 0), 1); applyMaster(0.3) },
    setMuted(m) { muted = Boolean(m); applyMaster(0.4) },

    pause() {
      if (!ctx || paused) return
      paused = true
      applyMaster(0.8)
      later(() => {
        if (paused && ctx && ctx.state === 'running') Promise.resolve(ctx.suspend()).catch(() => {})
        if (paused) setStatus('suspended')
      }, 900)
    },

    resume() {
      paused = false
      if (!ctx) return Promise.resolve(status)
      applyMaster(0.8)
      if (ctx.state === 'running') { setStatus('running'); return Promise.resolve(status) }
      return Promise.resolve(ctx.resume()).then(
        () => { setStatus(ctx.state === 'running' ? 'running' : 'blocked'); return status },
        () => { setStatus('blocked'); return status }
      )
    },

    /** Fade out the soundscape and suspend the context (leaving the experience). */
    leave(fade = 1.2) {
      if (speechHold) { speechHold = false; for (const l of BACKGROUND_LAYERS) rampBus(l, levels.background, 0.3) }
      if (voice) { voice.stop(fade); voice = null }
      if (!ctx) return
      later(() => { if (!voice && ctx && ctx.state === 'running') Promise.resolve(ctx.suspend()).catch(() => {}) }, Math.round(fade * 1000) + 200)
      setStatus('idle')
    },

    /**
     * Speech hold. on: fade the background (ambience + environment pulses)
     * to complete silence over FADE.outSeconds and suppress sound effects;
     * returns the milliseconds until silence is reached (0 when already
     * silent or without audio), so speech can wait for it.
     * off: fade the background back to its low level over FADE.inSeconds.
     * Idempotent; parameter ramps only, so no callback can go stale.
     */
    holdForSpeech(on) {
      const want = Boolean(on)
      if (want === speechHold) {
        return want && ctx ? Math.max(0, Math.round((holdUntil - ctx.currentTime) * 1000)) : 0
      }
      speechHold = want
      if (!ctx) return 0
      const seconds = want ? FADE.outSeconds : FADE.inSeconds
      for (const l of BACKGROUND_LAYERS) rampBus(l, want ? 0 : levels.background, seconds)
      if (!want) return 0
      holdUntil = ctx.currentTime + seconds
      return Math.round(seconds * 1000)
    },

    /** Adjust the separate bus levels (0–1). The background stays silent while speech holds it. */
    setLevels(patch = {}) {
      for (const k of ['background', 'narration', 'effects']) {
        if (typeof patch[k] === 'number' && Number.isFinite(patch[k])) levels[k] = Math.min(Math.max(patch[k], 0), 1)
      }
      if (!ctx) return
      for (const l of LAYERS) rampBus(l, busTarget(l), 0.3)
    },
    get levels() { return { ...levels } },
    get speechHold() { return speechHold },

    /** Route a bundled narration <audio> element through the narration bus (once per element). */
    connectMediaElement(el) {
      if (!el || routed.has(el) || !ensureContext() || typeof ctx.createMediaElementSource !== 'function') return false
      try {
        ctx.createMediaElementSource(el).connect(buses.narration)
        routed.add(el)
        return true
      } catch {
        return false
      }
    },

    /** One-shot cue; outcome cues require recorded evidence facts. */
    playCue(id, facts = {}) {
      const gate = cueAllowed(id, facts)
      if (!gate.allowed) return { played: false, reason: gate.reason, caption: null }
      // Only the voice plays during narration; effects belong between narration segments.
      if (speechHold && EFFECT_LAYERS.includes(CUES[id].layer)) return { played: false, reason: 'Narration is speaking; sound effects wait until it ends.', caption: null }
      if (!ctx || status !== 'running' || muted) return { played: false, reason: 'Audio is not playing.', caption: CUES[id].caption }
      const cue = CUES[id]
      const t = ctx.currentTime + 0.03
      for (const [f, offset] of cue.notes) tone(buses[cue.layer], { f, at: t + offset, decay: cue.decay, g: cue.g })
      return { played: true, reason: null, caption: cue.caption }
    },

    dispose() {
      if (voice) { voice.stop(0.05); voice = null }
      for (const id of intervals) timers.clearInterval(id)
      for (const id of timeouts) timers.clearTimeout(id)
      intervals.clear()
      timeouts.clear()
      for (const node of sources) { try { node.stop() } catch { /* ignore */ } }
      sources.clear()
      if (ctx) { Promise.resolve(ctx.close?.()).catch(() => {}); ctx = null }
      // A later unlock() builds a fresh graph (React StrictMode remounts in development).
      master = null
      noiseBuffer = null
      paused = false
      speechHold = false
      setStatus('idle')
    },

    /** Counters for tests and diagnostics. */
    debug: () => ({ contexts: ctx ? 1 : 0, voice: voice?.id ?? null, sources: sources.size, intervals: intervals.size, timeouts: timeouts.size, muted, paused, volume, speechHold, levels: { ...levels } }),
    get muted() { return muted },
    get volume() { return volume },
  }
}
