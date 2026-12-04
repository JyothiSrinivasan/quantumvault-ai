/**
 * QuantumVault AI — TLS secure communication tunnel (Step 32B).
 *
 * Conceptual handshake playback of one real TLS experiment
 * (tlsModel.tunnelModel), not a packet capture. Client and server towers,
 * a tunnel with seven handshake checkpoints, the key-establishment strands
 * (cyan classical X25519; cyan + violet braid for hybrid X25519MLKEM768),
 * a red barrier at the recorded rejection point, and encrypted application
 * packets only for a verified connection.
 */

import React, { useMemo } from 'react'

import { usePlayback } from '../NetworkVisualizer/usePlayback.js'
import { Fact, StepControls } from '../SecurityLab/ui.jsx'
import { useFrameProgress, usePrefersReducedMotion } from '../SecurityLab/hooks.js'
import { useAutoPause } from '../LabShell/Stage.jsx'
import StatusBadge from '../LabShell/StatusBadge.jsx'
import { VERDICT_META, checkpointKind } from './tlsModel.js'

const TEAL = '#14B8A6'
const CYAN = '#00D9FF'
const VIOLET = '#A855F7'
const RED = '#EF4444'
const GATE_X = [196, 266, 336, 406, 476, 546, 610]
const SHORT = ['Hello', 'Key share', 'Chain', 'Identity', 'Signature', 'Finished', 'App data']
// Message direction per checkpoint: 1 client → server, -1 server → client, 0 both.
const DIR = [1, -1, -1, -1, -1, 0, 0]
const lerp = (a, b, t) => a + (b - a) * t

function Tower({ x, label, sub, color }) {
  return (
    <g>
      <rect x={x} y="78" width="104" height="176" rx="12" fill="#0b1426" stroke={color} strokeOpacity="0.6" />
      {[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={x + 18} y={98 + i * 18} width="68" height="5" rx="2" fill={color} opacity={i % 2 ? 0.35 : 0.7} />)}
      <text x={x + 52} y="226" textAnchor="middle" fontSize="13" fontWeight="700" fill="#eef2fb">{label}</text>
      <text x={x + 52} y="242" textAnchor="middle" fontSize="10" fill="#94a3b8">{sub}</text>
    </g>
  )
}

function TunnelSvg({ model, stageIndex, progress, finished }) {
  const p = Math.max(0, Math.min(1, progress))
  const reachedKey = model.valid && (finished || stageIndex >= 1) && model.checkpoints[1].state === 'passed'
  // Step 37: strands depict the key-share step (see tlsModel.strandKind).
  const hybrid = (model.strandKind ?? model.keyEstablishment?.kind) === 'HYBRID'
  const failIdx = model.checkpoints.findIndex((c) => c.state === 'failed')
  const showBarrier = failIdx >= 0 && (finished || stageIndex >= failIdx)
  const appData = model.showAppData && (finished || stageIndex >= 6)
  const cur = finished ? -1 : stageIndex
  const dir = DIR[cur] ?? 0
  const gate = GATE_X[cur] ?? 400
  const msgX = dir === 1 ? lerp(150, gate, p) : dir === -1 ? lerp(630, gate, p) : null

  return (
    <svg viewBox="0 0 780 320" className="qvx-svg qvt-tunnel" role="img"
      aria-label={`Conceptual TLS handshake playback: ${VERDICT_META[model.verdict]?.label || 'no evidence'}.`}>
      <defs>
        <linearGradient id="qvt-tube" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={TEAL} stopOpacity="0.16" />
          <stop offset="50%" stopColor={TEAL} stopOpacity="0.04" />
          <stop offset="100%" stopColor={TEAL} stopOpacity="0.16" />
        </linearGradient>
      </defs>
      <Tower x={36} label="TLS client" sub={model.offeredGroup ? `offers ${model.offeredGroup}` : 'OpenSSL'} color={CYAN} />
      <Tower x={640} label="TLS server" sub={model.serverGroup ? `requires ${model.serverGroup}` : '127.0.0.1'} color={VIOLET} />

      {/* Tunnel tube with slow rings */}
      <rect x="140" y="132" width="500" height="68" rx="34" fill="url(#qvt-tube)" stroke={TEAL} strokeOpacity="0.35" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <ellipse key={i} cx={170 + i * 64} cy="166" rx="7" ry="33" fill="none" stroke={TEAL} strokeOpacity="0.14" />
      ))}

      {/* Key-establishment strands (after a successful key share) */}
      {reachedKey && (
        <g>
          <path d="M140 166 C 260 146, 380 186, 500 166 S 600 150, 640 166" fill="none" stroke={CYAN} strokeWidth="2.4" className="qvt-strand" />
          {hybrid && <path d="M140 166 C 260 186, 380 146, 500 166 S 600 182, 640 166" fill="none" stroke={VIOLET} strokeWidth="2.4" className="qvt-strand is-reverse" />}
        </g>
      )}

      {/* Checkpoint gates */}
      {model.checkpoints.map((c, i) => {
        const reached = finished || i <= stageIndex
        const color = !reached ? '#334155' : c.state === 'passed' ? TEAL : c.state === 'failed' ? RED : '#64748b'
        return (
          <g key={c.id} opacity={c.state === 'skipped' ? 0.3 : 1}>
            <rect x={GATE_X[i] - 9} y="124" width="18" height="84" rx="9" fill="#0a1220" stroke={color} strokeWidth={i === cur ? 2.4 : 1.4} />
            <circle cx={GATE_X[i]} cy="140" r="4" fill={color} />
            <text x={GATE_X[i]} y="228" textAnchor="middle" fontSize="10" fill={i === cur ? '#eef2fb' : '#94a3b8'}>{SHORT[i]}</text>
          </g>
        )
      })}

      {/* Current handshake message */}
      {msgX !== null && !showBarrier && (
        <g transform={`translate(${msgX} 160)`}>
          <rect x="-10" y="-8" width="20" height="16" rx="4" fill="#0b2a2a" stroke={TEAL} />
        </g>
      )}

      {/* Encrypted application data: only for a verified connection */}
      {appData && [0, 1, 2, 3].map((i) => {
        const forward = i % 2 === 0
        return (
          <g key={i} transform={`translate(150 ${forward ? 146 : 172})`}>
            <g className={`qvt-app-packet ${forward ? '' : 'is-return'}`} style={{ animationDelay: `${-i * 1.6}s` }}>
              <rect width="18" height="12" rx="3" fill="#06281f" stroke="#22C55E" />
              <path d="M6 6 v-2 a3 3 0 0 1 6 0 v2" fill="none" stroke="#22C55E" strokeWidth="1.2" />
            </g>
          </g>
        )
      })}

      {/* Rejection barrier at the recorded failure point */}
      {showBarrier && (
        <g>
          <rect x={GATE_X[failIdx] - 4} y="118" width="8" height="96" rx="3" fill={RED} opacity="0.9" />
          <path d={`M${GATE_X[failIdx] - 14} 152 L${GATE_X[failIdx] + 14} 180 M${GATE_X[failIdx] + 14} 152 L${GATE_X[failIdx] - 14} 180`} stroke={RED} strokeWidth="3" />
          <text x={GATE_X[failIdx]} y="108" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fca5a5">connection refused</text>
        </g>
      )}

      <text x="390" y="290" textAnchor="middle" fontSize="11" fill="#8e9ab4">
        Conceptual handshake playback of the recorded outcome · not a packet capture
      </text>
    </svg>
  )
}

export default function TlsTunnel({ model, active }) {
  const reducedMotion = usePrefersReducedMotion()
  const timeline = useMemo(() => (model.valid ? model.timeline : []), [model])
  const { state, progressRef, actions } = usePlayback(timeline, { reducedMotion })
  const progress = useFrameProgress(progressRef, state.playing && active, reducedMotion)
  useAutoPause(active, state, actions)

  const idx = Math.min(state.stageIndex, Math.max(0, timeline.length - 1))
  const current = timeline[idx]
  const verdict = VERDICT_META[model.verdict] || VERDICT_META.INVALID

  return (
    <>
      <TunnelSvg model={model} stageIndex={idx} progress={progress} finished={state.finished} />
      {model.valid ? (
        <>
          <div className="qvx-caption" aria-live="polite">
            <h3>{state.finished ? 'Outcome' : `Checkpoint ${idx + 1} / ${timeline.length} · ${current?.title}`}</h3>
            <p>{state.finished ? (model.reason || verdict.label) : current?.text}</p>
          </div>
          <div className="qvx-checks">
            <StatusBadge kind={verdict.kind}>{verdict.label}</StatusBadge>
            {model.checkpoints.filter((c) => c.state !== 'skipped').map((c) => (
              <StatusBadge key={c.id} kind={state.finished || model.checkpoints.indexOf(c) <= idx ? checkpointKind(c.state) : 'pending'}>{c.title}</StatusBadge>
            ))}
          </div>
          <div className="mt-3">
            <StepControls count={timeline.length} state={state} actions={actions} reducedMotion={reducedMotion}
              titles={timeline.map((c) => c.title)} />
          </div>
          <div className="qvt-tunnel-facts">
            <Fact k="Key establishment" v={model.keyEstablishment.label} tone={model.keyEstablishment.kind === 'HYBRID' ? 'violet' : model.keyEstablishment.kind === 'CLASSICAL' ? 'cyan' : 'muted'} />
        {model.offeredGroup && model.keyEstablishment.kind === 'NOT_ESTABLISHED' && (
          <Fact k="Configured / offered group" v={model.offeredGroup} tone="muted" />
        )}
        {model.observedGroup && (
          <Fact k="Group reported before the failure" v={`${model.observedGroup} (diagnostic only, not a verified key exchange)`} tone="muted" />
        )}
            <Fact k="Authentication" v={model.authentication.signature ? `${model.authentication.signature} · ${model.authentication.label}` : 'Not negotiated'} />
            <Fact k="Cipher suite" v={model.cipherSuite || 'Not negotiated'} mono />
            <Fact k="Verified peer" v={model.peer || 'Not verified'} />
            <Fact k="HTTP status" v={model.httpStatus ?? 'No application exchange'} />
            <Fact k="Audit reference" v={model.auditId || 'Not recorded'} mono />
          </div>
          {model.keyEstablishment.kind === 'HYBRID' && model.authentication.kind === 'CLASSICAL' && (
            <p className="qvx-stage-note">
              Hybrid key establishment protects the session keys; authentication here is still classical ({model.authentication.signature}).
            </p>
          )}
        </>
      ) : (
        <div className="qvx-caption"><p>No valid TLS evidence to play back.</p></div>
      )}
    </>
  )
}
