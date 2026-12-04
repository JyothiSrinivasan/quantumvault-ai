/**
 * QuantumVault AI — AI Investigation multi-agent command centre (Step 32B).
 *
 * A recorded-evidence playback of one completed (or failed) investigation:
 * the orchestrator core in the centre, four analysts with their own motifs
 * (cryptography lattice, threat radar, performance pulses, migration
 * pathways with the human-approval checkpoint), guardrail rings, and slow
 * holographic evidence transfers along the recorded step log.
 *
 * Nothing moves while the request is running: the backend streams no
 * telemetry, so no progress is invented. Findings return to the core only
 * for an agent whose recorded result was validated (live LLM or
 * deterministic fallback); a blocked agent stops at its guardrail ring.
 */

import React from 'react'

import { usePlayback } from '../NetworkVisualizer/usePlayback.js'
import { StepControls } from '../SecurityLab/ui.jsx'
import { useFrameProgress, usePrefersReducedMotion } from '../SecurityLab/hooks.js'
import { useAutoPause } from '../LabShell/Stage.jsx'
import StatusBadge from '../LabShell/StatusBadge.jsx'
import { ANALYSTS, commandView, transferFor } from './agentModel.js'

const VIOLET = '#A855F7'
const CORE = { x: 400, y: 220 }
const NODE_R = 46
const GUARD_R = 60
const POS = {
  crypto_analyst: { x: 140, y: 104, cx: 250, cy: 120 },
  threat_analyst: { x: 660, y: 104, cx: 550, cy: 120 },
  performance_analyst: { x: 140, y: 336, cx: 250, cy: 320 },
  migration_advisor: { x: 660, y: 336, cx: 550, cy: 320 },
}
const TONE = { verified: '#22C55E', defended: '#22C55E', warning: '#F59E0B', rejected: '#EF4444', failed: '#EF4444', pending: '#64748b' }

const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t)
const ease = (t) => { const x = clamp01(t); return x * x * (3 - 2 * x) }
function bez(p, t) {
  const u = 1 - t
  return { x: u * u * CORE.x + 2 * u * t * p.cx + t * t * p.x, y: u * u * CORE.y + 2 * u * t * p.cy + t * t * p.y }
}
// Parameter along the path where it meets the guardrail ring (approximate).
const GUARD_T = 0.8

function Motif({ id, x, y, color, on }) {
  const o = on ? 0.95 : 0.45
  if (id === 'lattice') {
    const pts = []
    for (let i = 0; i < 4; i += 1) for (let j = 0; j < 4; j += 1) pts.push([x - 21 + i * 14, y - 21 + j * 14])
    return (
      <g opacity={o} className="qva-breathe">
        {pts.map(([px, py], k) => (
          <g key={k}>
            {k % 4 !== 3 && <line x1={px} y1={py} x2={px} y2={py + 14} stroke={color} strokeWidth="0.8" opacity="0.5" />}
            {k < 12 && <line x1={px} y1={py} x2={px + 14} y2={py} stroke={color} strokeWidth="0.8" opacity="0.5" />}
            <circle cx={px} cy={py} r="2.1" fill={color} />
          </g>
        ))}
      </g>
    )
  }
  if (id === 'radar') {
    return (
      <g opacity={o}>
        {[12, 22, 32].map((r) => <circle key={r} cx={x} cy={y} r={r} fill="none" stroke={color} strokeWidth="0.8" opacity="0.55" />)}
        <g transform={`translate(${x} ${y})`}>
          <g className="qva-sweep">
            <path d="M0 0 L0 -32 A32 32 0 0 1 22 -23 Z" fill={color} opacity="0.22" />
            <line x1="0" y1="0" x2="0" y2="-32" stroke={color} strokeWidth="1.4" />
          </g>
        </g>
        <circle cx={x + 12} cy={y - 14} r="2.4" fill="#fca5a5" opacity="0.8" />
        <circle cx={x - 18} cy={y + 9} r="2" fill="#fcd34d" opacity="0.7" />
      </g>
    )
  }
  if (id === 'pulse') {
    return (
      <g opacity={o}>
        {[0, 1, 2, 3].map((i) => (
          <rect key={i} x={x - 24 + i * 13} y={y + 4 - [10, 18, 13, 22][i]} width="8" height={[10, 18, 13, 22][i]} rx="1.5" fill={color} opacity="0.35" />
        ))}
        <polyline points={`${x - 30},${y + 14} ${x - 14},${y + 14} ${x - 8},${y - 8} ${x - 2},${y + 22} ${x + 5},${y + 4} ${x + 30},${y + 4}`}
          fill="none" stroke={color} strokeWidth="1.6" className="qva-trace" />
      </g>
    )
  }
  // pathways: decision branches converging on the human-approval checkpoint
  return (
    <g opacity={o} fill="none" stroke={color} strokeWidth="1.3">
      <path d={`M${x - 30} ${y} C ${x - 14} ${y}, ${x - 12} ${y - 20}, ${x + 4} ${y - 20}`} opacity="0.55" />
      <path d={`M${x - 30} ${y} L ${x + 2} ${y}`} />
      <path d={`M${x - 30} ${y} C ${x - 14} ${y}, ${x - 12} ${y + 20}, ${x + 4} ${y + 20}`} opacity="0.55" />
      <circle cx={x - 30} cy={y} r="2.6" fill={color} />
    </g>
  )
}

function ApprovalCheckpoint({ x, y, kind }) {
  const lit = kind !== 'pending'
  const c = lit ? '#F59E0B' : '#475569'
  return (
    <g>
      <rect x={x - 9} y={y - 9} width="18" height="18" transform={`rotate(45 ${x} ${y})`} fill={lit ? 'rgba(245,158,11,0.16)' : '#0b1222'} stroke={c} strokeWidth="1.6"
        className={lit ? 'qva-breathe' : ''} />
      <circle cx={x} cy={y - 3} r="2.6" fill={c} />
      <path d={`M${x - 4.5} ${y + 5} Q ${x} ${y - 1} ${x + 4.5} ${y + 5}`} fill="none" stroke={c} strokeWidth="1.4" />
    </g>
  )
}

function Packet({ p, color }) {
  return (
    <g transform={`translate(${p.x} ${p.y})`}>
      <circle r="11" fill={color} opacity="0.14" />
      <path d="M0 -6 L5.2 -3 L5.2 3 L0 6 L-5.2 3 L-5.2 -3 Z" fill="#0b1020" stroke={color} strokeWidth="1.5" />
      <circle r="1.8" fill={color} />
    </g>
  )
}

function CentreSvg({ view, cv, progress, running, paused }) {
  const cur = cv.current
  const node = cur?.analyst ? cv.nodes[cur.analyst] : null
  const transfer = transferFor(cur, node)
  const p = clamp01(progress)
  let packets = []
  let barrier = null

  if (transfer && transfer.phase !== 'none') {
    const pos = POS[transfer.to]
    if (transfer.phase === 'roundtrip') {
      packets = p < 0.5
        ? [{ p: bez(pos, ease(p * 2)), color: '#d8b4fe' }]
        : [{ p: bez(pos, 1 - ease((p - 0.5) * 2)), color: node.exec.mode === 'DETERMINISTIC_FALLBACK' ? '#fcd34d' : '#e9d5ff' }]
    } else if (transfer.phase === 'outbound') {
      packets = [{ p: bez(pos, ease(p)), color: '#d8b4fe' }]
    } else if (transfer.phase === 'blocked') {
      packets = [{ p: bez(pos, GUARD_T * ease(Math.min(p * 1.6, 1))), color: '#d8b4fe' }]
      if (p > 0.55) barrier = transfer.to
    }
  }
  // Cross-validation: findings converge on the core from agents whose result was validated.
  if (cv.crossValidation) {
    packets = ANALYSTS.filter((a) => a.id !== 'migration_advisor' && cv.nodes[a.id].producedFindings)
      .map((a) => ({ p: bez(POS[a.id], 1 - ease(p)), color: '#e9d5ff' }))
  }
  // Blocked agents keep their barrier once reached.
  const barriers = ANALYSTS.filter((a) => cv.nodes[a.id].blocked && cv.nodes[a.id].state === 'done').map((a) => a.id)
  if (barrier) barriers.push(barrier)

  return (
    <svg viewBox="0 0 800 460" className={`qvx-svg qva-centre ${paused ? 'is-paused' : ''}`} role="img"
      aria-label={view.recorded ? 'Recorded playback of the multi-agent investigation: orchestrator and four analysts.' : 'Multi-agent command centre: orchestrator and four analysts, awaiting recorded results.'}>
      <defs>
        <radialGradient id="qva-core-glow">
          <stop offset="0%" stopColor={VIOLET} stopOpacity="0.45" />
          <stop offset="100%" stopColor={VIOLET} stopOpacity="0" />
        </radialGradient>
        <pattern id="qva-grid" width="28" height="28" patternUnits="userSpaceOnUse">
          <path d="M28 0 L0 0 0 28" fill="none" stroke="#1e2742" strokeWidth="0.6" />
        </pattern>
      </defs>
      <rect width="800" height="460" fill="url(#qva-grid)" opacity="0.55" />

      {/* Links */}
      {ANALYSTS.map((a) => {
        const pos = POS[a.id]
        const n = cv.nodes[a.id]
        const lit = n.state !== 'idle'
        return (
          <path key={a.id} d={`M${CORE.x} ${CORE.y} Q ${pos.cx} ${pos.cy} ${pos.x} ${pos.y}`} fill="none"
            stroke={lit ? (n.state === 'active' ? '#C084FC' : TONE[n.kind]) : '#334155'} strokeWidth={n.state === 'active' ? 2 : 1.3}
            strokeDasharray={n.skipped ? '3 7' : '8 8'} opacity={lit ? 0.85 : 0.5} className={n.state === 'active' ? 'qva-link' : ''} />
        )
      })}

      {/* Core */}
      <circle cx={CORE.x} cy={CORE.y} r="112" fill="url(#qva-core-glow)" className={running ? 'qva-breathe' : ''} />
      <g transform={`translate(${CORE.x} ${CORE.y})`}>
        <g className="qva-orbit"><circle r="86" fill="none" stroke={VIOLET} strokeOpacity="0.35" strokeDasharray="2 10" /></g>
        <g className="qva-orbit is-reverse"><circle r="70" fill="none" stroke="#c4b5fd" strokeOpacity="0.3" strokeDasharray="14 9" /></g>
      </g>
      <circle cx={CORE.x} cy={CORE.y} r="52" fill="#1a1030" stroke={VIOLET} strokeWidth="2" />
      <text x={CORE.x} y={CORE.y - 4} textAnchor="middle" fontSize="13" fontWeight="700" fill="#f3e8ff" letterSpacing="1.5">ORCHESTRATOR</text>
      <text x={CORE.x} y={CORE.y + 14} textAnchor="middle" fontSize="10" fill="#c4b5fd">
        {running ? 'awaiting results' : view.phase === 'completed' ? 'recorded playback' : view.phase === 'failed' ? 'recorded failure' : 'idle'}
      </text>

      {/* Analysts */}
      {ANALYSTS.map((a) => {
        const pos = POS[a.id]
        const n = cv.nodes[a.id]
        const ring = n.state === 'active' ? '#C084FC' : n.state === 'done' ? TONE[n.kind] : '#3b4663'
        const top = pos.y < CORE.y
        return (
          <g key={a.id}>
            {/* Guardrail checkpoint ring */}
            <circle cx={pos.x} cy={pos.y} r={GUARD_R} fill="none" stroke={barriers.includes(a.id) ? '#EF4444' : '#475569'}
              strokeWidth={barriers.includes(a.id) ? 2.4 : 1} strokeDasharray="4 6" opacity="0.8" />
            <circle cx={pos.x} cy={pos.y} r={NODE_R} fill="#0d1428" stroke={ring} strokeWidth="2.2" />
            <Motif id={a.motif} x={pos.x} y={pos.y} color={n.state === 'idle' ? '#94a3b8' : '#d8b4fe'} on={n.state !== 'idle'} />
            {a.id === 'migration_advisor' && <ApprovalCheckpoint x={pos.x + 22} y={pos.y} kind={cv.approvalGate} />}
            <text x={pos.x} y={top ? pos.y - GUARD_R - 14 : pos.y + GUARD_R + 20} textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#e2e8f0">{a.name}</text>
            <text x={pos.x} y={top ? pos.y - GUARD_R - 1 : pos.y + GUARD_R + 34} textAnchor="middle" fontSize="10.5"
              fill={n.state === 'done' ? TONE[n.kind] : '#8e9ab4'}>
              {n.state === 'done' ? n.exec.label : n.state === 'active' ? 'recorded step' : 'idle'}
            </text>
          </g>
        )
      })}

      {/* Rejection barriers at blocked guardrail rings */}
      {barriers.map((id) => {
        const b = bez(POS[id], GUARD_T)
        return (
          <g key={`bar-${id}`} transform={`translate(${b.x} ${b.y})`}>
            <rect x="-3" y="-14" width="6" height="28" rx="2" fill="#EF4444" />
            <path d="M-9 -7 L9 7 M9 -7 L-9 7" stroke="#EF4444" strokeWidth="2.2" />
          </g>
        )
      })}

      {packets.map((pk, i) => <Packet key={i} p={pk.p} color={pk.color} />)}

      {cv.approvalGate !== 'pending' && (
        <text x={POS.migration_advisor.x + 22} y={POS.migration_advisor.y + 26} textAnchor="middle" fontSize="9" fill="#fcd34d">human approval</text>
      )}

      <text x="400" y="452" textAnchor="middle" fontSize="10.5" fill="#8e9ab4">
        {view.recorded ? 'Recorded evidence playback · not live telemetry · pacing not to scale' : 'No investigation evidence yet · nothing is animated until results are recorded'}
      </text>
    </svg>
  )
}

export default function CommandCentre({ view, active, running }) {
  const reducedMotion = usePrefersReducedMotion()
  const timeline = view.timeline
  const { state, progressRef, actions } = usePlayback(timeline, { reducedMotion })
  const progress = useFrameProgress(progressRef, state.playing && active, reducedMotion)
  useAutoPause(active, state, actions)

  const idx = Math.min(state.stageIndex, Math.max(0, timeline.length - 1))
  const cv = commandView(view, idx, state.finished)
  const current = timeline[idx]

  return (
    <>
      <CentreSvg view={view} cv={cv} progress={progress} running={running} paused={!active} />

      <div className="qvx-caption" aria-live="polite">
        {timeline.length > 0 ? (
          <>
            <h3>{state.finished ? 'Playback complete' : `Recorded step ${current?.step} / ${timeline.length} · ${current?.title}`}</h3>
            <p>{state.finished ? view.label : current?.text}</p>
          </>
        ) : (
          <p>{view.label}</p>
        )}
      </div>

      {timeline.length > 0 && (
        <>
          <div className="mt-3">
            <StepControls count={timeline.length} state={state} actions={actions} reducedMotion={reducedMotion}
              titles={timeline.map((s) => s.title)} />
          </div>
          <ol className="qva-timeline" aria-label="Recorded investigation timeline">
            {timeline.map((s, i) => (
              <li key={s.id} className={i === idx && !state.finished ? 'is-current' : ''}>
                <button type="button" onClick={() => actions.goto(i)} aria-label={`Go to recorded step ${s.step}: ${s.title}`}>
                  <span className="qva-step-no">{s.step}</span>
                  <span className="qva-step-title">{s.title}</span>
                  <StatusBadge kind={s.kind}>{s.outcome}</StatusBadge>
                  <span className="qva-step-time">{s.elapsedMs === null ? 'time not recorded' : `${s.elapsedMs.toFixed(1)} ms`}</span>
                </button>
                <p>{s.text}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  )
}
