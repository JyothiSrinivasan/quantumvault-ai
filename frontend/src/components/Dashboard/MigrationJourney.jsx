/**
 * Interactive migration journey (Step 32).
 *
 * Each stage has a conceptual description. If this browser tab holds a
 * workflow session, the recorded state of that session is shown beside
 * it; otherwise every stage is labelled conceptual. Keyboard: arrow keys,
 * Home and End move between stages (roving tabindex).
 */

import React, { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { JOURNEY, SECTION, STAGE_META, journeyView, resourceError, sectionState } from './dashboardModel.js'
import { StateBlock, Tone } from './DashUi.jsx'
import { useReveal } from './useReveal.js'
import ArtImage from './ArtImage.jsx'

export default function MigrationJourney({ sessionId, resources: r, manifest }) {
  const [ref, cls] = useReveal()
  const [selected, setSelected] = useState(0)
  const buttons = useRef([])

  const hasSession = Boolean(sessionId)
  const state = hasSession ? sectionState([r.session, r.sessionEvents], { parsed: { ok: true } }) : SECTION.VALID
  const view = useMemo(() => journeyView(
    hasSession && r.session?.status === 'ok' ? r.session.data : null,
    hasSession && r.sessionEvents?.status === 'ok' ? r.sessionEvents.data?.events : [],
  ), [hasSession, r.session, r.sessionEvents])

  const move = (i) => {
    const next = (i + JOURNEY.length) % JOURNEY.length
    setSelected(next)
    buttons.current[next]?.focus()
  }
  const onKey = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); move(selected + 1) }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); move(selected - 1) }
    else if (e.key === 'Home') { e.preventDefault(); move(0) }
    else if (e.key === 'End') { e.preventDefault(); move(JOURNEY.length - 1) }
  }

  const stage = view.stages[selected]
  const meta = STAGE_META[stage.state] || STAGE_META.concept

  return (
    <section ref={ref} className={`qvd-section qvd-cinematic ${cls}`} aria-labelledby="qvd-journey-title">
      <div className="qvd-section-backdrop" aria-hidden="true">
        <ArtImage manifest={manifest} id="section-journey" sizes="100vw" className="qvd-art-fill"
          fallback={<div className="qvd-atmo qvd-atmo-journey" />} />
      </div>
      <div className="qvd-section-head">
        <p className="qvd-eyebrow">Migration journey</p>
        <h2 id="qvd-journey-title" className="qvd-h2">From classical to hybrid, one verified step at a time</h2>
      </div>

      <p className="qvd-note">
        {view.mode === 'NONE' && !hasSession && 'No workflow session is open in this browser tab, so every stage is shown conceptually.'}
        {view.mode === 'NONE' && hasSession && state !== SECTION.LOADING && 'The workflow session held in this tab could not be loaded, so every stage is shown conceptually.'}
        {view.mode === 'UNKNOWN_PHASE' && `The session reports an unrecognised phase (${view.phase ?? 'none'}); stages are shown conceptually.`}
        {view.sessionId && view.mode !== 'UNKNOWN_PHASE' && (
          <>Recorded state of session <span className="qvd-mono">{view.sessionId}</span>.</>
        )}
      </p>

      {hasSession && state !== SECTION.VALID && (
        <StateBlock state={state} compact
          errors={[resourceError(r.session, 'GET /workflow/sessions/{id}'), resourceError(r.sessionEvents, 'GET /audit/sessions/{id}')]} />
      )}

      <ol className="qvd-journey" role="tablist" aria-label="Migration stages" onKeyDown={onKey}>
        {view.stages.map((s, i) => (
          <li key={s.id} role="presentation" className={`qvd-stage is-${s.state}`}>
            <button
              ref={(el) => { buttons.current[i] = el }}
              type="button"
              role="tab"
              id={`qvd-stage-${s.id}`}
              aria-selected={i === selected}
              aria-controls="qvd-stage-panel"
              tabIndex={i === selected ? 0 : -1}
              onClick={() => setSelected(i)}
              className="qvd-stage-btn"
            >
              <span className="qvd-stage-index" aria-hidden="true">{i + 1}</span>
              <span className="qvd-stage-label">{s.label}</span>
              <span className="qvd-stage-state">{(STAGE_META[s.state] || STAGE_META.concept).label}</span>
            </button>
          </li>
        ))}
      </ol>

      <div id="qvd-stage-panel" role="tabpanel" aria-labelledby={`qvd-stage-${stage.id}`} className="qvd-stage-panel">
        <div>
          <p className="qvd-panel-kicker">What happens · conceptual</p>
          <p>{stage.concept}</p>
        </div>
        <div>
          <p className="qvd-panel-kicker">Recorded for this session</p>
          {view.sessionId && view.mode !== 'UNKNOWN_PHASE'
            ? (
              <>
                <Tone tone={meta.tone}>{meta.label}</Tone>
                {stage.detail && <p className="qvd-stage-detail">{stage.detail}</p>}
              </>
            )
            : <p className="qvd-muted">Nothing recorded: no session.</p>}
        </div>
      </div>

      <Link to="/migration" className="qvd-inline-link">Open the Migration Workflow</Link>
    </section>
  )
}
