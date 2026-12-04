/**
 * Replay attack and application-level replay protection laboratory.
 *
 * Every packet route, gate light and verdict is derived from the validated
 * response of POST /crypto/replay-demo (real AES-256-GCM, synthetic orders,
 * virtual clock). Playback never calls the backend.
 */

import React, { useCallback, useMemo, useReducer } from 'react'
import { Clock, Layers, Repeat, ShieldCheck } from 'lucide-react'

import { securityLabApi } from '../../api/securityLabApi'
import { usePlayback } from '../NetworkVisualizer/usePlayback.js'
import { ease } from '../NetworkVisualizer/vizModel.js'
import {
  REPLAY_DECISIONS,
  REPLAY_POINTS as P,
  pointOnRoute,
  replayStepView,
  validateReplay,
} from './securityModel.js'
import { useAuditVerify, useFrameProgress, useMounted } from './hooks.js'
import { useAutoPause } from '../LabShell/Stage.jsx'
import {
  AuditBadge, Card, CheckRow, Chip, ErrorNote, Fact, Provenance, RunButton, StepControls,
} from './ui.jsx'

const STEP_SECONDS = 3.4
const TRAVEL = 0.8 // fraction of a step spent moving the packet

const C = {
  cyan: '#00D4FF', violet: '#9B4FDE', red: '#f87171', amber: '#fbbf24',
  green: '#34d399', grey: '#475569', ink: '#0A0E1A', panel: '#141828', line: '#1E2438',
}

const GATE_COLOR = { pass: C.green, fail: C.red, disabled: C.grey, not_reached: C.grey, idle: C.grey }
const PACKET_COLOR = { authentic: C.cyan, copy: C.amber, forged: C.red, late: C.amber }

function runReducer(state, action) {
  switch (action.type) {
    case 'START': return { status: 'running', raw: null, error: null, details: [] }
    case 'OK': return { status: 'ready', raw: action.raw, error: null, details: [] }
    case 'FAIL': return { status: 'error', raw: null, error: action.error, details: action.details || [] }
    default: return state
  }
}

// Fraction of the route length at which waypoint `index` is reached.
function fractionAt(route, index) {
  let total = 0
  let upto = 0
  for (let i = 1; i < route.length; i += 1) {
    const d = Math.hypot(route[i].x - route[i - 1].x, route[i].y - route[i - 1].y)
    total += d
    if (i <= index) upto += d
  }
  return total === 0 ? 1 : upto / total
}

function Node({ x, y, w = 116, h = 52, color, title, sub, dim }) {
  return (
    <g opacity={dim ? 0.45 : 1}>
      <rect x={x - w / 2} y={y - h / 2} width={w} height={h} rx="10"
        fill={C.panel} stroke={color} strokeWidth="1.5" />
      <text x={x} y={y - 4} textAnchor="middle" fill={color} fontSize="12" fontWeight="700" letterSpacing="1">{title}</text>
      <text x={x} y={y + 13} textAnchor="middle" fill="#cbd5e1" fontSize="10">{sub}</text>
    </g>
  )
}

function Gate({ x, y, state, label, sub, shape }) {
  const color = GATE_COLOR[state] || C.grey
  return (
    <g>
      {state === 'fail' && <circle cx={x} cy={y} r="26" fill="none" stroke={C.red} strokeWidth="2" className="qvl-ring" />}
      {shape === 'diamond'
        ? <rect x={x - 20} y={y - 20} width="40" height="40" rx="6" transform={`rotate(45 ${x} ${y})`}
            fill={C.ink} stroke={color} strokeWidth="2.5" />
        : <path d={`M ${x} ${y - 24} L ${x + 20} ${y - 14} L ${x + 17} ${y + 10} L ${x} ${y + 22} L ${x - 17} ${y + 10} L ${x - 20} ${y - 14} Z`}
            fill={C.ink} stroke={color} strokeWidth="2.5" />}
      <text x={x} y={y + 4} textAnchor="middle" fill={color} fontSize="11" fontWeight="700">
        {state === 'pass' ? '✓' : state === 'fail' ? '✕' : state === 'disabled' ? 'off' : '·'}
      </text>
      <text x={x} y={y - 34} textAnchor="middle" fill="#e2e8f0" fontSize="11" fontWeight="600">{label}</text>
      <text x={x} y={y + 40} textAnchor="middle" fill="#94a3b8" fontSize="9.5">{sub}</text>
    </g>
  )
}

function Diagram({ step, view, progress, windowSeconds }) {
  const travel = ease(Math.min(progress / TRAVEL, 1))
  const pos = pointOnRoute(view.route, travel)
  const arrived = progress >= TRAVEL
  const aeadReached = travel >= fractionAt(view.route, 1) - 0.001
  const guardReached = view.route.length > 2 && travel >= fractionAt(view.route, 2) - 0.001
  const packetColor = PACKET_COLOR[view.packetTone]
  const rejected = arrived && !step.accepted
  const unprotected = !step.replay_guard_enabled

  return (
    <svg viewBox="0 0 760 300" className="w-full h-auto" role="img"
      aria-label={`Step ${step.step}: ${step.action}. Decision: ${view.decision.label}.`}>
      <defs>
        <filter id="qvl-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>

      {/* Wires */}
      <g stroke={C.line} strokeWidth="2" fill="none">
        <path d={`M ${P.Sender.x + 58} ${P.Sender.y} L ${P.aead.x - 28} ${P.aead.y}`} />
        <path d={`M ${P.Attacker.x + 58} ${P.Attacker.y} L ${P.aead.x - 28} ${P.aead.y}`} />
        <path d={`M ${P.Network.x + 40} ${P.Network.y} L ${P.aead.x - 28} ${P.aead.y}`} />
        <path d={`M ${P.aead.x + 28} ${P.aead.y} L ${P.guard.x - 22} ${P.guard.y}`} />
        <path d={`M ${P.guard.x + 22} ${P.guard.y} L ${P.receiver.x - 58} ${P.receiver.y}`} />
        <path d={`M ${P.aead.x + 20} ${P.aead.y + 20} L ${P.bypass.x} ${P.bypass.y} L ${P.unprotected.x - 58} ${P.unprotected.y}`}
          strokeDasharray="4 6" />
      </g>
      {/* Active route glow */}
      <polyline points={view.route.map((p) => `${p.x},${p.y}`).join(' ')} fill="none"
        stroke={packetColor} strokeOpacity="0.35" strokeWidth="2.5" className="qvl-flow" />

      <Node x={P.Sender.x} y={P.Sender.y} color={C.violet} title="SENDER" sub="synthetic client" dim={step.actor !== 'Sender'} />
      <Node x={P.Attacker.x} y={P.Attacker.y} color={C.red} title="ATTACKER" sub="captured copies" dim={step.actor !== 'Attacker'} />
      <Node x={P.Network.x} y={P.Network.y} w={84} h={40} color={C.amber} title="DELAY" sub="network" dim={step.actor !== 'Network'} />

      <Gate x={P.aead.x} y={P.aead.y} shape="diamond"
        state={aeadReached ? view.aeadGate : 'idle'} label="AES-GCM tag check" sub="header bound as AAD" />
      <Gate x={P.guard.x} y={P.guard.y}
        state={unprotected ? 'disabled' : guardReached || (aeadReached && !step.aead_valid) ? view.guardGate : 'idle'}
        label="Replay guard" sub={`seq + ${windowSeconds}s window`} />

      <Node x={P.receiver.x} y={P.receiver.y} color={C.cyan} title="RECEIVER"
        sub={`highest seq: ${view.highestAccepted}`} dim={unprotected} />
      <Node x={P.unprotected.x} y={P.unprotected.y} color={C.amber} title="NO GUARD"
        sub="replay check off" dim={!unprotected} />

      {/* Packet */}
      {/* Outer group positions; inner group animates (CSS transform would
          otherwise override the SVG transform attribute). */}
      <g transform={`translate(${pos.x} ${pos.y})`} filter="url(#qvl-glow)">
        <g className={rejected ? 'qvl-shatter' : undefined}>
          <rect x="-26" y="-15" width="52" height="30" rx="8" fill={C.ink} stroke={packetColor} strokeWidth="2" />
          <text x="0" y="-1" textAnchor="middle" fill={packetColor} fontSize="11" fontWeight="700">#{step.sequence}</text>
          <text x="0" y="10" textAnchor="middle" fill="#cbd5e1" fontSize="7.5">
            {view.packetTone === 'copy' ? 'COPY' : view.packetTone === 'forged' ? 'EDITED HDR' : view.packetTone === 'late' ? 'LATE' : 'SEALED'}
          </text>
        </g>
      </g>

      {/* Verdict stamp */}
      {arrived && (
        <g transform={`translate(${P.guard.x - 40} 280)`}><g className="qvl-stamp">
          <rect x="-150" y="-18" width="300" height="28" rx="6" fill={C.ink}
            stroke={step.accepted ? (unprotected ? C.amber : C.green) : C.red} strokeWidth="2" />
          <text x="0" y="1" textAnchor="middle" fontSize="12" fontWeight="800" letterSpacing="1"
            fill={step.accepted ? (unprotected ? C.amber : C.green) : C.red}>
            {view.decision.label.toUpperCase()}
          </text>
        </g></g>
      )}
    </svg>
  )
}

export default function ReplayLab({ reducedMotion, active = true }) {
  const [run, dispatch] = useReducer(runReducer, { status: 'idle', raw: null, error: null, details: [] })
  const mounted = useMounted()

  const steps = run.status === 'ready' ? run.raw.steps : null
  const timeline = useMemo(
    () => (steps ? steps.map((s) => ({ id: `step-${s.step}`, title: s.action, duration: STEP_SECONDS })) : []),
    [steps]
  )
  const playback = usePlayback(timeline, { reducedMotion })
  const progress = useFrameProgress(playback.progressRef, playback.state.playing && active, reducedMotion)
  // Pause offscreen / hidden tab; resume only if it was playing (shared rule).
  useAutoPause(active, playback.state, playback.actions)

  const execute = useCallback(async () => {
    dispatch({ type: 'START' })
    try {
      const raw = await securityLabApi.runReplay()
      if (!mounted.current) return
      const check = validateReplay(raw)
      if (!check.ok) { dispatch({ type: 'FAIL', error: 'The backend response failed validation.', details: check.errors }); return }
      dispatch({ type: 'OK', raw })
    } catch (err) {
      if (mounted.current) dispatch({ type: 'FAIL', error: err?.message || 'The replay experiment could not be run.' })
    }
  }, [mounted])

  const auditExpected = useMemo(
    () => (run.raw ? { logId: run.raw.audit_log_id, eventType: 'CRYPTO_SECURITY_EXPERIMENT', outcome: run.raw.status } : null),
    [run.raw]
  )
  const [audit, verifyAudit] = useAuditVerify(auditExpected)

  const step = steps?.[playback.state.stageIndex]
  const view = step ? replayStepView(step, steps) : null
  const stepProgress = playback.state.finished ? 1 : progress

  return (
    <div className="grid xl:grid-cols-[minmax(0,1fr)_360px] gap-5">
      <div className="space-y-4 min-w-0">
        <Card
          title="Replay attack laboratory"
          icon={<Repeat size={18} className="text-cyan-qv" />}
          badge={<Provenance kind="real" />}
        >
          <p className="text-xs text-gray-300 mb-3 leading-relaxed">
            The backend encrypts synthetic orders with AES-256-GCM. Each message header
            (sender, sequence number, send time) is bound to the ciphertext as associated
            data. The receiver first verifies the tag, then checks the replay guard. An
            attacker replays a captured copy, edits its sequence number, and a delayed
            message arrives late. Timing uses a virtual laboratory clock.
          </p>
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <RunButton onClick={execute} running={run.status === 'running'}>Run replay experiment</RunButton>
            {run.raw && (
              <Chip tone={run.raw.all_checks_matched ? 'green' : 'red'}>
                {run.raw.steps.filter((s) => s.matches_expected).length}/{run.raw.steps.length} decisions as expected
              </Chip>
            )}
          </div>

          {run.status === 'error' && <ErrorNote title={run.error} details={run.details} />}

          <div className="relative rounded-xl border border-navy-mid bg-navy qvl-grid-bg overflow-hidden">
            {step && view ? (
              <Diagram key={`${step.step}-${playback.state.epoch}`} step={step} view={view}
                progress={stepProgress} windowSeconds={run.raw.freshness_window_seconds} />
            ) : (
              <div className="aspect-[760/300] flex items-center justify-center text-xs text-gray-400 px-6 text-center">
                Run the experiment to animate the seven real decisions returned by the backend.
              </div>
            )}
          </div>

          {steps && (
            <div className="mt-4">
              <StepControls count={steps.length} state={playback.state} actions={playback.actions}
                reducedMotion={reducedMotion} titles={steps.map((s) => s.action)} />
            </div>
          )}
        </Card>

        {step && view && (
          <Card title={`Step ${step.step} of ${steps.length}: ${step.action}`} className="qvl-reveal" key={step.step}>
            <div aria-live="polite" className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-xs">
              <Fact k="Actor" v={step.actor} />
              <Fact k="Sequence number" v={step.sequence} />
              <Fact k="AES-GCM tag" v={step.aead_valid ? 'valid' : 'invalid'} tone={step.aead_valid ? 'ok' : 'bad'} />
              <Fact k="Replay guard"
                v={{ pass: 'passed', fail: 'rejected', disabled: 'disabled on this receiver', not_reached: 'not reached' }[view.guardGate]}
                tone={view.guardGate === 'fail' ? 'bad' : view.guardGate === 'pass' ? 'ok' : 'muted'} />
              <Fact k="Message age" v={`${step.message_age_s} s (window ${run.raw.freshness_window_seconds} s)`}
                tone={step.message_age_s > run.raw.freshness_window_seconds ? 'bad' : 'neutral'} />
              <Fact k="Ciphertext fingerprint"
                v={`${step.ciphertext_fingerprint}${view.identicalTo.length ? ` · identical to step ${view.identicalTo.join(', ')}` : ''}`} mono />
              <Fact k="Decision" v={REPLAY_DECISIONS[step.decision].label} tone={REPLAY_DECISIONS[step.decision].tone} />
              <Fact k="Expected" v={`${REPLAY_DECISIONS[step.expected_decision].label}${step.matches_expected ? ' ✓' : ' ✕'}`}
                tone={step.matches_expected ? 'ok' : 'bad'} />
            </div>
            <p className="text-sm text-gray-100 leading-relaxed mt-3">{step.explanation}</p>
          </Card>
        )}
      </div>

      <div className="space-y-4 min-w-0">
        <Card title="Decisions" icon={<Layers size={16} className="text-violet-light" />}>
          {steps ? (
            <ol className="space-y-1.5">
              {steps.map((s, i) => (
                <li key={s.step}>
                  <button type="button" onClick={() => playback.actions.goto(i)}
                    className={`w-full text-left px-2.5 py-2 rounded-lg border text-xs transition-colors ${
                      i === playback.state.stageIndex ? 'border-cyan-qv/60 bg-cyan-qv/5' : 'border-navy-mid hover:border-violet/50'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-gray-100">{s.step}. {s.actor}</span>
                      <Chip tone={REPLAY_DECISIONS[s.decision].tone}>{REPLAY_DECISIONS[s.decision].label}</Chip>
                    </div>
                    <p className="text-[11px] text-gray-400 mt-0.5">{s.action}</p>
                  </button>
                </li>
              ))}
            </ol>
          ) : <p className="text-xs text-gray-400">No result yet.</p>}
        </Card>

        {run.raw && (
          <>
            <Card title="Verified properties" icon={<ShieldCheck size={16} className="text-emerald-400" />}>
              <CheckRow ok={run.raw.all_checks_matched} label="Every decision matched the expected decision" />
              <CheckRow ok={run.raw.replay_identical_ciphertext}
                label="The replayed copy is byte-identical to message 2"
                detail="Same fingerprint, valid tag: encryption alone cannot detect a replay." />
              <CheckRow ok={run.raw.steps.some((s) => s.decision === 'REJECTED_AUTHENTICATION')}
                label="Editing the authenticated header breaks the tag" />
              <CheckRow ok={run.raw.steps.some((s) => s.decision === 'REJECTED_STALE')}
                label="A late message is rejected by the freshness window" />
            </Card>

            <Card title="Application layer, not TLS" icon={<Clock size={16} className="text-amber-300" />}>
              <p className="text-xs text-gray-200 leading-relaxed">{run.raw.tls_distinction}</p>
              <p className="text-[11px] text-gray-400 mt-2">{run.raw.limitations}</p>
            </Card>

            <Card title="Audit evidence">
              <AuditBadge audit={audit} onVerify={verifyAudit} logId={run.raw.audit_log_id} />
            </Card>
          </>
        )}
      </div>
    </div>
  )
}
