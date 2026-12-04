
import React, { useEffect, useMemo, useState } from 'react'

import {
  BrainCircuit,
  ShieldCheck,
  ShieldAlert,
  LockKeyhole,
  Activity,
  Database,
  Download,
  Play,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  UserCheck,
  ClipboardCheck,
} from 'lucide-react'

import { agentsApi } from '../api/agentsApi'
import { auditApi } from '../api/auditApi'
import { useMonitorStore } from '../store/useMonitorStore'
import { performedRetries } from '../components/agentMetrics.js'
import LabShell from '../components/LabShell/LabShell.jsx'
import Stage from '../components/LabShell/Stage.jsx'
import StatusBadge from '../components/LabShell/StatusBadge.jsx'
import CommandCentre from '../components/AgentLab/CommandCentre.jsx'
import {
  ANALYSTS,
  CHECK_KIND,
  checkpoints,
  classifyExecution,
  investigationView,
} from '../components/AgentLab/agentModel.js'

const ICONS = {
  crypto_analyst: LockKeyhole,
  threat_analyst: ShieldAlert,
  performance_analyst: Activity,
  migration_advisor: BrainCircuit,
}

// Names and roles come from the command-centre model (one source of truth).
const AGENTS = ANALYSTS.map(a => ({
  id: a.id,
  name: a.name,
  icon: ICONS[a.id],
  description: a.role,
}))

const EXPERIMENT_LABELS = {
  classical: 'Classical TLS',
  hybrid: 'Hybrid Post-Quantum TLS',
  hostname_mismatch: 'Hostname Mismatch',
  untrusted_ca: 'Untrusted Certificate Authority',
  group_mismatch: 'Key Exchange Group Mismatch',
  signature_mismatch: 'Signature Algorithm Mismatch',
}

const PANEL =
  'bg-navy-light border border-navy-mid rounded-xl p-5'

function formatValue(value) {
  if (value === null || value === undefined) {
    return 'Not available'
  }

  if (typeof value === 'object') {
    return JSON.stringify(value, null, 2)
  }

  return String(value)
}

function Field({ label, value }) {
  return (
    <div className="py-2 border-b border-gray-800 last:border-0">
      <p className="text-xs text-gray-500 mb-1">
        {label.replaceAll('_', ' ')}
      </p>
      <p className="text-sm text-gray-200 break-words whitespace-pre-wrap leading-relaxed">
        {formatValue(value)}
      </p>
    </div>
  )
}

function Metric({ label, value, color = 'text-cyan-qv' }) {
  return (
    <div className={PANEL}>
      <p className="text-xs text-gray-400">{label}</p>
      <p className={`text-2xl font-bold mt-2 ${color}`}>
        {value}
      </p>
    </div>
  )
}

function AgentCard({ agent, data, verification }) {
  const Icon = agent.icon
  const security = data?.security_events_summary
  const execution = classifyExecution(data)
  const checks = data ? checkpoints(agent.id, data) : []

  return (
    <div className={PANEL}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex gap-3">
          <Icon className="text-violet w-6 h-6 shrink-0" />

          <div>
            <h3 className="font-semibold">{agent.name}</h3>
            <p className="text-xs text-gray-500 mt-1">
              {agent.description}
            </p>
          </div>
        </div>

        <span className="text-xs font-bold text-gray-300">
          {data?.status || 'IDLE'}
        </span>
      </div>

      {data && (
        <>
          <div className="mt-4 bg-navy rounded-lg p-3">
            <p className="text-xs text-gray-500">
              Execution mode
            </p>

            <div className="mt-1 flex flex-wrap items-center gap-2">
              <StatusBadge kind={execution.kind}>{execution.label}</StatusBadge>
              <span className="text-[11px] text-gray-500 font-mono break-all">{data.mode}</span>
            </div>
            <p className="text-[11px] text-gray-400 mt-1.5">{execution.text}</p>

            <div className="grid grid-cols-2 gap-3 mt-3">
              <Field label="Attempts" value={data.attempts} />
              <Field
                label="Duration"
                value={
                  data.execution_ms == null
                    ? null
                    : `${(data.execution_ms / 1000).toFixed(2)}s`
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 mt-3 text-center">
            <div>
              <p className="text-lg text-cyan-qv">
                {security?.security_event_count ?? 0}
              </p>
              <p className="text-xs text-gray-500">Events</p>
            </div>

            <div>
              <p className="text-lg text-red-400">
                {security?.blocked_count ?? 0}
              </p>
              <p className="text-xs text-gray-500">Blocked</p>
            </div>

            <div>
              <p className="text-lg text-yellow-400">
                {performedRetries({
                  attempts: data.attempts,
                  retryCount: security?.retry_count,
                })}
              </p>
              <p className="text-xs text-gray-500">Retries performed</p>
            </div>
          </div>

          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-cyan-qv">
              Guardrail and tool-authorization checkpoints
            </summary>
            <p className="text-[11px] text-gray-500 mt-2">
              Inferred from the recorded status and mode using the agent
              execution contract; individual guardrail events are not
              returned by this endpoint.
            </p>
            <ul className="mt-2 space-y-1.5">
              {checks.map(c => (
                <li key={c.id} className="flex flex-wrap items-start gap-2 text-xs">
                  <StatusBadge kind={CHECK_KIND[c.state]}>{c.title}</StatusBadge>
                  <span className="text-gray-400">{c.text}</span>
                </li>
              ))}
            </ul>
          </details>

          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-cyan-qv">
              Inspect agent findings
            </summary>

            <div className="mt-2">
              {Object.entries(data.output || {}).map(
                ([key, value]) => (
                  <Field key={key} label={key} value={value} />
                )
              )}

              {!data.output && (
                <Field label="Reason" value={data.reason} />
              )}

              <Field label="Model" value={data.model} />
              <Field
                label="Execution ID"
                value={data.execution_id}
              />
              <Field
                label="Audit log ID"
                value={data.audit_log_id}
              />
            </div>
          </details>

          {verification && (
            <p
              className={`mt-3 text-xs ${
                verification.verified
                  ? 'text-green-400'
                  : 'text-red-400'
              }`}
            >
              {verification.verified
                ? 'Audit record verified'
                : verification.reason || 'Audit verification failed'}
            </p>
          )}
        </>
      )}
    </div>
  )
}

export default function AgentsPage() {
  const [catalogue, setCatalogue] = useState(null)
  const [experiment, setExperiment] = useState('classical')
  const [authentication, setAuthentication] = useState('rsa')

  const [running, setRunning] = useState(false)
  const [result, setResult] = useState(null)
  const [failure, setFailure] = useState(null)
  const [error, setError] = useState('')
  const [catalogueError, setCatalogueError] = useState('')

  const [verifying, setVerifying] = useState(false)
  const [verification, setVerification] = useState({})

  const addAgentTimeline = useMonitorStore(
    state => state.addAgentTimeline
  )

  useEffect(() => {
    let active = true

    agentsApi.getExperiments()
      .then(data => {
        if (active) setCatalogue(data)
      })
      .catch(err => {
        if (active) setCatalogueError(err.message)
      })

    return () => {
      active = false
    }
  }, [])

  async function runInvestigation() {
    if (running || verifying || !catalogue) return

    setRunning(true)
    setResult(null)
    setFailure(null)
    setError('')
    setVerification({})

    try {
      const data = await agentsApi.investigate(
        experiment,
        authentication,
        180
      )

      setResult(data)

      addAgentTimeline({
        investigation_id: data.investigation_id,
        session_id: data.session_id,
        created_at: data.created_at,
        agent_results: data.agent_results,
        security_events_summary: data.security_events_summary,
      })

    } catch (err) {
      setError(err.message)
      // A failed investigation (HTTP 422) carries its recorded step log.
      setFailure(Array.isArray(err.detail?.step_log) ? err.detail : null)
    } finally {
      setRunning(false)
    }
  }

  async function verifyEvidence() {
    if (!result || verifying || running) return

    setVerifying(true)
    setVerification({})

    const checks = {}

    const verify = async (key, id, predicate) => {
      if (!id) {
        checks[key] = {
          verified: false,
          reason: 'Audit reference missing',
        }
        return
      }

      try {
        const event = await auditApi.getEvent(id)

        const verified =
          event?.log_id === id && predicate(event)

        checks[key] = {
          verified,
          reason: verified
            ? ''
            : 'Audit metadata does not match',
        }
      } catch (err) {
        checks[key] = {
          verified: false,
          reason: err.message,
        }
      }
    }

    try {
      const provenance = result.evidence_provenance || {}

      await verify(
        'tls',
        provenance.tls?.audit_log_id,
        event =>
          event.event_type === 'TLS_EVIDENCE_RECORDED' &&
          event.actor === 'orchestrator' &&
          event.session_id === result.session_id &&
          event.outcome === 'SUCCESS'
      )

      for (const agent of AGENTS) {
        const data = result.agent_results?.[agent.id]

        if (!data?.execution_id) continue

        await verify(
          agent.id,
          data.audit_log_id,
          event =>
            event.event_type === 'AGENT_EXECUTION' &&
            event.actor === agent.id &&
            event.session_id === result.session_id &&
            event.outcome === data.status &&
            provenance.agent_audit_log_ids?.[agent.id] ===
              data.audit_log_id
        )
      }

      for (const benchmark of provenance.benchmarks || []) {
        await verify(
          `benchmark_${benchmark.algorithm}`,
          benchmark.audit_log_id,
          event =>
            event.event_type === 'CRYPTO_BENCHMARK' &&
            event.outcome === 'SUCCESS'
        )
      }

      setVerification(checks)

    } finally {
      setVerifying(false)
    }
  }

  function exportEvidence() {
    if (!result) return

    const evidence = {
      investigation: result,
      audit_verification: verification,
      exported_at: new Date().toISOString(),
    }

    const blob = new Blob(
      [JSON.stringify(evidence, null, 2)],
      { type: 'application/json' }
    )

    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')

    link.href = url
    link.download =
      `quantumvault-investigation-${result.investigation_id}.json`

    document.body.appendChild(link)
    link.click()
    link.remove()

    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  // Command-centre view: recorded playback of a completed (or failed)
  // investigation only. Nothing is animated while the request runs.
  const centre = useMemo(
    () => investigationView({ result, failure, running }),
    [result, failure, running]
  )

  const agentResults = result?.agent_results || {}
  const agentValues = Object.values(agentResults)

  const completed = agentValues.filter(
    agent => agent.status === 'SUCCESS'
  ).length

  const liveCount = agentValues.filter(
    agent => agent.mode === 'LIVE_LOCAL_LLM'
  ).length

  const fallbackCount = agentValues.filter(
    agent => agent.mode === 'DETERMINISTIC_FALLBACK'
  ).length

  const securityEvents = agentValues.reduce(
    (total, agent) =>
      total +
      (agent.security_events_summary?.security_event_count || 0),
    0
  )

  const blockedEvents = agentValues.reduce(
    (total, agent) =>
      total +
      (agent.security_events_summary?.blocked_count || 0),
    0
  )

  const recommendation = result?.migration_recommendation
  const provenance = result?.evidence_provenance

  const verificationValues = Object.values(verification)
  const verifiedCount = verificationValues.filter(
    item => item.verified
  ).length

  return (
    <LabShell
      moduleId="agents"
      intro="Four specialised analysts investigate one real local TLS experiment under guardrails, tool authorization and a human-approval checkpoint. The command centre replays the recorded results; it does not show live telemetry."
      chips={<>
        <span className="qvx-chip">LIVE LOCAL LABORATORY</span>
        <span className="qvx-chip">Recorded evidence playback</span>
        <span className="qvx-chip">Human approval required</span>
      </>}
    >
    <div className="qvx-legacy text-white p-4 md:p-8">

      <div className="max-w-7xl mx-auto">

        <section className={`${PANEL} mb-6`}>
          <h2 className="text-violet font-semibold mb-4">
            Investigation Configuration
          </h2>

          {catalogueError && (
            <p className="text-red-400 text-sm mb-4" role="alert">
              {catalogueError}
            </p>
          )}

          {!catalogue && !catalogueError && (
            <p className="text-gray-400 text-sm mb-4">
              Loading experiment catalogue...
            </p>
          )}

          <div className="grid md:grid-cols-2 gap-4">
            <label className="text-sm text-gray-400">
              TLS experiment

              <select
                value={experiment}
                disabled={running || verifying || !catalogue}
                onChange={e => setExperiment(e.target.value)}
                className="block w-full bg-navy border border-gray-700 rounded-lg p-3 mt-2 text-white"
              >
                {(catalogue?.experiments || []).map(item => (
                  <option key={item} value={item}>
                    {EXPERIMENT_LABELS[item] || item}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-sm text-gray-400">
              Authentication profile

              <select
                value={authentication}
                disabled={running || verifying || !catalogue}
                onChange={e => setAuthentication(e.target.value)}
                className="block w-full bg-navy border border-gray-700 rounded-lg p-3 mt-2 text-white"
              >
                {(catalogue?.authentication_profiles || []).map(
                  profile => (
                    <option key={profile.id} value={profile.id}>
                      {profile.label} - {profile.authentication_type}
                    </option>
                  )
                )}
              </select>
            </label>
          </div>

          <button
            type="button"
            disabled={running || verifying || !catalogue}
            onClick={runInvestigation}
            className="mt-5 flex items-center justify-center gap-2 bg-violet/20 border border-violet/60 text-violet-light rounded-lg px-5 py-3 font-semibold disabled:opacity-50"
          >
            {running ? (
              <Loader2
                size={18}
                className="motion-safe:animate-spin"
              />
            ) : (
              <Play size={18} />
            )}

            {running
              ? 'Investigation in progress...'
              : 'Launch AI Investigation'}
          </button>

          {error && (
            <div
              role="alert"
              className="mt-4 border border-red-500/40 bg-red-500/10 text-red-400 rounded-lg p-3 text-sm"
            >
              {error}
            </div>
          )}
        </section>

        <Stage
          title="Multi-agent command centre"
          kind={centre.stageKind}
          fullscreen
          note="Execution modes, checkpoints, findings and audit references below come from the recorded agent results."
        >
          {({ active }) => (
            <CommandCentre view={centre} active={active} running={running} />
          )}
        </Stage>

        <p className="text-center text-xs text-gray-400" role="status">
          {running
            ? 'Investigation running. Awaiting backend results.'
            : result
              ? 'Backend execution results received.'
              : failure
                ? 'The investigation stopped safely. Its recorded step log is shown above.'
                : 'Awaiting investigation request.'}
        </p>

        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 my-6">
          <Metric
            label="Agents completed"
            value={result ? `${completed}/4` : '--'}
          />

          <Metric
            label="Investigation time"
            value={
              result
                ? `${(result.elapsed_ms / 1000).toFixed(2)}s`
                : '--'
            }
          />

          <Metric
            label="Live LLM outputs"
            value={result ? liveCount : '--'}
            color="text-green-400"
          />

          <Metric
            label="Validated fallbacks"
            value={result ? fallbackCount : '--'}
            color="text-yellow-400"
          />
        </section>

        <section className="grid md:grid-cols-2 gap-4 mb-6">
          {AGENTS.map(agent => (
            <AgentCard
              key={agent.id}
              agent={agent}
              data={agentResults[agent.id]}
              verification={verification[agent.id]}
            />
          ))}
        </section>

        {result && (
          <>
            <section className={`${PANEL} mb-6`}>
              <div className="flex items-center gap-2 mb-4">
                <ShieldCheck className="text-cyan-qv" />
                <h2 className="font-semibold text-cyan-qv">
                  AI Security Activity
                </h2>
              </div>

              <div className="grid grid-cols-2 gap-4 mb-5">
                <Metric
                  label="Security events"
                  value={securityEvents}
                />
                <Metric
                  label="Validation blocks"
                  value={blockedEvents}
                  color="text-red-400"
                />
              </div>

              {AGENTS.map(agent => {
                const summary =
                  agentResults[agent.id]?.security_events_summary

                const count = summary?.security_event_count || 0
                const blocked = summary?.blocked_count || 0

                return (
                  <div key={agent.id} className="mb-4">
                    <div className="flex justify-between text-sm mb-2">
                      <span>{agent.name}</span>
                      <span className="text-gray-400">
                        {blocked} blocked / {count} events
                      </span>
                    </div>

                    <div className="h-3 rounded-full bg-gray-800 overflow-hidden flex">
                      <div
                        className="bg-red-500"
                        style={{
                          width: `${count ? blocked / count * 100 : 0}%`,
                        }}
                      />
                      <div
                        className="bg-violet"
                        style={{
                          width: `${count ? (count - blocked) / count * 100 : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                )
              })}

              <p className="text-xs text-gray-500">
                Validation blocks are security-control events,
                not necessarily cyberattacks.
              </p>
            </section>

            {recommendation && (
              <section className={`${PANEL} mb-6`}>
                <div className="flex items-center gap-2 mb-4">
                  <BrainCircuit className="text-violet" />
                  <h2 className="text-violet font-semibold">
                    Migration Intelligence
                  </h2>
                </div>

                <h3 className="text-xl font-bold text-cyan-qv">
                  {recommendation.primary_action?.replaceAll('_', ' ')}
                </h3>

                <p className="text-sm text-gray-300 mt-3 leading-relaxed">
                  {recommendation.migration_summary}
                </p>

                <div className="grid md:grid-cols-2 gap-4 mt-4">
                  <Field
                    label="Authentication assessment"
                    value={recommendation.auth_action}
                  />

                  <Field
                    label="Performance acceptable"
                    value={recommendation.performance_acceptable}
                  />

                  <Field
                    label="Migration urgency"
                    value={recommendation.migration_urgency}
                  />

                  <Field
                    label="Recommended algorithm"
                    value={recommendation.recommended_algorithm}
                  />
                </div>

                <div className="mt-4 flex gap-3 items-center border border-yellow-500/30 bg-yellow-500/10 rounded-lg p-4">
                  <UserCheck className="text-yellow-400 shrink-0" />

                  <div>
                    <p className="text-yellow-400 font-semibold text-sm">
                      Human approval required: {
                        String(recommendation.requires_human_approval)
                      }
                    </p>

                    <p className="text-xs text-gray-400 mt-1">
                      This investigation does not modify TLS configuration.
                    </p>
                  </div>
                </div>

                <details className="mt-4">
                  <summary className="cursor-pointer text-sm text-cyan-qv">
                    Verification, rollback and limitations
                  </summary>

                  <Field
                    label="Verification step"
                    value={recommendation.verification_step}
                  />

                  <Field
                    label="Rollback step"
                    value={recommendation.rollback_step}
                  />

                  <Field
                    label="Disclaimer"
                    value={recommendation.disclaimer}
                  />
                </details>
              </section>
            )}

            <section className={`${PANEL} mb-6`}>
              <div className="flex items-center gap-2 mb-4">
                <Database className="text-cyan-qv" />
                <h2 className="text-cyan-qv font-semibold">
                  Evidence Provenance
                </h2>
              </div>

              <Field
                label="Investigation ID"
                value={result.investigation_id}
              />

              <Field
                label="Session ID"
                value={result.session_id}
              />

              <details open className="mt-4">
                <summary className="cursor-pointer text-violet text-sm">
                  TLS connection evidence
                </summary>

                {Object.entries(provenance?.tls || {}).map(
                  ([key, value]) => (
                    <Field key={key} label={key} value={value} />
                  )
                )}
              </details>

              <details className="mt-4">
                <summary className="cursor-pointer text-violet text-sm">
                  Benchmark evidence references
                </summary>

                {(provenance?.benchmarks || []).map(benchmark => (
                  <div
                    key={benchmark.algorithm}
                    className="mt-3 bg-navy rounded-lg p-3"
                  >
                    {Object.entries(benchmark).map(([key, value]) => (
                      <Field key={key} label={key} value={value} />
                    ))}
                  </div>
                ))}
              </details>

              <details className="mt-4">
                <summary className="cursor-pointer text-violet text-sm">
                  Investigation step log
                </summary>

                <pre className="mt-3 text-xs text-gray-400 whitespace-pre-wrap break-all">
                  {JSON.stringify(result.step_log || [], null, 2)}
                </pre>
              </details>

              <div className="flex flex-wrap gap-3 mt-5">
                <button
                  onClick={verifyEvidence}
                  disabled={verifying || running}
                  className="flex items-center gap-2 border border-cyan-qv/40 text-cyan-qv px-4 py-2 rounded-lg text-sm disabled:opacity-50"
                >
                  {verifying ? (
                    <Loader2
                      size={16}
                      className="motion-safe:animate-spin"
                    />
                  ) : (
                    <ClipboardCheck size={16} />
                  )}

                  {verifying
                    ? 'Verifying audit records...'
                    : 'Verify Evidence References'}
                </button>

                <button
                  onClick={exportEvidence}
                  disabled={verifying}
                  className="flex items-center gap-2 border border-violet/40 text-violet-light px-4 py-2 rounded-lg text-sm disabled:opacity-50"
                >
                  <Download size={16} />
                  Export JSON
                </button>
              </div>

              {verificationValues.length > 0 && (
                <div className="mt-5 bg-navy rounded-lg p-4">
                  <p className="font-semibold text-sm mb-3">
                    {verifiedCount}/{verificationValues.length}
                    {' '}audit references verified
                  </p>

                  {Object.entries(verification).map(([key, item]) => (
                    <div key={key} className="flex gap-2 py-2 text-sm">
                      {item.verified ? (
                        <CheckCircle2
                          size={16}
                          className="text-green-400 shrink-0"
                        />
                      ) : (
                        <AlertTriangle
                          size={16}
                          className="text-red-400 shrink-0"
                        />
                      )}

                      <span>
                        {key.replaceAll('_', ' ')}
                        {!item.verified && `: ${item.reason}`}
                      </span>
                    </div>
                  ))}

                  <p className="text-xs text-gray-500 mt-3">
                    Verification checks audit record identifiers
                    and metadata, not tamper-proof integrity or
                    every underlying benchmark measurement.
                  </p>
                </div>
              )}
            </section>
          </>
        )}

        <footer className="border-t border-gray-800 pt-5 text-xs text-gray-500">
          QuantumVault AI is a controlled educational security
          laboratory. Results do not establish production readiness
          or complete quantum resistance.
        </footer>

      </div>
    </div>
    </LabShell>
  )
}
