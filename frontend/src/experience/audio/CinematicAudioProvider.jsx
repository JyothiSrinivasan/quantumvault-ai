/**
 * QuantumVault AI — shared cinematic audio provider (Step 33A).
 *
 * Mounted once in main.jsx above the routes, so the single audio engine and
 * its AudioContext survive the homepage → /experience transition (the
 * experience page is lazy-loaded; audio must not wait for it).
 *
 *   begin(profile)    call synchronously in the "Begin the experience"
 *                     click: unlocks / resumes the context inside the
 *                     trusted gesture and starts the opening soundscape
 *                     with a short fade-in. Audio is on by default; an
 *                     explicit, remembered mute is respected.
 *   enter / leave     the experience page tells the provider when it is
 *                     shown; leaving fades out and suspends the context.
 *   retry()           "Resume cinematic audio" (blocked playback).
 * Hidden tab: the soundscape is suspended and resumed on return.
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'

import { createAudioEngine } from './audioEngine.js'
import { createNarrator } from '../narration/narrator.js'
import { browserStorage, loadPrefs, savePrefs } from '../progressStore.js'

const AudioContextReact = createContext(null)
const NARRATION_BASE = `${import.meta.env?.BASE_URL || '/'}assets/narration/`

export function CinematicAudioProvider({ children, engineFactory = createAudioEngine }) {
  const engineRef = useRef(null)
  if (engineRef.current === null) engineRef.current = engineFactory()
  const engine = engineRef.current
  const narratorRef = useRef(null)
  if (narratorRef.current === null) narratorRef.current = createNarrator({ engine, baseUrl: NARRATION_BASE })
  const narrator = narratorRef.current
  const [narration, setNarration] = useState({ status: narrator.status, source: narrator.source, index: -1, lineId: null })
  useEffect(() => narrator.subscribe(setNarration), [narrator])

  // Bundled narration manifest (optional). Missing or unlicensed → browser voice fallback.
  useEffect(() => {
    let live = true
    fetch(`${NARRATION_BASE}manifest.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => { if (live) narrator.setManifest(raw) })
      .catch(() => { if (live) narrator.setManifest(null) })
    return () => { live = false }
  }, [narrator])
  const storage = useMemo(() => (typeof window !== 'undefined' ? browserStorage() : null), [])
  const [prefs, setPrefs] = useState(() => loadPrefs(storage))
  const [status, setStatus] = useState(engine.status)
  const active = useRef(false)
  const userPaused = useRef(false)

  useEffect(() => engine.subscribe(setStatus), [engine])
  useEffect(() => {
    engine.setVolume(prefs.volume)
    engine.setMuted(prefs.muted || !prefs.audioEnabled)
    narrator.setVolume(prefs.volume)
    narrator.setMuted(prefs.muted || !prefs.audioEnabled)
    narrator.setEnabled(prefs.narration)
  }, [engine, narrator, prefs])

  const updatePrefs = useCallback((patch) => {
    setPrefs((p) => { const next = { ...p, ...patch }; savePrefs(storage, next); return next })
  }, [storage])

  const begin = useCallback((profile = 'vault') => {
    // Synchronous: this runs inside the user's click.
    active.current = true
    userPaused.current = false
    engine.setVolume(prefs.volume)
    engine.setMuted(prefs.muted || !prefs.audioEnabled)
    engine.unlock()
    engine.startProfile(profile, { fade: 2.5 })
  }, [engine, prefs])

  const enter = useCallback((profile) => {
    active.current = true
    if (engine.status === 'idle' || engine.status === 'unavailable') engine.unlock() // direct URL: may be blocked until a gesture
    else if (!userPaused.current) engine.resume()
    engine.startProfile(profile)
  }, [engine])

  const leave = useCallback(() => {
    active.current = false
    narrator.stop()
    engine.leave(1.2)
  }, [engine, narrator])

  const retry = useCallback(() => {
    // Called from a user gesture: retry the context and, if blocked, the voice.
    narrator.retry()
    engine.unlock().then(() => { if (!userPaused.current) engine.resume() })
  }, [engine, narrator])
  const pause = useCallback(() => { userPaused.current = true; narrator.pause(); engine.pause() }, [engine, narrator])
  const resume = useCallback(() => { userPaused.current = false; narrator.resume(); return engine.resume() }, [engine, narrator])

  // Never keep playing in a hidden tab (background and narration).
  useEffect(() => {
    const onVisibility = () => {
      if (!active.current) return
      if (document.hidden) engine.pause()
      else if (!userPaused.current) engine.resume()
      // Narration follows the same rule.
      if (document.hidden) narrator.pause()
      else if (!userPaused.current) narrator.resume()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [engine, narrator])

  useEffect(() => () => { narrator.stop(); engine.dispose() }, [engine, narrator])

  const value = useMemo(() => ({
    status, prefs, engine, narrator, narration,
    begin, enter, leave, retry, pause, resume,
    setNarration: (on) => updatePrefs({ narration: Boolean(on) }),
    startProfile: (id) => engine.startProfile(id),
    playCue: (id, facts) => engine.playCue(id, facts),
    setVolume: (v) => updatePrefs({ volume: Math.min(Math.max(Number(v) || 0, 0), 1) }),
    setMuted: (m) => updatePrefs({ muted: Boolean(m) }), // explicit choice, remembered
    setCaptions: (c) => updatePrefs({ captions: Boolean(c) }),
  }), [status, prefs, engine, narrator, narration, begin, enter, leave, retry, pause, resume, updatePrefs])

  return <AudioContextReact.Provider value={value}>{children}</AudioContextReact.Provider>
}

export const useCinematicAudio = () => useContext(AudioContextReact)
