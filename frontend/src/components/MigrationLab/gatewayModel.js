/**
 * QuantumVault AI — Migration Workflow transformation-chamber model
 * (pure; Step 32B).
 *
 * Six gateways, each with its own purpose:
 *   DISCOVER     read the live classical TLS configuration (backend-verified)
 *   INVESTIGATE  four analysts examine the recorded evidence
 *   RECOMMEND    a migration plan; nothing is changed
 *   APPROVE      a human decision bound to the configuration hash
 *   VERIFY       the backend executes the approved change and verifies TLS
 *   REPORT       the final, persisted outcome
 *
 * Accuracy rules enforced here:
 *   - The classical-to-hybrid transformation is shown ONLY when verified
 *     backend evidence says so: verification SUCCESS, rollback NOT_REQUIRED,
 *     negotiated / final group X25519MLKEM768, and the persisted session
 *     configuration is X25519MLKEM768 (or a MIGRATION_VERIFIED report that
 *     agrees with the persisted configuration).
 *   - Approval alone never shows a migration: it is "approved, not executed".
 *   - Rejected approval, failed verification, verified rollback, unverified
 *     recovery, manual review and incomplete workflows each have their own
 *     outcome. Anything inconsistent is MANUAL_REVIEW, never success.
 */

export const HYBRID_GROUP = 'X25519MLKEM768'
export const CLASSICAL_GROUP = 'X25519'
export const ACTION_ITEM_ID = 'migrate-to-hybrid'

export const GATES = Object.freeze([
  { id: 'DISCOVER', title: 'Discover', purpose: 'Read and verify the live classical TLS configuration.', glyph: 'lens' },
  { id: 'INVESTIGATE', title: 'Investigate', purpose: 'Four analysts examine the recorded cryptographic, threat and performance evidence.', glyph: 'agents' },
  { id: 'RECOMMEND', title: 'Recommend', purpose: 'Prepare a hybrid migration plan bound to the current configuration hash. Nothing changes.', glyph: 'blueprint' },
  { id: 'APPROVE', title: 'Approve', purpose: 'A human operator approves or rejects. Agents cannot authorize changes.', glyph: 'key' },
  { id: 'VERIFY', title: 'Verify', purpose: 'The backend applies the approved change and verifies a real TLS connection; it rolls back on failure.', glyph: 'handshake' },
  { id: 'REPORT', title: 'Report', purpose: 'Seal the persisted outcome and remaining cryptographic risks.', glyph: 'seal' },
])

export const OUTCOMES = Object.freeze({
  NO_SESSION: { kind: 'pending', label: 'No laboratory session',
    text: 'Initialize or load a session. Nothing is shown until there is persisted workflow evidence.' },
  IN_PROGRESS: { kind: 'pending', label: 'Workflow in progress',
    text: 'The workflow has not reached a human decision yet. The configuration is unchanged.' },
  AWAITING_APPROVAL: { kind: 'warning', label: 'Awaiting human decision',
    text: 'A migration plan exists. No change can happen until a human approves it.' },
  APPROVAL_REJECTED: { kind: 'rejected', label: 'Approval rejected',
    text: 'The human operator rejected the migration. No configuration change was authorized.' },
  APPROVED_NOT_EXECUTED: { kind: 'warning', label: 'Approved · not executed',
    text: 'Human approval is recorded. Approval alone changes nothing: the configuration stays classical until the backend executes and verifies the migration.' },
  VERIFY_NOT_LOADED: { kind: 'warning', label: 'Verification outcome not loaded',
    text: 'The verification ran, but its outcome is not available in this view. Generate the final report to read the persisted outcome.' },
  VERIFIED: { kind: 'verified', label: 'Hybrid migration verified',
    text: 'The backend verified a real TLS 1.3 connection with X25519MLKEM768 key establishment. Authentication remains classical (RSA).' },
  FAILED_ROLLED_BACK: { kind: 'failed', label: 'Migration failed · rollback verified',
    text: 'Hybrid verification failed. The original classical configuration was restored and a classical connection was verified.' },
  FAILED_RECOVERY_UNVERIFIED: { kind: 'failed', label: 'Migration failed · recovery not verified',
    text: 'Hybrid verification failed and the restored configuration could not be verified. Manual review is required.' },
  MANUAL_REVIEW: { kind: 'failed', label: 'Manual review required',
    text: 'The persisted evidence does not describe a verified migration or a verified recovery. Nothing is claimed.' },
})

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const groupOf = (c) => (isObject(c) && typeof c.server_group === 'string' ? c.server_group : null)
const outputOf = (evidence, phase) =>
  (Array.isArray(evidence) ? evidence.find((r) => r?.phase === phase)?.output : null) || null

/**
 * Normalise the verification evidence. `verification` is the in-tab
 * POST /workflow/verify response; `report` the persisted final report.
 * Returns null when no verification outcome is available.
 */
export function verificationFacts(verification, report) {
  if (isObject(verification) && (verification.status === 'SUCCESS' || verification.status === 'FAILURE')) {
    return {
      source: 'verification',
      outcome: verification.status,
      rollback: verification.rollback_status ?? null,
      negotiated: verification.verification_evidence?.negotiated_group ?? null,
      after: groupOf(verification.configuration_after),
      before: groupOf(verification.configuration_before),
      failureReason: verification.failure_reason ?? null,
      auditId: verification.audit_log_id ?? null,
    }
  }
  if (isObject(report) && (report.migration_outcome === 'SUCCESS' || report.migration_outcome === 'FAILURE')) {
    return {
      source: 'report',
      outcome: report.migration_outcome,
      rollback: report.rollback_status ?? null,
      negotiated: report.negotiated_group ?? null,
      after: groupOf(report.final_configuration),
      before: report.algorithm_before ?? null,
      failureReason: report.failure_reason ?? null,
      auditId: report.verification_audit_id ?? null,
      finalStatus: report.final_status ?? null,
    }
  }
  return null
}

/** Decide the overall outcome from persisted workflow state. */
export function migrationOutcome(input = {}) {
  const { sessionId, currentPhase, configuration, approvals, evidence, verification, report: reportIn } = input
  if (!sessionId) return 'NO_SESSION'

  const recommendation = outputOf(evidence, 'RECOMMEND')
  const report = reportIn || outputOf(evidence, 'REPORT')
  const approval = Array.isArray(approvals) ? approvals.find((a) => a?.action_item_id === ACTION_ITEM_ID) : null
  const facts = verificationFacts(verification, report)
  const persisted = groupOf(configuration)

  if (approval?.decision === 'REJECTED') return 'APPROVAL_REJECTED'

  if (facts) {
    if (!approval || approval.decision !== 'APPROVED') return 'MANUAL_REVIEW'
    if (facts.outcome === 'SUCCESS') {
      const verified = facts.rollback === 'NOT_REQUIRED' &&
        facts.negotiated === HYBRID_GROUP && facts.after === HYBRID_GROUP && persisted === HYBRID_GROUP &&
        (facts.source !== 'report' || facts.finalStatus === 'MIGRATION_VERIFIED')
      return verified ? 'VERIFIED' : 'MANUAL_REVIEW'
    }
    // FAILURE
    if (facts.rollback === 'VERIFIED') {
      const restored = persisted === CLASSICAL_GROUP && (facts.after === null || facts.after === CLASSICAL_GROUP) &&
        (facts.source !== 'report' || facts.finalStatus === 'MIGRATION_FAILED_RECOVERY_VERIFIED')
      return restored ? 'FAILED_ROLLED_BACK' : 'MANUAL_REVIEW'
    }
    if (facts.rollback === 'RECOVERY_NOT_VERIFIED') return 'FAILED_RECOVERY_UNVERIFIED'
    return 'MANUAL_REVIEW'
  }

  if (isObject(report)) return 'MANUAL_REVIEW'
  if (currentPhase === 'VERIFY' || currentPhase === 'REPORT') return 'VERIFY_NOT_LOADED'
  if (approval?.decision === 'APPROVED') return 'APPROVED_NOT_EXECUTED'
  if (recommendation && currentPhase === 'APPROVE') return 'AWAITING_APPROVAL'
  return 'IN_PROGRESS'
}

/**
 * Per-gate state. state: locked (not reached) | current | passed | approved
 * | rejected | failed | warning. `kind` is the StatusBadge kind.
 */
export function gatewayStates(input = {}) {
  const outcome = migrationOutcome(input)
  const { sessionId, currentPhase, evidence, approvals } = input
  const approval = Array.isArray(approvals) ? approvals.find((a) => a?.action_item_id === ACTION_ITEM_ID) : null
  const has = (phase) => Boolean(outputOf(evidence, phase))
  const phaseIdx = GATES.findIndex((g) => g.id === currentPhase)
  const g = (state, kind, note) => ({ state, kind, note })

  const states = {
    DISCOVER: has('DISCOVER') ? g('passed', 'verified', 'Classical X25519 connection verified by the backend.')
      : sessionId && currentPhase === 'DISCOVER' ? g('current', 'pending', 'Run TLS discovery.') : g('locked', 'pending', 'Not reached.'),
    INVESTIGATE: has('INVESTIGATE') ? g('passed', 'verified', 'Investigation evidence recorded.')
      : currentPhase === 'INVESTIGATE' ? g('current', 'pending', 'Activate the analysts.') : g('locked', 'pending', 'Not reached.'),
    RECOMMEND: has('RECOMMEND') ? g('passed', 'verified', 'Plan recorded; configuration unchanged.')
      : currentPhase === 'RECOMMEND' ? g('current', 'pending', 'Generate the migration plan.') : g('locked', 'pending', 'Not reached.'),
    APPROVE: approval?.decision === 'APPROVED' ? g('approved', 'verified', 'Human approval recorded. Not a migration.')
      : approval?.decision === 'REJECTED' ? g('rejected', 'rejected', 'Human rejection recorded.')
        : currentPhase === 'APPROVE' ? g('current', 'warning', 'Awaiting a human decision.') : g('locked', 'pending', 'Not reached.'),
    VERIFY: g('locked', 'pending', 'Not reached.'),
    // The sealed report takes the colour of its outcome: green only for a verified migration.
    REPORT: has('REPORT')
      ? g(outcome === 'VERIFIED' ? 'passed' : OUTCOMES[outcome].kind === 'failed' ? 'failed' : 'warning', OUTCOMES[outcome].kind, OUTCOMES[outcome].label)
      : currentPhase === 'VERIFY' ? g('current', 'pending', 'Generate the final report.') : g('locked', 'pending', 'Not reached.'),
  }

  if (outcome === 'VERIFIED') states.VERIFY = g('passed', 'verified', 'Hybrid TLS connection verified.')
  else if (outcome === 'FAILED_ROLLED_BACK') states.VERIFY = g('failed', 'failed', 'Verification failed; rollback verified.')
  else if (outcome === 'FAILED_RECOVERY_UNVERIFIED') states.VERIFY = g('failed', 'failed', 'Verification failed; recovery not verified.')
  else if (outcome === 'MANUAL_REVIEW') states.VERIFY = g('warning', 'warning', 'Outcome inconsistent; manual review.')
  else if (outcome === 'VERIFY_NOT_LOADED') states.VERIFY = g('warning', 'warning', 'Outcome not loaded in this view.')
  else if (outcome === 'APPROVED_NOT_EXECUTED') states.VERIFY = g('locked', 'pending', 'Not executed: approval alone changes nothing.')

  // A gate never appears reached beyond the persisted phase (except evidence it holds).
  if (phaseIdx >= 0) {
    for (let i = phaseIdx + 1; i < GATES.length; i += 1) {
      const id = GATES[i].id
      if (states[id].state === 'current') states[id] = g('locked', 'pending', 'Not reached.')
    }
  }
  return { outcome, meta: OUTCOMES[outcome], states }
}

/**
 * Chamber visual for the playback: what the configuration capsule may show.
 *   transform    classical → hybrid braid (VERIFIED only)
 *   barrier      gate id where a red barrier stands (rejection / failure)
 *   rollback     'verified' | 'unverified' | null
 */
export function chamberModel(input = {}) {
  const { outcome, meta, states } = gatewayStates(input)
  const reached = GATES.filter((gt) => states[gt.id].state !== 'locked').map((gt) => gt.id)
  const furthest = reached.length ? GATES.findIndex((gt) => gt.id === reached[reached.length - 1]) : -1
  return {
    outcome, meta, states,
    transform: outcome === 'VERIFIED',
    barrier: outcome === 'APPROVAL_REJECTED' ? 'APPROVE'
      : outcome === 'FAILED_ROLLED_BACK' || outcome === 'FAILED_RECOVERY_UNVERIFIED' ? 'VERIFY' : null,
    rollback: outcome === 'FAILED_ROLLED_BACK' ? 'verified' : outcome === 'FAILED_RECOVERY_UNVERIFIED' ? 'unverified' : null,
    furthest,
    timeline: GATES.slice(0, Math.max(furthest + 1, 0)).map((gt) => ({
      id: gt.id, title: `${gt.title} gateway`, text: `${gt.purpose} ${states[gt.id].note}`, duration: gt.id === 'VERIFY' ? 5 : 3.6,
    })),
  }
}
