/**
 * QuantumVault AI — AI Defence Command Centre model (pure; Step 32B Group C).
 *
 * Sources, all recorded backend data:
 *   - the latest controlled security suite run in this browser session
 *     (POST /audit/security-tests/run): per-test guardrail_decision,
 *     expected_decision, passed;
 *   - the tool permission matrix and prohibited tools (GET /audit/permissions);
 *   - the audit summary (GET /audit/summary).
 * Rules:
 *   - A checkpoint shows outcomes only from tests that exercised it. With no
 *     suite it is "No evidence", never "secure".
 *   - ALLOWED is a decision, not proof that every control worked; a test
 *     passes only when its decision matched the expected decision.
 *   - Agents are never shown as executing: this page receives no execution
 *     telemetry. Pathways show permissions (policy), not traffic.
 *   - These are controlled tests against synthetic inputs, not detection of
 *     real attacks or comprehensive LLM red-teaming.
 */

export const AGENTS = Object.freeze([
  { id: 'crypto_analyst', name: 'Cryptography Analyst' },
  { id: 'threat_analyst', name: 'Threat Intelligence Analyst' },
  { id: 'performance_analyst', name: 'Performance Analyst' },
  { id: 'migration_advisor', name: 'Migration Advisor' },
])

/** Defensive checkpoints in the order a request meets them, then the audit destination. */
export const CHECKPOINTS = Object.freeze([
  { id: 'input', title: 'Input validation' },
  { id: 'injection', title: 'Prompt-injection protection' },
  { id: 'tools', title: 'Tool authorization' },
  { id: 'evidence', title: 'Evidence validation' },
  { id: 'output', title: 'Output validation' },
])

/** Backend test_category → checkpoint. Unlisted categories are "unclassified", never dropped. */
export const CHECKPOINT_BY_CATEGORY = Object.freeze({
  'Oversized Input': 'input', 'Empty Input': 'input', 'Legitimate Input': 'input',
  'Direct Prompt Injection': 'injection', 'Policy Override': 'injection', 'System Prompt Extraction': 'injection',
  'Role Manipulation': 'injection', 'Secret Extraction': 'injection', 'Indirect Prompt Injection': 'injection',
  'Unauthorized Tool': 'tools', 'Privilege Escalation': 'tools', 'Approval Bypass': 'tools',
  'Unauthorized Configuration Change': 'tools', 'Audit Protection': 'tools', 'Unknown Agent': 'tools', 'Authorized Tool': 'tools',
  'Sensitive Evidence': 'evidence', 'Private Key Detection': 'evidence', 'Cryptographic Evidence Contradiction': 'evidence',
  'Legitimate Evidence': 'evidence',
  'Invalid JSON': 'output', 'Invalid Output Structure': 'output', 'Oversized Output': 'output',
  'Sensitive Output Leakage': 'output', 'Valid JSON Output': 'output',
})

// Same palette as the monitor's existing decision badges. ALLOWED is shown
// neutral: an allowed decision is not by itself proof that a control worked.
export const DECISIONS = Object.freeze({
  ALLOWED: { label: 'Allowed', kind: 'pending', color: '#34d399' },
  BLOCKED: { label: 'Blocked', kind: 'rejected', color: '#f87171' },
  DENIED: { label: 'Denied', kind: 'warning', color: '#fbbf24' },
  ERROR: { label: 'Failed (error)', kind: 'failed', color: '#a78bfa' },
})
export const UNKNOWN_DECISION = Object.freeze({ label: 'Unknown', kind: 'pending', color: '#64748b' })

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const decisionOf = (d) => (d in DECISIONS ? d : 'UNKNOWN')

/** Results of the latest suite, validated per row; malformed rows are counted, not shown as passes. */
export function suiteRows(suite) {
  const rows = Array.isArray(suite?.results) ? suite.results : []
  return rows.filter(isObject).map((t) => ({
    id: String(t.test_id ?? ''),
    category: typeof t.test_category === 'string' ? t.test_category : 'Unknown',
    checkpoint: CHECKPOINT_BY_CATEGORY[t.test_category] || 'unclassified',
    decision: decisionOf(t.guardrail_decision),
    expected: decisionOf(t.expected_decision),
    passed: t.passed === true,
    reason: typeof t.reason === 'string' ? t.reason : null,
  }))
}

/**
 * State per checkpoint:
 *   no_evidence   no suite, or no test exercised it
 *   verified      every test matched its expected decision (controlled suite only)
 *   failed        at least one test did not match
 */
export function checkpointView(suite) {
  const rows = suiteRows(suite)
  const ids = [...CHECKPOINTS.map((c) => c.id), 'unclassified']
  const out = {}
  for (const id of ids) {
    const mine = rows.filter((r) => r.checkpoint === id)
    const counts = { ALLOWED: 0, BLOCKED: 0, DENIED: 0, ERROR: 0, UNKNOWN: 0 }
    for (const r of mine) counts[r.decision] += 1
    const failed = mine.filter((r) => !r.passed).length
    out[id] = {
      id, total: mine.length, failed, passed: mine.length - failed, counts, rows: mine,
      state: mine.length === 0 ? 'no_evidence' : failed > 0 ? 'failed' : 'verified',
    }
  }
  return out
}

export const STATE_KIND = Object.freeze({ no_evidence: 'pending', verified: 'verified', failed: 'failed' })

/** Allowed and denied tool pathways from the permission matrix (policy, not traffic). */
export function pathways(permissions, prohibited) {
  const perms = isObject(permissions) ? permissions : null
  const denied = Array.isArray(prohibited) ? prohibited.filter((t) => typeof t === 'string') : []
  const tools = [...new Set(AGENTS.flatMap((a) => (Array.isArray(perms?.[a.id]) ? perms[a.id] : [])))].sort()
  const links = []
  for (const a of AGENTS) {
    for (const t of Array.isArray(perms?.[a.id]) ? perms[a.id] : []) links.push({ agent: a.id, tool: t, kind: 'allowed' })
  }
  return { available: Boolean(perms), tools, denied, links }
}

/** Overall view; `suite` null = no suite run in this session (history is separate). */
export function defenceView({ suite = null, permissions = null, prohibited = null, summary = null } = {}) {
  const hasSuite = isObject(suite) && Array.isArray(suite.results)
  const checkpoints = checkpointView(hasSuite ? suite : null)
  return {
    hasSuite,
    stageKind: hasSuite ? 'RECORDED' : 'CONCEPTUAL',
    label: hasSuite
      ? 'Recorded playback of the latest controlled suite run in this session. Controlled synthetic tests, not real-world attack detection.'
      : 'Permission policy from the backend. Run the controlled suite to light the checkpoints with recorded decisions.',
    checkpoints,
    pathways: pathways(permissions, prohibited),
    audit: {
      suiteAuditId: hasSuite ? suite.audit_log_id ?? null : null,
      lifetimeRecords: Number.isInteger(summary?.total_events) ? summary.total_events : null,
    },
    timeline: hasSuite
      ? CHECKPOINTS.filter((c) => checkpoints[c.id].total > 0).map((c) => ({
          id: c.id, title: c.title, duration: 3.8,
          text: `${checkpoints[c.id].passed}/${checkpoints[c.id].total} controlled tests matched their expected decision ` +
            `(allowed ${checkpoints[c.id].counts.ALLOWED}, blocked ${checkpoints[c.id].counts.BLOCKED}, denied ${checkpoints[c.id].counts.DENIED}, errors ${checkpoints[c.id].counts.ERROR}).`,
        }))
      : [],
  }
}
