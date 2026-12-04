/**
 * QuantumVault AI — Reports & Evidence Centre model (pure logic, Step 31B).
 *
 * No React, no network. The canonical backend report is the single source
 * of truth: this module never recomputes a migration outcome. It reads the
 * backend's overall status, criteria, provenance and integrity results and
 * only maps them to labels, tones and presentation structures.
 *
 * Older or unknown report schemas are handled defensively: missing sections
 * are reported as "not included in this report", never inferred.
 */

import { performedRetries } from '../agentMetrics.js'

export const CURRENT_SCHEMA = 'qv-report/1'
export const MAX_SUPPLEMENTAL = 25

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isString = (v) => typeof v === 'string'
const arr = (v) => (Array.isArray(v) ? v : [])
const obj = (v) => (isObject(v) ? v : {})

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v) => isString(v) && UUID_RE.test(v.trim())

// ─── Status vocabulary (labels only; values come from the backend) ────────────

export const STATUS_META = Object.freeze({
  MIGRATION_VERIFIED: { label: 'Migration verified', tone: 'ok', short: 'Verified' },
  MIGRATION_FAILED_RECOVERY_VERIFIED: { label: 'Failed · rollback verified', tone: 'warn', short: 'Rolled back' },
  MIGRATION_FAILED_ROLLBACK_FAILED: { label: 'Failed · rollback failed', tone: 'bad', short: 'Rollback failed' },
  MANUAL_REVIEW_REQUIRED: { label: 'Manual review required', tone: 'bad', short: 'Review' },
  INCONSISTENT_EVIDENCE: { label: 'Inconsistent evidence', tone: 'bad', short: 'Inconsistent' },
  EXECUTED_UNVERIFIED: { label: 'Executed · not verified', tone: 'bad', short: 'Unverified' },
  MIGRATION_REJECTED: { label: 'Migration rejected', tone: 'neutral', short: 'Rejected' },
  APPROVED_NOT_EXECUTED: { label: 'Approved · not executed', tone: 'warn', short: 'Approved' },
  AWAITING_HUMAN_DECISION: { label: 'Awaiting human decision', tone: 'warn', short: 'Pending' },
  INVESTIGATED: { label: 'Investigated', tone: 'neutral', short: 'Investigated' },
  DISCOVERED: { label: 'Discovered', tone: 'neutral', short: 'Discovered' },
  NO_EVIDENCE: { label: 'No evidence recorded', tone: 'neutral', short: 'No evidence' },
  SUPPLEMENTAL_EVIDENCE_ONLY: { label: 'Evidence-only report', tone: 'cyan', short: 'Evidence only' },
  // Produced by an earlier Step 31A build; still displayed as recorded.
  VERIFICATION_RECORDED_REPORT_PENDING: { label: 'Verification recorded · report pending (legacy)', tone: 'warn', short: 'Legacy' },
})

export function statusMeta(status) {
  return STATUS_META[status] || {
    label: isString(status) && status ? `${status} (unrecognised status, shown as recorded)` : 'Status not recorded',
    tone: 'neutral',
    short: 'Unknown',
  }
}

export const PROVENANCE_META = Object.freeze({
  LIVE_EXPERIMENT_RECORD: { label: 'Live experiment record', tone: 'cyan', dashed: false },
  WORKFLOW_RECORD: { label: 'Workflow record', tone: 'violet', dashed: false },
  HUMAN_DECISION: { label: 'Human decision', tone: 'ok', dashed: false },
  AI_LIVE_LLM_VALIDATED: { label: 'Live local LLM · validated', tone: 'cyan', dashed: false },
  AI_DETERMINISTIC_FALLBACK: { label: 'Deterministic fallback', tone: 'warn', dashed: false },
  // Step 37: no model call attempted (live inference disabled on the deployment).
  AI_DETERMINISTIC_LIVE_MODEL_DISABLED: { label: 'Deterministic analysis · live model disabled', tone: 'neutral', dashed: false },
  AI_NOT_COMPLETED: { label: 'AI not completed', tone: 'bad', dashed: false },
  CONTROLLED_SECURITY_TEST: { label: 'Controlled security test', tone: 'cyan', dashed: false },
  HYPOTHETICAL_SIMULATION: { label: 'Hypothetical simulation', tone: 'violet', dashed: true },
  DETERMINISTIC_RULES: { label: 'Deterministic rules', tone: 'neutral', dashed: false },
  NOT_AVAILABLE: { label: 'Not available', tone: 'neutral', dashed: true },
})

export function provenanceMeta(p) {
  return PROVENANCE_META[p] || { label: isString(p) && p ? p : 'Provenance not recorded', tone: 'neutral', dashed: true }
}

export const SEVERITY_TONE = { HIGH: 'bad', MEDIUM: 'warn', LOW: 'neutral' }

// ─── Response validation ──────────────────────────────────────────────────────

/**
 * Accept a report envelope from GET /reports/{id} or POST /reports/generate.
 * Returns { ok, errors, reportId, contentHash, auditLogId, report }.
 */
export function validateEnvelope(raw, expectedId = null) {
  const errors = []
  if (!isObject(raw)) return { ok: false, errors: ['The response is not an object.'] }
  const report = raw.report
  if (!isObject(report)) errors.push('The response contains no report.')
  if (!isUuid(raw.report_id)) errors.push('The response has no valid report id.')
  if (isObject(report) && report.report_id !== raw.report_id) errors.push('The report id does not match the envelope.')
  if (expectedId && raw.report_id !== expectedId) errors.push('The response is for a different report.')
  if (!isString(raw.content_hash) || !/^[0-9a-f]{64}$/.test(raw.content_hash)) errors.push('The response has no valid content hash.')
  return {
    ok: errors.length === 0,
    errors,
    reportId: raw.report_id,
    contentHash: raw.content_hash,
    auditLogId: raw.audit_log_id ?? null,
    report: isObject(report) ? report : null,
  }
}

export function validateVerification(raw, expectedId) {
  if (!isObject(raw) || raw.report_id !== expectedId) {
    return { ok: false, errors: ['The verification response does not belong to this report.'] }
  }
  const required = ['stored_hash', 'recomputed_hash', 'content_intact', 'generation_audit_verified', 'verified']
  const missing = required.filter((k) => !(k in raw))
  if (missing.length) return { ok: false, errors: [`Verification response is missing ${missing.join(', ')}.`] }
  if (typeof raw.verified !== 'boolean' || typeof raw.content_intact !== 'boolean') {
    return { ok: false, errors: ['Verification flags are not booleans.'] }
  }
  // A "verified" claim must agree with its own components.
  const consistent = raw.verified === (
    raw.content_intact === true &&
    raw.generation_audit_verified === true &&
    arr(raw.unresolved_audit_references).length === 0 &&
    raw.stored_hash === raw.recomputed_hash
  )
  if (!consistent) return { ok: false, errors: ['The verification result is internally inconsistent.'] }
  return { ok: true, errors: [] }
}

// ─── Normalised view (legacy-tolerant) ────────────────────────────────────────

/**
 * Build a presentation view from a canonical report. Every value is read
 * from the report; absent sections are marked, never filled in.
 */
export function normalizeReport(report) {
  const r = obj(report)
  const es = obj(r.executive_summary)
  const scope = obj(r.scope)
  const migration = obj(r.migration)
  const vr = obj(r.verification_and_rollback)
  const oa = isObject(vr.outcome_assessment) ? vr.outcome_assessment : null

  const missingSections = [
    'executive_summary', 'scope', 'cryptographic_findings', 'performance_findings', 'ai_investigation',
    'security_experiments', 'hndl_assessment', 'migration', 'verification_and_rollback',
    'residual_risks', 'recommendations', 'audit_references', 'evidence_provenance',
    'integrity_checks', 'methodology_and_limitations',
  ].filter((k) => !(k in r))

  const schemaKnown = r.schema_version === CURRENT_SCHEMA
  const legacy = !schemaKnown || !oa || missingSections.length > 0

  return {
    reportId: r.report_id ?? null,
    schemaVersion: r.schema_version ?? 'unknown',
    schemaKnown,
    legacy,
    missingSections,
    generatedAt: r.generated_at ?? null,
    scope: {
      type: scope.type ?? null,
      sessionId: scope.session_id ?? null,
      sessionPhase: scope.session_phase ?? null,
      investigationId: scope.investigation_id ?? null,
      investigationSessionId: scope.investigation_session_id ?? null,
      supplementalIds: arr(scope.supplemental_audit_ids),
      environment: scope.environment ?? null,
      auditTruncated: scope.session_audit_truncated === true,
    },
    overallStatus: es.overall_status ?? null,
    status: statusMeta(es.overall_status),
    headline: isString(es.headline) ? es.headline : null,
    keyPoints: arr(es.key_points).filter(isObject).map((p) => ({
      statement: String(p.statement ?? ''),
      evidence: arr(p.evidence).filter(isString),
    })),
    generationMethod: es.generation_method ?? null,
    approval: obj(migration.approval),
    recommendation: obj(migration.recommendation),
    configuration: obj(migration.configuration),
    verification: vr,
    outcomeAssessment: oa,
    criteria: oa ? arr(oa.criteria).filter(isObject).map((c) => ({
      criterion: String(c.criterion ?? ''),
      met: c.met === true, // anything not explicitly true is NOT met
      detail: c.detail ?? null,
    })) : [],
    risks: arr(r.residual_risks).filter(isObject),
    recommendations: arr(r.recommendations).filter(isObject),
    auditReferences: arr(r.audit_references).filter(isObject),
    integrityChecks: arr(r.integrity_checks).filter(isObject),
    methodology: arr(r.methodology_and_limitations).filter(isString),
    provenanceClasses: obj(obj(r.evidence_provenance).classes),
    provenanceItems: arr(obj(r.evidence_provenance).items).filter(isObject),
  }
}

// ─── Executive summary tiles ──────────────────────────────────────────────────

const APPROVAL_TONE = { APPROVED: 'ok', REJECTED: 'neutral', NO_DECISION: 'warn', NOT_APPLICABLE: 'neutral' }

export function summaryTiles(view, integrity) {
  const v = view.verification
  const verificationRecorded = v.status === 'RECORDED'
  const risks = view.risks
  const high = risks.filter((x) => x.severity === 'HIGH').length
  return [
    { id: 'outcome', label: 'Migration outcome', value: view.status.label, tone: view.status.tone },
    {
      id: 'approval', label: 'Human approval',
      value: view.approval.status ? humanise(view.approval.status) : 'Not included',
      tone: APPROVAL_TONE[view.approval.status] || 'neutral',
    },
    {
      id: 'verification', label: 'Verification',
      value: verificationRecorded ? humanise(v.outcome || 'recorded') : 'Not available',
      tone: !verificationRecorded ? 'neutral' : v.outcome === 'SUCCESS' ? 'ok' : 'bad',
    },
    {
      id: 'rollback', label: 'Rollback',
      value: verificationRecorded ? humanise(v.rollback_status || 'not recorded') : 'Not applicable',
      tone: !verificationRecorded ? 'neutral'
        : v.rollback_status === 'NOT_REQUIRED' ? 'ok'
          : v.rollback_status === 'VERIFIED' ? 'warn' : 'bad',
    },
    {
      id: 'risks', label: 'Residual risks',
      value: risks.length ? `${risks.length} (${high} high)` : 'None derived',
      tone: high ? 'bad' : risks.length ? 'warn' : 'ok',
    },
    { id: 'integrity', label: 'Report integrity', ...integrityTile(integrity) },
  ]
}

export function humanise(s) {
  return String(s).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())
}

// ─── Integrity ────────────────────────────────────────────────────────────────

/**
 * integrity = { status: 'idle'|'checking'|'done'|'error', result?, error? }
 * Result shape is the backend's GET /reports/{id}/verify response.
 */
export function integrityState(integrity, auditReferences = []) {
  if (!integrity || integrity.status === 'idle') return { state: 'NOT_CHECKED', tone: 'neutral', label: 'Not checked' }
  if (integrity.status === 'checking') return { state: 'CHECKING', tone: 'cyan', label: 'Checking…' }
  if (integrity.status === 'error') return { state: 'ERROR', tone: 'bad', label: 'Verification unavailable', detail: integrity.error }
  const r = integrity.result
  const unresolved = arr(r.unresolved_audit_references)
  const resolved = auditReferences.filter((a) => !unresolved.includes(a.log_id)).map((a) => a.log_id)
  if (r.verified) {
    return { state: 'VERIFIED', tone: 'ok', label: 'Integrity verified', resolved, unresolved }
  }
  if (!r.content_intact) {
    return { state: 'CONTENT_MISMATCH', tone: 'bad', label: 'Stored content does not match its hash', resolved, unresolved }
  }
  if (!r.generation_audit_verified) {
    return { state: 'GENERATION_UNVERIFIED', tone: 'bad', label: 'Generation audit record not verified', resolved, unresolved }
  }
  return { state: 'UNRESOLVED_REFERENCES', tone: 'bad', label: `${unresolved.length} audit reference(s) unresolved`, resolved, unresolved }
}

function integrityTile(integrity) {
  const s = integrityState(integrity)
  return { value: s.label, tone: s.tone }
}

// ─── Migration visual ─────────────────────────────────────────────────────────

export function authenticationClass(signature) {
  const s = String(signature || '').toLowerCase()
  if (s.startsWith('rsa_') || s.startsWith('ecdsa_')) return { kind: 'CLASSICAL', label: 'Classical authentication' }
  if (s.startsWith('mldsa')) return { kind: 'POST_QUANTUM', label: 'Post-quantum authentication (ML-DSA)' }
  return { kind: 'UNKNOWN', label: 'Authentication not recorded' }
}

export function keyEstablishmentLabel(group) {
  if (group === 'X25519MLKEM768') return 'Hybrid X25519 + ML-KEM-768'
  if (group === 'X25519') return 'Classical X25519'
  return group ? String(group) : 'Not recorded'
}

/**
 * State for the classical → hybrid migration diagram. The transformation is
 * animated only when the backend reports MIGRATION_VERIFIED and every
 * backend criterion is met.
 */
export function migrationVisual(view) {
  const cfg = view.configuration
  const v = view.verification
  const before = obj(cfg.before)
  const attempted = obj(cfg.attempted)
  const current = obj(cfg.current)
  const verified = view.overallStatus === 'MIGRATION_VERIFIED' &&
    view.criteria.length > 0 && view.criteria.every((c) => c.met)
  const signature = v.signature_algorithm || null
  const stage = verified ? 'VERIFIED'
    : view.overallStatus === 'MIGRATION_FAILED_RECOVERY_VERIFIED' ? 'ROLLED_BACK'
      : ['MIGRATION_FAILED_ROLLBACK_FAILED', 'MANUAL_REVIEW_REQUIRED', 'INCONSISTENT_EVIDENCE', 'EXECUTED_UNVERIFIED']
        .includes(view.overallStatus) ? 'UNVERIFIED'
        : v.status === 'RECORDED' ? 'UNVERIFIED'
          : before.server_group || attempted.server_group ? 'NOT_EXECUTED' : 'NO_MIGRATION'
  return {
    stage,
    animate: verified,
    before: { group: before.server_group ?? null, label: keyEstablishmentLabel(before.server_group), auth: before.authentication ?? null },
    attempted: { group: attempted.server_group ?? null, label: keyEstablishmentLabel(attempted.server_group) },
    current: { group: current.server_group ?? null, label: keyEstablishmentLabel(current.server_group), auth: current.authentication ?? null },
    negotiatedGroup: v.negotiated_group ?? null,
    negotiatedLabel: v.status === 'RECORDED' ? keyEstablishmentLabel(v.negotiated_group) : 'No verification recorded',
    signature,
    authentication: authenticationClass(signature),
    authenticationRemainsClassical: view.recommendation.authentication_remains_classical === true,
  }
}

export const MIGRATION_STAGE_TEXT = Object.freeze({
  VERIFIED: 'Verified: the live TLS handshake negotiated the hybrid group and every backend criterion is met.',
  ROLLED_BACK: 'The migration did not verify; the classical configuration was restored and the recovery was verified.',
  UNVERIFIED: 'The evidence does not support a verified migration. The transformation is not shown as complete.',
  NOT_EXECUTED: 'No migration has been executed for this session.',
  NO_MIGRATION: 'This report contains no migration workflow.',
})

// ─── Criteria ─────────────────────────────────────────────────────────────────

export const CRITERION_LABELS = Object.freeze({
  human_approval_recorded: 'Human approval recorded',
  approval_bound_to_recommended_configuration: 'Approval bound to the recommended configuration',
  approval_audit_record_present: 'Approval audit record present',
  verification_audit_record_present: 'Verification audit record present',
  rollback_snapshot_present: 'Rollback snapshot present',
  verification_outcome_success: 'Verification outcome: success',
  negotiated_group_matches_target: 'Negotiated group matches the target',
  rollback_not_required: 'Rollback not required',
  current_configuration_matches_target: 'Current configuration matches the target',
  rollback_verified: 'Rollback verified',
  configuration_restored_to_snapshot: 'Configuration restored to the snapshot',
  migration_execution_started: 'Migration execution started',
  verification_record_present: 'Verification record present',
})

export function criteriaView(view) {
  if (!view.outcomeAssessment) {
    return { available: false, items: [], passed: 0, total: 0,
      note: 'This report does not include outcome criteria (older report format). Nothing is marked as verified.' }
  }
  const items = view.criteria.map((c) => ({ ...c, label: CRITERION_LABELS[c.criterion] || humanise(c.criterion) }))
  return {
    available: true,
    items,
    passed: items.filter((c) => c.met).length,
    total: items.length,
    note: items.length ? null : 'No execution criteria apply: no migration was executed.',
  }
}

// ─── Evidence explorer ────────────────────────────────────────────────────────

export const EVIDENCE_CATEGORIES = Object.freeze([
  { id: 'tls', label: 'TLS findings' },
  { id: 'crypto', label: 'Cryptographic experiments' },
  { id: 'performance', label: 'Performance' },
  { id: 'ai', label: 'AI agents' },
  { id: 'guardrails', label: 'Guardrail tests' },
  { id: 'security', label: 'Replay · nonce · tamper' },
  { id: 'hndl', label: 'HNDL (hypothetical)' },
])

function fields(source, keys) {
  return keys.filter(([k]) => k in obj(source)).map(([k, label]) => [label, source[k]])
}

export function evidenceCatalog(report) {
  const r = obj(report)
  const cf = obj(r.cryptographic_findings)
  const pf = obj(r.performance_findings)
  const ai = obj(r.ai_investigation)
  const se = obj(r.security_experiments)
  const hn = obj(r.hndl_assessment)
  const out = Object.fromEntries(EVIDENCE_CATEGORIES.map((c) => [c.id, []]))

  const d = obj(cf.tls_discovery)
  if (d.status === 'RECORDED') {
    out.tls.push({
      id: d.evidence_id || 'tls-discovery', title: 'Session TLS discovery', origin: 'SESSION',
      provenance: d.provenance, auditId: d.audit_log_id ?? null,
      fields: fields(d, [['protocol', 'Protocol'], ['negotiated_group', 'Negotiated group'],
        ['key_establishment', 'Key establishment'], ['signature_algorithm', 'Signature'],
        ['authentication', 'Authentication'], ['certificate_verified', 'Certificate verified'],
        ['cipher_suite', 'Cipher suite']]),
    })
  }
  for (const t of arr(cf.supplemental_tls_experiments)) {
    out.tls.push({
      id: t.audit_log_id, title: `TLS experiment · ${t.experiment ?? 'unknown'}`, origin: 'SUPPLEMENTAL',
      provenance: t.provenance, auditId: t.audit_log_id,
      tone: t.session_established ? 'ok' : 'warn',
      fields: fields(t, [['authentication_profile', 'Auth profile'], ['expected_outcome', 'Expected'],
        ['actual_outcome', 'Actual'], ['test_passed', 'Test passed'], ['negotiated_group', 'Negotiated group'],
        ['key_establishment', 'Key establishment'], ['session_established', 'Session established']]),
    })
  }
  for (const c of arr(cf.supplemental_crypto_experiments)) {
    out.crypto.push({
      id: c.audit_log_id, title: `${c.algorithm ?? 'Crypto'} experiment`, origin: 'SUPPLEMENTAL',
      provenance: c.provenance, auditId: c.audit_log_id,
      fields: fields(c, [['decryption_verified', 'Decryption verified'], ['tampering_detected', 'Tampering detected'],
        ['agreement_verified', 'Agreement verified']]),
    })
  }
  const sa = obj(pf.session_assessment)
  if (sa.status === 'ASSESSED' || sa.status === 'NOT_ASSESSED') {
    out.performance.push({
      id: 'performance-session', title: 'Session performance assessment', origin: 'SESSION',
      provenance: sa.provenance, mode: sa.agent_mode ?? null,
      fields: [['Status', sa.status], ['Findings', sa.findings ?? sa.reason ?? null]],
    })
  }
  for (const b of arr(pf.supplemental_benchmarks)) {
    out.performance.push({
      id: b.audit_log_id, title: `Benchmark · ${b.algorithm ?? 'unknown'}`, origin: 'SUPPLEMENTAL',
      provenance: b.provenance, auditId: b.audit_log_id,
      fields: fields(b, [['iterations', 'Iterations'], ['payload_bytes', 'Payload (bytes)'],
        ['verified_iterations', 'Verified iterations'], ['mean_total_ms', 'Mean total (ms)'],
        ['measurement_note', 'Measurement note']]),
    })
  }
  for (const a of arr(ai.agents)) {
    out.ai.push({
      id: a.execution_id || a.agent_id, title: humanise(a.agent_id || 'agent'), origin: 'SESSION',
      provenance: a.provenance, mode: a.mode ?? null, auditId: a.audit_log_id ?? null,
      fields: [['Status', a.status], ['Mode', a.mode], ['Attempts', a.attempts],
        ['Retries performed', performedRetries({ attempts: a.attempts, retryCount: a.retries_performed })],
        ['Findings', a.findings ?? null]],
    })
  }
  for (const g of arr(se.guardrail_test_suites)) {
    const assoc = obj(g.results_association)
    out.guardrails.push({
      id: g.audit_log_id, title: 'Guardrail test suite', origin: 'SUPPLEMENTAL',
      provenance: g.provenance, auditId: g.audit_log_id, tone: g.outcome === 'SUCCESS' ? 'ok' : 'bad',
      fields: [['Total', g.total_tests], ['Passed', g.passed_tests], ['Failed', g.failed_tests],
        ['Pass rate', g.pass_rate],
        ['Per-test association', assoc.status ? `${assoc.status} (${assoc.matched ?? 0}/${assoc.listed ?? 0})` : 'Not included']],
      rows: arr(g.results),
    })
  }
  for (const x of arr(se.controlled_experiments)) {
    out.security.push({
      id: x.audit_log_id, title: humanise(x.experiment || 'controlled experiment'), origin: 'SUPPLEMENTAL',
      provenance: x.provenance, auditId: x.audit_log_id, tone: x.outcome === 'SUCCESS' ? 'ok' : 'bad',
      fields: [['Outcome', x.outcome], ['Recorded checks', x.recorded_checks ?? null]],
    })
  }
  for (const h of arr(hn.assessments)) {
    out.hndl.push({
      id: h.audit_log_id, title: `HNDL · ${humanise(h.data_profile || 'profile')}`, origin: 'SUPPLEMENTAL',
      provenance: h.provenance, mode: h.analyst_mode ?? null, auditId: h.audit_log_id, hypothetical: true,
      fields: [['Key establishment (recorded TLS)', h.key_establishment], ['Source TLS record', h.tls_audit_log_id],
        ['Quantum horizon (assumed, years)', h.quantum_horizon_years], ['Migration (years)', h.migration_years],
        ['Classification', h.classification ?? null], ['Analyst', h.analyst_provenance ?? h.analyst_mode]],
    })
  }
  return out
}

// ─── AI agent cards ───────────────────────────────────────────────────────────

export const AGENT_ORDER = Object.freeze([
  { id: 'crypto_analyst', name: 'Cryptography Analyst' },
  { id: 'threat_analyst', name: 'Threat Intelligence Analyst' },
  { id: 'performance_analyst', name: 'Performance Analyst' },
  { id: 'migration_advisor', name: 'Migration Advisor' },
])

export function agentCards(report) {
  const ai = obj(obj(report).ai_investigation)
  const recorded = ai.status === 'RECORDED'
  const byId = Object.fromEntries(arr(ai.agents).filter(isObject).map((a) => [a.agent_id, a]))
  return AGENT_ORDER.map(({ id, name }) => {
    const a = byId[id]
    if (!a) {
      return { id, name, recorded: false, note: recorded ? 'This agent has no recorded result in the investigation.' : 'No AI investigation is included in this report.' }
    }
    return {
      id, name, recorded: true,
      status: a.status ?? null,
      mode: a.mode ?? null,
      provenance: a.provenance ?? null,
      model: a.model ?? null,
      attempts: Number.isInteger(a.attempts) ? a.attempts : null,
      retries: performedRetries({ attempts: a.attempts, retryCount: a.retries_performed }),
      executionId: a.execution_id ?? null,
      auditId: a.audit_log_id ?? null,
      findings: isObject(a.findings) ? a.findings : null,
    }
  })
}

// ─── Library ──────────────────────────────────────────────────────────────────

export function filterReports(list, query) {
  const q = String(query || '').trim().toLowerCase()
  const rows = arr(list).filter(isObject)
  const sorted = [...rows].sort((a, b) => String(b.generated_at).localeCompare(String(a.generated_at)))
  if (!q) return sorted
  return sorted.filter((r) =>
    [r.report_id, r.session_id, r.overall_status, r.scope, r.content_hash, r.schema_version]
      .some((v) => String(v ?? '').toLowerCase().includes(q))
  )
}

export function knownSessions(list, extra = []) {
  const ids = new Set()
  for (const id of extra) if (isUuid(id)) ids.add(id)
  for (const r of arr(list)) if (isUuid(r?.session_id)) ids.add(r.session_id)
  return [...ids]
}

// ─── Generation request ───────────────────────────────────────────────────────

export function validateGenerationRequest({ sessionId, supplementalIds }) {
  const errors = []
  const sid = String(sessionId || '').trim()
  const ids = arr(supplementalIds)
  if (sid && !isUuid(sid)) errors.push('The session id is not a valid UUID.')
  if (!sid && ids.length === 0) errors.push('Select a workflow session or at least one evidence record.')
  if (ids.length > MAX_SUPPLEMENTAL) errors.push(`At most ${MAX_SUPPLEMENTAL} evidence records can be selected.`)
  if (new Set(ids).size !== ids.length) errors.push('An evidence record is selected twice.')
  if (ids.some((i) => !isUuid(i))) errors.push('An evidence record id is invalid.')
  return {
    ok: errors.length === 0,
    errors,
    body: { ...(sid ? { session_id: sid } : {}), supplemental_audit_ids: ids },
    scope: sid ? 'SESSION' : 'EVIDENCE',
  }
}

// Experiment audit types the backend accepts as supplemental evidence.
export const SUPPLEMENTAL_TYPES = Object.freeze([
  { type: 'TLS_SECURITY_EXPERIMENT', label: 'TLS experiment', provenance: 'LIVE_EXPERIMENT_RECORD' },
  { type: 'CRYPTO_EXPERIMENT', label: 'Crypto experiment', provenance: 'LIVE_EXPERIMENT_RECORD' },
  { type: 'CRYPTO_BENCHMARK', label: 'Benchmark', provenance: 'LIVE_EXPERIMENT_RECORD' },
  { type: 'CRYPTO_SECURITY_EXPERIMENT', label: 'Replay · nonce · tamper', provenance: 'CONTROLLED_SECURITY_TEST' },
  { type: 'ADVERSARIAL_SECURITY_TEST', label: 'Guardrail suite', provenance: 'CONTROLLED_SECURITY_TEST' },
  { type: 'HNDL_SIMULATION', label: 'HNDL simulation', provenance: 'HYPOTHETICAL_SIMULATION' },
])

/** Keep only records the backend will accept (standalone, not session-bound). */
export function selectableEvidence(events, type) {
  return arr(events)
    .filter((e) => isObject(e) && e.event_type === type && isUuid(e.log_id) && (e.session_id === null || e.session_id === undefined))
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
}

// ─── Request safety ───────────────────────────────────────────────────────────

/** Latest-request-wins guard: responses for superseded requests are ignored. */
export function createLatestGuard() {
  let current = 0
  return {
    next() { current += 1; return current },
    invalidate() { current += 1 },
    isCurrent(token) { return token === current },
    peek() { return current },
  }
}

/** In-flight lock preventing duplicate submissions. */
export function createInFlightLock() {
  let held = false
  return {
    tryAcquire() { if (held) return false; held = true; return true },
    release() { held = false },
    get held() { return held },
  }
}

// ─── Export errors ────────────────────────────────────────────────────────────

export function exportErrorMessage(status, format) {
  if (status === 409) return 'The stored report failed integrity verification, so the backend refused the export. Use Verify report for details.'
  if (status === 404) return 'The report was not found.'
  if (status === 503 && format === 'pdf') return 'PDF rendering is unavailable on the server (ReportLab is not installed).'
  if (status === 500) return 'The backend could not render this report.'
  if (!status) return 'The backend is unreachable. Check that it is running on port 8000.'
  return `The export failed (HTTP ${status}).`
}

export function generationErrorMessage(status, message) {
  if (status === 404) return message || 'The selected session or evidence record was not found.'
  if (status === 422) return message || 'The selection was refused by the backend evidence rules.'
  if (status === 500) return 'The backend refused to store the report because it failed validation.'
  if (!status) return 'The backend is unreachable. Check that it is running on port 8000.'
  return message || `Report generation failed (HTTP ${status}).`
}
