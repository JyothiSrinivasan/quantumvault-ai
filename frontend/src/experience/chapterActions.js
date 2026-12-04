/**
 * QuantumVault AI — Chapter 1–3 interactions (pure; Step 33B).
 *
 * Explicit user actions may call existing, approved backend operations:
 *   Chapter 1  create a workflow session (if none) + classical TLS discovery
 *   Chapter 2  record one TLS experiment (TLS lab endpoint) + HNDL assessment
 *   Chapter 3  advance DISCOVER → INVESTIGATE + run the four-agent investigation
 * `allowedActions` decides from revalidated backend state whether each action
 * is still needed, so replay, skip, refresh and automatic transitions can
 * never repeat an operation; a shared in-flight lock blocks double clicks.
 * Approval, rejection, recommendation, execution and verification are never
 * offered in Chapters 1–3.
 */

import { ANALYSTS, agentFacts, checkpoints, classifyExecution } from '../components/AgentLab/agentModel.js'
import { authenticationClass, keyEstablishmentLabel } from '../components/Reports/reportModel.js'

const outputOf = (records, phase) => (Array.isArray(records) ? records.find((r) => r?.phase === phase)?.output : null) || null

export function allowedActions({ reval = { status: 'none' }, busy = false, tlsRecord = null } = {}) {
  const known = reval.status === 'ok' || reval.status === 'none' || reval.status === 'missing'
  const session = reval.status === 'ok' ? reval.session : null
  const records = reval.status === 'ok' ? reval.records || [] : []
  const phase = session?.current_phase ?? null
  const discovered = Boolean(outputOf(records, 'DISCOVER'))
  const investigated = Boolean(outputOf(records, 'INVESTIGATE'))
  return {
    discover: !busy && known && (!session || (phase === 'DISCOVER' && !discovered)),
    investigate: !busy && Boolean(session) && discovered && !investigated && (phase === 'DISCOVER' || phase === 'INVESTIGATE'),
    recordTls: !busy,
    assessHndl: !busy && Boolean(tlsRecord?.auditId),
    // Never offered before Chapter 4, and only through the backend-enforced workflow.
    recommend: false, approve: false, reject: false, execute: false,
  }
}

const AES = /AES_(128|256)_GCM/i

/** Classical TLS discovery evidence from the persisted DISCOVER record. */
export function discoveryView(records, auditId = null) {
  const d = outputOf(records, 'DISCOVER')
  if (!d) return null
  const auth = authenticationClass(d.signature_algorithm)
  const cipher = AES.exec(d.cipher_suite || '')
  const verified = d.protocol === 'TLSv1.3' && d.certificate_verified === true && d.http_status === 200 && d.negotiated_group === 'X25519'
  return {
    verified,
    protocol: d.protocol ?? null,
    group: d.negotiated_group ?? null,
    keyEstablishment: keyEstablishmentLabel(d.negotiated_group),
    signature: d.signature_algorithm ?? null,
    authentication: auth.label,
    authenticationKind: auth.kind,
    cipherSuite: d.cipher_suite ?? null,
    dataProtection: cipher ? `AES-${cipher[1]}-GCM` : 'Not recorded',
    certificateVerified: d.certificate_verified === true,
    httpStatus: typeof d.http_status === 'number' ? d.http_status : null,
    executionMs: typeof d.connection_execution_ms === 'number' ? d.connection_execution_ms : null,
    auditId: typeof auditId === 'string' ? auditId : null,
  }
}

/** The four analysts as recorded in the persisted INVESTIGATE record. */
export function investigationView(records) {
  const inv = outputOf(records, 'INVESTIGATE')
  if (!inv) return null
  const results = inv.agent_results || {}
  const agents = ANALYSTS.map((a) => {
    const data = results[a.id]
    const exec = classifyExecution(data)
    const facts = agentFacts(data)
    return {
      id: a.id, name: a.name, role: a.role, motif: a.motif, tool: a.tool,
      exec, facts, checks: data ? checkpoints(a.id, data) : [],
      findings: data?.output && typeof data.output === 'object' ? Object.entries(data.output).slice(0, 6) : [],
      reason: facts?.reason ?? null,
    }
  })
  const rec = inv.migration_recommendation || {}
  return {
    investigationId: inv.investigation_id ?? null,
    auditIds: Array.isArray(inv.audit_log_ids) ? inv.audit_log_ids : [],
    agents,
    recommendation: {
      action: rec.primary_action ?? null,
      urgency: rec.migration_urgency ?? null,
      algorithm: rec.recommended_algorithm ?? null,
      performanceAcceptable: rec.performance_acceptable ?? null,
      requiresHumanApproval: rec.requires_human_approval === true,
    },
  }
}
