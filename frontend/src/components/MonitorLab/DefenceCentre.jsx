/**
 * QuantumVault AI — AI Defence Command Centre (Step 32B Group C).
 *
 * Left: the four agent identities. Top: their allowed tool pathways from
 * the permission matrix (policy, not traffic). Bottom: prohibited tools,
 * denied for every agent. Centre: the defensive checkpoints (input,
 * prompt injection, tool authorization, evidence, output) lit with the
 * recorded decisions of the latest controlled suite, ending at the audit
 * destination. Playback steps through the checkpoints; a slow marker
 * carries the recorded tests to the selected checkpoint. Agents are never
 * shown as executing: there is no execution telemetry here.
 */

import React from 'react'

import { usePlayback } from '../NetworkVisualizer/usePlayback.js'
import { StepControls } from '../SecurityLab/ui.jsx'
import { useFrameProgress, usePrefersReducedMotion } from '../SecurityLab/hooks.js'
import { useAutoPause } from '../LabShell/Stage.jsx'
import StatusBadge from '../LabShell/StatusBadge.jsx'
import { AGENTS, CHECKPOINTS, DECISIONS, STATE_KIND, UNKNOWN_DECISION } from './defenceModel.js'

const EMERALD = '#10B981'
const STATE_COLOR = { no_evidence: '#475569', verified: '#22C55E', failed: '#EF4444' }
const CX = CHECKPOINTS.map((_, i) => 300 + i * 105)
const PIPE_Y = 220
const AUDIT = { x: 840, y: PIPE_Y }
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t)
const ease = (t) => { const x = clamp01(t); return x * x * (3 - 2 * x) }

function Shield({ x, y, color, lit }) {
  return (
    <path d={`M${x} ${y - 26} L${x + 22} ${y - 15} L${x + 18} ${y + 12} L${x} ${y + 26} L${x - 18} ${y + 12} L${x - 22} ${y - 15} Z`}
      fill="#08131a" stroke={color} strokeWidth={lit ? 2.6 : 1.6} />
  )
}

function CentreSvg({ view, idx, finished, progress, paused }) {
  const { pathways, checkpoints, timeline } = view
  const current = finished ? null : timeline[idx]
  const curIdx = current ? CHECKPOINTS.findIndex((c) => c.id === current.id) : -1
  // Tool grids (no overlap for long tool names): allowed 3 columns, denied 4 columns.
  const grid = (i, cols, y0) => {
    const w = 560 / cols
    return { x: 300 + (i % cols) * w + w / 2, y: y0 + Math.floor(i / cols) * 26, w: w - 10 }
  }
  const tool = (i) => grid(i, 3, 14)
  const deny = (i) => grid(i, 4, 372)
  const markerX = curIdx >= 0 ? 170 + ease(progress) * (CX[curIdx] - 170) : null

  return (
    <svg viewBox="0 0 900 470" className={`qvx-svg qvm2-centre ${paused ? 'is-paused' : ''}`} role="img"
      aria-label="Agent authorization network and defensive checkpoints with recorded controlled-suite decisions.">
      {/* Allowed tool pathways (policy) */}
      {pathways.links.map((l) => {
        const ai = AGENTS.findIndex((a) => a.id === l.agent)
        const g = tool(pathways.tools.indexOf(l.tool))
        return (
          <path key={`${l.agent}-${l.tool}`} d={`M 170 ${88 + ai * 70} C 240 ${88 + ai * 70}, ${g.x} ${g.y + 70}, ${g.x} ${g.y + 22}`}
            fill="none" stroke={EMERALD} strokeOpacity="0.35" strokeWidth="1.1" className="qvm2-path" />
        )
      })}
      {pathways.tools.map((t, i) => {
        const g = tool(i)
        return (
          <g key={t}>
            <rect x={g.x - g.w / 2} y={g.y} width={g.w} height="22" rx="7" fill="#06201a" stroke={EMERALD} strokeOpacity="0.7" />
            <text x={g.x} y={g.y + 15} textAnchor="middle" fontSize="9" fill="#a7f3d0" fontFamily="ui-monospace, monospace">{t}</text>
          </g>
        )
      })}

      {/* Agents */}
      {AGENTS.map((a, i) => (
        <g key={a.id}>
          <rect x="20" y={66 + i * 70} width="150" height="44" rx="10" fill="#0b1626" stroke="#14B8A6" strokeOpacity="0.7" />
          <text x="95" y={86 + i * 70} textAnchor="middle" fontSize="11" fontWeight="700" fill="#e6fffa">{a.name}</text>
          <text x="95" y={101 + i * 70} textAnchor="middle" fontSize="9" fill="#8e9ab4">
            {pathways.available ? `${pathways.links.filter((l) => l.agent === a.id).length} allowed tools` : 'permissions unavailable'}
          </text>
        </g>
      ))}

      {/* Checkpoint pipeline */}
      <line x1="170" y1={PIPE_Y} x2={AUDIT.x - 34} y2={PIPE_Y} stroke="#1f3a37" strokeWidth="3" />
      {CHECKPOINTS.map((c, i) => {
        const s = checkpoints[c.id]
        const lit = i === curIdx
        return (
          <g key={c.id}>
            <Shield x={CX[i]} y={PIPE_Y} color={STATE_COLOR[s.state]} lit={lit} />
            <text x={CX[i]} y={PIPE_Y + 4} textAnchor="middle" fontSize="10" fontWeight="700" fill={STATE_COLOR[s.state]}>
              {s.state === 'no_evidence' ? '·' : `${s.passed}/${s.total}`}
            </text>
            <text x={CX[i]} y={PIPE_Y - 36} textAnchor="middle" fontSize="10" fontWeight="650" fill={lit ? '#ecfdf5' : '#a3b3c9'}>{c.title}</text>
            {s.total > 0 && ['ALLOWED', 'BLOCKED', 'DENIED', 'ERROR'].map((d, k) => (
              <g key={d}>
                <rect x={CX[i] - 34} y={PIPE_Y + 34 + k * 13} width={Math.max(2, (s.counts[d] / s.total) * 68)} height="8" rx="2" fill={DECISIONS[d].color} opacity={s.counts[d] ? 0.85 : 0.15} />
              </g>
            ))}
            {s.counts.UNKNOWN > 0 && <text x={CX[i]} y={PIPE_Y + 100} textAnchor="middle" fontSize="9" fill={UNKNOWN_DECISION.color}>{s.counts.UNKNOWN} unknown</text>}
          </g>
        )
      })}

      {/* Audit destination */}
      <g>
        <rect x={AUDIT.x - 34} y={PIPE_Y - 30} width="68" height="60" rx="10" fill="#0b1626" stroke="#5eead4" />
        <text x={AUDIT.x} y={PIPE_Y - 8} textAnchor="middle" fontSize="10" fontWeight="700" fill="#ccfbf1">AUDIT</text>
        <text x={AUDIT.x} y={PIPE_Y + 8} textAnchor="middle" fontSize="8.5" fill="#8e9ab4">{view.audit.suiteAuditId ? 'suite recorded' : 'no suite'}</text>
        <text x={AUDIT.x} y={PIPE_Y + 21} textAnchor="middle" fontSize="8.5" fill="#8e9ab4">
          {view.audit.lifetimeRecords === null ? 'records n/a' : `${view.audit.lifetimeRecords} records`}
        </text>
      </g>

      {/* Recorded-test marker (playback only) */}
      {markerX !== null && (
        <g transform={`translate(${markerX} ${PIPE_Y})`}>
          <circle r="10" fill="#10B981" opacity="0.18" />
          <rect x="-6" y="-6" width="12" height="12" rx="3" fill="#06201a" stroke="#6ee7b7" strokeWidth="1.5" />
        </g>
      )}

      {/* Prohibited tools: denied for every agent */}
      {pathways.denied.length > 0 && (
        <path d="M 170 384 L 290 384" fill="none" stroke="#f87171" strokeOpacity="0.5" strokeDasharray="4 6" />
      )}
      {pathways.denied.map((t, i) => {
        const g = deny(i)
        return (
          <g key={t}>
            <rect x={g.x - g.w / 2} y={g.y} width={g.w} height="22" rx="6" fill="#1f0b0d" stroke="#f87171" strokeOpacity="0.7" />
            <text x={g.x} y={g.y + 15} textAnchor="middle" fontSize="8.5" fill="#fecaca" fontFamily="ui-monospace, monospace">{t}</text>
          </g>
        )
      })}
      <text x="20" y="380" fontSize="10.5" fontWeight="700" fill="#fca5a5">Denied for all agents</text>
      <text x="20" y="395" fontSize="9" fill="#8e9ab4">ToolRegistry prohibited list</text>
      <text x="450" y="462" textAnchor="middle" fontSize="10" fill="#8e9ab4">
        {view.hasSuite ? 'Recorded controlled-suite decisions · not real-world attack detection' : 'Policy only · no controlled suite run in this session'}
      </text>
    </svg>
  )
}

export default function DefenceCentre({ view, active }) {
  const reducedMotion = usePrefersReducedMotion()
  const { state, progressRef, actions } = usePlayback(view.timeline, { reducedMotion })
  const progress = useFrameProgress(progressRef, state.playing && active, reducedMotion)
  useAutoPause(active, state, actions)
  const idx = Math.min(state.stageIndex, Math.max(0, view.timeline.length - 1))
  const current = view.timeline[idx]
  const cp = current ? view.checkpoints[current.id] : null

  return (
    <>
      <CentreSvg view={view} idx={idx} finished={state.finished} progress={state.finished ? 1 : progress} paused={!active} />
      <div className="qvx-checks">
        {CHECKPOINTS.map((c) => (
          <StatusBadge key={c.id} kind={STATE_KIND[view.checkpoints[c.id].state]}>
            {c.title}: {view.checkpoints[c.id].state === 'no_evidence' ? 'no evidence' : `${view.checkpoints[c.id].passed}/${view.checkpoints[c.id].total}`}
          </StatusBadge>
        ))}
        {view.checkpoints.unclassified.total > 0 && <StatusBadge kind="warning">{view.checkpoints.unclassified.total} unclassified tests</StatusBadge>}
      </div>
      {view.timeline.length > 0 ? (
        <>
          <div className="qvx-caption" aria-live="polite">
            <h3>{state.finished ? 'All checkpoints' : `Checkpoint ${idx + 1} / ${view.timeline.length} · ${current?.title}`}</h3>
            <p>{state.finished ? view.label : current?.text}</p>
          </div>
          <div className="mt-3">
            <StepControls count={view.timeline.length} state={state} actions={actions} reducedMotion={reducedMotion} titles={view.timeline.map((t) => t.title)} />
          </div>
          {cp && !state.finished && (
            <ul className="qvm2-rows" aria-label={`Recorded tests at ${current.title}`}>
              {cp.rows.map((r) => (
                <li key={r.id || r.category}>
                  <span>{r.category}</span>
                  <StatusBadge kind={(DECISIONS[r.decision] || UNKNOWN_DECISION).kind}>{(DECISIONS[r.decision] || UNKNOWN_DECISION).label}</StatusBadge>
                  <span className="qvm2-expected">expected {(DECISIONS[r.expected] || UNKNOWN_DECISION).label.toLowerCase()}</span>
                  <StatusBadge kind={r.passed ? 'verified' : 'failed'}>{r.passed ? 'matched' : 'did not match'}</StatusBadge>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <div className="qvx-caption"><p>{view.label}</p></div>
      )}
    </>
  )
}
