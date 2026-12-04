/**
 * Step 32B Group B — AI Investigation command centre, Network Visualizer
 * secure communication chamber, Migration transformation chamber.
 * Run: npm.cmd test   (or npm.cmd run test:labs)
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  ANALYSTS, CHECK_KIND, EXECUTION_MODES, buildTimeline, checkpoints, classifyExecution,
  commandView, investigationView, transferFor, agentFacts,
} from '../../src/components/AgentLab/agentModel.js'
import {
  GATES, OUTCOMES as GATE_OUTCOMES, chamberModel, gatewayStates, migrationOutcome,
} from '../../src/components/MigrationLab/gatewayModel.js'
import {
  AUTH_PROFILES, EXPERIMENTS, buildTimeline as buildTlsTimeline, deriveEvidence, frameAt, validateTlsResult,
} from '../../src/components/NetworkVisualizer/vizModel.js'

const here = dirname(fileURLToPath(import.meta.url))
const SRC = join(here, '..', '..', 'src')
const read = (...p) => readFileSync(join(SRC, ...p), 'utf8')
const UUID = '22222222-2222-4222-8222-222222222222'

// ─── AI Investigation ────────────────────────────────────────────────────────

const summary = (extra = {}) => ({ security_event_count: 7, blocked_count: 0, retry_count: 0, fallback_used: false, ...extra })
const agent = (extra = {}) => ({
  execution_id: 'exec-1', audit_log_id: UUID, status: 'SUCCESS', mode: 'LIVE_LOCAL_LLM', attempts: 1,
  execution_ms: 1234.5, model: 'llama3:latest', output: { key_establishment: 'CLASSICAL' },
  security_events_summary: summary(), ...extra,
})
const LIVE = agent({ attempts: 2, security_events_summary: summary({ retry_count: 1 }) })
const FALLBACK = agent({ mode: 'DETERMINISTIC_FALLBACK', attempts: 3, security_events_summary: summary({ fallback_used: true, retry_count: 2 }) })
const BLOCKED = agent({ status: 'BLOCKED', mode: 'SECURITY_BLOCK', attempts: 0, output: null })
const SKIPPED = {
  execution_id: null, audit_log_id: null, status: 'SKIPPED', mode: 'INSUFFICIENT_EVIDENCE', attempts: 0,
  execution_ms: 0, model: null, output: null, reason: 'No complete compatible benchmark set found.',
  security_events_summary: summary({ security_event_count: 0 }),
}
const FAILED = agent({ status: 'FAILED', mode: 'SAFE_FAILURE', attempts: 3, output: null, security_events_summary: summary({ fallback_used: true }) })

const STEP_LOG = [
  { step: 1, stage: 'SESSION_INIT', outcome: 'OK', detail: 'investigation_id=x', elapsed_ms: 0.2 },
  { step: 2, stage: 'TLS_EVIDENCE', outcome: 'OK', detail: 'experiment=classical group=X25519', elapsed_ms: 410.5 },
  { step: 3, stage: 'CRYPTO_ANALYST', outcome: 'OK', detail: 'mode=LIVE_LOCAL_LLM ke=CLASSICAL', elapsed_ms: 9100 },
  { step: 4, stage: 'THREAT_ANALYST', outcome: 'OK', detail: 'mode=DETERMINISTIC_FALLBACK risk=HIGH', elapsed_ms: 21000 },
  { step: 5, stage: 'BENCHMARK_EVIDENCE', outcome: 'MISSING', detail: 'No complete compatible benchmark set found.', elapsed_ms: 21050 },
  { step: 6, stage: 'CROSS_VALIDATION', outcome: 'OK', detail: 'action=MIGRATE_TO_HYBRID urgency=HIGH', elapsed_ms: 21060 },
  { step: 7, stage: 'MIGRATION_ADVISOR', outcome: 'OK', detail: 'mode=LIVE_LOCAL_LLM action=MIGRATE_TO_HYBRID', elapsed_ms: 30000 },
  { step: 8, stage: 'APPROVAL_GATE', outcome: 'ENFORCED', detail: 'Human approval required before any configuration change.', elapsed_ms: 30001 },
]
const RESULT = {
  status: 'SUCCESS', step_log: STEP_LOG,
  agent_results: { crypto_analyst: LIVE, threat_analyst: FALLBACK, performance_analyst: SKIPPED, migration_advisor: agent() },
}

test('the command centre has four distinct analysts with their own motif and fixed tool', () => {
  assert.deepEqual(ANALYSTS.map((a) => a.id), ['crypto_analyst', 'threat_analyst', 'performance_analyst', 'migration_advisor'])
  assert.deepEqual(ANALYSTS.map((a) => a.name), ['Cryptography Analyst', 'Threat Intelligence Analyst', 'Performance Analyst', 'Migration Advisor'])
  assert.equal(new Set(ANALYSTS.map((a) => a.motif)).size, 4)
  assert.deepEqual(ANALYSTS.map((a) => a.tool), ['read_tls_evidence', 'read_tls_evidence', 'read_benchmark_evidence', 'read_migration_policy'])
})

test('execution modes are distinguished: live LLM, fallback, blocked, skipped, failure', () => {
  assert.equal(classifyExecution(LIVE).label, 'Live local LLM execution')
  assert.equal(classifyExecution(LIVE).kind, 'verified')
  assert.equal(classifyExecution(FALLBACK).label, 'Deterministic fallback')
  assert.equal(classifyExecution(FALLBACK).kind, 'warning')
  assert.equal(classifyExecution(BLOCKED).label, 'Blocked execution')
  assert.equal(classifyExecution(BLOCKED).kind, 'rejected')
  assert.equal(classifyExecution(SKIPPED).label, 'Skipped execution')
  assert.equal(classifyExecution(SKIPPED).kind, 'pending')
  assert.equal(classifyExecution(FAILED).kind, 'failed')
  assert.equal(classifyExecution(undefined).mode, 'NOT_REACHED')
  // Only a live LLM output is green; nothing else is shown as verified.
  assert.deepEqual(Object.entries(EXECUTION_MODES).filter(([, m]) => m.kind === 'verified').map(([k]) => k), ['LIVE_LOCAL_LLM'])
})

test('inconsistent or unknown records are never trusted as live or successful', () => {
  assert.equal(classifyExecution(agent({ status: 'FAILED' })).mode, 'INCONSISTENT')
  assert.equal(classifyExecution(agent({ security_events_summary: summary({ fallback_used: true }) })).mode, 'INCONSISTENT')
  assert.equal(classifyExecution(agent({ mode: 'DETERMINISTIC_FALLBACK' })).mode, 'INCONSISTENT', 'fallback without fallback_used')
  assert.equal(classifyExecution(agent({ status: 'SUCCESS', mode: 'SECURITY_BLOCK' })).mode, 'INCONSISTENT')
  assert.equal(classifyExecution(agent({ mode: 'TURBO' })).mode, 'UNKNOWN')
  for (const bad of [classifyExecution(agent({ status: 'FAILED' })), classifyExecution(agent({ mode: 'TURBO' }))]) {
    assert.notEqual(bad.kind, 'verified')
  }
})

test('recorded duration, attempts, retries and audit ids come from the record', () => {
  const f = agentFacts(LIVE)
  assert.equal(f.attempts, 2)
  assert.equal(f.retries, 1, 'retries performed = attempts - 1')
  assert.equal(f.durationMs, 1234.5)
  assert.equal(f.auditId, UUID)
  assert.equal(agentFacts(FALLBACK).retries, 2)
  assert.equal(agentFacts(SKIPPED).auditId, null)
  assert.equal(agentFacts(null), null)
})

test('guardrail and tool-authorization checkpoints follow the recorded status only', () => {
  const live = checkpoints('crypto_analyst', LIVE)
  assert.ok(live.find((c) => c.id === 'tool').title.includes('read_tls_evidence'))
  for (const id of ['input', 'tool', 'evidence', 'model', 'validation']) assert.equal(live.find((c) => c.id === id).state, 'passed', id)
  assert.equal(live.find((c) => c.id === 'fallback').state, 'pending')

  const fb = checkpoints('threat_analyst', FALLBACK)
  assert.equal(fb.find((c) => c.id === 'model').state, 'warning')
  assert.equal(fb.find((c) => c.id === 'fallback').state, 'passed')

  // A blocked agent never shows its pre-execution checks as passed, and no model call.
  const blocked = checkpoints('crypto_analyst', BLOCKED)
  assert.ok(blocked.every((c) => c.state !== 'passed' || c.id === 'audit'))
  assert.equal(blocked.find((c) => c.id === 'model').state, 'pending')
  // Orchestrator-level block of benchmark evidence: the evidence guardrail is the blocker.
  const perfBlock = checkpoints('performance_analyst', { ...BLOCKED, execution_id: null, audit_log_id: null, reason: 'Benchmark evidence failed security validation.' })
  assert.equal(perfBlock.find((c) => c.id === 'evidence').state, 'blocked')
  assert.equal(CHECK_KIND.blocked, 'rejected')

  const skipped = checkpoints('performance_analyst', SKIPPED)
  assert.equal(skipped.find((c) => c.id === 'model').state, 'pending')
  assert.ok(skipped.every((c) => c.state !== 'passed'))

  const failed = checkpoints('migration_advisor', FAILED)
  assert.equal(failed.find((c) => c.id === 'fallback').state, 'failed')
})

test('nothing is animated while running; completed results are labelled recorded playback', () => {
  const running = investigationView({ running: true })
  assert.equal(running.timeline.length, 0)
  assert.equal(running.stageKind, 'CONCEPTUAL')
  assert.match(running.label, /No live telemetry/)
  const cvRunning = commandView(running, 0, false)
  assert.ok(Object.values(cvRunning.nodes).every((n) => n.state === 'idle' && n.kind === 'pending'))

  const done = investigationView({ result: RESULT })
  assert.equal(done.stageKind, 'RECORDED')
  assert.match(done.label, /Recorded evidence playback/)
  assert.match(done.label, /Not live telemetry/)
  assert.equal(done.timeline.length, STEP_LOG.length)
  assert.equal(done.timeline[2].analyst, 'crypto_analyst')
  assert.equal(done.timeline[4].kind, 'pending', 'MISSING is a skip, not a failure')
  assert.equal(done.timeline[7].title, 'Human-approval checkpoint')
  assert.equal(done.timeline[3].elapsedMs, 21000, 'recorded timing is preserved for display')
  assert.equal(investigationView({}).phase, 'idle')
})

test('an analyst shows its outcome only after its own recorded step', () => {
  const v = investigationView({ result: RESULT })
  const at2 = commandView(v, 2, false)
  assert.equal(at2.nodes.crypto_analyst.state, 'active')
  assert.equal(at2.nodes.crypto_analyst.kind, 'pending')
  assert.equal(at2.nodes.threat_analyst.state, 'idle')
  const at3 = commandView(v, 3, false)
  assert.equal(at3.nodes.crypto_analyst.kind, 'verified')
  assert.equal(at3.nodes.threat_analyst.state, 'active')
  const at5 = commandView(v, 5, false)
  assert.equal(at5.nodes.threat_analyst.kind, 'warning', 'fallback is amber')
  assert.equal(at5.nodes.performance_analyst.skipped, true)
  assert.equal(at5.nodes.performance_analyst.producedFindings, false)
  assert.equal(at5.crossValidation, true)
  assert.equal(at5.approvalGate, 'pending')
  const end = commandView(v, 0, true)
  assert.equal(end.approvalGate, 'verified')
  assert.equal(end.nodes.migration_advisor.kind, 'verified')
})

test('evidence transfers: round trip for validated agents, none for skipped, stop at the guardrail when blocked', () => {
  const v = investigationView({ result: RESULT })
  const cv = commandView(v, 2, false)
  assert.equal(transferFor(v.timeline[2], cv.nodes.crypto_analyst).phase, 'roundtrip')
  const cvPerf = commandView(v, 4, false)
  assert.equal(transferFor(v.timeline[4], cvPerf.nodes.performance_analyst).phase, 'none')
  const blockedView = investigationView({ result: { ...RESULT, agent_results: { ...RESULT.agent_results, crypto_analyst: BLOCKED },
    step_log: [STEP_LOG[0], { step: 2, stage: 'CRYPTO_ANALYST', outcome: 'BLOCKED', detail: 'blocked' }] } })
  const cvb = commandView(blockedView, 1, false)
  assert.equal(transferFor(blockedView.timeline[1], cvb.nodes.crypto_analyst).phase, 'blocked')
  assert.equal(transferFor(null, null), null)
})

test('a failed investigation plays back its recorded step log with failed steps in red', () => {
  const v = investigationView({ failure: { error: 'Investigation failed.', reason: 'CryptoAnalyst did not produce a validated result.',
    step_log: [STEP_LOG[0], STEP_LOG[1], { step: 3, stage: 'CRYPTO_ANALYST', outcome: 'FAILED', detail: 'mode=SAFE_FAILURE' }] } })
  assert.equal(v.phase, 'failed')
  assert.equal(v.stageKind, 'RECORDED')
  assert.equal(v.timeline[2].kind, 'failed')
  const end = commandView(v, 0, true)
  assert.equal(end.nodes.crypto_analyst.kind, 'failed')
  assert.equal(end.nodes.threat_analyst.state, 'idle', 'agents after the failure were never reached')
  assert.equal(transferFor(v.timeline[2], commandView(v, 2, false).nodes.crypto_analyst).phase, 'outbound')
  assert.deepEqual(buildTimeline(null), [])
})

test('the command centre reuses shared playback and never invents telemetry', () => {
  const c = read('components', 'AgentLab', 'CommandCentre.jsx')
  assert.match(c, /usePlayback\(timeline/)
  assert.match(c, /<StepControls/)
  assert.match(c, /useAutoPause\(active, state, actions\)/)
  assert.doesNotMatch(c, /setTimeout|setInterval/)
  assert.doesNotMatch(c, /percent|\}%|progress \* 100/i, 'no progress percentages')
  assert.match(c, /not live telemetry/)
  assert.doesNotMatch(c, /<Canvas\b/)
})

test('the AI Investigation page keeps its controls, inspection, verification and export', () => {
  const page = read('pages', 'AgentsPage.jsx')
  assert.match(page, /<LabShell\s+moduleId="agents"/)
  assert.match(page, /kind=\{centre\.stageKind\}\s+fullscreen/)
  assert.match(page, /investigationView\(\{ result, failure, running \}\)/)
  for (const kept of ['runInvestigation', 'verifyEvidence', 'exportEvidence', 'Launch AI Investigation', 'Verify Evidence References',
    'Export JSON', 'Inspect agent findings', 'Retries performed', 'addAgentTimeline', 'Evidence Provenance', 'Migration Intelligence',
    'Human approval required', 'TLS_EVIDENCE_RECORDED', 'AGENT_EXECUTION', 'CRYPTO_BENCHMARK', 'Audit log ID', 'Execution ID']) {
    assert.ok(page.includes(kept), kept)
  }
  assert.doesNotMatch(page, /function AgentNetwork/)
  // A failed investigation's recorded step log reaches the page through the API error.
  assert.match(read('api', 'index.js'), /apiError\.detail = detail/)
})

// ─── Network Visualizer ──────────────────────────────────────────────────────

const SIG = { rsa: 'rsa_pss_rsae_sha256', ecdsa_p256: 'ecdsa_secp256r1_sha256', mldsa65: 'mldsa65' }
function tlsRaw({ experiment = 'hybrid', profile = 'rsa', actual, testPassed, evidence = {} } = {}) {
  const expected = EXPERIMENTS[experiment].expectedOutcome
  const outcome = actual ?? expected
  const passed = testPassed ?? outcome === expected
  const connected = outcome === 'CONNECTED'
  const group = experiment === 'classical' ? 'X25519' : 'X25519MLKEM768'
  return {
    mode: 'LIVE_LOCAL_TLS_EXPERIMENT', status: passed ? 'SUCCESS' : 'FAILURE', experiment, authentication_profile: profile,
    configured_authentication_type: AUTH_PROFILES[profile].type, authentication_algorithm: AUTH_PROFILES[profile].label,
    expected_outcome: expected, actual_outcome: outcome, test_passed: passed,
    server_group: group, client_group: group, server_signature_algorithm: SIG[profile], client_signature_algorithm: SIG[profile],
    evidence: {
      protocol: connected ? 'TLSv1.3' : null, negotiated_group: connected ? group : null,
      cipher_suite: connected ? 'TLS_AES_256_GCM_SHA384' : null, signature_algorithm: connected ? SIG[profile] : null,
      verified_peername: connected ? 'localhost' : null, certificate_verified: connected, http_status: connected ? 200 : null,
      ...evidence,
    },
    audit_log_id: UUID,
  }
}

function anyDataFrame(raw) {
  const view = deriveEvidence(raw)
  const tl = buildTlsTimeline(view)
  for (let i = 0; i < tl.length; i += 1) {
    for (const p of [0, 0.25, 0.5, 0.75, 1]) if (frameAt(tl, view, i, p).data.active) return true
  }
  return false
}

test('application data appears only for a verified connection (all profiles)', () => {
  for (const profile of Object.keys(AUTH_PROFILES)) {
    const raw = tlsRaw({ profile })
    assert.equal(validateTlsResult(raw, { experiment: 'hybrid', authentication: profile }).ok, true, profile)
    assert.equal(anyDataFrame(raw), true, profile)
  }
  // Rejected (expected), incomplete, unexpected acceptance and unexpected rejection: never.
  assert.equal(anyDataFrame(tlsRaw({ experiment: 'hostname_mismatch' })), false)
  assert.equal(anyDataFrame(tlsRaw({ experiment: 'untrusted_ca', profile: 'ecdsa_p256' })), false)
  assert.equal(anyDataFrame(tlsRaw({ experiment: 'group_mismatch' })), false)
  assert.equal(anyDataFrame(tlsRaw({ experiment: 'hybrid', evidence: { http_status: 500 } })), false, 'incomplete evidence')
  assert.equal(anyDataFrame(tlsRaw({ experiment: 'untrusted_ca', actual: 'CONNECTED' })), false, 'unexpected acceptance')
  assert.equal(anyDataFrame(tlsRaw({ experiment: 'hybrid', actual: 'UNTRUSTED_CA' })), false, 'unexpected rejection')
})

test('configured algorithms stay separate from verified negotiated values', () => {
  const rejected = deriveEvidence(tlsRaw({ experiment: 'group_mismatch' }))
  assert.equal(rejected.keyEstablishment, 'NOT_ESTABLISHED')
  assert.equal(rejected.negotiatedGroup, null)
  assert.ok(rejected.serverGroup, 'configured group is still reported separately')
  const hybridRsa = deriveEvidence(tlsRaw())
  assert.equal(hybridRsa.keyEstablishment, 'HYBRID')
  assert.equal(hybridRsa.authentication.configuredType, 'CLASSICAL')
})

test('RSA, ECDSA and ML-DSA have distinct authentication tokens; motion is slow and steady', () => {
  const layers = read('components', 'NetworkVisualizer', 'CryptoLayers.jsx')
  assert.match(layers, /kind === 'rsa'/)
  assert.match(layers, /kind === 'ecdsa_p256'/)
  assert.match(layers, /icosahedronGeometry args=\{\[0\.3, 1\]\} \/>\s*<meshBasicMaterial color=\{color\} wireframe/, 'ML-DSA lattice shell')
  assert.match(layers, /Translucent rejection wall/)
  for (const fast of [/Math\.sin\(t \* 9\)/, /t \* 5 \* slot\.dir/, /Math\.sin\(t \* 4\)/, /t \* 1\.6 \* slot\.dir/]) assert.doesNotMatch(layers, fast)
  const scene = read('components', 'NetworkVisualizer', 'Scene.jsx')
  assert.doesNotMatch(scene, /Math\.sin\(t \* 3\)/)
  assert.doesNotMatch(scene, /Math\.sin\(t \* 2\.2/)
  // Data packets still render only from the frame's verified data stage.
  assert.match(layers, /if \(!f\.data\.active\)/)
})

test('the 3D scene suspends offscreen and stays a single WebGL context', () => {
  const scene = read('components', 'NetworkVisualizer', 'Scene.jsx')
  assert.match(scene, /const frameloop = hidden \|\| suspended\s*\? 'never'/)
  assert.equal((scene.match(/<Canvas\b/g) || []).length, 1)
  assert.doesNotMatch(read('components', 'NetworkVisualizer', 'CryptoLayers.jsx'), /<Canvas\b/)
})

test('the Network Visualizer page is enhanced in place: shell, fullscreen chamber, presets, evidence rules kept', () => {
  const page = read('pages', 'NetworkVisualizerPage.jsx')
  assert.match(page, /<LabShell\s+moduleId="network"/)
  assert.match(page, /kind="CONCEPTUAL"\s+fullscreen/)
  assert.match(page, /suspended=\{!active\}/)
  assert.match(page, /<PlaybackAutoPause active=\{active\}/)
  for (const id of ['overview', 'client', 'server', 'handshake', 'authLane', 'data', 'top']) assert.match(page, new RegExp(`id: '${id}'`))
  assert.match(page, /lazy\(\(\) => import\('\.\.\/components\/NetworkVisualizer\/Scene'\)\)/)
  for (const kept of ['validateTlsResult(raw, requested)', 'deriveEvidence(run.raw)', 'useAuditCheck', '<EvidencePanel', '<MigrationPanel',
    '<ComponentsPanel', 'WebGL is not available', 'The graphics context was lost', 'packet captures, not exact TLS messages']) {
    assert.ok(page.includes(kept), kept)
  }
})

// ─── Migration Workflow ──────────────────────────────────────────────────────

const SID = '33333333-3333-4333-8333-333333333333'
const CLASSICAL = { server_group: 'X25519', client_group: 'X25519', tls_version: 'TLSv1.3', authentication: 'RSA', config_version: 1 }
const HYBRID = { ...CLASSICAL, server_group: 'X25519MLKEM768', client_group: 'X25519MLKEM768', config_version: 2 }
const ROLLED_BACK = { ...CLASSICAL, config_version: 3 }
const rec = (phase, output) => ({ evidence_id: phase, phase, source: 'x', output })
const EVIDENCE = [
  rec('DISCOVER', { negotiated_group: 'X25519' }),
  rec('INVESTIGATE', { agent_results: {} }),
  rec('RECOMMEND', { action_item_id: 'migrate-to-hybrid', performance_acceptable: 'UNKNOWN', config_state_hash: 'a'.repeat(64), target_config_hash: 'b'.repeat(64) }),
]
const APPROVED = [{ action_item_id: 'migrate-to-hybrid', decision: 'APPROVED' }]
const REJECTED = [{ action_item_id: 'migrate-to-hybrid', decision: 'REJECTED' }]
const verifyOk = (extra = {}) => ({
  status: 'SUCCESS', rollback_status: 'NOT_REQUIRED', configuration_before: CLASSICAL, configuration_after: HYBRID,
  verification_evidence: { negotiated_group: 'X25519MLKEM768' }, audit_log_id: UUID, ...extra,
})
const verifyFail = (rollback, after = ROLLED_BACK) => ({
  status: 'FAILURE', rollback_status: rollback, configuration_before: CLASSICAL, configuration_after: after,
  verification_evidence: { negotiated_group: null }, failure_reason: 'Hybrid TLS verification failed.', audit_log_id: UUID,
})
const session = (extra = {}) => ({ sessionId: SID, currentPhase: 'APPROVE', configuration: CLASSICAL, approvals: [], evidence: EVIDENCE, verification: null, ...extra })

test('six gateways, each with a distinct purpose and glyph', () => {
  assert.deepEqual(GATES.map((g) => g.id), ['DISCOVER', 'INVESTIGATE', 'RECOMMEND', 'APPROVE', 'VERIFY', 'REPORT'])
  assert.equal(new Set(GATES.map((g) => g.glyph)).size, 6)
  assert.equal(new Set(GATES.map((g) => g.purpose)).size, 6)
})

test('approval alone never shows a migration', () => {
  const m = chamberModel(session({ approvals: APPROVED }))
  assert.equal(m.outcome, 'APPROVED_NOT_EXECUTED')
  assert.equal(m.transform, false)
  assert.equal(m.states.VERIFY.state, 'locked')
  assert.match(GATE_OUTCOMES.APPROVED_NOT_EXECUTED.text, /Approval alone changes nothing/)
  // Even if the configuration somehow reads hybrid, no verification evidence means no transformation.
  assert.equal(chamberModel(session({ approvals: APPROVED, configuration: HYBRID })).transform, false)
})

test('the transformation requires verified backend evidence on every field', () => {
  const ok = session({ currentPhase: 'VERIFY', approvals: APPROVED, configuration: HYBRID, verification: verifyOk() })
  assert.equal(migrationOutcome(ok), 'VERIFIED')
  assert.equal(chamberModel(ok).transform, true)
  assert.equal(chamberModel(ok).states.VERIFY.kind, 'verified')
  const broken = [
    { verification: verifyOk({ rollback_status: 'VERIFIED' }) },
    { verification: verifyOk({ verification_evidence: { negotiated_group: 'X25519' } }) },
    { verification: verifyOk({ configuration_after: CLASSICAL }) },
    { configuration: CLASSICAL },
    { approvals: [] },
  ]
  for (const patch of broken) {
    const m = chamberModel({ ...ok, ...patch })
    assert.equal(m.transform, false, JSON.stringify(patch))
    assert.equal(m.outcome, 'MANUAL_REVIEW', JSON.stringify(patch))
  }
})

test('rejected approval raises a barrier at APPROVE and changes nothing', () => {
  const m = chamberModel(session({ approvals: REJECTED }))
  assert.equal(m.outcome, 'APPROVAL_REJECTED')
  assert.equal(m.barrier, 'APPROVE')
  assert.equal(m.transform, false)
  assert.equal(m.states.APPROVE.kind, 'rejected')
  assert.equal(m.timeline.at(-1).id, 'APPROVE')
})

test('failed verification with verified rollback, and with unverified recovery', () => {
  const rb = chamberModel(session({ currentPhase: 'VERIFY', approvals: APPROVED, configuration: ROLLED_BACK, verification: verifyFail('VERIFIED') }))
  assert.equal(rb.outcome, 'FAILED_ROLLED_BACK')
  assert.equal(rb.barrier, 'VERIFY')
  assert.equal(rb.rollback, 'verified')
  assert.equal(rb.transform, false)
  assert.equal(rb.states.VERIFY.kind, 'failed')

  const nr = chamberModel(session({ currentPhase: 'VERIFY', approvals: APPROVED, configuration: ROLLED_BACK, verification: verifyFail('RECOVERY_NOT_VERIFIED') }))
  assert.equal(nr.outcome, 'FAILED_RECOVERY_UNVERIFIED')
  assert.equal(nr.rollback, 'unverified')

  // A "verified rollback" that left the hybrid configuration in place is not trusted.
  const bad = migrationOutcome(session({ currentPhase: 'VERIFY', approvals: APPROVED, configuration: HYBRID, verification: verifyFail('VERIFIED', HYBRID) }))
  assert.equal(bad, 'MANUAL_REVIEW')
})

test('the persisted report decides the outcome after a reload; the report gate is green only for success', () => {
  const report = (final_status, migration_outcome, rollback_status, final_configuration, negotiated_group) =>
    rec('REPORT', { final_status, migration_outcome, rollback_status, final_configuration, negotiated_group, verification_audit_id: UUID })
  const verified = chamberModel(session({ currentPhase: 'REPORT', approvals: APPROVED, configuration: HYBRID,
    evidence: [...EVIDENCE, report('MIGRATION_VERIFIED', 'SUCCESS', 'NOT_REQUIRED', HYBRID, 'X25519MLKEM768')] }))
  assert.equal(verified.outcome, 'VERIFIED')
  assert.equal(verified.states.REPORT.state, 'passed')

  const failed = chamberModel(session({ currentPhase: 'REPORT', approvals: APPROVED, configuration: ROLLED_BACK,
    evidence: [...EVIDENCE, report('MIGRATION_FAILED_RECOVERY_VERIFIED', 'FAILURE', 'VERIFIED', ROLLED_BACK, null)] }))
  assert.equal(failed.outcome, 'FAILED_ROLLED_BACK')
  assert.equal(failed.states.REPORT.state, 'failed')

  const manual = chamberModel(session({ currentPhase: 'REPORT', approvals: APPROVED, configuration: HYBRID,
    evidence: [...EVIDENCE, report('MANUAL_REVIEW_REQUIRED', 'SUCCESS', 'RECOVERY_NOT_VERIFIED', HYBRID, 'X25519MLKEM768')] }))
  assert.equal(manual.outcome, 'MANUAL_REVIEW')
  assert.equal(manual.transform, false)
  assert.notEqual(manual.states.REPORT.state, 'passed')
})

test('incomplete workflows show only the gateways actually reached', () => {
  assert.equal(migrationOutcome({}), 'NO_SESSION')
  assert.equal(chamberModel({}).timeline.length, 0)
  const early = chamberModel({ sessionId: SID, currentPhase: 'INVESTIGATE', configuration: CLASSICAL, approvals: [], evidence: [EVIDENCE[0]] })
  assert.equal(early.outcome, 'IN_PROGRESS')
  assert.deepEqual(early.timeline.map((t) => t.id), ['DISCOVER', 'INVESTIGATE'])
  assert.equal(early.states.RECOMMEND.state, 'locked')
  const awaiting = gatewayStates(session())
  assert.equal(awaiting.outcome, 'AWAITING_APPROVAL')
  assert.equal(awaiting.states.APPROVE.state, 'current')
  // VERIFY phase after a reload without the verification response.
  assert.equal(migrationOutcome(session({ currentPhase: 'VERIFY', approvals: APPROVED, configuration: HYBRID })), 'VERIFY_NOT_LOADED')
})

test('green is reserved for a verified migration; red for real failure or rejection', () => {
  assert.deepEqual(Object.entries(GATE_OUTCOMES).filter(([, o]) => o.kind === 'verified').map(([k]) => k), ['VERIFIED'])
  for (const k of ['APPROVAL_REJECTED']) assert.equal(GATE_OUTCOMES[k].kind, 'rejected')
  for (const k of ['FAILED_ROLLED_BACK', 'FAILED_RECOVERY_UNVERIFIED', 'MANUAL_REVIEW']) assert.equal(GATE_OUTCOMES[k].kind, 'failed')
  const g = read('components', 'MigrationLab', 'Gateways.jsx')
  assert.match(g, /const braid = model\.transform/)
  assert.match(g, /Never pass through a barrier/)
  assert.doesNotMatch(g, /setTimeout|setInterval|<Canvas\b/)
})

test('the Migration page keeps approval enforcement, risk acknowledgment, verification, rollback and reports', () => {
  const page = read('pages', 'MigrationPage.jsx')
  assert.match(page, /<LabShell\s+moduleId="migration"/)
  assert.match(page, /kind="RECORDED"\s+fullscreen/)
  assert.match(page, /chamberModel\(chamberInput\)/)
  for (const kept of ['approveMigration', 'rejectMigration', 'executeMigration', 'exportReport', 'createSession', 'loadSession',
    'I acknowledge the laboratory performance', 'busy || (riskRequired && !acknowledged)', 'Authorize migration', 'Reject migration',
    'Human approval recorded.', 'Migration has not yet been executed.', '<WorkflowStepper', 'Evidence chain', 'Rollback status',
    'Export JSON report', 'authentication_remains_classical']) {
    assert.ok(page.includes(kept), kept)
  }
  const chamber = read('components', 'MigrationLab', 'Gateways.jsx')
  for (const fact of ['Configuration hash', 'Plan bound to hash', 'Target configuration hash', 'Performance-risk acknowledgment']) assert.ok(chamber.includes(fact), fact)
})

// ─── Shared rules ────────────────────────────────────────────────────────────

test('Group B motion is slow (≥ 4 s per cycle) and stops with reduced motion', () => {
  const css = read('components', 'LabShell', 'labshell.css')
  const block = css.slice(css.indexOf('/* ─── Step 32B Group B'), css.indexOf('@keyframes qvx-enter'))
  assert.ok(block.length > 0)
  const durations = [...block.matchAll(/animation: qvx-[\w-]+ (\d+(?:\.\d+)?)s/g)].map((m) => Number(m[1]))
  assert.ok(durations.length >= 8)
  for (const d of durations) assert.ok(d >= 4, `${d}s`)
  assert.match(block, /\.qvx-svg\.is-paused/)
  assert.ok(css.lastIndexOf('@media (prefers-reduced-motion: reduce)') > css.indexOf('/* ─── Step 32B Group B'), 'reduced-motion rule stays last')
})

test('responsive composition: scalable SVG stages and auto-fit fact grids', () => {
  for (const f of [['AgentLab', 'CommandCentre.jsx'], ['MigrationLab', 'Gateways.jsx']]) {
    const src = read('components', ...f)
    assert.match(src, /className=\{`qvx-svg /)
    assert.match(src, /viewBox="0 0 \d+ \d+"/)
  }
  const css = read('components', 'LabShell', 'labshell.css')
  assert.match(css, /\.qvg-chamber-facts \{ display: grid; grid-template-columns: repeat\(auto-fit/)
  assert.match(css, /\.qvx-stage\.is-expanded \.qvn-scene \{ height: 72vh; max-height: none; \}/)
})
