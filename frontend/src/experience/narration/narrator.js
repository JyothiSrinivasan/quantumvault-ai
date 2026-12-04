/**
 * QuantumVault AI — narration controller (Step 33B).
 *
 * Plays a scene's narration lines in order, with a short dramatic pause
 * between lines, and reports which line is speaking so captions stay in
 * sync. Sources, in order of preference:
 *   bundled  pre-generated audio files listed in the narration manifest
 *            (public/assets/narration/manifest.json), played through the
 *            shared AudioContext's narration bus (master volume and mute
 *            apply);
 *   browser  speechSynthesis (the browser's own voice; quality and voice
 *            vary by browser and OS), used when a line has no bundled file
 *            or its file fails to load;
 *   none     captions only, advanced on an estimated reading time.
 * Clarity policy (audioPolicy.js): before a voiced script the background is
 * faded to complete silence and the first line waits for it; it stays silent
 * for the whole script (including the pauses between lines and while
 * paused) and returns, at a low level, only when the script has ended, is
 * stopped, or no voice can play (captions only).
 * A token cancels everything from a previous script, so lines never overlap
 * and stale callbacks never reach another scene or chapter.
 *
 * status: idle | preparing | speaking | paused | captions | blocked | muted | off
 *         (preparing = waiting for the background to fade out)
 *         (captions = no voice available; captions advance on reading time)
 * source: bundled | browser | none (of the current line)
 */

import { MIX, TIMING, VOICE } from '../audio/audioPolicy.js'

export const WORDS_PER_SECOND = 2.3

export const estimateMs = (text) => Math.max(1800, Math.round((String(text).split(/\s+/).filter(Boolean).length / WORDS_PER_SECOND) * 1000))

const defaultTimers = { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (id) => clearTimeout(id) }

// Deeper, mature male voices commonly installed with browsers / operating systems.
const PREFERRED_VOICE = /\b(guy|christopher|eric|davis|andrew|brian|roger|steffan|ryan|thomas|george|daniel|arthur|oliver|david|mark|alex|aaron|fred|james)\b|english male/i

/** en-US / en-GB first, then other international English; regional variants such as en-IN last. */
function regionScore(lang) {
  const l = String(lang || '').replace('_', '-')
  if (/^en-(US|GB)$/i.test(l)) return 20
  if (/^en-(AU|CA|IE|NZ)$/i.test(l) || /^en$/i.test(l)) return 8
  return 0
}

/**
 * Choose the browser fallback voice: on-device voices only (cloud "online"
 * voices would be an external runtime narration service), neutral American
 * or British English first, preferring deeper male and natural voices.
 */
export function pickVoice(voices) {
  const local = (voices || []).filter((v) => /^en(-|_|$)/i.test(v.lang || '') && v.localService !== false)
  const score = (v) => regionScore(v.lang) + (PREFERRED_VOICE.test(v.name || '') ? 4 : 0) + (/natural|neural/i.test(v.name || '') ? 2 : 0)
  return [...local].sort((a, b) => score(b) - score(a))[0] || null
}

/** Validate the narration manifest. Bundled audio is used only with a declared voice and licence. */
export function parseNarrationManifest(raw) {
  const ok = raw && typeof raw === 'object' && raw.version === 1 && raw.voice && typeof raw.voice.license === 'string' && raw.voice.license.trim() &&
    typeof raw.voice.name === 'string' && raw.lines && typeof raw.lines === 'object'
  if (!ok) return { ok: false, lines: {}, voice: null }
  const lines = {}
  for (const [id, file] of Object.entries(raw.lines)) {
    if (/^[a-z0-9-]+$/.test(id) && typeof file === 'string' && /^[a-z0-9][a-z0-9/-]*\.(mp3|ogg|wav|m4a)$/.test(file)) lines[id] = file
  }
  return { ok: true, lines, voice: { name: raw.voice.name, license: raw.voice.license, source: raw.voice.source ?? null } }
}

export function createNarrator({
  engine = null,
  createAudioElement = () => (typeof Audio === 'function' ? new Audio() : null),
  speech = typeof window !== 'undefined' ? window.speechSynthesis : null,
  Utterance = typeof window !== 'undefined' ? window.SpeechSynthesisUtterance : null,
  timers = defaultTimers,
  baseUrl = '/assets/narration/',
} = {}) {
  let manifest = { ok: false, lines: {}, voice: null }
  let token = 0
  let lines = []
  let index = -1
  let handlers = {}
  let status = 'idle'
  let source = 'none'
  let enabled = true
  let muted = false
  let volume = 0.45
  let audioEl = null
  let timer = null
  let running = false
  let blocked = false
  let attempt = 0
  const listeners = new Set()

  // Browsers (notably Chrome) load voices asynchronously: the first getVoices() may be empty.
  let voices = []
  const loadVoices = () => { try { const v = speech?.getVoices?.(); if (Array.isArray(v) && v.length) voices = v } catch { /* ignore */ } }
  const currentVoices = () => { loadVoices(); return voices }
  loadVoices()
  try { speech?.addEventListener?.('voiceschanged', loadVoices) } catch { /* ignore */ }

  const voiceLabel = () => (source === 'browser' ? pickVoice(voices)?.name ?? null : source === 'bundled' ? manifest.voice?.name ?? null : null)
  const emit = () => listeners.forEach((l) => l({ status, source, index, lineId: lines[index]?.id ?? null, voiceName: voiceLabel() }))
  const set = (s, src = source) => { status = s; source = src; emit() }
  const clearTimer = () => { if (timer !== null) { timers.clearTimeout(timer); timer = null } }

  // Stops the voice and pending timers. The background hold is kept (pause, script switch);
  // release() alone brings the background back.
  function silence() {
    clearTimer()
    if (speech) { try { speech.cancel() } catch { /* ignore */ } }
    if (audioEl) { try { audioEl.pause() } catch { /* ignore */ } }
  }

  const hold = () => engine?.holdForSpeech?.(true) ?? 0
  const release = () => { engine?.holdForSpeech?.(false) }

  function next(my) {
    if (my !== token) return
    clearTimer()
    timer = timers.setTimeout(() => { timer = null; if (my === token) speakLine(my, index + 1) }, TIMING.lineGapMs)
  }

  // The background returns only once the script has actually ended.
  function finish(my) {
    if (my !== token) return
    running = false
    release()
    set('idle')
    handlers.onEnd?.()
  }

  // Captions keep advancing on an estimated reading time when no voice plays;
  // with no voice, the (low) background is not held silent.
  function captionsOnly(my, line) {
    release()
    set(!enabled ? 'off' : muted ? 'muted' : blocked ? 'blocked' : 'captions', 'none')
    clearTimer()
    timer = timers.setTimeout(() => { timer = null; next(my) }, estimateMs(line.say || line.text))
  }

  function speakBrowser(my, line) {
    if (!speech || typeof Utterance !== 'function') return false
    const u = new Utterance(line.say || line.text)
    u.rate = VOICE.rate
    u.pitch = VOICE.pitch
    u.volume = Math.max(0, Math.min(1, volume * MIX.narration))
    const voice = pickVoice(currentVoices())
    // Always name a voice and language: an unset voice lets the OS default (possibly a regional accent) speak.
    if (voice) u.voice = voice
    u.lang = voice?.lang || 'en-US'
    const mine = ++attempt
    let settled = false
    const current = () => my === token && mine === attempt && !settled
    u.onend = () => { if (!current()) return; settled = true; next(my) }
    u.onerror = (e) => {
      if (!current()) return
      if (e?.error === 'interrupted' || e?.error === 'canceled') return // our own cancel(); the token already moved on
      settled = true
      if (e?.error === 'not-allowed') { blocked = true; captionsOnly(my, line); return }
      next(my)
    }
    set('speaking', 'browser')
    try { speech.speak(u) } catch { return false }
    return true
  }

  function speakBundled(my, line) {
    const file = manifest.ok ? manifest.lines[line.id] : null
    if (!file) return false
    if (!audioEl) audioEl = createAudioElement()
    if (!audioEl) return false
    engine?.connectMediaElement(audioEl)
    // A missing file can fire both the element's error event and a rejected play();
    // only the first failure of the current attempt falls back, so a line is never spoken twice.
    const mine = ++attempt
    let settled = false
    const current = () => my === token && mine === attempt && !settled
    const fail = (isBlocked) => {
      if (!current()) return
      settled = true
      if (isBlocked) { blocked = true; captionsOnly(my, line) } else if (!speakBrowser(my, line)) captionsOnly(my, line)
    }
    audioEl.onended = () => { if (!current()) return; settled = true; next(my) }
    audioEl.onerror = () => fail(false)
    audioEl.src = `${baseUrl}${file}`
    set('speaking', 'bundled')
    let p
    try { p = audioEl.play?.() } catch (err) { fail(err?.name === 'NotAllowedError'); return true }
    if (p && typeof p.catch === 'function') p.catch((err) => fail(err?.name === 'NotAllowedError'))
    return true
  }

  const canVoice = (line) => enabled && !muted && !blocked &&
    Boolean((manifest.ok && manifest.lines[line.id]) || (speech && typeof Utterance === 'function'))

  function speakLine(my, i) {
    if (my !== token) return
    if (i >= lines.length) { finish(my); return }
    index = i
    const line = lines[i]
    if (!canVoice(line)) { handlers.onLine?.(line, i); captionsOnly(my, line); return }
    // Fade the background to silence first; the line (and its caption) starts once it is silent.
    const wait = hold()
    if (wait > 0) {
      set('preparing', 'none')
      clearTimer()
      timer = timers.setTimeout(() => { timer = null; voiceLine(my, i) }, wait)
      return
    }
    voiceLine(my, i)
  }

  function voiceLine(my, i) {
    if (my !== token) return
    const line = lines[i]
    handlers.onLine?.(line, i)
    if (speakBundled(my, line)) return
    if (speakBrowser(my, line)) return
    captionsOnly(my, line)
  }

  return {
    get status() { return status },
    get source() { return source },
    /** A script is in progress (preparing, speaking, between lines, or captions-only). */
    get active() { return running },
    get voiceName() { return voiceLabel() },
    get index() { return index },
    get voice() { return manifest.voice },
    get bundledAvailable() { return manifest.ok && Object.keys(manifest.lines).length > 0 },
    get browserAvailable() { return Boolean(speech && typeof Utterance === 'function') },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    setManifest(raw) { manifest = parseNarrationManifest(raw) },

    /** Start a script; cancels whatever was playing (no overlap). */
    play(script, h = {}) {
      token += 1
      silence()
      lines = Array.isArray(script) ? script.filter((l) => l && typeof l.text === 'string' && l.text.trim()) : []
      handlers = h
      index = -1
      running = lines.length > 0
      if (!running) { release(); set('idle', 'none'); h.onEnd?.(); return token }
      speakLine(token, 0)
      return token
    },

    /** Replay the current script from the first line. */
    replay() { if (lines.length) this.play(lines, handlers) },

    /** Pause: stops the voice; resume restarts the current line. */
    pause() {
      if (!running || status === 'paused') return
      token += 1
      silence()
      set('paused')
    },

    resume() {
      if (status !== 'paused') return
      token += 1
      speakLine(token, Math.max(index, 0))
    },

    /** After a blocked attempt, try the voice again on the current line (call from a user gesture). */
    retry() {
      // Only a blocked voice is retried: a click anywhere on the page (the page retries
      // audio on the next interaction) must never restart a line that is playing.
      const wasBlocked = blocked || status === 'blocked'
      blocked = false
      if (!running || !wasBlocked) return
      token += 1
      silence()
      speakLine(token, Math.max(index, 0))
    },

    stop() { token += 1; running = false; silence(); release(); lines = []; index = -1; set('idle', 'none') },

    setEnabled(on) {
      if (Boolean(on) === enabled) return
      enabled = Boolean(on)
      if (!running) { set(enabled ? 'idle' : 'off', 'none'); return }
      token += 1
      silence()
      speakLine(token, Math.max(index, 0))
    },
    setMuted(m) {
      const was = muted
      muted = Boolean(m)
      // Bundled audio follows the master mute; the browser voice must be stopped explicitly.
      if (running && was !== muted && (source === 'browser' || source === 'none' || status === 'muted')) {
        token += 1
        silence()
        speakLine(token, Math.max(index, 0))
      }
    },
    setVolume(v) { volume = Math.max(0, Math.min(1, Number(v) || 0)) },
    dispose() {
      this.stop()
      listeners.clear()
      audioEl = null
      try { speech?.removeEventListener?.('voiceschanged', loadVoices) } catch { /* ignore */ }
    },
  }
}
