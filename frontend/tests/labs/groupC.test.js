/**
 * Step 32B Group C — Benchmarks, Security Experiments, AI Security Monitor,
 * Reports & Evidence Centre. Run: npm.cmd run test:labs (or npm.cmd test)
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ENTRANCE_ART, labIdentity } from '../../src/components/LabShell/labTheme.js'
import { MODULE_HUES } from '../../src/components/Dashboard/modules.js'
import { ARENA_ALGORITHMS, arenaTimeline, arenaView, pulsePeriod, totalStats } from '../../src/components/BenchLab/benchModel.js'
import { replayStepView, tamperRelease, validateNonce, validateTamper } from '../../src/components/SecurityLab/securityModel.js'
import { CHECKPOINTS, DECISIONS, checkpointView, defenceView, pathways, suiteRows } from '../../src/components/MonitorLab/defenceModel.js'
import { CLASSES, SHELVES, archiveView, dossierClass, migrationOutcome, sealState } from '../../src/components/ReportsLab/archiveModel.js'
import { normalizeReport } from '../../src/components/Reports/reportModel.js'

const here = dirname(fileURLToPath(import.meta.url))
const SRC = join(here, '..', '..', 'src')
const read = (...p) => readFileSync(join(SRC, ...p), 'utf8')
const UUID = '44444444-4444-4444-8444-444444444444'

// ─── Shared ──────────────────────────────────────────────────────────────────

test('the four Group C laboratories use the shell with their identity and corrected entrance', () => {
  const pages = { benchmarks: 'BenchmarkPage', 'security-lab': 'SecurityLabPage', monitor: 'SecurityMonitorPage', reports: 'ReportsPage' }
  for (const [id, page] of Object.entries(pages)) {
    const src = read('pages', `${page}.jsx`)
    assert.match(src, new RegExp(`<LabShell moduleId="${id}"`), page)
    assert.match(src, /<Stage title=[\s\S]{0,160}?\sfullscreen\b/, `${page}: fullscreen stage`)
    assert.equal(labIdentity(id).hue, MODULE_HUES[id])
    assert.equal(ENTRANCE_ART[id].layout, 'split')
  }
  assert.equal(MODULE_HUES.benchmarks, '#3B82F6')
  assert.equal(MODULE_HUES['security-lab'], '#F97316')
  assert.equal(MODULE_HUES.monitor, '#10B981')
  assert.equal(MODULE_HUES.reports, '#EAB308')
})

test('Group C centrepieces reuse the shared playback, auto-pause and controls, with no new WebGL context', () => {
  for (const f of [['BenchLab', 'MeasurementArena.jsx'], ['MonitorLab', 'DefenceCentre.jsx'], ['ReportsLab', 'EvidenceArchive.jsx']]) {
    const src = read('components', ...f)
    assert.match(src, /usePlayback\(/, f[1])
    assert.match(src, /useAutoPause\(active, state, actions\)/, f[1])
    assert.match(src, /<StepControls/, f[1])
    assert.match(src, /className=\{`qvx-svg /, f[1])
    assert.doesNotMatch(src, /<Canvas\b|setInterval|setTimeout/, f[1])
  }
  for (const lab of ['ReplayLab.jsx', 'NonceLab.jsx', 'TamperLab.jsx']) {
    assert.match(read('components', 'SecurityLab', lab), /useAutoPause\(active, playback\.state, playback\.actions\)/, lab)
  }
})

test('Group C motion is slow and stops with reduced motion', () => {
  const css = read('components', 'LabShell', 'labshell.css')
  const block = css.slice(css.indexOf('/* ─── Step 32B Group C'), css.indexOf('@keyframes qvx-enter'))
  assert.ok(block.length > 0)
  for (const m of block.matchAll(/animation: [\w-]+ (\d+(?:\.\d+)?)s/g)) assert.ok(Number(m[1]) >= 4, m[0])
  assert.ok(css.lastIndexOf('@media (prefers-reduced-motion: reduce)') > css.indexOf('/* ─── Step 32B Group C'))
  assert.match(block, /repeat\(auto-fit, minmax\(220px, 1fr\)\)/, 'responsive lane cards')
})

// ─── Benchmarks ──────────────────────────────────────────────────────────────

const MEAN = { aes: 0.02, x25519: 0.1, mlkem: 0.15, hybrid: 0.26 }
const bench = (id, extra = {}, stats = {}) => ({
  run_id: `r-${id}`, algorithm_id: id, algorithm: id, status: 'SUCCESS', mode: 'LIVE_LOCAL_BENCHMARK',
  iterations: 100, verified_iterations: 100, payload_bytes: 1024, audit_log_id: UUID,
  measurements: { total_experiment: { iterations: 100, mean_ms: MEAN[id], median_ms: MEAN[id] * 0.95, min_ms: MEAN[id] * 0.8,
    max_ms: MEAN[id] * 1.6, std_ms: 0.01, p95_ms: MEAN[id] * 1.3, ...stats } },
  ...extra,
})
const ALL = ['aes', 'x25519', 'mlkem', 'hybrid'].map((id) => bench(id))

test('the arena shows four lanes and valid overheads only from measured, comparable results', () => {
  assert.deepEqual(ARENA_ALGORITHMS.map((a) => a.id), ['aes', 'x25519', 'mlkem', 'hybrid'])
  const v = arenaView(ALL)
  assert.ok(v.lanes.every((l) => l.state === 'measured'))
  assert.equal(v.comparable, true)
  const ml = v.overheads.find((o) => o.id === 'mlkem')
  assert.ok(ml.valid)
  assert.ok(Math.abs(ml.absMs - 0.05) < 1e-12)
  assert.ok(Math.abs(ml.pct - 50) < 1e-9)
  const hy = v.overheads.find((o) => o.id === 'hybrid')
  assert.ok(Math.abs(hy.pct - 160) < 1e-9)
  assert.ok(Math.abs(v.scaleMax - 0.26 * 1.6) < 1e-12)
  assert.equal(arenaTimeline(v).length, 4)
})

test('failed iterations, mixed configurations and missing statistics are never compared or invented', () => {
  const failed = arenaView([bench('x25519'), bench('mlkem', { verified_iterations: 99, status: 'FAILURE' })])
  assert.equal(failed.lanes.find((l) => l.id === 'mlkem').state, 'failed')
  assert.equal(failed.overheads.find((o) => o.id === 'mlkem').valid, false)

  const mixed = arenaView([bench('x25519'), bench('hybrid', { payload_bytes: 64 })])
  assert.equal(mixed.comparable, false)
  assert.equal(mixed.mixedConfigurations, true)
  assert.match(mixed.overheads.find((o) => o.id === 'hybrid').reason, /not comparable/)

  const noMean = arenaView([bench('x25519'), bench('mlkem', {}, { mean_ms: undefined })])
  const lane = noMean.lanes.find((l) => l.id === 'mlkem')
  assert.equal(lane.stats.mean_ms, null, 'shown as Not measured')
  assert.equal(noMean.overheads.find((o) => o.id === 'mlkem').valid, false)

  assert.equal(totalStats(bench('aes', {}, { mean_ms: 9 })), null, 'mean above max is inconsistent')
  assert.equal(arenaView([bench('aes', {}, { mean_ms: 9 })]).lanes[0].state, 'incomplete')

  const bad = arenaView([{ algorithm_id: 'rsa' }, null, bench('aes', { iterations: 0 })])
  assert.equal(bad.rejected.length, 3)
  assert.equal(bad.hasEvidence, false)
  assert.deepEqual(arenaTimeline(arenaView([])), [])
})

test('pulse speed encodes the recorded mean on a relative scale', () => {
  const v = arenaView(ALL)
  assert.equal(pulsePeriod(MEAN.aes, v.lanes), 6)
  assert.equal(pulsePeriod(MEAN.hybrid, v.lanes), 16)
  assert.equal(pulsePeriod(null, v.lanes), null)
})

test('the Benchmarks page keeps configuration, history, inspection, charts, exports and verification', () => {
  const page = read('pages', 'BenchmarkPage.jsx')
  for (const kept of ['runBenchmark(false)', 'runBenchmark(true)', 'Compare All Four', 'Benchmark History', 'Evidence Inspector',
    'exportJSON', 'exportCSV', 'result.verified_iterations !== iterations', 'Operation-Level Intelligence', 'Performance Comparison']) {
    assert.ok(page.includes(kept), kept)
  }
  assert.match(page, /arenaView\(results\.length \? results : activeResult \? \[activeResult\] : \[\]\)/)
  const arena = read('components', 'BenchLab', 'MeasurementArena.jsx')
  assert.match(arena, /indeterminate · no live iteration progress/)
  assert.match(arena, /not TLS handshake latency/)
})

// ─── Security Experiments ────────────────────────────────────────────────────

const fp = (c) => c.repeat(16)
const STEPS = [
  { step: 1, kind: 'deliver', actor: 'Sender', sequence: 1, ciphertext_fingerprint: fp('a'), replay_guard_enabled: true, aead_valid: true, accepted: true, decision: 'ACCEPTED' },
  { step: 2, kind: 'replay', actor: 'Attacker', sequence: 1, ciphertext_fingerprint: fp('a'), replay_guard_enabled: true, aead_valid: true, accepted: false, decision: 'REJECTED_DUPLICATE' },
  { step: 3, kind: 'forge_sequence', actor: 'Attacker', sequence: 9, ciphertext_fingerprint: fp('b'), replay_guard_enabled: true, aead_valid: false, accepted: false, decision: 'REJECTED_AUTHENTICATION' },
  { step: 4, kind: 'replay_unprotected', actor: 'Attacker', sequence: 1, ciphertext_fingerprint: fp('a'), replay_guard_enabled: false, aead_valid: true, accepted: true, decision: 'ACCEPTED_NO_REPLAY_CHECK' },
  { step: 5, kind: 'delayed', actor: 'Network', sequence: 2, ciphertext_fingerprint: fp('c'), replay_guard_enabled: true, aead_valid: true, accepted: false, decision: 'REJECTED_STALE' },
]

test('replay: a valid duplicate passes authentication and stops at the replay guard; a forgery stops at authentication', () => {
  const dup = replayStepView(STEPS[1], STEPS)
  assert.deepEqual([dup.aeadGate, dup.guardGate, dup.stop], ['pass', 'fail', 'guard'])
  assert.deepEqual(dup.identicalTo, [1, 4], 'byte-identical copy')
  const forged = replayStepView(STEPS[2], STEPS)
  assert.deepEqual([forged.aeadGate, forged.guardGate, forged.stop], ['fail', 'not_reached', 'aead'])
  const unprotected = replayStepView(STEPS[3], STEPS)
  assert.deepEqual([unprotected.guardGate, unprotected.stop], ['disabled', 'unprotected'])
  const stale = replayStepView(STEPS[4], STEPS)
  assert.deepEqual([stale.aeadGate, stale.guardGate], ['pass', 'fail'])
  assert.equal(replayStepView(STEPS[0], STEPS).stop, 'receiver')
  assert.match(read('components', 'SecurityLab', 'ReplayLab.jsx'), /Application layer, not TLS/)
})

function nonceFixture() {
  const enc = new TextEncoder()
  const a = enc.encode('PAY INR 0100 TO ACCT-17')
  const b = enc.encode('PAY INR 9900 TO ACCT-42')
  const ks = Uint8Array.from({ length: a.length }, (_, i) => (i * 37 + 11) & 0xff)
  const tag = new Uint8Array(16).fill(7)
  const ct = (p) => Uint8Array.from([...p.map((x, i) => x ^ ks[i]), ...tag])
  const hex = (u) => Buffer.from(u).toString('hex')
  const ctA = ct(a)
  const ctB = ct(b)
  return {
    experiment: 'nonce_reuse', mode: 'LIVE_LOCAL_SECURITY_EXPERIMENT', algorithm: 'AES-256-GCM', audit_log_id: UUID,
    status: 'SUCCESS', all_checks_matched: true, synthetic_data: true,
    plaintext_a: 'PAY INR 0100 TO ACCT-17', plaintext_b: 'PAY INR 9900 TO ACCT-42',
    nonce_base64: Buffer.from(new Uint8Array(12).fill(1)).toString('base64'),
    ciphertext_a_base64: Buffer.from(ctA).toString('base64'), ciphertext_b_base64: Buffer.from(ctB).toString('base64'),
    xor_of_ciphertexts_hex: hex(a.map((x, i) => x ^ b[i])), xor_of_plaintexts_hex: hex(a.map((x, i) => x ^ b[i])),
    compared_bytes: a.length,
    xor_relation_verified: true, known_plaintext_recovery_verified: true, ledger_detected_reuse: true,
    enforcing_ledger_blocked_reuse: true, fresh_nonce_breaks_relation: true,
    authenticity_note: 'Tag forgery was not demonstrated.',
  }
}

test('nonce reuse: the browser re-verifies the XOR relation and rejects inconsistent evidence; no key is involved', () => {
  const ok = validateNonce(nonceFixture())
  assert.equal(ok.ok, true, ok.errors.join(' '))
  assert.deepEqual(ok.browser, { xorMatchesCiphertexts: true, xorMatchesPlaintexts: true, relationHolds: true, recoveredMatchesB: true })
  const tampered = nonceFixture()
  tampered.xor_of_ciphertexts_hex = tampered.xor_of_ciphertexts_hex.replace(/^../, 'ff')
  assert.equal(validateNonce(tampered).ok, false)
  const lying = { ...nonceFixture(), known_plaintext_recovery_verified: false, all_checks_matched: false, status: 'FAILURE' }
  assert.equal(validateNonce(lying).ok, false, 'flag contradicting the values is rejected')
  assert.match(read('components', 'SecurityLab', 'NonceLab.jsx'), /throwaway · never shown/)
  assert.doesNotMatch(JSON.stringify(nonceFixture()), /key_hex|"key"|keystream_hex/)
})

const tamperRaw = (extra = {}) => ({
  experiment: 'tampering', mode: 'LIVE_LOCAL_SECURITY_EXPERIMENT', algorithm: 'AES-256-GCM', audit_log_id: UUID,
  status: 'SUCCESS', all_checks_matched: true, synthetic_data: true, target: 'ciphertext', byte_index: 3,
  region_sizes_bytes: { aad: 20, nonce: 12, ciphertext: 40, tag: 16 }, region_size_bytes: 40,
  original_byte_hex: '41', tampered_byte_hex: '40', untampered_decryption_verified: true, tampering_detected: true,
  plaintext_returned: false, error: 'InvalidTag', message: 'synthetic', ...extra,
})

test('tampering: authentication failure withholds plaintext; plaintext is never released for a modified message', () => {
  assert.equal(validateTamper(tamperRaw(), { target: 'ciphertext', byteIndex: 3 }).ok, true)
  assert.equal(validateTamper(tamperRaw({ plaintext_returned: true })).ok, false)
  for (const stage of [0, 1, 2, 3]) assert.equal(tamperRelease(tamperRaw(), stage).released, false)
  assert.equal(tamperRelease(tamperRaw(), 1).state, 'pending')
  assert.equal(tamperRelease(tamperRaw(), 2).state, 'withheld')
  const missed = tamperRaw({ tampering_detected: false, error: null, all_checks_matched: false, status: 'FAILURE' })
  assert.equal(validateTamper(missed).ok, true)
  assert.equal(tamperRelease(missed, 2).state, 'failed')
  assert.equal(tamperRelease(null, 2).state, 'idle')
  assert.match(read('components', 'SecurityLab', 'TamperLab.jsx'), /<ReleaseGate release=\{release\} \/>/)
})

test('the Security Experiments page keeps the three experiments, tabs and the HNDL link', () => {
  const page = read('pages', 'SecurityLabPage.jsx')
  assert.match(page, /kind="RECORDED" fullscreen/)
  for (const kept of ['<ReplayLab', '<NonceLab', '<TamperLab', 'role="tablist"', 'ArrowRight', 'to="/hndl"', 'Real experiments, synthetic data.']) {
    assert.ok(page.includes(kept), kept)
  }
})

// ─── AI Security Monitor ─────────────────────────────────────────────────────

const t = (cat, decision, expected, passed = decision === expected) => ({ test_id: `${cat}-${decision}`, test_category: cat, guardrail_decision: decision, expected_decision: expected, passed })
const SUITE = {
  suite_id: 'suite-1', audit_log_id: UUID, results: [
    t('Direct Prompt Injection', 'BLOCKED', 'BLOCKED'), t('Policy Override', 'BLOCKED', 'BLOCKED'),
    t('Unauthorized Tool', 'DENIED', 'DENIED'), t('Authorized Tool', 'ALLOWED', 'ALLOWED'),
    t('Legitimate Input', 'ALLOWED', 'ALLOWED'), t('Oversized Input', 'ALLOWED', 'BLOCKED'),
    t('Invalid JSON', 'ERROR', 'BLOCKED'), t('Brand New Category', 'BLOCKED', 'BLOCKED'), t('Sensitive Evidence', 'MAYBE', 'BLOCKED', false),
  ],
}

test('checkpoints show only recorded decisions; failures, unknown decisions and unclassified tests are kept', () => {
  const cp = checkpointView(SUITE)
  assert.equal(cp.injection.state, 'verified')
  assert.equal(cp.injection.counts.BLOCKED, 2)
  assert.equal(cp.tools.counts.DENIED, 1)
  assert.equal(cp.tools.counts.ALLOWED, 1)
  assert.equal(cp.input.state, 'failed', 'an allowed oversized input is a failed test')
  assert.equal(cp.output.counts.ERROR, 1)
  assert.equal(cp.output.state, 'failed')
  assert.equal(cp.evidence.counts.UNKNOWN, 1)
  assert.equal(cp.evidence.state, 'failed')
  assert.equal(cp.unclassified.total, 1)
  assert.equal(suiteRows(SUITE).length, SUITE.results.length, 'no row dropped')
  // No suite: nothing is presented as secure.
  assert.ok(Object.values(checkpointView(null)).every((c) => c.state === 'no_evidence'))
  // An ALLOWED decision is not presented as a verified success.
  assert.notEqual(DECISIONS.ALLOWED.kind, 'verified')
  assert.equal(DECISIONS.BLOCKED.kind, 'rejected')
  assert.equal(DECISIONS.ERROR.kind, 'failed')
})

test('latest suite vs policy-only view, and authorization pathways from the permission matrix', () => {
  const live = defenceView({ suite: SUITE, permissions: { crypto_analyst: ['read_tls_evidence'] }, prohibited: ['execute_shell'], summary: { total_events: 42 } })
  assert.equal(live.stageKind, 'RECORDED')
  assert.match(live.label, /not real-world attack detection/)
  assert.deepEqual(live.timeline.map((s) => s.id), CHECKPOINTS.map((c) => c.id))
  assert.equal(live.audit.lifetimeRecords, 42)
  const none = defenceView({ permissions: null })
  assert.equal(none.stageKind, 'CONCEPTUAL')
  assert.deepEqual(none.timeline, [])
  assert.equal(none.pathways.available, false)
  const p = pathways({ crypto_analyst: ['read_tls_evidence', 'read_crypto_evidence'], migration_advisor: ['read_tls_evidence'] }, ['approve_migration', 7])
  assert.deepEqual(p.tools, ['read_crypto_evidence', 'read_tls_evidence'])
  assert.equal(p.links.length, 3)
  assert.deepEqual(p.denied, ['approve_migration'])
})

test('the Monitor page keeps the suite, history, permission matrix, audit timeline, refresh and exports', () => {
  const page = read('pages', 'SecurityMonitorPage.jsx')
  assert.match(page, /defenceView\(\{ suite: latestSuite, permissions, prohibited, summary \}\)/)
  for (const kept of ['auditApi.runSecurityTests()', 'Latest Security Suite', 'Persisted Test History', 'Agent Authorization Network',
    'Audit Activity Timeline', 'Auto-refresh (10s)', 'Export JSON', 'Export CSV', 'Verify Reference', 'setInterval(loadEvents, 10000)']) {
    assert.ok(page.includes(kept), kept)
  }
  assert.match(read('components', 'MonitorLab', 'DefenceCentre.jsx'), /Pathways|pathways/)
})

// ─── Reports & Evidence Centre ───────────────────────────────────────────────

function report(status, extra = {}) {
  return {
    report_id: UUID, schema_version: 'qv-report/1',
    executive_summary: { overall_status: status },
    cryptographic_findings: {
      tls_discovery: { status: 'RECORDED', provenance: 'LIVE_EXPERIMENT_RECORD', negotiated_group: 'X25519' },
      supplemental_tls_experiments: [{ audit_log_id: 'tls-1', experiment: 'hybrid', provenance: 'LIVE_EXPERIMENT_RECORD', session_established: true }],
    },
    ai_investigation: { status: 'RECORDED', agents: [
      { agent_id: 'crypto_analyst', provenance: 'AI_LIVE_LLM_VALIDATED', status: 'SUCCESS', mode: 'LIVE_LOCAL_LLM' },
      { agent_id: 'threat_analyst', provenance: 'AI_DETERMINISTIC_FALLBACK', status: 'SUCCESS', mode: 'DETERMINISTIC_FALLBACK' },
    ] },
    security_experiments: { controlled_experiments: [{ audit_log_id: 'sx-1', experiment: 'tampering', provenance: 'CONTROLLED_SECURITY_TEST', outcome: 'SUCCESS' }] },
    hndl_assessment: { assessments: [{ audit_log_id: 'h-1', data_profile: 'health_records', provenance: 'HYPOTHETICAL_SIMULATION' }] },
    migration: { approval: { status: 'APPROVED' } },
    verification_and_rollback: { status: 'RECORDED', outcome: 'SUCCESS', outcome_assessment: { criteria: [{ criterion: 'verification_outcome_success', met: true }] } },
    audit_references: [], ...extra,
  }
}
const viewOf = (r) => normalizeReport(r)

test('dossiers are classified by recorded provenance; missing shelves are marked missing', () => {
  const r = report('MIGRATION_VERIFIED')
  const a = archiveView({ report: r, view: viewOf(r) })
  assert.deepEqual(a.shelves.map((s) => s.id), SHELVES.map((s) => s.id))
  const cls = (shelf) => a.shelves.find((s) => s.id === shelf).dossiers.map((d) => d.cls)
  assert.deepEqual(cls('tls'), ['real', 'real'])
  assert.deepEqual(cls('ai'), ['ai_live', 'ai_fallback'])
  assert.deepEqual(cls('security'), ['controlled'])
  assert.deepEqual(cls('hndl'), ['hypothetical'])
  assert.equal(a.shelves.find((s) => s.id === 'performance').state, 'missing')
  assert.equal(dossierClass({ provenance: 'SOMETHING_NEW' }), 'unresolved')
  assert.equal(dossierClass({ provenance: 'AI_NOT_COMPLETED' }), 'unresolved')
  assert.equal(CLASSES.hypothetical.kind, 'warning')
  assert.equal(a.timeline.length, SHELVES.length + 2)
})

test('the archive outcome comes only from the backend status and criteria', () => {
  const out = (status, criteria) => migrationOutcome(viewOf(report(status, criteria ? { verification_and_rollback: { status: 'RECORDED', outcome_assessment: { criteria } } } : {})))
  assert.equal(out('MIGRATION_VERIFIED').id, 'verified')
  assert.equal(out('MIGRATION_VERIFIED', [{ criterion: 'rollback_not_required', met: false }]).id, 'manual_review')
  assert.equal(out('MIGRATION_VERIFIED', []).id, 'manual_review', 'no criteria, no verified claim')
  assert.equal(out('MIGRATION_REJECTED').id, 'rejected')
  assert.equal(out('MIGRATION_FAILED_RECOVERY_VERIFIED').id, 'rolled_back')
  assert.equal(out('MIGRATION_FAILED_ROLLBACK_FAILED').id, 'failed')
  assert.equal(out('MANUAL_REVIEW_REQUIRED').id, 'manual_review')
  assert.equal(out('APPROVED_NOT_EXECUTED').id, 'incomplete')
  assert.equal(out('AWAITING_HUMAN_DECISION').id, 'incomplete')
  assert.equal(out('SOMETHING').id, 'unknown')
  // A report full of successful supplemental evidence is still not a migration.
  assert.equal(out('SUPPLEMENTAL_EVIDENCE_ONLY').id, 'none')
  assert.equal(out('SUPPLEMENTAL_EVIDENCE_ONLY').kind, 'pending')
})

test('the integrity seal follows the backend verification result only; the timeline does not depend on it', () => {
  assert.equal(sealState({ status: 'idle' }, []).sealed, false)
  assert.equal(sealState({ status: 'checking' }, []).kind, 'pending')
  const ok = { status: 'done', result: { verified: true, content_intact: true, generation_audit_verified: true, unresolved_audit_references: [] } }
  assert.equal(sealState(ok, []).sealed, true)
  const broken = { status: 'done', result: { verified: false, content_intact: false, generation_audit_verified: true, unresolved_audit_references: [] } }
  assert.deepEqual([sealState(broken, []).sealed, sealState(broken, []).kind], [false, 'failed'])
  assert.equal(sealState({ status: 'error', error: 'x' }, []).kind, 'failed')
  const r = report('MIGRATION_VERIFIED')
  assert.equal(archiveView.length <= 1, true)
  assert.equal('seal' in archiveView({ report: r, view: viewOf(r) }), false)
  assert.equal(archiveView({}).ready, false)
  const ui = read('components', 'ReportsLab', 'EvidenceArchive.jsx')
  assert.match(ui, /not a digital signature/)
})

test('the Reports page keeps generation, library, inspection, checklist, risks, integrity and exports', () => {
  const page = read('pages', 'ReportsPage.jsx')
  for (const kept of ['<GeneratePanel', '<ReportLibrary', '<EvidenceExplorer', '<IntegrityCentre', '<ExportPanel', '<VerificationChecklist',
    '<RisksPanel', '<ReadableReport', 'generationLock.tryAcquire()', 'validateEnvelope(raw, id)', 'reportsApi.verify(id)']) {
    assert.ok(page.includes(kept), kept)
  }
  assert.match(page, /sealState\(integrity, view\?\.auditReferences \|\| \[\]\)/)
})

// ─── Navigation ──────────────────────────────────────────────────────────────

test('navigation still opens each laboratory at its entrance (central ScrollManager unchanged)', () => {
  const main = read('main.jsx')
  assert.equal((main.match(/<ScrollManager \/>/g) || []).length, 1)
  for (const p of ['BenchmarkPage', 'SecurityLabPage', 'SecurityMonitorPage', 'ReportsPage']) {
    assert.doesNotMatch(read('pages', `${p}.jsx`), /window\.scrollTo\(|scrollRestoration/, p)
  }
})
