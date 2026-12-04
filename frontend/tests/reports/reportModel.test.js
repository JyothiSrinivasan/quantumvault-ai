/**
 * Step 31B — Reports & Evidence Centre model tests. Run: npm.cmd test
 *
 * Fixtures mirror the backend's canonical `qv-report/1` structure
 * (backend/app/services/report_generator.build_report).
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  STATUS_META, agentCards, authenticationClass, createInFlightLock, createLatestGuard, criteriaView,
  evidenceCatalog, exportErrorMessage, filterReports, generationErrorMessage, integrityState, knownSessions,
  migrationVisual, normalizeReport, provenanceMeta, selectableEvidence, statusMeta, summaryTiles,
  validateEnvelope, validateGenerationRequest, validateVerification,
} from '../../src/components/Reports/reportModel.js'

const RID = '12aa1ae0-7c0f-45c8-acbb-ebedd7793865'
const SID = '97a4ddc6-6b89-4f9f-ad55-b2e8e8780e79'
const HASH = 'a'.repeat(64)
const A1 = '11111111-1111-4111-8111-111111111111'
const A2 = '22222222-2222-4222-8222-222222222222'

const CRITERIA_OK = [
  'human_approval_recorded', 'approval_bound_to_recommended_configuration', 'approval_audit_record_present',
  'verification_audit_record_present', 'rollback_snapshot_present', 'verification_outcome_success',
  'negotiated_group_matches_target', 'rollback_not_required', 'current_configuration_matches_target',
].map((criterion) => ({ criterion, met: true }))

const CLASSICAL = { server_group: 'X25519', client_group: 'X25519', tls_version: 'TLSv1.3', authentication: 'RSA', config_version: 1 }
const HYBRID = { ...CLASSICAL, server_group: 'X25519MLKEM768', client_group: 'X25519MLKEM768', config_version: 2 }

function verifiedReport(overrides = {}) {
  return {
    schema_version: 'qv-report/1',
    report_id: RID,
    generated_at: '2026-01-01T00:00:00+00:00',
    scope: { type: 'SESSION', session_id: SID, session_phase: 'REPORT', investigation_id: 'inv-1',
      investigation_session_id: 'inv-s', supplemental_audit_ids: [A2], environment: 'CONTROLLED_LOCAL_LAB',
      session_audit_truncated: false },
    executive_summary: { overall_status: 'MIGRATION_VERIFIED', headline: 'Verified.',
      key_points: [{ statement: 'TLS discovery recorded.', evidence: [A1] }],
      generation_method: 'DETERMINISTIC_RULES_FROM_RECORDED_EVIDENCE' },
    cryptographic_findings: {
      tls_discovery: { status: 'RECORDED', provenance: 'LIVE_EXPERIMENT_RECORD', evidence_id: 'ev-d', audit_log_id: A1,
        protocol: 'TLSv1.3', negotiated_group: 'X25519', key_establishment: 'CLASSICAL',
        signature_algorithm: 'rsa_pss_rsae_sha256', authentication: 'CLASSICAL', certificate_verified: true },
      supplemental_tls_experiments: [], supplemental_crypto_experiments: [],
    },
    performance_findings: { status: 'NOT_ASSESSED', supplemental_benchmarks: [],
      session_assessment: { status: 'NOT_ASSESSED', provenance: 'AI_NOT_COMPLETED', agent_mode: 'INSUFFICIENT_EVIDENCE', reason: 'none' } },
    ai_investigation: { status: 'RECORDED', investigation_id: 'inv-1', agents: [
      { agent_id: 'crypto_analyst', status: 'SUCCESS', mode: 'LIVE_LOCAL_LLM', provenance: 'AI_LIVE_LLM_VALIDATED',
        model: 'llama3:latest', attempts: 1, retries_performed: 0, execution_id: 'e-c', audit_log_id: A1,
        findings: { key_establishment: 'CLASSICAL' } },
      { agent_id: 'threat_analyst', status: 'SUCCESS', mode: 'DETERMINISTIC_FALLBACK', provenance: 'AI_DETERMINISTIC_FALLBACK',
        model: 'llama3:latest', attempts: 3, retries_performed: 2, execution_id: 'e-t', audit_log_id: A1, findings: {} },
    ], missing_audit_references: [], out_of_scope_audit_references: [] },
    security_experiments: { status: 'INCLUDED', guardrail_test_suites: [], controlled_experiments: [
      { audit_log_id: A2, experiment: 'tampering', outcome: 'SUCCESS', provenance: 'CONTROLLED_SECURITY_TEST',
        recorded_checks: { tampering_detected: true } }] },
    hndl_assessment: { status: 'NOT_SELECTED', provenance: 'NOT_AVAILABLE', assessments: [] },
    migration: {
      recommendation: { status: 'RECORDED', authentication_remains_classical: true },
      approval: { status: 'APPROVED', provenance: 'HUMAN_DECISION', timestamp: 't' },
      configuration: { before: CLASSICAL, attempted: HYBRID, current: HYBRID },
    },
    verification_and_rollback: {
      status: 'RECORDED', outcome: 'SUCCESS', negotiated_group: 'X25519MLKEM768',
      signature_algorithm: 'rsa_pss_rsae_sha256', rollback_status: 'NOT_REQUIRED', workflow_final_status: 'MIGRATION_VERIFIED',
      outcome_assessment: { status: 'MIGRATION_VERIFIED', criteria: CRITERIA_OK, workflow_report_present: true,
        consistent_with_workflow_report: true },
    },
    residual_risks: [{ risk_id: 'CLASSICAL_AUTHENTICATION', severity: 'MEDIUM', description: 'Auth classical.', evidence: [A1] }],
    recommendations: [{ for_risk: 'CLASSICAL_AUTHENTICATION', recommendation: 'Review ML-DSA.' }],
    audit_references: [
      { log_id: A1, event_type: 'TLS_DISCOVERY', outcome: 'SUCCESS', timestamp: 't', origin: 'SESSION' },
      { log_id: A2, event_type: 'CRYPTO_SECURITY_EXPERIMENT', outcome: 'SUCCESS', timestamp: 't', origin: 'SUPPLEMENTAL' },
    ],
    evidence_provenance: { classes: {}, items: [] },
    integrity_checks: [{ check: 'approval_audit_record_present', passed: true }],
    methodology_and_limitations: ['No language model writes this report.'],
    ...overrides,
  }
}

const envelope = (report = verifiedReport()) => ({
  status: 'SUCCESS', report_id: report.report_id, content_hash: HASH, audit_log_id: A1, report,
})

// ─── Envelope and verification validation ────────────────────────────────────

test('a genuine report envelope validates', () => {
  const v = validateEnvelope(envelope(), RID)
  assert.equal(v.ok, true, v.errors.join(' '))
  assert.equal(v.contentHash, HASH)
})

test('envelopes for another report, with a bad hash or a mismatched inner id are rejected', () => {
  assert.equal(validateEnvelope(envelope(), A1).ok, false)
  assert.equal(validateEnvelope({ ...envelope(), content_hash: 'xyz' }).ok, false)
  assert.equal(validateEnvelope({ ...envelope(), report: { ...verifiedReport(), report_id: A2 } }).ok, false)
  assert.equal(validateEnvelope(null).ok, false)
})

test('verification results must be internally consistent', () => {
  const good = { report_id: RID, stored_hash: HASH, recomputed_hash: HASH, content_intact: true,
    generation_audit_verified: true, audit_references_checked: 2, unresolved_audit_references: [], verified: true }
  assert.equal(validateVerification(good, RID).ok, true)
  assert.equal(validateVerification({ ...good, content_intact: false }, RID).ok, false) // verified:true contradicts
  assert.equal(validateVerification({ ...good, unresolved_audit_references: [A1] }, RID).ok, false)
  assert.equal(validateVerification(good, A1).ok, false)
  const { verified, ...missing } = good
  assert.equal(validateVerification(missing, RID).ok, false)
  void verified
})

// ─── Rendering model: backend status is the source of truth ──────────────────

test('a verified report is shown as recorded, with every backend criterion', () => {
  const view = normalizeReport(verifiedReport())
  assert.equal(view.overallStatus, 'MIGRATION_VERIFIED')
  assert.equal(view.legacy, false)
  const c = criteriaView(view)
  assert.equal(c.available, true)
  assert.equal(c.total, 9)
  assert.equal(c.passed, 9)
  assert.equal(c.items[0].label, 'Human approval recorded')
})

test('missing or non-boolean "met" values are never treated as verified', () => {
  const report = verifiedReport()
  report.verification_and_rollback.outcome_assessment.criteria = [
    { criterion: 'human_approval_recorded' },
    { criterion: 'verification_outcome_success', met: 'yes' },
    { criterion: 'rollback_not_required', met: true },
  ]
  const c = criteriaView(normalizeReport(report))
  assert.deepEqual(c.items.map((i) => i.met), [false, false, true])
  assert.equal(c.passed, 1)
})

test('the frontend does not override the backend outcome', () => {
  // Backend says MANUAL_REVIEW_REQUIRED even though criteria look fine: shown as recorded.
  const report = verifiedReport()
  report.executive_summary.overall_status = 'MANUAL_REVIEW_REQUIRED'
  const view = normalizeReport(report)
  assert.equal(view.status.label, 'Manual review required')
  assert.equal(migrationVisual(view).animate, false)
})

test('the migration transformation animates only for backend-verified evidence', () => {
  assert.equal(migrationVisual(normalizeReport(verifiedReport())).animate, true)
  const failing = verifiedReport()
  failing.verification_and_rollback.outcome_assessment.criteria = CRITERIA_OK.map((c, i) => ({ ...c, met: i !== 6 }))
  const v = migrationVisual(normalizeReport(failing))
  assert.equal(v.animate, false)
  assert.equal(v.stage, 'UNVERIFIED')
})

test('migration stages for rollback, not executed and evidence-only reports', () => {
  const rolled = verifiedReport({ executive_summary: { overall_status: 'MIGRATION_FAILED_RECOVERY_VERIFIED', key_points: [] } })
  assert.equal(migrationVisual(normalizeReport(rolled)).stage, 'ROLLED_BACK')
  const approved = verifiedReport({
    executive_summary: { overall_status: 'APPROVED_NOT_EXECUTED', key_points: [] },
    verification_and_rollback: { status: 'NOT_AVAILABLE', outcome_assessment: { status: 'APPROVED_NOT_EXECUTED', criteria: [] } },
  })
  const a = migrationVisual(normalizeReport(approved))
  assert.equal(a.stage, 'NOT_EXECUTED')
  assert.equal(a.negotiatedLabel, 'No verification recorded')
  const evidenceOnly = verifiedReport({
    executive_summary: { overall_status: 'SUPPLEMENTAL_EVIDENCE_ONLY', key_points: [] },
    migration: { recommendation: { status: 'NOT_AVAILABLE' }, approval: { status: 'NOT_APPLICABLE' }, configuration: {} },
    verification_and_rollback: { status: 'NOT_AVAILABLE', outcome_assessment: { status: 'SUPPLEMENTAL_EVIDENCE_ONLY', criteria: [] } },
  })
  assert.equal(migrationVisual(normalizeReport(evidenceOnly)).stage, 'NO_MIGRATION')
  assert.equal(criteriaView(normalizeReport(evidenceOnly)).note, 'No execution criteria apply: no migration was executed.')
})

test('hybrid key establishment is distinguished from post-quantum authentication', () => {
  const v = migrationVisual(normalizeReport(verifiedReport()))
  assert.equal(v.negotiatedLabel, 'Hybrid X25519 + ML-KEM-768')
  assert.equal(v.authentication.kind, 'CLASSICAL')
  assert.equal(v.authenticationRemainsClassical, true)
  assert.equal(authenticationClass('mldsa65').kind, 'POST_QUANTUM')
  assert.equal(authenticationClass('ecdsa_secp256r1_sha256').kind, 'CLASSICAL')
  assert.equal(authenticationClass(null).kind, 'UNKNOWN')
})

// ─── Legacy and unknown reports ──────────────────────────────────────────────

test('legacy reports are displayed without inventing criteria', () => {
  const legacy = verifiedReport({ executive_summary: { overall_status: 'VERIFICATION_RECORDED_REPORT_PENDING', key_points: [] } })
  delete legacy.verification_and_rollback.outcome_assessment
  delete legacy.integrity_checks
  const view = normalizeReport(legacy)
  assert.equal(view.legacy, true)
  assert.deepEqual(view.missingSections, ['integrity_checks'])
  const c = criteriaView(view)
  assert.equal(c.available, false)
  assert.equal(c.items.length, 0)
  assert.match(c.note, /Nothing is marked as verified/)
  assert.match(view.status.label, /legacy/)
  assert.equal(migrationVisual(view).animate, false)
})

test('unknown schemas and statuses are shown as recorded, never mapped to success', () => {
  const view = normalizeReport({ schema_version: 'qv-report/9', report_id: RID, executive_summary: { overall_status: 'ALL_GOOD' } })
  assert.equal(view.schemaKnown, false)
  assert.equal(view.legacy, true)
  assert.match(statusMeta('ALL_GOOD').label, /unrecognised status/)
  assert.equal(statusMeta('ALL_GOOD').tone, 'neutral')
  assert.equal(statusMeta(undefined).label, 'Status not recorded')
  assert.equal(criteriaView(view).available, false)
  // Every backend outcome has a label.
  for (const s of ['MIGRATION_REJECTED', 'APPROVED_NOT_EXECUTED', 'EXECUTED_UNVERIFIED', 'MIGRATION_VERIFIED',
    'MIGRATION_FAILED_RECOVERY_VERIFIED', 'MIGRATION_FAILED_ROLLBACK_FAILED', 'MANUAL_REVIEW_REQUIRED', 'INCONSISTENT_EVIDENCE']) {
    assert.ok(STATUS_META[s], s)
  }
})

// ─── Summary and integrity ───────────────────────────────────────────────────

test('summary tiles reflect recorded values and the integrity state', () => {
  const view = normalizeReport(verifiedReport())
  const tiles = Object.fromEntries(summaryTiles(view, { status: 'idle' }).map((t) => [t.id, t]))
  assert.equal(tiles.outcome.value, 'Migration verified')
  assert.equal(tiles.approval.value, 'Approved')
  assert.equal(tiles.verification.value, 'Success')
  assert.equal(tiles.rollback.value, 'Not required')
  assert.equal(tiles.risks.value, '1 (0 high)')
  assert.equal(tiles.integrity.value, 'Not checked')
})

test('integrity states come only from the backend verification result', () => {
  const refs = normalizeReport(verifiedReport()).auditReferences
  const base = { report_id: RID, stored_hash: HASH, recomputed_hash: HASH, content_intact: true,
    generation_audit_verified: true, unresolved_audit_references: [], verified: true }
  assert.equal(integrityState({ status: 'done', result: base }, refs).state, 'VERIFIED')
  const mismatch = integrityState({ status: 'done', result: { ...base, recomputed_hash: 'b'.repeat(64), content_intact: false, verified: false } }, refs)
  assert.equal(mismatch.state, 'CONTENT_MISMATCH')
  assert.equal(integrityState({ status: 'done', result: { ...base, generation_audit_verified: false, verified: false } }, refs).state, 'GENERATION_UNVERIFIED')
  const unresolved = integrityState({ status: 'done', result: { ...base, unresolved_audit_references: [A2], verified: false } }, refs)
  assert.equal(unresolved.state, 'UNRESOLVED_REFERENCES')
  assert.deepEqual(unresolved.resolved, [A1])
  assert.deepEqual(unresolved.unresolved, [A2])
  assert.equal(integrityState({ status: 'checking' }).state, 'CHECKING')
  assert.equal(integrityState({ status: 'error', error: 'x' }).state, 'ERROR')
  assert.equal(integrityState(null).state, 'NOT_CHECKED')
})

// ─── Evidence explorer and agents ────────────────────────────────────────────

test('evidence keeps provenance, origin and the hypothetical label', () => {
  const report = verifiedReport({
    hndl_assessment: { status: 'INCLUDED', provenance: 'HYPOTHETICAL_SIMULATION', assessments: [
      { audit_log_id: A2, provenance: 'HYPOTHETICAL_SIMULATION', data_profile: 'health_records', analyst_mode: 'LIVE_LOCAL_LLM',
        classification: { harvest_exposure: 'EXPOSED_BEFORE_EXPIRY' } }] },
  })
  report.security_experiments.guardrail_test_suites = [{ audit_log_id: A1, outcome: 'FAILURE', provenance: 'CONTROLLED_SECURITY_TEST',
    total_tests: 3, passed_tests: 2, failed_tests: 1, results: [{ test_id: 't1', passed: true }],
    results_association: { status: 'PARTIAL', matched: 1, listed: 3 } }]
  const c = evidenceCatalog(report)
  assert.equal(c.tls[0].provenance, 'LIVE_EXPERIMENT_RECORD')
  assert.equal(c.tls[0].origin, 'SESSION')
  assert.equal(c.security[0].origin, 'SUPPLEMENTAL')
  assert.equal(c.hndl[0].hypothetical, true)
  assert.equal(c.hndl[0].provenance, 'HYPOTHETICAL_SIMULATION')
  assert.equal(c.guardrails[0].tone, 'bad')
  assert.ok(c.guardrails[0].fields.some(([k, v]) => k === 'Per-test association' && v === 'PARTIAL (1/3)'))
  assert.equal(c.crypto.length, 0) // nothing inferred for empty categories
  assert.equal(provenanceMeta('HYPOTHETICAL_SIMULATION').dashed, true)
  assert.match(provenanceMeta('SOMETHING_NEW').label, /SOMETHING_NEW/)
})

test('four agent cards in fixed order; missing agents are not invented', () => {
  const cards = agentCards(verifiedReport())
  assert.deepEqual(cards.map((c) => c.id), ['crypto_analyst', 'threat_analyst', 'performance_analyst', 'migration_advisor'])
  assert.equal(cards[0].provenance, 'AI_LIVE_LLM_VALIDATED')
  assert.equal(cards[1].provenance, 'AI_DETERMINISTIC_FALLBACK')
  assert.equal(cards[1].retries, 2) // 3 attempts = 2 retries
  assert.equal(cards[2].recorded, false)
  assert.match(cards[2].note, /no recorded result/)
  const none = agentCards(verifiedReport({ ai_investigation: { status: 'NOT_AVAILABLE' } }))
  assert.ok(none.every((c) => c.recorded === false))
})

// ─── Library, sessions and generation input ──────────────────────────────────

test('library search and ordering', () => {
  const list = [
    { report_id: A1, generated_at: '2026-01-01', overall_status: 'MIGRATION_VERIFIED', session_id: SID, scope: 'SESSION' },
    { report_id: A2, generated_at: '2026-02-01', overall_status: 'SUPPLEMENTAL_EVIDENCE_ONLY', session_id: null, scope: 'EVIDENCE' },
  ]
  assert.deepEqual(filterReports(list, '').map((r) => r.report_id), [A2, A1])
  assert.deepEqual(filterReports(list, 'verified').map((r) => r.report_id), [A1])
  assert.deepEqual(filterReports(list, SID.slice(0, 8)).map((r) => r.report_id), [A1])
  assert.deepEqual(filterReports(null, 'x'), [])
  assert.deepEqual(knownSessions(list, [SID, 'bad']), [SID])
})

test('generation requests are validated before submission', () => {
  assert.equal(validateGenerationRequest({ sessionId: '', supplementalIds: [] }).ok, false)
  assert.equal(validateGenerationRequest({ sessionId: 'nope', supplementalIds: [] }).ok, false)
  assert.equal(validateGenerationRequest({ sessionId: '', supplementalIds: [A1, A1] }).ok, false)
  assert.equal(validateGenerationRequest({ sessionId: '', supplementalIds: Array(26).fill(0).map((_, i) => `${String(i).padStart(8, '0')}-0000-4000-8000-000000000000`) }).ok, false)
  const ev = validateGenerationRequest({ sessionId: '', supplementalIds: [A1] })
  assert.equal(ev.ok, true)
  assert.equal(ev.scope, 'EVIDENCE')
  assert.deepEqual(ev.body, { supplemental_audit_ids: [A1] })
  const s = validateGenerationRequest({ sessionId: ` ${SID} `, supplementalIds: [] })
  assert.deepEqual(s.body, { session_id: SID, supplemental_audit_ids: [] })
  assert.equal(s.scope, 'SESSION')
})

test('only standalone records of the requested type are selectable', () => {
  const events = [
    { log_id: A1, event_type: 'HNDL_SIMULATION', session_id: null, timestamp: '2' },
    { log_id: A2, event_type: 'HNDL_SIMULATION', session_id: SID, timestamp: '3' },
    { log_id: RID, event_type: 'TLS_SECURITY_EXPERIMENT', session_id: null, timestamp: '1' },
  ]
  assert.deepEqual(selectableEvidence(events, 'HNDL_SIMULATION').map((e) => e.log_id), [A1])
})

// ─── Export errors and request safety ────────────────────────────────────────

test('export and generation errors are explained precisely', () => {
  assert.match(exportErrorMessage(409, 'pdf'), /integrity verification/)
  assert.match(exportErrorMessage(404, 'json'), /not found/)
  assert.match(exportErrorMessage(503, 'pdf'), /PDF rendering is unavailable/)
  assert.match(exportErrorMessage(undefined, 'html'), /unreachable/)
  assert.match(exportErrorMessage(500, 'html'), /could not render/)
  assert.match(generationErrorMessage(422, 'Audit record x belongs to a workflow session'), /belongs to a workflow session/)
  assert.match(generationErrorMessage(500), /failed validation/)
})

test('stale responses are ignored: only the latest request may update state', async () => {
  const guard = createLatestGuard()
  const applied = []
  const request = (value, delay) => {
    const token = guard.next()
    return new Promise((r) => setTimeout(r, delay)).then(() => { if (guard.isCurrent(token)) applied.push(value) })
  }
  await Promise.all([request('first (slow)', 30), request('second (fast)', 5)])
  assert.deepEqual(applied, ['second (fast)'])
  const t = guard.next()
  guard.invalidate()
  assert.equal(guard.isCurrent(t), false)
})

test('duplicate generation submissions are blocked while one is in flight', () => {
  const lock = createInFlightLock()
  assert.equal(lock.tryAcquire(), true)
  assert.equal(lock.tryAcquire(), false)
  assert.equal(lock.held, true)
  lock.release()
  assert.equal(lock.tryAcquire(), true)
})
