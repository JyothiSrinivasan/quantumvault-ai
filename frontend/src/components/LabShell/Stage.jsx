/**
 * QuantumVault AI — laboratory visualization stage (Step 32B).
 *
 * Wraps a laboratory's interactive centrepiece:
 *   - a visible label of what it shows (STAGE_KINDS: real experiment,
 *     recorded playback, conceptual illustration, hypothetical simulation);
 *   - optional fullscreen. The same DOM element is promoted with the
 *     Fullscreen API, so nothing remounts and experiment / playback state is
 *     kept. Where the API is unavailable, an in-page expanded overlay is used.
 *     Exit: the button, Esc, or the browser's own control;
 *   - `active` for children (render prop): false offscreen or in a hidden
 *     tab, so animations and playback clocks can pause.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Maximize2, Minimize2 } from 'lucide-react'

import { useInView, usePageHidden } from '../Dashboard/useReveal.js'
import { STAGE_KINDS, autoPause } from './labTheme.js'

const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null

export default function Stage({ title, kind = 'CONCEPTUAL', kindLabel = null, note, fullscreen = false, actions = null, children, className = '', onModeChange }) {
  const box = useRef(null)
  const inView = useInView(box, '0px')
  const hidden = usePageHidden()
  const [mode, setMode] = useState('inline') // inline | native | overlay
  // kindLabel: an explicit content label (e.g. the fictional narrative), shown instead of the kind's default.
  const meta = kindLabel ? { label: kindLabel, tone: 'magenta' } : STAGE_KINDS[kind] || STAGE_KINDS.CONCEPTUAL
  useEffect(() => { onModeChange?.(mode) }, [mode]) // eslint-disable-line react-hooks/exhaustive-deps
  const expanded = mode !== 'inline'
  const active = (inView || expanded) && !hidden

  useEffect(() => {
    const onChange = () => { if (!fsElement() && mode === 'native') setMode('inline') }
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('webkitfullscreenchange', onChange)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('webkitfullscreenchange', onChange)
    }
  }, [mode])

  useEffect(() => {
    if (mode !== 'overlay') return undefined
    const onKey = (e) => { if (e.key === 'Escape') setMode('inline') }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mode])

  const toggle = useCallback(async () => {
    const el = box.current
    if (!el) return
    if (mode === 'native') { await (document.exitFullscreen || document.webkitExitFullscreen)?.call(document); return }
    if (mode === 'overlay') { setMode('inline'); return }
    const request = el.requestFullscreen || el.webkitRequestFullscreen
    if (request) {
      try { await request.call(el); setMode('native'); return } catch { /* fall back to the overlay */ }
    }
    setMode('overlay')
  }, [mode])

  return (
    <section ref={box} className={`qvx-stage ${expanded ? 'is-expanded' : ''} ${mode === 'overlay' ? 'is-overlay' : ''} ${className}`}
      aria-label={title} data-stage-kind={kind}>
      <header className="qvx-stage-head">
        <h2 className="qvx-stage-title">{title}</h2>
        <span className={`qvx-kind qvx-kind-${meta.tone}`}>{meta.label}</span>
        <span className="qvx-stage-actions">
          {actions}
          {fullscreen && (
            <button type="button" className="qvx-icon-btn" onClick={toggle} aria-pressed={expanded}
              aria-label={expanded ? 'Exit fullscreen (Esc)' : 'Open fullscreen'}>
              {expanded ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
              <span>{expanded ? 'Exit fullscreen' : 'Fullscreen'}</span>
            </button>
          )}
        </span>
      </header>
      <div className="qvx-stage-body">
        {typeof children === 'function' ? children({ active, expanded }) : children}
      </div>
      {note && <p className="qvx-stage-note">{note}</p>}
    </section>
  )
}

/** Pause playback while the stage is offscreen / hidden; resume if it was playing. */
export function useAutoPause(active, state, actions) {
  const byVisibility = useRef(false)
  useEffect(() => {
    const d = autoPause({ active, playing: state.playing && !state.finished, pausedByVisibility: byVisibility.current })
    byVisibility.current = d.pausedByVisibility
    if (d.action === 'pause') actions.pause()
    if (d.action === 'play') actions.play()
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps
}
