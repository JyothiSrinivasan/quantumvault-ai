/**
 * QuantumVault AI — Digital forensic archive (Step 32B Group C).
 *
 * Eight evidence cabinets, filled with the selected report's recorded
 * dossiers (each coloured by its provenance class), then the report
 * assembly: filed dossiers travel slowly to the binder, and the integrity
 * seal reflects only the backend verification result. Recorded playback of
 * an existing report; nothing is generated or re-verified by the animation.
 */

import React from 'react'

import { usePlayback } from '../NetworkVisualizer/usePlayback.js'
import { StepControls } from '../SecurityLab/ui.jsx'
import { useFrameProgress, usePrefersReducedMotion } from '../SecurityLab/hooks.js'
import { useAutoPause } from '../LabShell/Stage.jsx'
import StatusBadge from '../LabShell/StatusBadge.jsx'
import { CLASSES } from './archiveModel.js'

const GOLD = '#EAB308'
const BINDER = { x: 450, y: 318 }
const cab = (i) => ({ x: 30 + (i % 4) * 215, y: 24 + Math.floor(i / 4) * 128 })
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t)
const ease = (t) => { const x = clamp01(t); return x * x * (3 - 2 * x) }

function Cabinet({ shelf, i, revealed, current, outcome }) {
  const { x, y } = cab(i)
  const shown = shelf.dossiers.slice(0, 9)
  return (
    <g opacity={revealed ? 1 : 0.45}>
      <rect x={x} y={y} width="196" height="108" rx="12" fill="#0f0d06" stroke={current ? GOLD : '#3a3216'} strokeWidth={current ? 2 : 1.2} />
      <text x={x + 12} y={y + 20} fontSize="11" fontWeight="700" fill="#fde68a">{shelf.title}</text>
      {shelf.state === 'missing' ? (
        <text x={x + 12} y={y + 62} fontSize="10.5" fill="#8e9ab4">Not included in this report</text>
      ) : (
        <g>
          {shown.map((d, k) => (
            <g key={d.id} transform={`translate(${x + 14 + (k % 5) * 36} ${y + 34 + Math.floor(k / 5) * 32})`}>
              <path d="M0 4 h10 l3 -4 h15 v24 h-28 z" fill={CLASSES[d.cls].hue} fillOpacity={revealed ? 0.85 : 0.3} />
            </g>
          ))}
          {shelf.dossiers.length > shown.length && <text x={x + 184} y={y + 98} textAnchor="end" fontSize="10" fill="#fde68a">+{shelf.dossiers.length - shown.length}</text>}
        </g>
      )}
      {shelf.id === 'migration' && revealed && outcome && (
        <text x={x + 12} y={y + 100} fontSize="9.5" fontWeight="700"
          fill={outcome.kind === 'verified' ? '#86efac' : outcome.kind === 'failed' || outcome.kind === 'rejected' ? '#fca5a5' : '#fcd34d'}>
          {outcome.label}
        </text>
      )}
    </g>
  )
}

function Seal({ seal, shown }) {
  const c = !shown ? '#475569' : seal.kind === 'verified' ? GOLD : seal.kind === 'failed' ? '#EF4444' : '#64748b'
  return (
    <g transform={`translate(${BINDER.x + 120} ${BINDER.y})`}>
      <circle r="24" fill="#0f0d06" stroke={c} strokeWidth="2" strokeDasharray={shown && seal.kind === 'verified' ? '0' : '4 5'} />
      <text y="4" textAnchor="middle" fontSize="11" fontWeight="800" fill={c}>
        {!shown ? '·' : seal.kind === 'verified' ? 'SHA-256' : seal.kind === 'failed' ? '✕' : '?'}
      </text>
    </g>
  )
}

function ArchiveSvg({ view, seal, idx, finished, progress, paused }) {
  const t = view.timeline
  const cur = finished ? null : t[idx]
  const reachedIdx = finished ? t.length - 1 : idx
  const assembling = cur?.id === 'assemble'
  const assembled = reachedIdx >= t.findIndex((s) => s.id === 'assemble')
  const sealShown = reachedIdx >= t.findIndex((s) => s.id === 'seal')
  const p = ease(progress)
  return (
    <svg viewBox="0 0 900 380" className={`qvx-svg qvr2-archive ${paused ? 'is-paused' : ''}`} role="img"
      aria-label={`Evidence archive for the selected report. Migration outcome: ${view.outcome.label}. Integrity: ${seal.label}.`}>
      {view.shelves.map((s, i) => (
        <Cabinet key={s.id} shelf={s} i={i} revealed={i <= reachedIdx} current={cur?.id === s.id} outcome={view.outcome} />
      ))}
      {/* Assembly table */}
      <rect x={BINDER.x - 170} y={BINDER.y - 34} width="340" height="68" rx="14" fill="#100e05" stroke="#3a3216" />
      <rect x={BINDER.x - 44} y={BINDER.y - 26} width="88" height="52" rx="6" fill="#16130a" stroke={assembled ? GOLD : '#3a3216'} strokeWidth="1.6" />
      <text x={BINDER.x} y={BINDER.y + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill={assembled ? '#fde68a' : '#8e9ab4'}>REPORT</text>
      <text x={BINDER.x - 160} y={BINDER.y + 4} fontSize="10" fill="#c9b778">Report assembly</text>
      <text x={BINDER.x} y={BINDER.y + 52} textAnchor="middle" fontSize="10" fill="#8e9ab4">{assembled ? `Recorded outcome · ${view.outcome.label}` : 'Awaiting filed records'}</text>
      <Seal seal={seal} shown={sealShown} />
      {/* Filed records travel to the binder during assembly */}
      {assembling && view.shelves.filter((s) => s.state === 'present').map((s) => {
        const i = view.shelves.indexOf(s)
        const from = cab(i)
        const x = from.x + 98 + (BINDER.x - from.x - 98) * p
        const y = from.y + 108 + (BINDER.y - 26 - from.y - 108) * p
        return <rect key={s.id} x={x - 6} y={y - 8} width="12" height="16" rx="2" fill={GOLD} opacity="0.85" />
      })}
    </svg>
  )
}

export default function EvidenceArchive({ view, seal, active }) {
  const reducedMotion = usePrefersReducedMotion()
  const { state, progressRef, actions } = usePlayback(view.timeline, { reducedMotion })
  const progress = useFrameProgress(progressRef, state.playing && active, reducedMotion)
  useAutoPause(active, state, actions)
  if (!view.ready) return <div className="qvx-caption"><p>Select or generate a report to open its evidence archive.</p></div>
  const idx = Math.min(state.stageIndex, Math.max(0, view.timeline.length - 1))
  const cur = view.timeline[idx]
  const used = [...new Set(view.shelves.flatMap((s) => s.dossiers.map((d) => d.cls)))]

  return (
    <>
      <ArchiveSvg view={view} seal={seal} idx={idx} finished={state.finished} progress={state.finished ? 1 : progress} paused={!active} />
      <div className="qvx-caption" aria-live="polite">
        <h3>{state.finished ? 'Archive assembled' : `Step ${idx + 1} / ${view.timeline.length} · ${cur?.title}`}</h3>
        <p>{state.finished ? `${view.outcome.label}. ${seal.label}.` : cur?.text}</p>
      </div>
      <div className="mt-3">
        <StepControls count={view.timeline.length} state={state} actions={actions} reducedMotion={reducedMotion} titles={view.timeline.map((s) => s.title)} />
      </div>
      <div className="qvx-checks">
        <StatusBadge kind={view.outcome.kind}>Migration: {view.outcome.label}</StatusBadge>
        <StatusBadge kind={seal.kind}>Integrity: {seal.label}</StatusBadge>
        {used.map((c) => (
          <span key={c} className="qvr2-legend"><span style={{ background: CLASSES[c].hue }} aria-hidden="true" />{CLASSES[c].label}</span>
        ))}
      </div>
      <p className="qvx-stage-note">
        Integrity is a SHA-256 content-hash and audit-reference check by the backend. It is not a digital signature and does not make storage tamper-proof.
      </p>
    </>
  )
}
