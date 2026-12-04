/**
 * QuantumVault AI — Digital forensic archive model (pure; Step 32B Group C).
 *
 * A thin layer over the existing report adapters (Reports/reportModel.js):
 * evidenceCatalog for the dossiers, migrationVisual / criteria for the
 * migration outcome and integrityState for the seal. Nothing is recomputed:
 *   - each dossier's class comes from its recorded provenance;
 *   - the migration outcome comes only from the backend overall status and
 *     its criteria. Supplemental evidence never changes it, and a report's
 *     existence never implies success;
 *   - the integrity seal is "verified" only when the backend verification
 *     result says so. It is a SHA-256 content-hash and audit-reference check,
 *     not a digital signature and not tamper-proof storage.
 */

import { evidenceCatalog, integrityState, migrationVisual } from '../Reports/reportModel.js'

/** Archive shelves, in assembly order. */
export const SHELVES = Object.freeze([
  { id: 'tls', title: 'TLS experiment records' },
  { id: 'crypto', title: 'Cryptographic experiment records' },
  { id: 'performance', title: 'Benchmark records' },
  { id: 'ai', title: 'AI investigation findings' },
  { id: 'security', title: 'Security experiment evidence' },
  { id: 'guardrails', title: 'Guardrail and authorization records' },
  { id: 'hndl', title: 'HNDL simulation (hypothetical)' },
  { id: 'migration', title: 'Migration approval and verification' },
])

/** Evidence classes shown on every dossier. */
export const CLASSES = Object.freeze({
  real: { label: 'Real experimental evidence', kind: 'verified', hue: '#22d3ee' },
  workflow: { label: 'Recorded workflow / human decision', kind: 'verified', hue: '#EAB308' },
  ai_live: { label: 'Recorded AI analysis (live local LLM, validated)', kind: 'verified', hue: '#a78bfa' },
  ai_fallback: { label: 'Deterministic fallback analysis', kind: 'warning', hue: '#F59E0B' },
  ai_disabled: { label: 'Deterministic analysis — live model disabled on this deployment', kind: 'pending', hue: '#94a3b8' },
  controlled: { label: 'Controlled security experiment', kind: 'verified', hue: '#F97316' },
  rules: { label: 'Deterministic rules', kind: 'pending', hue: '#94a3b8' },
  hypothetical: { label: 'Hypothetical simulation', kind: 'warning', hue: '#D946EF' },
  unresolved: { label: 'Missing or unresolved evidence', kind: 'pending', hue: '#64748b' },
})

const PROVENANCE_CLASS = Object.freeze({
  LIVE_EXPERIMENT_RECORD: 'real',
  WORKFLOW_RECORD: 'workflow',
  HUMAN_DECISION: 'workflow',
  AI_LIVE_LLM_VALIDATED: 'ai_live',
  AI_DETERMINISTIC_FALLBACK: 'ai_fallback',
  AI_DETERMINISTIC_LIVE_MODEL_DISABLED: 'ai_disabled',
  AI_NOT_COMPLETED: 'unresolved',
  CONTROLLED_SECURITY_TEST: 'controlled',
  HYPOTHETICAL_SIMULATION: 'hypothetical',
  DETERMINISTIC_RULES: 'rules',
  NOT_AVAILABLE: 'unresolved',
})

export function dossierClass(entry) {
  if (entry?.hypothetical) return 'hypothetical'
  return PROVENANCE_CLASS[entry?.provenance] || 'unresolved'
}

/** Migration outcome for the archive, from the backend status and criteria only. */
export function migrationOutcome(view) {
  const status = view?.overallStatus ?? null
  const criteriaMet = Array.isArray(view?.criteria) && view.criteria.length > 0 && view.criteria.every((c) => c.met === true)
  if (status === 'MIGRATION_VERIFIED') {
    return criteriaMet
      ? { id: 'verified', label: 'Migration verified', kind: 'verified' }
      : { id: 'manual_review', label: 'Reported verified, but criteria not all met · manual review', kind: 'failed' }
  }
  if (status === 'MIGRATION_REJECTED') return { id: 'rejected', label: 'Approval rejected · no change', kind: 'rejected' }
  if (status === 'MIGRATION_FAILED_RECOVERY_VERIFIED') return { id: 'rolled_back', label: 'Verification failed · rollback verified', kind: 'failed' }
  if (status === 'MIGRATION_FAILED_ROLLBACK_FAILED' || status === 'EXECUTED_UNVERIFIED') {
    return { id: 'failed', label: 'Verification failed · recovery not verified', kind: 'failed' }
  }
  if (status === 'MANUAL_REVIEW_REQUIRED' || status === 'INCONSISTENT_EVIDENCE') return { id: 'manual_review', label: 'Manual review required', kind: 'failed' }
  if (['APPROVED_NOT_EXECUTED', 'AWAITING_HUMAN_DECISION', 'INVESTIGATED', 'DISCOVERED'].includes(status)) {
    return { id: 'incomplete', label: 'Migration incomplete', kind: 'warning' }
  }
  if (status === 'SUPPLEMENTAL_EVIDENCE_ONLY' || status === 'NO_EVIDENCE') return { id: 'none', label: 'No migration in this report', kind: 'pending' }
  return { id: 'unknown', label: 'Outcome not recognised · shown as recorded', kind: 'pending' }
}

/** Seal state from the backend verification result (never assumed). */
export function sealState(integrity, auditReferences) {
  const s = integrityState(integrity, auditReferences)
  const kind = s.state === 'VERIFIED' ? 'verified' : s.state === 'NOT_CHECKED' || s.state === 'CHECKING' ? 'pending' : 'failed'
  return { ...s, kind, sealed: s.state === 'VERIFIED' }
}

/**
 * Full archive view for a selected report. The timeline depends only on the
 * report, so a later integrity result updates the seal without restarting
 * playback; pass the seal from sealState() separately.
 */
export function archiveView({ report = null, view = null } = {}) {
  if (!report || !view) {
    return { ready: false, shelves: [], timeline: [], outcome: null }
  }
  const catalog = evidenceCatalog(report)
  const mv = migrationVisual(view)
  const outcome = migrationOutcome(view)

  const shelves = SHELVES.map((s) => {
    if (s.id === 'migration') {
      const approval = view.approval?.status ?? null
      const verification = view.verification?.status === 'RECORDED' ? view.verification.outcome ?? 'RECORDED' : null
      const dossiers = []
      if (approval) dossiers.push({ id: 'approval', title: `Human decision · ${approval}`, cls: ['APPROVED', 'REJECTED'].includes(approval) ? 'workflow' : 'unresolved' })
      if (verification) dossiers.push({ id: 'verification', title: `Verification · ${verification}`, cls: 'real' })
      return { ...s, dossiers, state: dossiers.length ? 'present' : 'missing', stage: mv.stage }
    }
    const dossiers = (catalog[s.id] || []).map((e) => ({ id: String(e.id ?? e.title), title: e.title, cls: dossierClass(e), auditId: e.auditId ?? null }))
    return { ...s, dossiers, state: dossiers.length ? 'present' : 'missing' }
  })

  const timeline = [
    ...shelves.map((s) => ({
      id: s.id, title: s.title, duration: 3.2,
      text: s.state === 'missing' ? `${s.title}: not included in this report.` : `${s.title}: ${s.dossiers.length} record(s) filed.`,
    })),
    { id: 'assemble', title: 'Report assembly', duration: 4, text: `Filed records are bound into the report. Recorded migration outcome: ${outcome.label}.` },
    { id: 'seal', title: 'Integrity check', duration: 4, text: 'The seal shows the backend integrity verification result: a SHA-256 content hash and audit references, not a digital signature or tamper-proof storage.' },
  ]
  return { ready: true, shelves, timeline, outcome, migrationStage: mv.stage }
}
