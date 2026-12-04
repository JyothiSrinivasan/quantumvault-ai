/**
 * QuantumVault AI — Migration "Frankenstein" transformation chamber
 * (Step 32B).
 *
 * Recorded playback of one persisted workflow session through six distinct
 * gateways. The configuration capsule is classical (cyan X25519) and becomes
 * a cyan + violet hybrid braid ONLY when gatewayModel says the migration was
 * verified by the backend. Approval alone opens the APPROVE gateway and
 * nothing else. Rejection and failed verification raise a red barrier;
 * a rollback is drawn as a return path (verified or not verified).
 */

import React from 'react'

import { usePlayback } from '../NetworkVisualizer/usePlayback.js'
import { Fact, StepControls } from '../SecurityLab/ui.jsx'
import { useFrameProgress, usePrefersReducedMotion } from '../SecurityLab/hooks.js'
import { useAutoPause } from '../LabShell/Stage.jsx'
import StatusBadge from '../LabShell/StatusBadge.jsx'
import { GATES, HYBRID_GROUP, verificationFacts } from './gatewayModel.js'

const AMBER = '#F59E0B'
const CYAN = '#00D9FF'
const VIOLET = '#A855F7'
const RED = '#EF4444'
const GREEN = '#22C55E'
const GX = GATES.map((_, i) => 95 + i * 154)
const FLOOR = 300
const CAP_Y = 252

const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t)
const ease = (t) => { const x = clamp01(t); return x * x * (3 - 2 * x) }
const lerp = (a, b, t) => a + (b - a) * t

const GATE_COLOR = { locked: '#334155', current: AMBER, passed: GREEN, approved: AMBER, rejected: RED, failed: RED, warning: AMBER }

function Glyph({ id, x, y, color }) {
  const common = { fill: 'none', stroke: color, strokeWidth: 1.6 }
  switch (id) {
    case 'lens':
      return (
        <g {...common}>
          <circle cx={x - 3} cy={y - 3} r="13" />
          <line x1={x + 6} y1={y + 6} x2={x + 16} y2={y + 16} strokeWidth="2.4" />
          <line x1={x - 12} y1={y - 3} x2={x + 6} y2={y - 3} opacity="0.6" className="qvg-scan" />
        </g>
      )
    case 'agents':
      return (
        <g transform={`translate(${x} ${y})`}>
          <g className="qvg-orbit">
            {[0, 1, 2, 3].map((i) => (
              <circle key={i} cx={Math.cos((i * Math.PI) / 2) * 15} cy={Math.sin((i * Math.PI) / 2) * 15} r="4" fill={color} opacity="0.85" />
            ))}
          </g>
          <circle r="5" fill="none" stroke={color} strokeWidth="1.4" />
        </g>
      )
    case 'blueprint':
      return (
        <g {...common}>
          <rect x={x - 17} y={y - 13} width="34" height="26" rx="2" strokeDasharray="3 3" />
          <line x1={x - 17} y1={y} x2={x + 17} y2={y} opacity="0.5" />
          <line x1={x} y1={y - 13} x2={x} y2={y + 13} opacity="0.5" />
          <path d={`M${x - 10} ${y + 7} L${x - 2} ${y - 3} L${x + 4} ${y + 3} L${x + 11} ${y - 7}`} />
        </g>
      )
    case 'key':
      return (
        <g {...common}>
          <circle cx={x - 9} cy={y} r="7" />
          <line x1={x - 2} y1={y} x2={x + 16} y2={y} />
          <line x1={x + 10} y1={y} x2={x + 10} y2={y + 6} />
          <line x1={x + 15} y1={y} x2={x + 15} y2={y + 5} />
          <circle cx={x - 9} cy={y - 20} r="3" fill={color} stroke="none" />
          <path d={`M${x - 15} ${y - 11} Q ${x - 9} ${y - 17} ${x - 3} ${y - 11}`} />
        </g>
      )
    case 'handshake':
      return (
        <g {...common}>
          <rect x={x - 20} y={y - 12} width="9" height="24" rx="2" />
          <rect x={x + 11} y={y - 12} width="9" height="24" rx="2" />
          <line x1={x - 11} y1={y} x2={x + 11} y2={y} strokeDasharray="3 3" className="qvg-flow" />
        </g>
      )
    default:
      return (
        <g {...common}>
          <circle cx={x} cy={y - 2} r="13" />
          <circle cx={x} cy={y - 2} r="7" opacity="0.6" />
          <path d={`M${x - 7} ${y + 9} L${x - 10} ${y + 20} L${x - 3} ${y + 16} M${x + 7} ${y + 9} L${x + 10} ${y + 20} L${x + 3} ${y + 16}`} />
        </g>
      )
  }
}

function Capsule({ x, braid }) {
  const hybrid = braid > 0.6
  const w = hybrid ? 120 : 70
  const wave = (phase) => {
    const pts = []
    for (let i = 0; i <= 24; i += 1) {
      const u = i / 24
      pts.push(`${(x - w / 2 - 8 + u * (w + 16)).toFixed(1)},${(CAP_Y + Math.sin(u * Math.PI * 4 + phase) * 17).toFixed(1)}`)
    }
    return pts.join(' ')
  }
  return (
    <g>
      <polyline points={wave(0)} fill="none" stroke={CYAN} strokeWidth="1.8" opacity="0.8" />
      {braid > 0 && <polyline points={wave(Math.PI)} fill="none" stroke={VIOLET} strokeWidth="1.8" opacity={braid} />}
      <rect x={x - w / 2} y={CAP_Y - 13} width={w} height="26" rx="13" fill="#071624"
        stroke={hybrid ? VIOLET : CYAN} strokeWidth="1.8" />
      <text x={x} y={CAP_Y + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill={hybrid ? '#e9d5ff' : '#a5f3fc'}>
        {hybrid ? HYBRID_GROUP : 'X25519'}
      </text>
    </g>
  )
}

function ChamberSvg({ model, stageIndex, progress, finished, paused }) {
  const p = clamp01(progress)
  const timeline = model.timeline
  const last = timeline.length - 1
  const idx = finished ? last : stageIndex
  const at = (gateId) => GATES.findIndex((g) => g.id === gateId)
  const barrierIdx = model.barrier ? at(model.barrier) : -1
  const verifyIdx = at('VERIFY')

  // Capsule position: travels to the current gateway; stops before a barrier.
  const target = (i) => (i === barrierIdx ? GX[i] - 66 : GX[i])
  let capX = 30
  if (idx >= 0 && barrierIdx >= 0 && idx > barrierIdx) {
    // Never pass through a barrier: later stages (e.g. the report) keep the capsule held.
    capX = target(barrierIdx)
  } else if (idx >= 0) {
    const from = idx === 0 ? 30 : target(idx - 1)
    capX = finished ? target(idx) : lerp(from, target(idx), ease(p * 1.4))
  }
  const braid = model.transform
    ? (finished || idx > verifyIdx ? 1 : idx === verifyIdx ? ease((p - 0.4) / 0.6) : 0)
    : 0
  const barrierOn = barrierIdx >= 0 && (finished || idx > barrierIdx || (idx === barrierIdx && p > 0.55))
  const rollbackOn = model.rollback && (finished || idx > verifyIdx || (idx === verifyIdx && p > 0.8))

  return (
    <svg viewBox="0 0 960 400" className={`qvx-svg qvg-chamber ${paused ? 'is-paused' : ''}`} role="img"
      aria-label={`Recorded workflow playback through six gateways. Outcome: ${model.meta.label}.`}>
      <defs>
        <linearGradient id="qvg-floor" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={AMBER} stopOpacity="0" />
          <stop offset="50%" stopColor={AMBER} stopOpacity="0.35" />
          <stop offset="100%" stopColor={AMBER} stopOpacity="0" />
        </linearGradient>
        <radialGradient id="qvg-arch-glow">
          <stop offset="0%" stopColor={AMBER} stopOpacity="0.18" />
          <stop offset="100%" stopColor={AMBER} stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect x="20" y={FLOOR} width="920" height="2" fill="url(#qvg-floor)" />
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
        <line key={i} x1={40 + i * 110} y1={FLOOR + 6} x2={20 + i * 115} y2={FLOOR + 40} stroke="#2a2416" strokeWidth="1" />
      ))}

      {/* Rollback return path above the gateways */}
      {rollbackOn && (
        <g>
          <path d={`M${GX[verifyIdx]} 108 C ${GX[verifyIdx] - 120} 30, ${GX[0] + 120} 30, ${GX[0]} 108`} fill="none"
            stroke={model.rollback === 'verified' ? GREEN : RED} strokeWidth="2" strokeDasharray={model.rollback === 'verified' ? '10 6' : '4 6'}
            className="qvg-flow is-reverse" />
          <text x={(GX[verifyIdx] + GX[0]) / 2} y="40" textAnchor="middle" fontSize="11.5" fontWeight="700"
            fill={model.rollback === 'verified' ? '#86efac' : '#fca5a5'}>
            {model.rollback === 'verified' ? 'Rollback verified · classical X25519 restored' : 'Rollback attempted · recovery not verified'}
          </text>
        </g>
      )}

      {GATES.map((gate, i) => {
        const s = model.states[gate.id]
        const reached = idx >= i || finished
        const state = reached ? s.state : 'locked'
        const color = GATE_COLOR[state]
        const x = GX[i]
        return (
          <g key={gate.id} opacity={state === 'locked' ? 0.55 : 1}>
            {state !== 'locked' && <ellipse cx={x} cy="190" rx="70" ry="110" fill="url(#qvg-arch-glow)" className={state === 'current' ? 'qvg-breathe' : ''} />}
            <path d={`M${x - 48} ${FLOOR} L${x - 48} 150 A48 48 0 0 1 ${x + 48} 150 L${x + 48} ${FLOOR}`} fill="#0c0f1c" stroke={color} strokeWidth={i === idx && !finished ? 2.6 : 1.6} />
            <path d={`M${x - 38} ${FLOOR} L${x - 38} 152 A38 38 0 0 1 ${x + 38} 152 L${x + 38} ${FLOOR}`} fill="none" stroke={color} strokeOpacity="0.3" />
            <Glyph id={gate.glyph} x={x} y={170} color={state === 'locked' ? '#64748b' : color} />
            <text x={x} y={FLOOR + 30} textAnchor="middle" fontSize="12" fontWeight="700" fill="#eef2fb" letterSpacing="1">{gate.id}</text>
            <text x={x} y={FLOOR + 46} textAnchor="middle" fontSize="9.5" fill="#94a3b8">{String(i + 1).padStart(2, '0')}</text>
          </g>
        )
      })}

      {barrierOn && (
        <g>
          <rect x={GX[barrierIdx] - 4} y="120" width="8" height={FLOOR - 120} rx="3" fill={RED} opacity="0.9" />
          <path d={`M${GX[barrierIdx] - 16} ${CAP_Y - 16} L${GX[barrierIdx] + 16} ${CAP_Y + 16} M${GX[barrierIdx] + 16} ${CAP_Y - 16} L${GX[barrierIdx] - 16} ${CAP_Y + 16}`} stroke={RED} strokeWidth="3" />
        </g>
      )}

      {idx >= 0 && <Capsule x={capX} braid={braid} />}

      <text x="480" y="390" textAnchor="middle" fontSize="10.5" fill="#8e9ab4">
        {idx >= 0 ? 'Recorded playback of persisted workflow evidence · not a live capture' : 'No session · the chamber stays dark until there is persisted evidence'}
      </text>
    </svg>
  )
}

const short = (h) => (typeof h === 'string' && h.length > 16 ? `${h.slice(0, 16)}…` : h || 'Not recorded')

export default function Gateways({ model, input, active }) {
  const reducedMotion = usePrefersReducedMotion()
  const { state, progressRef, actions } = usePlayback(model.timeline, { reducedMotion })
  const progress = useFrameProgress(progressRef, state.playing && active, reducedMotion)
  useAutoPause(active, state, actions)

  const timeline = model.timeline
  const idx = Math.min(state.stageIndex, Math.max(0, timeline.length - 1))
  const current = timeline[idx]
  const recommendation = (input.evidence || []).find((r) => r?.phase === 'RECOMMEND')?.output || null
  const approval = (input.approvals || []).find((a) => a?.action_item_id === 'migrate-to-hybrid') || null
  const facts = verificationFacts(input.verification, (input.evidence || []).find((r) => r?.phase === 'REPORT')?.output)

  return (
    <>
      <ChamberSvg model={model} stageIndex={timeline.length ? idx : -1} progress={progress} finished={state.finished && timeline.length > 0} paused={!active} />

      <div className="qvx-checks">
        <StatusBadge kind={model.meta.kind}>{model.meta.label}</StatusBadge>
        {GATES.map((g) => (
          <StatusBadge key={g.id} kind={model.states[g.id].state === 'locked' ? 'pending' : model.states[g.id].kind}>{g.title}</StatusBadge>
        ))}
      </div>

      <div className="qvx-caption" aria-live="polite">
        {timeline.length > 0 ? (
          <>
            <h3>{state.finished ? 'Outcome' : `Gateway ${idx + 1} / ${GATES.length} · ${current?.title}`}</h3>
            <p>{state.finished ? model.meta.text : current?.text}</p>
          </>
        ) : <p>{model.meta.text}</p>}
      </div>

      {timeline.length > 0 && (
        <div className="mt-3">
          <StepControls count={timeline.length} state={state} actions={actions} reducedMotion={reducedMotion}
            titles={timeline.map((t) => t.title)} />
        </div>
      )}

      <div className="qvg-chamber-facts">
        <Fact k="Persisted key establishment" v={input.configuration?.server_group || 'No session'} mono
          tone={input.configuration?.server_group === HYBRID_GROUP ? 'violet' : 'cyan'} />
        <Fact k="Configuration version" v={input.configuration?.config_version ?? 'Not recorded'} />
        <Fact k="Configuration hash" v={short(input.configurationHash)} mono />
        <Fact k="Plan bound to hash" v={short(recommendation?.config_state_hash)} mono />
        <Fact k="Target configuration hash" v={short(recommendation?.target_config_hash)} mono />
        <Fact k="Performance-risk acknowledgment" v={!recommendation ? 'Not applicable yet'
          : recommendation.performance_acceptable === 'YES' ? 'Not required (performance acceptable)' : 'Required before approval'} />
        <Fact k="Human decision" v={approval ? approval.decision : 'None recorded'}
          tone={approval?.decision === 'REJECTED' ? 'bad' : approval ? 'warn' : 'muted'} />
        <Fact k="Verification outcome" v={facts ? facts.outcome : 'Not available'} tone={facts?.outcome === 'SUCCESS' && model.transform ? 'ok' : facts?.outcome === 'FAILURE' ? 'bad' : 'muted'} />
        <Fact k="Negotiated group (verification)" v={facts?.negotiated || 'Not available'} mono />
        <Fact k="Rollback" v={facts?.rollback || 'Not available'} tone={facts?.rollback === 'VERIFIED' ? 'ok' : facts?.rollback === 'RECOVERY_NOT_VERIFIED' ? 'bad' : 'muted'} />
        <Fact k="Authentication" v={`${input.configuration?.authentication || 'RSA'} · remains classical`} />
      </div>
      <p className="qvx-stage-note">
        Hybrid key establishment protects session keys; certificate authentication stays classical (RSA) in this workflow.
      </p>
    </>
  )
}
