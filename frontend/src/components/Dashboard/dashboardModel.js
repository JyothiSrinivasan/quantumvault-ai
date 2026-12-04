/**
 * QuantumVault AI — dashboard model (pure logic, Step 32).
 *
 * No React, no network. Every number shown on the dashboard is derived here
 * from a backend response, together with the scope it actually covers:
 *   - /audit/summary is the only all-time source (counts by event type and
 *     by outcome);
 *   - /audit/events, /audit/security-tests and /reports return at most 200
 *     rows. A window is treated as complete only when it returned fewer rows
 *     than the limit, or exactly as many rows as the all-time count;
 *     otherwise its numbers are labelled "latest N";
 *   - audit events carry {log_id, timestamp, event_type, actor, session_id,
 *     outcome} and no details. Values that only exist in details (for
 *     example a suite's total test count) are never assumed.
 *
 * Event contracts (backend/app/services/workflow_engine.py,
 * agent_orchestrator.py, routers/audit.py):
 *   WORKFLOW_SESSION_CREATED   one per workflow session
 *   HUMAN_MIGRATION_DECISION   outcome APPROVED | REJECTED, one per session
 *   MIGRATION_VERIFICATION     outcome SUCCESS | FAILURE
 *   MIGRATION_ROLLBACK         outcome VERIFIED | RECOVERY_NOT_VERIFIED
 *   WORKFLOW_REPORT_COMPLETED  outcome = final_status: MIGRATION_VERIFIED |
 *                              MIGRATION_FAILED_RECOVERY_VERIFIED |
 *                              MANUAL_REVIEW_REQUIRED; one per session
 *   AGENT_EXECUTION            actor = agent id, outcome = agent status
 *   ADVERSARIAL_SECURITY_TEST  log_id = suite_id, timestamp = suite run_at,
 *                              outcome SUCCESS (all passed) | FAILURE
 */

import { statusMeta } from '../Reports/reportModel.js'

export const WINDOW = 200

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isString = (v) => typeof v === 'string' && v.length > 0
const arr = (v) => (Array.isArray(v) ? v : [])
const isCount = (v) => Number.isInteger(v) && v >= 0

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v)

const byTimeDesc = (a, b) => String(b.timestamp).localeCompare(String(a.timestamp))

// ─── Resource and section states ─────────────────────────────────────────────

/**
 * A resource is { status: 'loading' | 'ok' | 'error', data, error, at }.
 * A section is LOADING, UNAVAILABLE (request or validation failed), EMPTY
 * (valid response, nothing recorded) or VALID (including valid zeros).
 */
export const SECTION = Object.freeze({
  LOADING: 'LOADING', UNAVAILABLE: 'UNAVAILABLE', EMPTY: 'EMPTY', VALID: 'VALID',
})

export function sectionState(resources, { parsed, empty } = {}) {
  const list = arr(resources)
  if (list.some((r) => !r || r.status === 'loading')) return SECTION.LOADING
  if (list.some((r) => r.status === 'error')) return SECTION.UNAVAILABLE
  if (parsed === null || parsed === undefined || parsed.ok === false) return SECTION.UNAVAILABLE
  return empty ? SECTION.EMPTY : SECTION.VALID
}

export function resourceError(resource, endpoint) {
  if (!resource || resource.status !== 'error') return null
  const status = resource.error?.status
  return {
    endpoint,
    message: status ? `${endpoint} returned HTTP ${status}.` : `${endpoint}: ${resource.error?.message || 'request failed.'}`,
  }
}

// ─── Freshness ───────────────────────────────────────────────────────────────

export function freshness(iso, nowMs = Date.now()) {
  if (!isString(iso)) return { label: 'Time not recorded', valid: false }
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return { label: 'Invalid timestamp', valid: false }
  const s = Math.round((nowMs - t) / 1000)
  if (s < -60) return { label: 'Timestamp is in the future', valid: false }
  if (s < 45) return { label: 'just now', valid: true }
  const m = Math.round(s / 60)
  if (m < 60) return { label: `${m} min ago`, valid: true }
  const h = Math.round(m / 60)
  if (h < 36) return { label: `${h} h ago`, valid: true }
  const d = Math.round(h / 24)
  return { label: `${d} day${d === 1 ? '' : 's'} ago`, valid: true }
}

// ─── /health ─────────────────────────────────────────────────────────────────

// The probe lists installed models; it never runs one. "Installed" is the
// strongest claim it supports: inference is not verified by this check.
export const OLLAMA_META = Object.freeze({
  MODEL_INSTALLED: { label: 'Reachable · model installed', tone: 'ok' },
  MODEL_MISSING: { label: 'Reachable · model not installed', tone: 'warn' },
  MODEL_UNKNOWN: { label: 'Reachable · model list unreadable', tone: 'warn' },
  UNREACHABLE: { label: 'Not reachable', tone: 'bad' },
  LEGACY_REACHABLE: { label: 'Reachable (model readiness not reported)', tone: 'cyan' },
  UNKNOWN: { label: 'Not reported', tone: 'neutral' },
  // Step 35A: public deployment without a model (LLM_ENABLED=false).
  DISABLED: { label: 'Live model disabled on this deployment · agents use deterministic rules', tone: 'neutral' },
})

export function ollamaView(raw) {
  const o = isObject(raw) ? raw.ollama : null
  if (isObject(o) && o.state === 'DISABLED') {
    return {
      source: 'probe', state: 'DISABLED', ...OLLAMA_META.DISABLED,
      reachable: false,
      connectivity: 'Disabled on this deployment',
      readiness: 'Not applicable (live model disabled)',
      modelAvailable: null,
      inferenceVerified: false, inference: 'Not available on this deployment',
      model: null, checkedAt: null, cached: false, cacheAge: null,
    }
  }
  if (isObject(o) && typeof o.reachable === 'boolean') {
    const modelAvailable = o.model_available === true ? true : o.model_available === false ? false : null
    const derived = !o.reachable ? 'UNREACHABLE'
      : modelAvailable === true ? 'MODEL_INSTALLED' : modelAvailable === false ? 'MODEL_MISSING' : 'MODEL_UNKNOWN'
    return {
      source: 'probe',
      state: derived,
      ...OLLAMA_META[derived],
      reachable: o.reachable,
      connectivity: o.reachable ? 'Reachable' : 'Not reachable',
      readiness: !o.reachable ? 'Unknown (Ollama not reachable)'
        : modelAvailable === true ? 'Installed' : modelAvailable === false ? 'Not installed' : 'Unknown',
      modelAvailable,
      // Only an explicit true from the backend could count; this probe never sends it.
      inferenceVerified: o.inference_verified === true,
      inference: o.inference_verified === true ? 'Verified' : 'Not tested by this check',
      model: isString(o.model) ? o.model : null,
      checkedAt: isString(o.checked_at) ? o.checked_at : null,
      cached: o.cached === true,
      cacheAge: typeof o.cache_age_seconds === 'number' ? o.cache_age_seconds : null,
    }
  }
  if (isObject(raw) && typeof raw.ollama_available === 'boolean') {
    const state = raw.ollama_available ? 'LEGACY_REACHABLE' : 'UNREACHABLE'
    return {
      source: 'legacy', state, ...OLLAMA_META[state],
      reachable: raw.ollama_available,
      connectivity: raw.ollama_available ? 'Reachable (startup probe)' : 'Not reachable (startup probe)',
      readiness: 'Not reported by this backend version',
      inferenceVerified: false, inference: 'Not tested by this check',
      modelAvailable: null, model: null, checkedAt: null, cached: false, cacheAge: null,
    }
  }
  return {
    source: 'none', state: 'UNKNOWN', ...OLLAMA_META.UNKNOWN, reachable: null,
    connectivity: 'Not reported', readiness: 'Not reported',
    inferenceVerified: false, inference: 'Not tested by this check',
    modelAvailable: null, model: null, checkedAt: null, cached: false, cacheAge: null,
  }
}

export function parseHealth(raw) {
  if (!isObject(raw) || raw.status !== 'ok') {
    return { ok: false, errors: ['The /health response did not report status "ok".'] }
  }
  return {
    ok: true,
    python: isString(raw.python_version) ? raw.python_version.split(' ')[0] : null,
    cryptography: isString(raw.cryptography_version) ? raw.cryptography_version : null,
    openssl: isString(raw.openssl_version) ? raw.openssl_version : null,
    ollama: ollamaView(raw),
  }
}

// ─── /audit/summary (all-time) ───────────────────────────────────────────────

function countMap(v) {
  if (!isObject(v)) return null
  const out = {}
  for (const [k, n] of Object.entries(v)) {
    if (!isCount(n)) return null
    out[k] = n
  }
  return out
}

export function parseSummary(raw) {
  if (!isObject(raw) || !isCount(raw.total_events)) {
    return { ok: false, errors: ['The audit summary has no valid total.'] }
  }
  const eventTypes = countMap(raw.event_types)
  const outcomes = countMap(raw.outcomes)
  if (!eventTypes || !outcomes) return { ok: false, errors: ['The audit summary counts are malformed.'] }
  return {
    ok: true,
    total: raw.total_events,
    eventTypes,
    outcomes,
    // All-time count for one event type; absence from the grouping means 0.
    count: (type) => eventTypes[type] ?? 0,
  }
}

// ─── Event windows (at most WINDOW rows) ─────────────────────────────────────

export function parseEventWindow(raw, expectedType, limit = WINDOW) {
  if (!isObject(raw) || !Array.isArray(raw.events)) {
    return { ok: false, errors: ['The audit events response has no event list.'] }
  }
  const valid = raw.events.filter((e) => isObject(e) && isString(e.log_id) && isString(e.timestamp) &&
    (!expectedType || e.event_type === expectedType))
  return {
    ok: true,
    events: [...valid].sort(byTimeDesc),
    returned: raw.events.length,
    dropped: raw.events.length - valid.length,
    limit,
  }
}

/**
 * Whether a window holds every matching record. `allTime` is the
 * /audit/summary count for the same event type, or null if unavailable.
 */
export function windowComplete(window, allTime = null) {
  if (!window?.ok) return false
  if (window.returned < window.limit) return true
  return isCount(allTime) && allTime === window.returned
}

export function scopeLabel(complete, limit = WINDOW) {
  return complete ? 'all recorded' : `latest ${limit} records`
}

function tally(events) {
  const out = {}
  for (const e of arr(events)) {
    const k = isString(e.outcome) ? e.outcome : 'NOT_RECORDED'
    out[k] = (out[k] || 0) + 1
  }
  return out
}

// ─── Migrations ──────────────────────────────────────────────────────────────

const REPORT_OUTCOMES = ['MIGRATION_VERIFIED', 'MIGRATION_FAILED_RECOVERY_VERIFIED', 'MANUAL_REVIEW_REQUIRED']

/**
 * Migration outcome categories:
 *   verified        WORKFLOW_REPORT_COMPLETED = MIGRATION_VERIFIED
 *   rolledBack      = MIGRATION_FAILED_RECOVERY_VERIFIED (failed, recovery verified)
 *   manualReview    = MANUAL_REVIEW_REQUIRED (failed or inconsistent, recovery not verified)
 *   failed          rolledBack + manualReview
 *   rejected        HUMAN_MIGRATION_DECISION = REJECTED
 *   incomplete      sessions with neither a completed report nor a rejection
 *                   (in progress, approved but not executed, or abandoned).
 *                   Computed only when both windows are complete and the
 *                   all-time session count is available; otherwise null.
 */
export function migrationOutcomes({ summary = null, reportWindow = null, decisionWindow = null } = {}) {
  const s = summary?.ok ? summary : null
  const reports = reportWindow?.ok ? tally(reportWindow.events) : null
  const decisions = decisionWindow?.ok ? tally(decisionWindow.events) : null
  const reportsComplete = reports ? windowComplete(reportWindow, s ? s.count('WORKFLOW_REPORT_COMPLETED') : null) : false
  const decisionsComplete = decisions ? windowComplete(decisionWindow, s ? s.count('HUMAN_MIGRATION_DECISION') : null) : false

  const verified = reports ? reports.MIGRATION_VERIFIED || 0 : null
  const rolledBack = reports ? reports.MIGRATION_FAILED_RECOVERY_VERIFIED || 0 : null
  const manualReview = reports ? reports.MANUAL_REVIEW_REQUIRED || 0 : null
  const otherReported = reports
    ? Object.entries(reports).filter(([k]) => !REPORT_OUTCOMES.includes(k)).reduce((n, [, c]) => n + c, 0)
    : null
  const reported = reports ? reportWindow.events.length : null
  const rejected = decisions ? decisions.REJECTED || 0 : null
  const approved = decisions ? decisions.APPROVED || 0 : null
  const sessions = s ? s.count('WORKFLOW_SESSION_CREATED') : null

  const exact = Boolean(s && reportsComplete && decisionsComplete)
  const incomplete = exact ? Math.max(0, sessions - reported - rejected) : null

  return {
    sessions,
    verified, rolledBack, manualReview, otherReported,
    failed: reports ? rolledBack + manualReview : null,
    rejected, approved, reported, incomplete,
    reportsComplete, decisionsComplete, exact,
    empty: sessions === 0 && !reported && !rejected,
  }
}

// ─── Guardrail security tests ────────────────────────────────────────────────

function testRows(raw) {
  if (!isObject(raw) || !Array.isArray(raw.results)) return null
  return raw.results.filter((r) => isObject(r) && isString(r.run_at) && typeof r.passed === 'boolean')
}

/**
 * The latest complete suite is the newest ADVERSARIAL_SECURITY_TEST audit
 * event. Its per-test rows share run_at with the event timestamp.
 */
export function latestSuite(suiteWindow, testsRaw) {
  if (!suiteWindow?.ok) return { ok: false }
  const event = suiteWindow.events[0] || null
  if (!event) return { ok: true, empty: true, event: null }
  const rows = testRows(testsRaw)
  const matched = rows ? rows.filter((r) => r.run_at === event.timestamp) : null
  return {
    ok: true,
    empty: false,
    event,
    logId: event.log_id,
    runAt: event.timestamp,
    outcome: event.outcome ?? null,
    allPassed: event.outcome === 'SUCCESS',
    rowsAvailable: Boolean(matched && matched.length),
    passed: matched && matched.length ? matched.filter((r) => r.passed).length : null,
    total: matched && matched.length ? matched.length : null,
  }
}

/** Historical individual test records (not suites), newest first. */
export function testHistory(testsRaw, limit = WINDOW) {
  const rows = testRows(testsRaw)
  if (!rows) return { ok: false }
  const runs = new Set(rows.map((r) => r.run_at))
  const returned = Array.isArray(testsRaw.results) ? testsRaw.results.length : rows.length
  return {
    ok: true,
    empty: rows.length === 0,
    records: rows.length,
    passed: rows.filter((r) => r.passed).length,
    failed: rows.filter((r) => !r.passed).length,
    runs: runs.size,
    complete: returned < limit,
    limit,
  }
}

// ─── Agents ──────────────────────────────────────────────────────────────────

export const AGENT_NAMES = Object.freeze({
  crypto_analyst: 'Cryptography Analyst',
  threat_analyst: 'Threat Intelligence Analyst',
  performance_analyst: 'Performance Analyst',
  migration_advisor: 'Migration Advisor',
})

const DEFAULT_AGENTS = Object.keys(AGENT_NAMES)

export const TELEMETRY_NOTE = 'No live activity telemetry'

/**
 * Per agent: allowlisted tools (/audit/permissions) and the last recorded
 * AGENT_EXECUTION in the event window. Never reports an agent as idle or
 * active: the backend does not expose live activity.
 */
export function agentRoster({ permissions = null, agentWindow = null, summary = null } = {}) {
  const matrix = isObject(permissions) && isObject(permissions.agent_permissions) ? permissions.agent_permissions : null
  const ids = matrix ? Object.keys(matrix) : DEFAULT_AGENTS
  const windowOk = Boolean(agentWindow?.ok)
  const complete = windowOk && windowComplete(agentWindow, summary?.ok ? summary.count('AGENT_EXECUTION') : null)
  const events = windowOk ? agentWindow.events : []

  const row = (id) => {
    const last = events.find((e) => e.actor === id) || null
    let note = null
    if (!windowOk) note = 'Execution history unavailable'
    else if (!last) note = complete ? 'No recorded execution' : `No execution in the latest ${agentWindow.limit} agent records`
    return {
      id,
      name: AGENT_NAMES[id] || id.replace(/_/g, ' '),
      tools: matrix ? arr(matrix[id]).filter(isString) : null,
      last: last ? { timestamp: last.timestamp, outcome: last.outcome ?? null, logId: last.log_id, sessionId: last.session_id ?? null } : null,
      note,
    }
  }

  const known = ids.map(row)
  const extra = [...new Set(events.map((e) => e.actor).filter((a) => isString(a) && !ids.includes(a)))].map(row)
  return {
    agents: [...known, ...extra],
    permissionsAvailable: Boolean(matrix),
    policy: isObject(permissions) && isString(permissions.policy) ? permissions.policy : null,
    prohibited: isObject(permissions) ? arr(permissions.prohibited_tools).filter(isString) : [],
    historyAvailable: windowOk,
    complete,
  }
}

// ─── Reports ─────────────────────────────────────────────────────────────────

export function reportsOverview(raw, limit = WINDOW) {
  if (!isObject(raw) || !Array.isArray(raw.reports)) return { ok: false }
  const rows = raw.reports.filter((r) => isObject(r) && isUuid(r.report_id))
    .sort((a, b) => String(b.generated_at).localeCompare(String(a.generated_at)))
  const latest = rows[0] || null
  return {
    ok: true,
    empty: rows.length === 0,
    count: rows.length,
    complete: raw.reports.length < limit,
    limit,
    latest: latest ? { id: latest.report_id, generatedAt: latest.generated_at ?? null, status: statusMeta(latest.overall_status), overallStatus: latest.overall_status ?? null } : null,
  }
}

// ─── Migration journey ───────────────────────────────────────────────────────

export const JOURNEY = Object.freeze([
  { id: 'DISCOVER', label: 'Discover', concept: 'A real local TLS 1.3 handshake records the current classical key establishment (X25519).' },
  { id: 'INVESTIGATE', label: 'Investigate', concept: 'Four AI agents analyse the recorded evidence through allowlisted, read-only tools.' },
  { id: 'RECOMMEND', label: 'Recommend', concept: 'The validated findings produce one bounded action: migrate to hybrid X25519MLKEM768.' },
  { id: 'APPROVE', label: 'Approve', concept: 'A human approves or rejects. No agent can approve or execute a migration.' },
  { id: 'VERIFY', label: 'Verify', concept: 'The approved change runs and a live hybrid handshake is checked; failure triggers a verified rollback.' },
  { id: 'REPORT', label: 'Report', concept: 'The final status is derived from the verification and rollback records.' },
])

export const STAGE_META = Object.freeze({
  concept: { label: 'Conceptual', tone: 'neutral' },
  done: { label: 'Recorded', tone: 'ok' },
  current: { label: 'Current phase', tone: 'cyan' },
  pending: { label: 'Not reached', tone: 'neutral' },
  rejected: { label: 'Rejected by human', tone: 'neutral' },
  failed: { label: 'Not verified', tone: 'bad' },
  rolled_back: { label: 'Failed · rollback verified', tone: 'warn' },
  stopped: { label: 'Not reached (rejected)', tone: 'neutral' },
})

const lastOutcome = (events, type) => {
  const hits = arr(events).filter((e) => isObject(e) && e.event_type === type)
  return hits.length ? hits.sort(byTimeDesc)[0].outcome ?? null : null
}

/**
 * Journey for the workflow session held in this browser tab, if any.
 * `session` is GET /workflow/sessions/{id}; `events` is the session's audit
 * trail (/audit/sessions/{id}). Without a session every stage is
 * conceptual: no outcome is implied.
 */
export function journeyView(session, events = []) {
  if (!isObject(session) || !isUuid(session.session_id)) {
    return { mode: 'NONE', sessionId: null, stages: JOURNEY.map((s) => ({ ...s, state: 'concept', detail: null })) }
  }
  const idx = JOURNEY.findIndex((s) => s.id === session.current_phase)
  if (idx < 0) {
    return { mode: 'UNKNOWN_PHASE', sessionId: session.session_id, phase: session.current_phase ?? null,
      stages: JOURNEY.map((s) => ({ ...s, state: 'concept', detail: null })) }
  }
  const approval = arr(session.approvals).find((a) => isObject(a) && a.action_item_id === 'migrate-to-hybrid')
  const decision = approval?.decision ?? lastOutcome(events, 'HUMAN_MIGRATION_DECISION')
  const verification = lastOutcome(events, 'MIGRATION_VERIFICATION')
  const rollback = lastOutcome(events, 'MIGRATION_ROLLBACK')
  const report = lastOutcome(events, 'WORKFLOW_REPORT_COMPLETED')

  const stages = JOURNEY.map((s, i) => ({
    ...s,
    state: i < idx ? 'done' : i === idx ? 'current' : 'pending',
    detail: null,
  }))
  const at = (id) => stages.find((s) => s.id === id)

  if (decision === 'REJECTED') {
    at('APPROVE').state = 'rejected'
    at('APPROVE').detail = 'The recommendation was rejected; no configuration was changed.'
    for (const id of ['VERIFY', 'REPORT']) at(id).state = 'stopped'
  } else if (decision === 'APPROVED') {
    at('APPROVE').state = 'done'
    at('APPROVE').detail = verification ? 'Approved by a human.' : 'Approved by a human · migration not yet executed.'
  }

  if (verification === 'SUCCESS') {
    at('VERIFY').state = 'done'
    at('VERIFY').detail = 'Live hybrid handshake verified.'
  } else if (verification === 'FAILURE') {
    at('VERIFY').state = rollback === 'VERIFIED' ? 'rolled_back' : 'failed'
    at('VERIFY').detail = rollback === 'VERIFIED'
      ? 'Verification failed; the classical configuration was restored and the recovery verified.'
      : 'Verification failed and recovery was not verified.'
  }

  if (report) {
    const meta = statusMeta(report)
    at('REPORT').state = report === 'MIGRATION_VERIFIED' ? 'done' : report === 'MIGRATION_FAILED_RECOVERY_VERIFIED' ? 'rolled_back' : 'failed'
    at('REPORT').detail = `Final status: ${meta.label}.`
  }

  const mode = decision === 'REJECTED' ? 'REJECTED' : report ? 'COMPLETED' : 'IN_PROGRESS'
  return {
    mode,
    sessionId: session.session_id,
    phase: session.current_phase,
    finalStatus: report,
    truncated: arr(events).length >= WINDOW,
    stages,
  }
}

// ─── Hero rendering decision ─────────────────────────────────────────────────

/**
 * env: { webgl, reducedMotion, saveData, effectiveType, deviceMemory,
 *        cores, width }. Unknown capabilities (undefined) do not count
 * against the device.
 */
export function heroDecision(env = {}) {
  if (!env.webgl) return { mode: 'poster', reason: 'WebGL is not available.' }
  if (env.reducedMotion) return { mode: 'poster', reason: 'Reduced motion is preferred.' }
  if (env.saveData) return { mode: 'poster', reason: 'Data saving is enabled.' }
  if (env.effectiveType === 'slow-2g' || env.effectiveType === '2g') return { mode: 'poster', reason: 'The connection is slow.' }
  if (typeof env.deviceMemory === 'number' && env.deviceMemory < 4) return { mode: 'poster', reason: 'Low-memory device.' }
  if (typeof env.cores === 'number' && env.cores < 4) return { mode: 'poster', reason: 'Low-power processor.' }
  const mid = (typeof env.width === 'number' && env.width < 900) ||
    (typeof env.deviceMemory === 'number' && env.deviceMemory < 8) ||
    (typeof env.cores === 'number' && env.cores < 8)
  return { mode: 'webgl', reason: null, tier: mid ? 'mid' : 'high' }
}

// Render budgets. "mid" drops the extra render passes (floor reflection,
// glass transmission) and roughly halves particle counts.
export const HERO_TIERS = Object.freeze({
  high: { dpr: [1, 1.5], segments: 220, ghost: 8000, strandParticles: 360, sparkles: 160, reflector: true, transmission: true },
  mid: { dpr: [1, 1.25], segments: 120, ghost: 4000, strandParticles: 180, sparkles: 70, reflector: false, transmission: false },
})
