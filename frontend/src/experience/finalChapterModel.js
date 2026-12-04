/**
 * QuantumVault AI — Chapters 4–6 model (pure; Step 33C).
 *
 * Explicit user actions may call the existing workflow and report services:
 *   Chapter 4  prepare  INVESTIGATE → RECOMMEND (if needed), record the
 *                       recommendation (if missing), RECOMMEND → APPROVE
 *              approve / reject  the human decision (backend-enforced,
 *                       bound to the configuration hash; performance-risk
 *                       acknowledgment when the plan requires it)
 *   Chapter 5  execute  POST /verify: the backend applies the approved
 *                       change, verifies a real TLS connection and rolls
 *                       back on failure (the only migration engine)
 *              record   VERIFY → REPORT: the persisted workflow outcome
 *   Chapter 6  generate the canonical evidence report (once per session)
 * `finalActions` decides from revalidated backend state whether each action
 * is still needed and permitted; the page adds one in-flight lock. Watching,
 * replaying, skipping or navigating never calls any of them.
 *
 * Outcomes come only from MigrationLab/gatewayModel.migrationOutcome (the
 * workflow) and ReportsLab/archiveModel (the canonical report); nothing here
 * re-decides an outcome.
 */

import { ACTION_ITEM_ID, HYBRID_GROUP, migrationOutcome, verificationFacts } from '../components/MigrationLab/gatewayModel.js'
import { classifyExecution, agentFacts } from '../components/AgentLab/agentModel.js'
import { authenticationClass, keyEstablishmentLabel } from '../components/Reports/reportModel.js'

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const outputOf = (records, phase) => (Array.isArray(records) ? records.find((r) => r?.phase === phase)?.output : null) || null
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v)

export const decisionOf = (session) =>
  (Array.isArray(session?.approvals) ? session.approvals.find((a) => a?.action_item_id === ACTION_ITEM_ID) : null) || null

/** The workflow outcome for this session (single source: gatewayModel). */
export function workflowOutcome(reval, verification = null) {
  if (reval?.status !== 'ok' || !isObject(reval.session)) return 'NO_SESSION'
  const s = reval.session
  return migrationOutcome({
    sessionId: s.session_id, currentPhase: s.current_phase, configuration: s.configuration,
    approvals: s.approvals, evidence: reval.records || [], verification,
  })
}

/**
 * Which Chapter 4–6 actions are still needed and permitted, from backend state.
 * reportLookup: { status: 'idle'|'loading'|'ready'|'error', existing: envelope|null }
 */
export function finalActions({ reval = { status: 'none' }, busy = false, verification = null, reportLookup = { status: 'idle', existing: null } } = {}) {
  const ok = reval.status === 'ok' && isObject(reval.session)
  const s = ok ? reval.session : null
  const records = ok ? reval.records || [] : []
  const phase = s?.current_phase ?? null
  const decision = decisionOf(s)
  const recommended = Boolean(outputOf(records, 'RECOMMEND'))
  const investigated = Boolean(outputOf(records, 'INVESTIGATE'))
  const reported = Boolean(outputOf(records, 'REPORT'))
  const canDecide = !busy && ok && phase === 'APPROVE' && recommended && !decision
  return {
    prepare: !busy && ok && investigated && (phase === 'INVESTIGATE' || phase === 'RECOMMEND'),
    approve: canDecide,
    reject: canDecide,
    // The backend refuses a second execution; the page also never offers it twice.
    execute: !busy && ok && phase === 'APPROVE' && decision?.decision === 'APPROVED' && !verification,
    recordOutcome: !busy && ok && phase === 'VERIFY' && !reported,
    generateReport: !busy && ok && (phase === 'REPORT' || decision?.decision === 'REJECTED') &&
      reportLookup.status === 'ready' && !reportLookup.existing,
  }
}

/** Performance-risk acknowledgment is required unless the plan says performance is acceptable. */
export const riskAcknowledgmentRequired = (recommendation) => recommendation?.performance_acceptable !== 'YES'

export function canApprove(actions, recommendation, acknowledged) {
  return Boolean(actions.approve && recommendation && (!riskAcknowledgmentRequired(recommendation) || acknowledged === true))
}

export function rejectionReasonValid(reason) {
  return typeof reason === 'string' && reason.trim().length > 0 && reason.length <= 500
}

// ─── Chapter 4 views ─────────────────────────────────────────────────────────

const PERF_KEYS_EXCLUDED = /reasoning|plan|evidence_references|disclaimer/i

/** The Migration Advisor's recommendation and the recorded plan (if any). */
export function recommendationView(records) {
  const inv = outputOf(records, 'INVESTIGATE')
  const plan = outputOf(records, 'RECOMMEND')
  if (!inv && !plan) return null
  const advisor = inv?.agent_results?.migration_advisor
  const perf = inv?.agent_results?.performance_analyst
  const rec = inv?.migration_recommendation || {}
  const perfOut = isObject(perf?.output) ? perf.output : null
  const measured = perfOut
    ? Object.entries(perfOut).filter(([k, v]) => !PERF_KEYS_EXCLUDED.test(k) && (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean')).slice(0, 8)
    : []
  return {
    advisor: { exec: classifyExecution(advisor), facts: agentFacts(advisor) },
    performance: { exec: classifyExecution(perf), facts: agentFacts(perf), measured },
    action: rec.primary_action ?? null,
    algorithm: rec.recommended_algorithm ?? null,
    urgency: rec.migration_urgency ?? null,
    requiresHumanApproval: rec.requires_human_approval === true,
    plan: plan ? {
      actionItemId: plan.action_item_id ?? null,
      description: plan.description ?? null,
      priority: plan.priority ?? null,
      current: isObject(plan.current_configuration) ? plan.current_configuration : null,
      target: isObject(plan.target_configuration) ? plan.target_configuration : null,
      currentHash: plan.config_state_hash ?? null,
      targetHash: plan.target_config_hash ?? null,
      performanceAcceptable: plan.performance_acceptable ?? null,
      authenticationRemainsClassical: plan.authentication_remains_classical === true,
      verificationStep: plan.verification_step ?? null,
      rollbackStep: plan.rollback_step ?? null,
      disclaimer: plan.disclaimer ?? null,
      raw: plan,
    } : null,
  }
}

/** The five distinct security components, for the Chapter 4 explanation. */
export const PROTOCOL_COMPONENTS = Object.freeze([
  { id: 'x25519', name: 'X25519', role: 'Classical key establishment', text: 'Elliptic-curve Diffie–Hellman: agrees the session key today.' },
  { id: 'mlkem', name: 'ML-KEM-768', role: 'Post-quantum key encapsulation', text: 'A lattice-based KEM (FIPS 203), designed to resist known quantum attacks under current assumptions.' },
  { id: 'hybrid', name: 'X25519MLKEM768', role: 'Hybrid TLS 1.3 key-exchange group', text: 'Both mechanisms contribute to one session key; it stays secret unless both are broken.' },
  { id: 'aes', name: 'AES-256-GCM', role: 'Symmetric data protection', text: 'Encrypts and authenticates application data with keys derived from the exchange. Unchanged by the migration.' },
  { id: 'cert', name: 'RSA certificate', role: 'Authentication (separate)', text: 'Proves the server’s identity. It remains classical: hybrid key establishment does not make authentication post-quantum.' },
])

// ─── Chapter 5: verification response and evidence ───────────────────────────

const ROLLBACK = ['NOT_REQUIRED', 'VERIFIED', 'RECOVERY_NOT_VERIFIED']

/** Validate POST /workflow/sessions/{id}/verify before anything is shown from it. */
export function validateVerificationResult(raw, sessionId) {
  const errors = []
  if (!isObject(raw)) return { ok: false, errors: ['The verification response is not an object.'] }
  if (raw.status !== 'SUCCESS' && raw.status !== 'FAILURE') errors.push('Unknown verification status.')
  if (raw.session_id !== sessionId) errors.push('The response belongs to a different session.')
  if (!ROLLBACK.includes(raw.rollback_status)) errors.push('Unknown rollback status.')
  if (raw.status === 'SUCCESS' && raw.rollback_status !== 'NOT_REQUIRED') errors.push('A successful verification cannot require a rollback.')
  if (!isObject(raw.configuration_before) || !isObject(raw.configuration_after) || !isObject(raw.attempted_configuration)) errors.push('Configuration records are missing.')
  if (!isObject(raw.verification_evidence)) errors.push('Verification evidence is missing.')
  if (!isUuid(raw.audit_log_id)) errors.push('Missing or invalid audit reference.')
  if (raw.status === 'SUCCESS' && raw.verification_evidence?.negotiated_group !== HYBRID_GROUP) errors.push('A successful verification must have negotiated the hybrid group.')
  return { ok: errors.length === 0, errors }
}

/**
 * What Chapter 5 may reveal. Values appear only from the validated in-tab
 * response (full evidence) or the persisted workflow report (outcome only).
 * Configured values are kept separate from negotiated, verified ones.
 */
export function transformationView({ verification = null, records = [], outcome }) {
  const report = outputOf(records, 'REPORT')
  const facts = verificationFacts(verification, report)
  if (!facts) return { available: false, outcome }
  const ev = facts.source === 'verification' && isObject(verification?.verification_evidence) ? verification.verification_evidence : {}
  const fromResponse = facts.source === 'verification'
  const auth = authenticationClass(ev.signature_algorithm)
  return {
    available: true,
    source: facts.source,
    outcome,
    verified: outcome === 'VERIFIED',
    configured: {
      before: facts.before,
      attempted: fromResponse ? verification.attempted_configuration?.server_group ?? null : report?.algorithm_attempted ?? null,
      after: facts.after,
    },
    negotiated: {
      group: facts.negotiated,
      label: keyEstablishmentLabel(facts.negotiated),
      protocol: fromResponse ? ev.protocol ?? null : null,
      certificateVerified: fromResponse ? ev.certificate_verified === true : null,
      signature: fromResponse ? ev.signature_algorithm ?? null : null,
      authentication: fromResponse ? auth.label : null,
      httpStatus: fromResponse && typeof ev.http_status === 'number' ? ev.http_status : null,
      executionMs: fromResponse && typeof ev.connection_execution_ms === 'number' ? ev.connection_execution_ms : null,
    },
    // The workflow verification records no cipher suite; it is never guessed.
    cipherSuite: null,
    rollback: facts.rollback,
    rollbackEvidence: fromResponse && isObject(verification.rollback_evidence) ? verification.rollback_evidence : null,
    failureReason: facts.failureReason,
    auditId: facts.auditId,
    finalStatus: facts.finalStatus ?? null,
    authenticationRemainsClassical: true,
  }
}

// ─── Outcome-specific narration ──────────────────────────────────────────────

export const VARIANTS = Object.freeze(['verified', 'rolledBack', 'unverified', 'rejected', 'incomplete'])

/** Narration variant for a workflow outcome (gatewayModel) or canonical report outcome (archiveModel id). */
export function outcomeVariant(outcome) {
  switch (outcome) {
    case 'VERIFIED': case 'verified': return 'verified'
    case 'FAILED_ROLLED_BACK': case 'rolled_back': return 'rolledBack'
    case 'FAILED_RECOVERY_UNVERIFIED': case 'MANUAL_REVIEW': case 'failed': case 'manual_review': return 'unverified'
    case 'APPROVAL_REJECTED': case 'rejected': return 'rejected'
    default: return 'incomplete'
  }
}

/**
 * The Chapter 6 conclusion needs both: a verified workflow outcome and, when a
 * canonical report exists, its agreement. Otherwise the most cautious variant wins.
 */
export function finalVariant(workflow, reportOutcomeId = null) {
  const w = outcomeVariant(workflow)
  if (reportOutcomeId === null || reportOutcomeId === undefined) return w
  const r = outcomeVariant(reportOutcomeId)
  if (w === r) return w
  if (w === 'verified' || r === 'verified') return 'unverified' // disagreement is never success
  return w
}

/** The script to narrate for a scene: its outcome variant, or its fixed narration. */
export function scriptFor(scene, variant) {
  if (scene?.narrationVariants) return scene.narrationVariants[variant] || scene.narrationVariants.incomplete || []
  return scene?.narration || []
}

// ─── Stage overlays (conceptual motion driven by recorded state) ─────────────

/**
 * Overlay for the cinematic stage. Chapters 1–3 have none (unchanged).
 *   fusion   two strands (cyan X25519, violet ML-KEM) braiding — conceptual
 *   authorize amber authorization ring: awaiting | approved | rejected
 *   strands  the Chapter 5 connection: verified (joined) | failed | rolled back | pending
 *   seal     the final vault seal: green only when verified AND integrity verified
 */
export function stageOverlay({ chapterId, sceneId, outcome = 'NO_SESSION', decision = null, sealed = false, reportOutcomeId = null }) {
  if (chapterId === 'frankenstein-protocol') {
    if (sceneId === 'protocol') return { kind: 'fusion', state: 'conceptual', label: 'Conceptual: two key-establishment mechanisms combining' }
    if (sceneId === 'decision') {
      const state = decision === 'APPROVED' ? 'approved' : decision === 'REJECTED' ? 'rejected' : 'awaiting'
      return { kind: 'authorize', state, label: state === 'approved' ? 'Human approval recorded · not executed' : state === 'rejected' ? 'Human rejection recorded' : 'Awaiting a human decision' }
    }
    return null
  }
  if (chapterId === 'transformation') {
    if (sceneId !== 'strands' && sceneId !== 'verification') return null
    const state = outcome === 'VERIFIED' ? 'verified'
      : outcome === 'FAILED_ROLLED_BACK' ? 'rolledBack'
        : outcome === 'FAILED_RECOVERY_UNVERIFIED' || outcome === 'MANUAL_REVIEW' ? 'failed'
          : outcome === 'APPROVAL_REJECTED' ? 'rejected' : 'pending'
    const labels = {
      verified: 'Recorded evidence: hybrid connection verified',
      rolledBack: 'Recorded evidence: verification failed · rollback verified',
      failed: 'Recorded evidence: not verified · manual review',
      rejected: 'No transformation: the migration was rejected',
      pending: 'No verified evidence yet · strands not joined',
    }
    return { kind: 'strands', state, label: labels[state] }
  }
  if (chapterId === 'final-seal') {
    if (sceneId !== 'seal') return null
    const v = finalVariant(outcome, reportOutcomeId)
    const state = v === 'verified' && sealed ? 'verified' : v === 'verified' ? 'unsealed' : v
    const labels = {
      verified: 'Verified migration · report integrity verified',
      unsealed: 'Verified migration · report integrity not yet verified',
      rolledBack: 'Outcome recorded: rolled back, not migrated',
      unverified: 'Outcome recorded: not verified',
      rejected: 'Outcome recorded: migration rejected',
      incomplete: 'No final outcome recorded yet',
    }
    return { kind: 'seal', state, label: labels[state] }
  }
  return null
}

// ─── Chapter 6: report lookup and supplemental evidence ──────────────────────

/** The newest canonical report for this session in the library (read-only), or null. */
export function latestSessionReport(list, sessionId) {
  const rows = (Array.isArray(list) ? list : []).filter((r) => isObject(r) && r.session_id === sessionId && isUuid(r.report_id))
  return rows.sort((a, b) => String(b.generated_at).localeCompare(String(a.generated_at)))[0] || null
}

/** Standalone experiment records from earlier chapters that may be attached explicitly. */
export function supplementalCandidates({ tlsAuditId = null, hndlAuditId = null } = {}) {
  const out = []
  if (isUuid(tlsAuditId)) out.push({ id: tlsAuditId, label: 'Chapter 2 TLS experiment record' })
  if (isUuid(hndlAuditId) && hndlAuditId !== tlsAuditId) out.push({ id: hndlAuditId, label: 'Chapter 2 HNDL simulation (hypothetical)' })
  return out
}
