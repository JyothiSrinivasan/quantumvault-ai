/**
 * QuantumVault AI — Benchmarks performance measurement arena (Step 32B Group C).
 *
 * Four measurement lanes (AES-256-GCM, X25519, ML-KEM-768, hybrid). Each
 * lane draws its recorded statistics on one shared linear scale: the
 * min–max range bar, the median and mean marks and the p95 tick. A slow
 * pulse runs along every measured lane; its period encodes the recorded mean
 * on a relative scale (slower lane, slower pulse). This is recorded playback
 * of backend results, not live iteration telemetry.
 */

import React from 'react'

import { usePlayback } from '../NetworkVisualizer/usePlayback.js'
import { StepControls } from '../SecurityLab/ui.jsx'
import { usePrefersReducedMotion } from '../SecurityLab/hooks.js'
import { useAutoPause } from '../LabShell/Stage.jsx'
import StatusBadge from '../LabShell/StatusBadge.jsx'
import { STAT_KEYS, laneFraction, pulsePeriod } from './benchModel.js'

const X0 = 230
const X1 = 740
const LANE_H = 64
const TOP = 46
const fmt = (v) => (v === null || v === undefined ? 'Not measured' : `${v.toFixed(4)} ms`)

function Lane({ lane, i, scaleMax, lanes, revealed, current }) {
  const y = TOP + i * LANE_H
  const s = lane.stats
  const at = (v) => X0 + laneFraction(v, scaleMax) * (X1 - X0)
  const period = lane.state === 'measured' ? pulsePeriod(s.mean_ms, lanes) : null
  const color = lane.state === 'failed' ? '#EF4444' : lane.hue
  return (
    <g opacity={revealed ? 1 : 0.4}>
      <rect x="16" y={y - 22} width="732" height="48" rx="12" fill={current ? 'rgba(59,130,246,0.08)' : 'rgba(9,13,27,0.55)'}
        stroke={current ? '#3B82F6' : '#1d2742'} />
      <text x="30" y={y - 2} fontSize="12.5" fontWeight="700" fill="#e6ebf5">{lane.name}</text>
      <text x="30" y={y + 14} fontSize="10" fill="#8e9ab4">{lane.kind}</text>
      <line x1={X0} y1={y} x2={X1} y2={y} stroke="#24304f" strokeWidth="6" strokeLinecap="round" />
      {revealed && lane.state === 'measured' && (
        <g>
          {s.min_ms !== null && s.max_ms !== null && (
            <line x1={at(s.min_ms)} y1={y} x2={Math.max(at(s.max_ms), at(s.min_ms) + 2)} y2={y} stroke={color} strokeOpacity="0.45" strokeWidth="6" strokeLinecap="round" />
          )}
          {s.median_ms !== null && <rect x={at(s.median_ms) - 1.5} y={y - 10} width="3" height="20" fill="#e6ebf5" />}
          {s.mean_ms !== null && <circle cx={at(s.mean_ms)} cy={y} r="6" fill={color} stroke="#0b1020" strokeWidth="2" />}
          {s.p95_ms !== null && <path d={`M${at(s.p95_ms)} ${y - 13} l4 -6 h-8 z`} fill="#fbbf24" />}
          {period && (
            <g style={{ '--qvbx-len': `${X1 - X0}px`, animationDuration: `${period.toFixed(2)}s` }} className="qvbx-pulse">
              <circle cx={X0} cy={y} r="3.2" fill="#fff" opacity="0.85" />
            </g>
          )}
        </g>
      )}
      {revealed && lane.state === 'failed' && (
        <text x={X0 + 8} y={y + 4} fontSize="11" fontWeight="700" fill="#fca5a5">
          {lane.verifiedIterations}/{lane.iterations} iterations verified · not compared
        </text>
      )}
      {revealed && lane.state === 'incomplete' && <text x={X0 + 8} y={y + 4} fontSize="11" fill="#fcd34d">Statistics missing or inconsistent · not displayed</text>}
      {lane.state === 'not_run' && <text x={X0 + 8} y={y + 4} fontSize="11" fill="#8e9ab4">Not run in this view</text>}
    </g>
  )
}

export default function MeasurementArena({ view, timeline, active, running }) {
  const reducedMotion = usePrefersReducedMotion()
  const { state, actions } = usePlayback(timeline, { reducedMotion })
  useAutoPause(active, state, actions)
  const idx = Math.min(state.stageIndex, Math.max(0, timeline.length - 1))
  const revealedIds = new Set(timeline.slice(0, state.finished ? timeline.length : idx + 1).map((t) => t.id))
  const currentId = state.finished ? null : timeline[idx]?.id

  return (
    <>
      <svg viewBox="0 0 760 330" className={`qvx-svg qvbx-arena ${active ? '' : 'is-paused'} ${running ? 'is-running' : ''}`} role="img"
        aria-label={running ? 'Benchmark running in the backend; no live progress is available.' : 'Recorded benchmark statistics on four measurement lanes.'}>
        <text x="16" y="22" fontSize="11" fill="#8e9ab4">
          {view.hasEvidence ? `Shared linear scale · 0 – ${view.scaleMax.toFixed(4)} ms (total experiment per iteration)` : 'No benchmark evidence yet'}
        </text>
        {view.lanes.map((lane, i) => (
          <Lane key={lane.id} lane={lane} i={i} scaleMax={view.scaleMax} lanes={view.lanes}
            revealed={revealedIds.has(lane.id)} current={currentId === lane.id} />
        ))}
        {running && (
          <g>
            <rect x="16" y="300" width="732" height="22" rx="8" fill="rgba(59,130,246,0.08)" stroke="#3B82F6" strokeDasharray="4 6" className="qvbx-indeterminate" />
            <text x="382" y="315" textAnchor="middle" fontSize="11" fill="#93c5fd">Measuring in the backend · indeterminate · no live iteration progress</text>
          </g>
        )}
        {!running && (
          <text x="382" y="316" textAnchor="middle" fontSize="10.5" fill="#8e9ab4">
            ● mean ▮ median ▾ p95 ─ min–max · primitive benchmarks, not TLS handshake latency
          </text>
        )}
      </svg>

      {timeline.length > 0 && (
        <>
          <div className="qvx-caption" aria-live="polite">
            <h3>{state.finished ? 'All recorded lanes' : `Lane ${idx + 1} / ${timeline.length} · ${timeline[idx]?.title}`}</h3>
            <p>{state.finished ? 'Recorded playback complete. Pulse period encodes the recorded mean on a relative scale.' : timeline[idx]?.text}</p>
          </div>
          <div className="mt-3">
            <StepControls count={timeline.length} state={state} actions={actions} reducedMotion={reducedMotion} titles={timeline.map((t) => t.title)} />
          </div>
        </>
      )}

      <div className="qvbx-lane-table">
        {view.lanes.filter((l) => l.state !== 'not_run').map((l) => (
          <div key={l.id} className="qvbx-lane-card">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <strong style={{ color: l.hue }}>{l.name}</strong>
              <StatusBadge kind={l.state === 'measured' ? 'verified' : l.state === 'failed' ? 'failed' : 'warning'}>
                {l.state === 'measured' ? `${l.verifiedIterations}/${l.iterations} verified` : l.state === 'failed' ? 'Verification failed' : 'Incomplete'}
              </StatusBadge>
            </div>
            <dl>
              {STAT_KEYS.map(([k, label]) => (
                <div key={k}><dt>{label}</dt><dd>{l.stats ? fmt(l.stats[k]) : 'Not measured'}</dd></div>
              ))}
              <div><dt>Payload · iterations</dt><dd>{l.payloadBytes} B · {l.iterations}</dd></div>
            </dl>
          </div>
        ))}
      </div>

      {view.hasEvidence && (
        <div className="qvx-checks">
          {view.overheads.map((o) => (
            <StatusBadge key={o.id} kind={o.valid ? 'pending' : 'warning'}>
              {o.id === 'mlkem' ? 'ML-KEM-768' : 'Hybrid'} vs X25519:{' '}
              {o.valid ? `${o.absMs >= 0 ? '+' : ''}${o.absMs.toFixed(4)} ms (${o.pct >= 0 ? '+' : ''}${o.pct.toFixed(1)} %) mean` : o.reason}
            </StatusBadge>
          ))}
          {view.mixedConfigurations && <StatusBadge kind="warning">Lanes use different payloads or iteration counts</StatusBadge>}
          {view.rejected.length > 0 && <StatusBadge kind="failed">{view.rejected.length} result(s) failed validation and are not shown</StatusBadge>}
        </div>
      )}
    </>
  )
}
