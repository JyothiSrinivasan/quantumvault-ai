/**
 * AI agent command centre (Step 32).
 *
 * The evidence-flow graph is a DECORATIVE illustration of the pipeline in
 * services/agent_orchestrator.py; its moving dots do not represent live
 * activity. The agent cards show recorded facts only: allowlisted tools
 * (/audit/permissions) and the last recorded AGENT_EXECUTION. The backend
 * exposes no live telemetry, so no agent is described as idle or active.
 */

import React, { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Radio } from 'lucide-react'

import { SECTION, TELEMETRY_NOTE, agentRoster, freshness, parseEventWindow, parseSummary, resourceError, sectionState } from './dashboardModel.js'
import { Source, StateBlock, Tone } from './DashUi.jsx'
import { useReveal } from './useReveal.js'
import ArtImage from './ArtImage.jsx'

const W = 140
const H = 34
const NODES = {
  tls: { x: 80, y: 80, label: 'TLS evidence', kind: 'evidence' },
  bench: { x: 80, y: 175, label: 'Benchmark evidence', kind: 'evidence' },
  crypto: { x: 280, y: 45, label: 'Cryptography Analyst', kind: 'agent' },
  threat: { x: 280, y: 120, label: 'Threat Analyst', kind: 'agent' },
  perf: { x: 280, y: 195, label: 'Performance Analyst', kind: 'agent' },
  advisor: { x: 480, y: 120, label: 'Migration Advisor', kind: 'agent' },
  human: { x: 670, y: 120, label: 'Human approval gate', kind: 'human' },
}
const EDGES = [['tls', 'crypto'], ['tls', 'threat'], ['bench', 'perf'], ['crypto', 'advisor'], ['threat', 'advisor'], ['perf', 'advisor'], ['advisor', 'human']]

function edgePath(a, b) {
  const s = NODES[a]
  const t = NODES[b]
  const x1 = s.x + W / 2
  const x2 = t.x - W / 2
  const mx = (x1 + x2) / 2
  return `M${x1},${s.y} C${mx},${s.y} ${mx},${t.y} ${x2},${t.y}`
}

function FlowGraph({ animate }) {
  return (
    <figure className="qvd-flow">
      <svg viewBox="0 0 760 230" className="qvd-flow-svg" aria-hidden="true">
        {EDGES.map(([a, b]) => (
          <path key={`${a}-${b}`} d={edgePath(a, b)} className="qvd-flow-edge" />
        ))}
        {animate && EDGES.map(([a, b], i) => (
          <circle key={`dot-${a}-${b}`} r="3" className={`qvd-flow-dot ${b === 'human' ? 'is-gate' : ''}`}>
            <animateMotion dur={`${2.6 + (i % 3) * 0.4}s`} begin={`${(i * 0.37).toFixed(2)}s`} repeatCount="indefinite" path={edgePath(a, b)} />
          </circle>
        ))}
        {Object.entries(NODES).map(([id, nd]) => (
          <g key={id} className={`qvd-flow-node is-${nd.kind}`}>
            <rect x={nd.x - W / 2} y={nd.y - H / 2} width={W} height={H} rx="9" />
            <text x={nd.x} y={nd.y + 4} textAnchor="middle">{nd.label}</text>
          </g>
        ))}
      </svg>
      <figcaption className="qvd-flow-caption">
        Decorative animation of the evidence pipeline. The moving dots do not show live activity.
        Agents read evidence only through allowlisted tools; only a human can approve a migration.
      </figcaption>
    </figure>
  )
}

const outcomeTone = (o) => (o === 'SUCCESS' ? 'ok' : o ? 'bad' : 'neutral')

export default function AgentCommandCentre({ resources: r, now, reducedMotion, manifest }) {
  const [ref, cls] = useReveal()
  const agentWin = useMemo(() => (r.agentEvents.status === 'ok' ? parseEventWindow(r.agentEvents.data, 'AGENT_EXECUTION') : null), [r.agentEvents])
  const summary = useMemo(() => (r.summary.status === 'ok' ? parseSummary(r.summary.data) : null), [r.summary])
  const roster = useMemo(() => agentRoster({
    permissions: r.permissions.status === 'ok' ? r.permissions.data : null,
    agentWindow: agentWin,
    summary,
  }), [r.permissions, agentWin, summary])

  // Permissions and history fail independently; the cards show whichever is available.
  const loading = sectionState([r.permissions, r.agentEvents], { parsed: { ok: true } }) === SECTION.LOADING
  const errors = [resourceError(r.permissions, 'GET /audit/permissions'), resourceError(r.agentEvents, 'GET /audit/events (agents)')].filter(Boolean)

  return (
    <section ref={ref} className={`qvd-section qvd-cinematic ${cls}`} aria-labelledby="qvd-agents-title">
      <div className="qvd-section-backdrop" aria-hidden="true">
        <ArtImage manifest={manifest} id="section-agents" sizes="100vw" className="qvd-art-fill"
          fallback={<div className="qvd-atmo qvd-atmo-agents" />} />
      </div>
      <div className="qvd-section-head">
        <p className="qvd-eyebrow">AI command centre</p>
        <h2 id="qvd-agents-title" className="qvd-h2">Four agents, one human decision</h2>
      </div>

      <p className="qvd-telemetry" role="note"><Radio size={14} aria-hidden="true" /> {TELEMETRY_NOTE}. Each card shows the last recorded execution.</p>

      <FlowGraph animate={!reducedMotion} />

      {loading && <StateBlock state={SECTION.LOADING} compact />}
      {!loading && errors.length > 0 && <StateBlock state={SECTION.UNAVAILABLE} errors={errors} compact />}

      {!loading && (
        <ul className="qvd-agents">
          {roster.agents.map((a) => (
            <li key={a.id} className="qvd-agent">
              <h3 className="qvd-agent-name">{a.name}</h3>
              <p className="qvd-agent-id">{a.id}</p>
              {a.last ? (
                <dl>
                  <div className="qvd-row"><dt>Last recorded</dt><dd>{freshness(a.last.timestamp, now).label}</dd></div>
                  <div className="qvd-row"><dt>Outcome</dt><dd><Tone tone={outcomeTone(a.last.outcome)}>{a.last.outcome || 'Not recorded'}</Tone></dd></div>
                </dl>
              ) : (
                <p className="qvd-agent-note">{a.note}</p>
              )}
              {a.tools ? (
                <ul className="qvd-tools" aria-label={`Tools allowed for ${a.name}`}>
                  {a.tools.length ? a.tools.map((t) => <li key={t}>{t}</li>) : <li>No tools allowed</li>}
                </ul>
              ) : (
                <p className="qvd-agent-note">{roster.permissionsAvailable ? 'Not in the permission matrix.' : 'Permissions unavailable.'}</p>
              )}
            </li>
          ))}
        </ul>
      )}

      <Source>
        GET /audit/permissions{roster.policy ? ` · policy ${roster.policy}` : ''} · AGENT_EXECUTION records
        {roster.historyAvailable ? ` (${roster.complete ? 'all recorded' : `latest ${agentWin.limit}`})` : ''}
        {' · '}<Link to="/agents" className="qvd-inline-link">Run an investigation</Link>
      </Source>
    </section>
  )
}
