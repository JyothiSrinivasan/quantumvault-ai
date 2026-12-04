/**
 * QuantumVault AI — AI Investigation command centre model (pure; Step 32B).
 *
 * Everything here is derived from a COMPLETED investigation response
 * (POST /agents/investigate) or from the 422 failure detail
 * ({ error, reason, step_log }). The backend streams no live telemetry, so:
 *   - nothing animates as "in progress" while the request is running;
 *   - after completion the command centre is a RECORDED EVIDENCE PLAYBACK of
 *     the backend step log, in recorded order. Stage durations are a fixed
 *     viewing pace, not the recorded timing (which is shown as elapsed_ms);
 *   - guardrail and tool-authorization checkpoints are inferred from the
 *     recorded status and mode using the BaseAgent / orchestrator contract
 *     (a validated result can only exist after those checks passed). They
 *     are labelled as inferred, never as observed events.
 */

import { performedRetries } from '../agentMetrics.js'

/** The four analysts, in orchestrator order, with their fixed tools. */
export const ANALYSTS = Object.freeze([
  {
    id: 'crypto_analyst', name: 'Cryptography Analyst', short: 'Cryptography', motif: 'lattice',
    tool: 'read_tls_evidence', steps: ['CRYPTO_ANALYST'],
    role: 'Classifies key establishment and authentication from the recorded TLS evidence.',
  },
  {
    id: 'threat_analyst', name: 'Threat Intelligence Analyst', short: 'Threat intelligence', motif: 'radar',
    tool: 'read_tls_evidence', steps: ['THREAT_ANALYST'],
    role: 'Assesses quantum key-exchange risk, authentication risk and the recommended action.',
  },
  {
    id: 'performance_analyst', name: 'Performance Analyst', short: 'Performance', motif: 'pulse',
    tool: 'read_benchmark_evidence', steps: ['BENCHMARK_EVIDENCE', 'PERF_ANALYST'],
    role: 'Evaluates migration overhead from a comparable recorded benchmark set.',
  },
  {
    id: 'migration_advisor', name: 'Migration Advisor', short: 'Migration', motif: 'pathways',
    tool: 'read_migration_policy', steps: ['MIGRATION_ADVISOR', 'APPROVAL_GATE'],
    role: 'Produces the migration recommendation. It cannot approve or execute a migration.',
  },
])

export const analystById = (id) => ANALYSTS.find((a) => a.id === id) || null

/**
 * Execution modes. `status` is the only status the backend pairs with the
 * mode; any other pairing is reported as INCONSISTENT, never trusted.
 */
export const EXECUTION_MODES = Object.freeze({
  LIVE_LOCAL_LLM: { status: 'SUCCESS', label: 'Live local LLM execution', kind: 'verified',
    text: 'The local model produced an output that passed output and evidence validation.' },
  DETERMINISTIC_FALLBACK: { status: 'SUCCESS', label: 'Deterministic fallback', kind: 'warning',
    text: 'No model attempt passed validation, so the validated deterministic rules produced the output.' },
  SECURITY_BLOCK: { status: 'BLOCKED', label: 'Blocked execution', kind: 'rejected',
    text: 'A guardrail or tool-authorization check blocked the agent before any model call.' },
  INSUFFICIENT_EVIDENCE: { status: 'SKIPPED', label: 'Skipped execution', kind: 'pending',
    text: 'The agent did not run because the required evidence was not available.' },
  SAFE_FAILURE: { status: 'FAILED', label: 'Failure (safe stop)', kind: 'failed',
    text: 'Neither the model nor the deterministic fallback produced a validated output.' },
})

/**
 * Step 37: the four ways an analysis can be produced. The reason comes from
 * the backend's authoritative `model_inference` field (agent_results[*].
 * security_events_summary.model_inference, or the HNDL analyst summary),
 * never from the attempt count alone.
 */
export const MODEL_INFERENCE = Object.freeze({
  DISABLED: 'DISABLED_BY_DEPLOYMENT',
  ATTEMPTED: 'ATTEMPTED',
  NOT_ATTEMPTED: 'NOT_ATTEMPTED',
  NOT_REQUESTED: 'NOT_REQUESTED',
})

export const DISABLED_ANALYSIS = Object.freeze({
  label: 'Deterministic analysis — live model disabled on this deployment',
  kind: 'pending',
  text: 'No live model inference was attempted. Validated deterministic rules produced this analysis from recorded evidence.',
})

// Historical records without `model_inference` and without a recorded model
// attempt: do not claim either a failed model or a disabled one.
export const DETERMINISTIC_UNSPECIFIED = Object.freeze({
  label: 'Deterministic analysis',
  kind: 'warning',
  text: 'Validated deterministic rules produced this output. The record does not state whether a live model was attempted.',
})

export function modelInferenceOf(data) {
  if (!data || typeof data !== 'object') return null
  const value = data.security_events_summary?.model_inference ?? data.model_inference
  return typeof value === 'string' ? value : null
}

export const NOT_REACHED = Object.freeze({ mode: 'NOT_REACHED', label: 'Not reached', kind: 'pending',
  text: 'The investigation stopped before this agent ran, or no record was returned for it.' })

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Classify one agent result into an execution mode (accuracy-critical). */
export function classifyExecution(data) {
  if (!isObject(data)) return { ...NOT_REACHED }
  const meta = EXECUTION_MODES[data.mode]
  if (!meta) {
    return { mode: 'UNKNOWN', label: 'Unrecognised execution mode', kind: 'warning',
      text: `The backend reported mode ${String(data.mode)}, which this view does not classify.` }
  }
  const fallbackUsed = data.security_events_summary?.fallback_used === true
  const consistent = data.status === meta.status &&
    !(data.mode === 'LIVE_LOCAL_LLM' && fallbackUsed) &&
    !(data.mode === 'DETERMINISTIC_FALLBACK' && data.security_events_summary && !fallbackUsed)
  if (!consistent) {
    return { mode: 'INCONSISTENT', label: 'Inconsistent record', kind: 'warning',
      text: `Status ${String(data.status)} does not match mode ${data.mode}; nothing is claimed for this agent.` }
  }
  if (data.mode === 'DETERMINISTIC_FALLBACK') {
    const inference = modelInferenceOf(data)
    // Case 3: inference intentionally disabled by deployment configuration.
    if (inference === MODEL_INFERENCE.DISABLED) return { mode: data.mode, status: meta.status, reason: 'DISABLED', ...DISABLED_ANALYSIS }
    // Case 2: a model call was made and its output was not accepted.
    if (inference === MODEL_INFERENCE.ATTEMPTED) return { mode: data.mode, reason: 'MODEL_REJECTED', ...meta }
    // Historical record with no stated reason and no recorded attempt.
    if (inference === null && !(Number.isInteger(data.attempts) && data.attempts > 0)) {
      return { mode: data.mode, status: meta.status, reason: 'UNSPECIFIED', ...DETERMINISTIC_UNSPECIFIED }
    }
  }
  return { mode: data.mode, ...meta }
}

/** Numbers recorded for one agent; null when absent. */
export function agentFacts(data) {
  if (!isObject(data)) return null
  const s = data.security_events_summary || {}
  const attempts = Number.isInteger(data.attempts) ? data.attempts : null
  return {
    attempts,
    retries: attempts === null && !Number.isInteger(s.retry_count) ? null
      : performedRetries({ attempts: data.attempts, retryCount: s.retry_count }),
    durationMs: num(data.execution_ms),
    events: Number.isInteger(s.security_event_count) ? s.security_event_count : null,
    blocked: Number.isInteger(s.blocked_count) ? s.blocked_count : null,
    fallbackUsed: s.fallback_used === true,
    model: typeof data.model === 'string' ? data.model : null,
    executionId: data.execution_id || null,
    auditId: data.audit_log_id || null,
    findings: isObject(data.output) ? Object.keys(data.output).length : 0,
    reason: typeof data.reason === 'string' ? data.reason : null,
  }
}

/**
 * Guardrail and tool-authorization checkpoints for one agent, inferred from
 * the recorded status and mode. state: passed | warning | failed | blocked |
 * pending (not reached / not needed) | unresolved (the record does not say).
 */
export function checkpoints(agentId, data) {
  const analyst = analystById(agentId)
  const exec = classifyExecution(data)
  const f = agentFacts(data)
  const tool = analyst?.tool || 'unknown tool'
  const cp = (id, title, state, text) => ({ id, title, state, text })
  const pre = (state, text) => [
    cp('input', 'Input guardrail', state, text),
    cp('tool', `Tool authorization · ${tool}`, state, text),
    cp('evidence', 'Evidence guardrail', state, text),
  ]
  const audit = cp('audit', 'Audit record', f?.auditId ? 'passed' : 'pending',
    f?.auditId ? 'Execution recorded in the audit log.' : 'No audit reference for this agent.')
  const attempts = f?.attempts ?? 0

  switch (exec.mode) {
    case 'LIVE_LOCAL_LLM':
      return [
        ...pre('passed', 'Passed: a validated result is only produced after this check.'),
        cp('model', 'Local model execution', 'passed', `${attempts} model attempt(s); ${f.retries ?? 0} corrective retr${f.retries === 1 ? 'y' : 'ies'} performed.`),
        cp('validation', 'Output and evidence validation', 'passed', 'The final model output passed both validations.'),
        cp('fallback', 'Deterministic fallback', 'pending', 'Not needed.'),
        audit,
      ]
    case 'DETERMINISTIC_FALLBACK':
      if (exec.reason === 'DISABLED') {
        return [
          ...pre('passed', 'Passed: checked before the analysis step.'),
          cp('model', 'Local model execution', 'pending', 'Not attempted: live model inference is disabled on this deployment.'),
          cp('validation', 'Output and evidence validation', 'passed', 'The deterministic result was validated against the recorded evidence.'),
          cp('fallback', 'Deterministic analysis', 'passed', 'Validated deterministic rules produced this analysis.'),
          audit,
        ]
      }
      if (exec.reason === 'UNSPECIFIED') {
        return [
          ...pre('passed', 'Passed: checked before the analysis step.'),
          cp('model', 'Local model execution', 'unresolved', 'The record does not state whether a live model was attempted.'),
          cp('validation', 'Output and evidence validation', 'passed', 'The deterministic result passed validation.'),
          cp('fallback', 'Deterministic analysis', 'passed', 'Deterministic response passed validation.'),
          audit,
        ]
      }
      return [
        ...pre('passed', 'Passed: the agent reached model execution.'),
        cp('model', 'Local model execution', 'warning', `No validated model output after ${attempts} attempt(s).`),
        cp('validation', 'Output and evidence validation', 'warning', 'Model outputs were rejected or unavailable.'),
        cp('fallback', 'Deterministic fallback', 'passed', 'Deterministic response passed validation.'),
        audit,
      ]
    case 'SAFE_FAILURE':
      return [
        ...pre('passed', 'Passed: the agent reached model execution.'),
        cp('model', 'Local model execution', 'warning', `No validated model output after ${attempts} attempt(s).`),
        cp('validation', 'Output and evidence validation', 'failed', 'No output passed validation.'),
        cp('fallback', 'Deterministic fallback', 'failed', 'The fallback did not pass validation; the agent stopped safely.'),
        audit,
      ]
    case 'SECURITY_BLOCK':
      if (!f?.executionId) {
        // Orchestrator-level block (performance evidence failed the guardrail scan).
        return [
          cp('input', 'Input guardrail', 'pending', 'Not reached.'),
          cp('tool', `Tool authorization · ${tool}`, 'unresolved', 'The record does not state this check.'),
          cp('evidence', 'Evidence guardrail', 'blocked', f?.reason || 'Evidence failed security validation.'),
          cp('model', 'Local model execution', 'pending', 'Not reached: no model call was made.'),
          audit,
        ]
      }
      return [
        ...pre('unresolved', 'One of these checks blocked the agent; the record does not say which.'),
        cp('model', 'Local model execution', 'pending', 'Not reached: no model call was made.'),
        audit,
      ]
    case 'INSUFFICIENT_EVIDENCE':
      return [
        cp('tool', `Tool authorization · ${tool}`, 'unresolved', 'The record does not state this check.'),
        cp('evidence', 'Required evidence', 'pending', f?.reason || 'Required evidence unavailable.'),
        cp('model', 'Local model execution', 'pending', 'Skipped: no model call was made.'),
        audit,
      ]
    default:
      return [cp('record', 'Execution record', exec.kind === 'pending' ? 'pending' : 'unresolved', exec.text)]
  }
}

/** Map a checkpoint state to a StatusBadge kind. */
export const CHECK_KIND = Object.freeze({
  passed: 'verified', warning: 'warning', failed: 'failed', blocked: 'rejected', pending: 'pending', unresolved: 'pending',
})

// ─── Recorded timeline (step_log) ────────────────────────────────────────────

const STEP_TITLES = Object.freeze({
  SESSION_INIT: 'Investigation opened',
  INPUT_VALIDATION: 'Input validation',
  TLS_EVIDENCE: 'TLS evidence retrieved',
  AUDIT_WRITE: 'Required audit write',
  CRYPTO_ANALYST: 'Cryptography Analyst',
  THREAT_ANALYST: 'Threat Intelligence Analyst',
  BENCHMARK_EVIDENCE: 'Benchmark evidence',
  PERF_ANALYST: 'Performance Analyst',
  CROSS_VALIDATION: 'Evidence cross-validation',
  MIGRATION_ADVISOR: 'Migration Advisor',
  APPROVAL_GATE: 'Human-approval checkpoint',
  TIMEOUT: 'Investigation timeout',
})

const OUTCOME_KIND = Object.freeze({
  OK: 'verified', ENFORCED: 'verified', MISSING: 'pending', BLOCKED: 'rejected', REJECTED: 'rejected',
  FAILED: 'failed', CONTRADICTORY: 'failed', EXCEEDED: 'failed', VIOLATED: 'failed',
})

const STEP_SECONDS = 3.6

function stepAnalyst(stage) {
  return ANALYSTS.find((a) => a.steps.includes(stage))?.id || null
}

/**
 * Build the playback timeline from the recorded step log. Unknown stages are
 * kept (titled with their raw name) so nothing recorded is hidden.
 */
export function buildTimeline(stepLog) {
  if (!Array.isArray(stepLog)) return []
  return stepLog.filter(isObject).map((s, i) => {
    const stage = typeof s.stage === 'string' ? s.stage : 'UNKNOWN'
    const outcome = typeof s.outcome === 'string' ? s.outcome : 'UNKNOWN'
    return {
      id: `step-${i}`,
      step: Number.isInteger(s.step) ? s.step : i + 1,
      stage,
      outcome,
      kind: OUTCOME_KIND[outcome] || 'warning',
      title: STEP_TITLES[stage] || stage.replaceAll('_', ' ').toLowerCase(),
      text: typeof s.detail === 'string' && s.detail ? s.detail : 'No detail recorded.',
      elapsedMs: num(s.elapsed_ms),
      analyst: stepAnalyst(stage),
      duration: STEP_SECONDS,
    }
  })
}

/**
 * Investigation view model. `result` is a completed response, `failure` the
 * 422 detail of a failed investigation, `running` the request state.
 */
export function investigationView({ result = null, failure = null, running = false } = {}) {
  if (running) {
    return { phase: 'running', stageKind: 'CONCEPTUAL', timeline: [], agents: {}, recorded: false,
      label: 'Investigation running in the backend. No live telemetry is streamed; results appear when it completes.' }
  }
  if (isObject(result)) {
    const agents = {}
    for (const a of ANALYSTS) agents[a.id] = classifyExecution(result.agent_results?.[a.id])
    return { phase: 'completed', stageKind: 'RECORDED', timeline: buildTimeline(result.step_log), agents, recorded: true,
      approvalGate: (result.step_log || []).some((s) => s?.stage === 'APPROVAL_GATE' && s?.outcome === 'ENFORCED'),
      label: 'Recorded evidence playback of the completed investigation (backend step log). Not live telemetry; stage pacing is not to scale.' }
  }
  if (isObject(failure)) {
    const agents = {}
    for (const a of ANALYSTS) agents[a.id] = { ...NOT_REACHED, text: 'The failure response does not include agent records.' }
    return { phase: 'failed', stageKind: 'RECORDED', timeline: buildTimeline(failure.step_log), agents, recorded: true,
      reason: typeof failure.reason === 'string' ? failure.reason : null, approvalGate: false,
      label: 'Recorded playback of the failed investigation (backend step log). Not live telemetry.' }
  }
  return { phase: 'idle', stageKind: 'CONCEPTUAL', timeline: [], agents: {}, recorded: false,
    label: 'Awaiting an investigation. The command centre plays back recorded results only.' }
}

/**
 * State of each analyst node at a playback position. An analyst shows its
 * recorded outcome only once its own step has been reached; before that it
 * is idle. Nothing is shown as partially complete.
 */
export function commandView(view, stageIndex, finished) {
  const timeline = view?.timeline || []
  const reachedIdx = finished ? timeline.length - 1 : Math.min(stageIndex, timeline.length - 1)
  const current = finished ? null : timeline[reachedIdx] || null
  const nodes = {}
  for (const a of ANALYSTS) {
    const own = timeline.map((s, i) => (s.analyst === a.id ? i : -1)).filter((i) => i >= 0)
    const first = own.length ? own[0] : -1
    const reached = first >= 0 && first <= reachedIdx
    const active = Boolean(current && current.analyst === a.id)
    const exec = view?.agents?.[a.id] || NOT_REACHED
    // Without an agent record (failure response), the recorded step outcome is shown.
    const reachedSteps = own.filter((i) => i <= reachedIdx)
    const stepKind = reachedSteps.length ? timeline[reachedSteps[reachedSteps.length - 1]].kind : 'pending'
    const kind = exec.mode === 'NOT_REACHED' ? stepKind : exec.kind
    nodes[a.id] = {
      state: !view?.recorded ? 'idle' : active ? 'active' : reached ? 'done' : 'idle',
      kind: reached && !active ? kind : 'pending',
      exec,
      blocked: reached && (exec.mode === 'SECURITY_BLOCK'),
      skipped: reached && (exec.mode === 'INSUFFICIENT_EVIDENCE'),
      producedFindings: reached && (exec.mode === 'LIVE_LOCAL_LLM' || exec.mode === 'DETERMINISTIC_FALLBACK'),
    }
  }
  const approvalStep = timeline.findIndex((s) => s.stage === 'APPROVAL_GATE')
  return {
    nodes,
    current,
    approvalGate: approvalStep >= 0 && approvalStep <= reachedIdx ? timeline[approvalStep].kind : 'pending',
    crossValidation: Boolean(current && current.stage === 'CROSS_VALIDATION'),
  }
}

/** Evidence transfer for the current step: direction and whether it may carry findings. */
export function transferFor(step, node) {
  if (!step || !step.analyst || !node) return null
  if (node.exec.mode === 'INSUFFICIENT_EVIDENCE' || step.outcome === 'MISSING') return { to: step.analyst, phase: 'none' }
  if (node.exec.mode === 'SECURITY_BLOCK' || step.outcome === 'BLOCKED') return { to: step.analyst, phase: 'blocked' }
  if (step.kind === 'failed') return { to: step.analyst, phase: 'outbound' }
  return { to: step.analyst, phase: 'roundtrip' }
}
