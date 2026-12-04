/**
 * QuantumVault AI — experience evidence adapters (pure; Step 33A).
 *
 * Read-only views over records the backend already produced, for the
 * chapters to reference. The backend stays the source of truth:
 *   - no parallel migration engine: outcomes come from
 *     MigrationLab/gatewayModel.migrationOutcome over the persisted session;
 *   - AI provenance comes from AgentLab/agentModel.classifyExecution;
 *   - nothing missing is filled in. Absent records are "unexecuted"; a
 *     failed revalidation makes every session item "unavailable".
 * The adapters never call the API; ExperiencePage loads the session with
 * read-only GET requests and passes the result in.
 */

import { migrationOutcome } from '../components/MigrationLab/gatewayModel.js'
import { classifyExecution } from '../components/AgentLab/agentModel.js'

export const EVIDENCE_LABELS = Object.freeze({
  tlsDiscovery: 'Classical TLS discovery',
  tlsExperiment: 'TLS experiment audit record',
  hndl: 'HNDL simulation',
  investigation: 'AI investigation',
  benchmarks: 'Benchmark evidence',
  recommendation: 'Migration recommendation',
  approval: 'Human approval or rejection',
  verification: 'Verification and rollback result',
  report: 'Workflow report',
  integrity: 'Report integrity verification',
})

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const outputOf = (records, phase) => (Array.isArray(records) ? records.find((r) => r?.phase === phase)?.output : null) || null
const unexecuted = (key) => ({ key, label: EVIDENCE_LABELS[key], status: 'unexecuted', provenance: 'UNAVAILABLE', detail: 'Not executed yet.' })

function investigationProvenance(output) {
  const execs = Object.values(output?.agent_results || {}).map((a) => classifyExecution(a))
  const modes = execs.map((e) => e.mode)
  if (modes.includes('LIVE_LOCAL_LLM')) return 'LIVE_LLM'
  if (modes.length && modes.every((m) => m === 'DETERMINISTIC_FALLBACK')) {
    // Step 37: live inference disabled by the deployment (no model attempt) is not a fallback.
    return execs.every((e) => e.reason === 'DISABLED') ? 'DETERMINISTIC_DISABLED' : 'DETERMINISTIC_FALLBACK'
  }
  return 'RECORDED_EVIDENCE'
}

/**
 * Add evidence validated in this tab outside the workflow session:
 *   tlsExperiment  a validated TLS lab response ({ raw, view, auditId })
 *   hndl           a validated HNDL assessment (backend-reloaded TLS evidence)
 */
function withExtras(result, extras = {}) {
  const t = extras.tlsExperiment
  if (t?.view) {
    result.items.tlsExperiment = {
      key: 'tlsExperiment', label: EVIDENCE_LABELS.tlsExperiment, status: 'recorded', provenance: 'REAL_EXPERIMENT', output: t,
      detail: t.view.verdict === 'VERIFIED_CONNECTION' ? `Verified connection · ${t.view.negotiatedGroup}` : `Connection not established (${t.view.outcome})`,
    }
  }
  const h = extras.hndl
  if (h?.classification) {
    result.items.hndl = {
      key: 'hndl', label: EVIDENCE_LABELS.hndl, status: 'recorded', provenance: 'HYPOTHETICAL', output: h,
      detail: `Hypothetical assessment · ${h.classification.harvest_exposure}`,
    }
  }
  return result
}

/**
 * revalidation: { status: 'none' | 'loading' | 'ok' | 'missing' | 'unavailable', session, records }
 * Only status 'ok' (the backend just returned the session) produces recorded items.
 */
export function experienceEvidence(revalidation, extras = {}) {
  return withFinalExtras(withExtras(sessionEvidence(revalidation, extras.verification ?? null), extras), extras)
}

/**
 * Chapters 4–6 extras (Step 33C), added only for the same, revalidated session:
 *   verification  the validated in-tab POST /verify response
 *   canonical     { reportId, statusLabel } of the canonical report for this session
 *   integrity     the validated GET /reports/{id}/verify result for that report
 */
function withFinalExtras(result, extras) {
  if (result.status !== 'ok') return result
  const c = extras.canonical
  if (c?.reportId) {
    result.items.report = { key: 'report', label: EVIDENCE_LABELS.report, status: 'recorded', provenance: 'RECORDED_EVIDENCE', output: c,
      detail: `Evidence report ${c.reportId.slice(0, 8)}… · ${c.statusLabel || 'status recorded'}.` }
  }
  const i = extras.integrity
  if (c?.reportId && isObject(i) && i.report_id === c.reportId && typeof i.verified === 'boolean') {
    result.items.integrity = { key: 'integrity', label: EVIDENCE_LABELS.integrity, status: 'recorded', provenance: 'RECORDED_EVIDENCE', output: i,
      detail: i.verified ? 'SHA-256 content hash and audit references verified by the backend (not a digital signature).'
        : 'The backend integrity check did not pass. Nothing is sealed.' }
  }
  return result
}

function sessionEvidence(revalidation, verification = null) {
  const keys = Object.keys(EVIDENCE_LABELS)
  const items = Object.fromEntries(keys.map((k) => [k, unexecuted(k)]))
  const status = revalidation?.status || 'none'
  if (status === 'unavailable' || status === 'loading') {
    for (const k of keys) items[k] = { ...items[k], status: status === 'loading' ? 'unexecuted' : 'unavailable', detail: status === 'loading' ? 'Revalidating with the backend…' : 'The backend could not be reached; nothing is shown as recorded.' }
    return { status, sessionId: null, items, outcome: null }
  }
  if (status !== 'ok' || !isObject(revalidation.session)) return { status, sessionId: null, items, outcome: null }

  const session = revalidation.session
  const records = Array.isArray(revalidation.records) ? revalidation.records : []
  const rec = (key, output, provenance, detail) => { items[key] = { key, label: EVIDENCE_LABELS[key], status: 'recorded', provenance, detail, output } }

  const discovery = outputOf(records, 'DISCOVER')
  if (discovery) rec('tlsDiscovery', discovery, 'RECORDED_EVIDENCE', `Negotiated ${discovery.negotiated_group ?? 'not recorded'}; certificate ${discovery.certificate_verified ? 'verified' : 'not verified'}.`)
  const investigation = outputOf(records, 'INVESTIGATE')
  if (investigation) rec('investigation', investigation, investigationProvenance(investigation), `Investigation ${investigation.investigation_id ?? ''}`.trim())
  const recommendation = outputOf(records, 'RECOMMEND')
  if (recommendation) rec('recommendation', recommendation, 'RECORDED_EVIDENCE', `Target ${recommendation.target_configuration?.server_group ?? 'not recorded'}; nothing changed yet.`)
  const approval = (session.approvals || []).find((a) => a?.action_item_id === 'migrate-to-hybrid')
  if (approval && (approval.decision === 'APPROVED' || approval.decision === 'REJECTED')) {
    rec('approval', approval, 'RECORDED_EVIDENCE', approval.decision === 'APPROVED' ? 'Approved by a human. Approval alone executes nothing.' : 'Rejected by a human. No change authorized.')
  }
  const report = outputOf(records, 'REPORT')
  if (report) {
    rec('report', report, 'RECORDED_EVIDENCE', `Final status ${report.final_status ?? 'not recorded'}.`)
    if (report.migration_outcome === 'SUCCESS' || report.migration_outcome === 'FAILURE') {
      rec('verification', report, 'RECORDED_EVIDENCE', `Verification ${report.migration_outcome}; rollback ${report.rollback_status ?? 'not recorded'}.`)
    }
  }
  // A validated in-tab verification response for this same session (Chapter 5).
  const v = isObject(verification) && verification.session_id === session.session_id ? verification : null
  if (v && items.verification.status !== 'recorded') {
    rec('verification', v, 'REAL_EXPERIMENT', `Verification ${v.status}; rollback ${v.rollback_status ?? 'not recorded'}.`)
  }

  const outcome = migrationOutcome({
    sessionId: session.session_id, currentPhase: session.current_phase, configuration: session.configuration,
    approvals: session.approvals, evidence: records, verification: v,
  })
  return { status, sessionId: session.session_id ?? null, items, outcome }
}

/** Facts that may unlock outcome sound cues. Everything defaults to false. */
export function cueEvidence(evidence) {
  const i = evidence?.items || {}
  const d = i.tlsDiscovery?.status === 'recorded' ? i.tlsDiscovery.output : null
  const t = i.tlsExperiment?.status === 'recorded' ? i.tlsExperiment.output?.view : null
  return {
    tlsVerified: Boolean(d && d.certificate_verified === true && d.http_status === 200 && typeof d.negotiated_group === 'string'),
    tlsRejected: Boolean(t && (t.verdict === 'EXPECTED_REJECTION' || t.verdict === 'UNEXPECTED_REJECTION')),
    approvalRecorded: i.approval?.status === 'recorded' && i.approval.output?.decision === 'APPROVED',
    approvalRejected: i.approval?.status === 'recorded' && i.approval.output?.decision === 'REJECTED',
    migrationVerified: evidence?.outcome === 'VERIFIED',
    migrationFailed: evidence?.outcome === 'FAILED_RECOVERY_UNVERIFIED' || evidence?.outcome === 'MANUAL_REVIEW',
    rollbackVerified: evidence?.outcome === 'FAILED_ROLLED_BACK',
    integrityVerified: i.integrity?.status === 'recorded' && i.integrity.output?.verified === true,
  }
}
