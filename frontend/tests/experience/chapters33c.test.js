/**
 * Step 33C — narrated, interactive Chapters 4–6 on the same workflow
 * session: narration and outcome variants, recommendation and approval
 * gates, performance-risk acknowledgment, rejection, approval without
 * execution, verified / rolled-back / unverified outcomes, missing, stale
 * and contradictory evidence, duplicate prevention, report and integrity,
 * conditional overlays and cues, read-only replay and navigation.
 * Run: npm.cmd run test:experience  (or npm.cmd test)
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { CHAPTERS } from '../../src/experience/chapters.js'
import { estimateMs } from '../../src/experience/narration/narrator.js'
import { narratedSceneSeconds } from '../../src/experience/audio/audioPolicy.js'
import {
  PROTOCOL_COMPONENTS, VARIANTS, canApprove, decisionOf, finalActions, finalVariant, latestSessionReport, outcomeVariant,
  recommendationView, rejectionReasonValid, riskAcknowledgmentRequired, scriptFor, stageOverlay, supplementalCandidates,
  transformationView, validateVerificationResult, workflowOutcome,
} from '../../src/experience/finalChapterModel.js'
import { cueEvidence, experienceEvidence } from '../../src/experience/evidenceAdapters.js'
import { cueAllowed } from '../../src/experience/audio/audioProfiles.js'
import { loadProgress, saveProgress } from '../../src/experience/progressStore.js'
import { migrationOutcome as archiveOutcome, sealState } from '../../src/components/ReportsLab/archiveModel.js'

const here = dirname(fileURLToPath(import.meta.url))
const read = (...p) => readFileSync(join(here, '..', '..', 'src', ...p), 'utf8')
const SID = '33333333-3333-4333-8333-333333333333'
const OTHER = '44444444-4444-4444-8444-444444444444'
const AUD = '77777777-7777-4777-8777-777777777777'
const RID = '88888888-8888-4888-8888-888888888888'

const final3 = CHAPTERS.slice(3)
const linesOf = (s) => [...s.narration, ...Object.values(s.narrationVariants || {}).flat()]
const text = (c) => c.scenes.flatMap(linesOf).map((l) => l.text).join(' ')

// ─── Fixtures ────────────────────────────────────────────────────────────────

const CLASSICAL = { server_group: 'X25519', client_group: 'X25519', tls_version: 'TLSv1.3', authentication: 'RSA', config_version: 1 }
const HYBRID = { ...CLASSICAL, server_group: 'X25519MLKEM768', client_group: 'X25519MLKEM768', config_version: 2 }
const agent = (status, mode, output = { finding: 'x' }) => ({ status, mode, attempts: 1, execution_ms: 900, audit_log_id: AUD, execution_id: 'e',
  security_events_summary: { fallback_used: mode === 'DETERMINISTIC_FALLBACK' }, output })
const INVESTIGATION = { phase: 'INVESTIGATE', output: {
  investigation_id: 'inv',
  agent_results: {
    migration_advisor: agent('SUCCESS', 'LIVE_LOCAL_LLM'),
    performance_analyst: agent('SUCCESS', 'DETERMINISTIC_FALLBACK', { hybrid_overhead_percent: 31.4, x25519_mean_ms: 0.21, reasoning_plan: 'internal', evidence_references: ['a'] }),
  },
  migration_recommendation: { primary_action: 'MIGRATE_TO_HYBRID', recommended_algorithm: 'X25519MLKEM768', migration_urgency: 'SHORT_TERM', requires_human_approval: true },
} }
const PLAN = (perf = 'NO') => ({ phase: 'RECOMMEND', output: {
  action_item_id: 'migrate-to-hybrid', description: 'Migrate…', priority: 'SHORT_TERM', current_configuration: CLASSICAL, target_configuration: HYBRID,
  config_state_hash: 'a'.repeat(64), target_config_hash: 'b'.repeat(64), performance_acceptable: perf, requires_human_approval: true,
  authentication_remains_classical: true, verification_step: 'Verify hybrid TLS.', rollback_step: 'Restore the snapshot.', disclaimer: 'Laboratory only.',
} })
const DISCOVERY = { phase: 'DISCOVER', output: { negotiated_group: 'X25519', certificate_verified: true, http_status: 200 } }
const approval = (decision) => [{ action_item_id: 'migrate-to-hybrid', decision, timestamp: 't' }]
const reval = (phase, records, { approvals = [], configuration = CLASSICAL, id = SID } = {}) =>
  ({ status: 'ok', session: { session_id: id, current_phase: phase, configuration, approvals }, records })

const verification = (status, rollback, after, extra = {}) => ({
  status, session_id: SID, current_phase: 'VERIFY', rollback_status: rollback, configuration_before: CLASSICAL, attempted_configuration: HYBRID,
  configuration_after: after, verification_evidence: status === 'SUCCESS'
    ? { protocol: 'TLSv1.3', negotiated_group: 'X25519MLKEM768', certificate_verified: true, http_status: 200, signature_algorithm: 'rsa_pss_rsae_sha256', connection_execution_ms: 12.5 }
    : { protocol: null, negotiated_group: null, certificate_verified: false, http_status: null, signature_algorithm: null },
  audit_log_id: AUD, failure_reason: status === 'SUCCESS' ? null : 'Hybrid TLS verification failed.', rollback_evidence: null, authentication_remains_classical: true, ...extra,
})
const VERIFIED_V = verification('SUCCESS', 'NOT_REQUIRED', HYBRID)
const ROLLED_V = verification('FAILURE', 'VERIFIED', CLASSICAL)
const UNRECOVERED_V = verification('FAILURE', 'RECOVERY_NOT_VERIFIED', CLASSICAL)
const base = [DISCOVERY, INVESTIGATION, PLAN()]

// ─── Narration ───────────────────────────────────────────────────────────────

test('Chapters 4–6 are fully narrated; outcome scenes carry every variant; line ids are unique across the story', () => {
  const ids = new Set()
  for (const c of CHAPTERS) for (const s of c.scenes) for (const l of linesOf(s)) {
    if (s.narrationVariants && s.narration.includes(l) && ids.has(l.id)) continue // the default is the "incomplete" variant itself
    assert.ok(!ids.has(l.id), `unique ${l.id}`)
    assert.match(l.id, /^[a-z0-9-]+$/)
    ids.add(l.id)
  }
  for (const c of final3) {
    assert.equal(c.scenes.length, 3)
    c.scenes.forEach((s, i) => {
      assert.ok(s.narration.length >= 2, `${c.id}/${s.id} narrated`)
      if (s.narrationVariants) {
        assert.deepEqual(Object.keys(s.narrationVariants).sort(), [...VARIANTS].sort(), `${s.id}: every outcome has its own script`)
        assert.equal(s.narration, s.narrationVariants.incomplete, 'the default never claims success')
        for (const v of VARIANTS) {
          const ms = s.narrationVariants[v].reduce((n, l) => n + estimateMs(l.say || l.text), 0)
          assert.ok(s.duration >= narratedSceneSeconds(ms, s.narrationVariants[v].length, false), `${s.id}/${v} fits the scene`)
        }
      } else {
        assert.equal(s.caption, s.narration.map((l) => l.text).join(' '), 'the caption is the full narration')
        const ms = s.narration.reduce((n, l) => n + estimateMs(l.say || l.text), 0)
        assert.ok(s.duration >= narratedSceneSeconds(ms, s.narration.length, i === 0), `${c.id}/${s.id} long enough (opening intro on scene 1)`)
      }
      assert.ok(!('opening' in s))
    })
  }
  assert.deepEqual(final3.map((c) => c.scenes.filter((s) => s.narrationVariants).map((s) => s.id)), [[], ['verification'], ['seal']])
})

test('the requested narration is present, word for word, including every outcome-specific script', () => {
  const [c4, c5, c6] = final3.map(text)
  for (const s of ['The investigation has revealed a challenge that cannot be ignored.',
    'Classical encryption continues to protect today\'s communications. But information that must remain confidential for years demands a forward-looking defence.',
    'Rather than abandoning the cryptography we trust, we combine it with a new generation of protection.',
    'Classical X25519 and post-quantum ML-KEM work together in a hybrid key establishment mechanism.',
    'Two different cryptographic approaches, united in a single defence.',
    'But intelligence alone must never hold unlimited authority.',
    'Before the transformation can begin, a human must examine the evidence, understand the risks, and authorize the change.']) assert.ok(c4.includes(s), s)
  const v5 = CHAPTERS[4].scenes[2].narrationVariants
  const t = (lines) => lines.map((l) => l.text).join(' ')
  assert.ok(c5.includes('The proposed change is ready. Authorization opens the next gateway, but it does not prove that the transformation will succeed.'))
  assert.ok(c5.includes('Every change must be executed within the controlled laboratory and independently verified.'))
  assert.ok(c5.includes('The outcome must be demonstrated through the negotiated protocol, the certificate checks, and the successful exchange of application data.'))
  assert.equal(t(v5.verified), 'The evidence confirms that the laboratory has established its hybrid TLS connection. The transformation has passed its recorded verification checks. Yet hybrid key establishment is only one part of a complete security strategy.')
  assert.equal(t(v5.rolledBack), 'The transformation did not satisfy its verification requirements. The laboratory has restored its previous configuration. Recovery has been verified, but the proposed migration has not succeeded.')
  assert.equal(t(v5.unverified), 'The transformation could not be verified. Recovery requires further investigation. No successful migration can be claimed.')
  assert.ok(c6.includes('A cybersecurity investigation is incomplete without evidence.'))
  assert.ok(c6.includes('Every decision, every verification, and every recorded outcome must remain available for review.'))
  const v6 = CHAPTERS[5].scenes[2].narrationVariants
  assert.equal(t(v6.verified), 'The future of cybersecurity is not built by fear of what comes next. It is built through preparation, responsible intelligence, and evidence. Classical and post-quantum cryptography, brought together under human control. This is QuantumVault AI.')
  for (const v of ['rolledBack', 'unverified', 'rejected', 'incomplete']) {
    assert.doesNotMatch(t(v6[v]), /brought together under human control|has passed|confirms/, `${v}: no success wording`)
    assert.doesNotMatch(t(v5[v]), /confirms that the laboratory has established|has passed/, `${v}: no success wording`)
  }
})

test('cryptographic accuracy: no absolute claims; hybrid, ML-KEM, AES and RSA authentication kept distinct', () => {
  const all = final3.map(text).join(' ')
  assert.doesNotMatch(all, /quantum-safe|quantum-proof|unbreakable|production-certified|completely secure|fully secure/i)
  assert.match(all, /classical RSA certificate/)
  assert.match(all, /AES-256-GCM/)
  assert.match(all, /does not replace the classical RSA certificate/)
  for (const c of final3) for (const s of c.scenes) for (const l of linesOf(s)) if (l.say) {
    assert.notEqual(l.say, l.text)
    assert.doesNotMatch(l.say, /X25519|ML-KEM|AES-256|\bRSA\b/, 'acronyms get spoken forms (same pronunciation rules as Chapters 1–3)')
  }
  assert.deepEqual(PROTOCOL_COMPONENTS.map((c) => c.name), ['X25519', 'ML-KEM-768', 'X25519MLKEM768', 'AES-256-GCM', 'RSA certificate'])
  assert.match(PROTOCOL_COMPONENTS.find((c) => c.id === 'cert').text, /remains classical/)
  assert.doesNotMatch(PROTOCOL_COMPONENTS.map((c) => c.text).join(' '), /quantum-safe|unbreakable|guarantee/i)
  const panels = read('experience', 'FinalChapterPanels.jsx')
  assert.match(panels, /educational, not a TLS handshake/)
  assert.match(panels, /Cipher suite" v="Not recorded by the workflow verification"/, 'no cipher suite is invented')
  assert.match(panels, /not a TLS handshake latency|not TLS handshake latency/)
})

test('consistent narrator and audio policy: one narrator, no voice controls, Chapters 1–3 unchanged', () => {
  const page = read('pages', 'ExperiencePage.jsx')
  // One narrator for all six chapters, started from exactly two places: the scene script
  // (narration effect) and the once-per-visit checkpoint line (continuous story flow).
  const plays = [...page.matchAll(/narrator\.play\((.+?), \{ onLine/g)].map((m) => m[1])
  assert.deepEqual(plays, ['scriptFor(scene, narrationVariant)', 'chapter.checkpoint.narration'])
  assert.equal([...page.matchAll(/narrator\.play\(/g)].length, 2, 'no other narration path')
  for (const f of [['pages', 'ExperiencePage.jsx'], ['experience', 'CinematicShell.jsx'], ['experience', 'FinalChapterPanels.jsx']]) {
    assert.doesNotMatch(read(...f), /voiceschanged|getVoices|speechSynthesis|piper|voice-select|selectVoice/i, f.join('/'))
  }
  for (const c of CHAPTERS.slice(0, 3)) {
    for (const s of c.scenes) {
      assert.equal(s.narrationVariants, undefined)
      assert.equal(scriptFor(s, 'verified'), s.narration, 'fixed scripts ignore outcomes')
      assert.equal(stageOverlay({ chapterId: c.id, sceneId: s.id, outcome: 'VERIFIED', sealed: true }), null, 'no overlay in accepted chapters')
    }
  }
})

// ─── Gates and duplicate prevention ──────────────────────────────────────────

test('finalActions: each action only in the backend state that permits it, once, and never while busy', () => {
  const none = finalActions({ reval: { status: 'none' } })
  assert.ok(Object.values(none).every((v) => v === false), 'no session: nothing')
  assert.ok(Object.values(finalActions({ reval: { status: 'unavailable' } })).every((v) => v === false), 'backend down: nothing')
  assert.ok(Object.values(finalActions({ reval: { status: 'loading' } })).every((v) => v === false))

  assert.equal(finalActions({ reval: reval('INVESTIGATE', [DISCOVERY]) }).prepare, false, 'no plan before the investigation is recorded')
  assert.equal(finalActions({ reval: reval('INVESTIGATE', [DISCOVERY, INVESTIGATION]) }).prepare, true)
  assert.equal(finalActions({ reval: reval('RECOMMEND', base) }).prepare, true, 'plan recorded: only opens the decision')
  assert.equal(finalActions({ reval: reval('APPROVE', base) }).prepare, false, 'never twice')

  const deciding = finalActions({ reval: reval('APPROVE', base) })
  assert.deepEqual([deciding.approve, deciding.reject, deciding.execute], [true, true, false], 'execution needs an approval first')
  assert.equal(finalActions({ reval: reval('APPROVE', [DISCOVERY, INVESTIGATION]) }).approve, false, 'no decision without a recorded plan')
  for (const d of ['APPROVED', 'REJECTED']) {
    const a = finalActions({ reval: reval('APPROVE', base, { approvals: approval(d) }) })
    assert.deepEqual([a.approve, a.reject], [false, false], `${d}: a decision is recorded only once`)
  }
  assert.equal(finalActions({ reval: reval('APPROVE', base, { approvals: approval('APPROVED') }) }).execute, true)
  assert.equal(finalActions({ reval: reval('APPROVE', base, { approvals: approval('REJECTED') }) }).execute, false, 'rejection never executes')
  assert.equal(finalActions({ reval: reval('APPROVE', base, { approvals: approval('APPROVED') }), verification: VERIFIED_V }).execute, false, 'never executed twice')
  assert.equal(finalActions({ reval: reval('VERIFY', base, { approvals: approval('APPROVED') }) }).execute, false)
  assert.equal(finalActions({ reval: reval('VERIFY', base, { approvals: approval('APPROVED') }) }).recordOutcome, true)
  assert.equal(finalActions({ reval: reval('REPORT', [...base, { phase: 'REPORT', output: {} }], { approvals: approval('APPROVED') }) }).recordOutcome, false)

  const ready = { status: 'ready', existing: null }
  assert.equal(finalActions({ reval: reval('REPORT', base, { approvals: approval('APPROVED') }), reportLookup: ready }).generateReport, true)
  assert.equal(finalActions({ reval: reval('APPROVE', base, { approvals: approval('REJECTED') }), reportLookup: ready }).generateReport, true, 'a rejection can be reported')
  assert.equal(finalActions({ reval: reval('APPROVE', base, { approvals: approval('APPROVED') }), reportLookup: ready }).generateReport, false, 'approval alone is not a reportable outcome')
  assert.equal(finalActions({ reval: reval('REPORT', base), reportLookup: { status: 'ready', existing: { reportId: RID } } }).generateReport, false, 'never a duplicate report')
  assert.equal(finalActions({ reval: reval('REPORT', base), reportLookup: { status: 'loading', existing: null } }).generateReport, false, 'not before the library was checked')
  assert.equal(finalActions({ reval: reval('REPORT', base), reportLookup: { status: 'error', existing: null } }).generateReport, false)
  const busy = finalActions({ reval: reval('APPROVE', base, { approvals: approval('APPROVED') }), busy: true, reportLookup: ready })
  assert.ok(Object.values(busy).every((v) => v === false), 'in-flight lock')
})

test('performance-risk acknowledgment and rejection reasons', () => {
  const actions = { approve: true }
  assert.equal(riskAcknowledgmentRequired(PLAN('NO').output), true)
  assert.equal(riskAcknowledgmentRequired(PLAN('UNKNOWN').output), true)
  assert.equal(riskAcknowledgmentRequired(PLAN('YES').output), false)
  assert.equal(canApprove(actions, PLAN('NO').output, false), false, 'approval is impossible without the acknowledgment')
  assert.equal(canApprove(actions, PLAN('NO').output, true), true)
  assert.equal(canApprove(actions, PLAN('YES').output, false), true)
  assert.equal(canApprove({ approve: false }, PLAN('YES').output, true), false)
  assert.equal(canApprove(actions, null, true), false)
  assert.equal(rejectionReasonValid(''), false)
  assert.equal(rejectionReasonValid('   '), false)
  assert.equal(rejectionReasonValid('x'.repeat(501)), false)
  assert.equal(rejectionReasonValid('Performance overhead too high for this window.'), true)
})

// ─── Outcomes ────────────────────────────────────────────────────────────────

test('human rejection: no change, rejection narration and overlays, no success anywhere', () => {
  const r = reval('APPROVE', base, { approvals: approval('REJECTED') })
  assert.equal(workflowOutcome(r), 'APPROVAL_REJECTED')
  assert.equal(outcomeVariant(workflowOutcome(r)), 'rejected')
  assert.equal(decisionOf(r.session).decision, 'REJECTED')
  const facts = cueEvidence(experienceEvidence(r))
  assert.deepEqual([facts.approvalRejected, facts.approvalRecorded, facts.migrationVerified], [true, false, false])
  assert.equal(cueAllowed('rejection', facts).allowed, true)
  assert.equal(cueAllowed('migration_verified', facts).allowed, false)
  assert.equal(stageOverlay({ chapterId: 'frankenstein-protocol', sceneId: 'decision', decision: 'REJECTED' }).state, 'rejected')
  assert.equal(stageOverlay({ chapterId: 'transformation', sceneId: 'strands', outcome: 'APPROVAL_REJECTED' }).state, 'rejected')
  assert.equal(stageOverlay({ chapterId: 'final-seal', sceneId: 'seal', outcome: 'APPROVAL_REJECTED', sealed: true }).state, 'rejected', 'a sealed report of a rejection is not a green seal')
})

test('approval without execution: approved, not executed; nothing transforms', () => {
  const r = reval('APPROVE', base, { approvals: approval('APPROVED') })
  assert.equal(workflowOutcome(r), 'APPROVED_NOT_EXECUTED')
  assert.equal(outcomeVariant('APPROVED_NOT_EXECUTED'), 'incomplete')
  assert.equal(transformationView({ verification: null, records: r.records, outcome: 'APPROVED_NOT_EXECUTED' }).available, false, 'no evidence revealed')
  assert.equal(stageOverlay({ chapterId: 'frankenstein-protocol', sceneId: 'decision', decision: 'APPROVED' }).label, 'Human approval recorded · not executed')
  assert.equal(stageOverlay({ chapterId: 'transformation', sceneId: 'verification', outcome: 'APPROVED_NOT_EXECUTED' }).state, 'pending')
  const facts = cueEvidence(experienceEvidence(r))
  assert.deepEqual([facts.approvalRecorded, facts.migrationVerified], [true, false])
  assert.equal(experienceEvidence(r).outcome, 'APPROVED_NOT_EXECUTED')
})

test('verified migration: validated evidence, configured vs negotiated, verified narration, overlays and cue', () => {
  assert.deepEqual(validateVerificationResult(VERIFIED_V, SID), { ok: true, errors: [] })
  const r = reval('VERIFY', base, { approvals: approval('APPROVED'), configuration: HYBRID })
  const outcome = workflowOutcome(r, VERIFIED_V)
  assert.equal(outcome, 'VERIFIED')
  const v = transformationView({ verification: VERIFIED_V, records: r.records, outcome })
  assert.equal(v.verified, true)
  assert.deepEqual([v.configured.before, v.configured.attempted, v.configured.after], ['X25519', 'X25519MLKEM768', 'X25519MLKEM768'])
  assert.deepEqual([v.negotiated.group, v.negotiated.protocol, v.negotiated.certificateVerified, v.negotiated.httpStatus], ['X25519MLKEM768', 'TLSv1.3', true, 200])
  assert.equal(v.negotiated.authentication, 'Classical authentication', 'RSA authentication stays classical')
  assert.equal(v.cipherSuite, null, 'never guessed')
  assert.equal(v.auditId, AUD)
  assert.equal(outcomeVariant(outcome), 'verified')
  assert.equal(stageOverlay({ chapterId: 'transformation', sceneId: 'strands', outcome }).state, 'verified')
  const ev = experienceEvidence(r, { verification: VERIFIED_V })
  assert.equal(ev.items.verification.status, 'recorded')
  assert.equal(cueEvidence(ev).migrationVerified, true)
  assert.equal(cueAllowed('migration_verified', cueEvidence(ev)).allowed, true)
})

test('failed verification with verified rollback; failed with unverified recovery', () => {
  const rolled = reval('VERIFY', base, { approvals: approval('APPROVED'), configuration: { ...CLASSICAL, config_version: 3 } })
  assert.equal(workflowOutcome(rolled, ROLLED_V), 'FAILED_ROLLED_BACK')
  assert.equal(outcomeVariant('FAILED_ROLLED_BACK'), 'rolledBack')
  assert.equal(stageOverlay({ chapterId: 'transformation', sceneId: 'verification', outcome: 'FAILED_ROLLED_BACK' }).state, 'rolledBack')
  const rf = cueEvidence(experienceEvidence(rolled, { verification: ROLLED_V }))
  assert.deepEqual([rf.rollbackVerified, rf.migrationVerified], [true, false])
  const tv = transformationView({ verification: ROLLED_V, records: rolled.records, outcome: 'FAILED_ROLLED_BACK' })
  assert.deepEqual([tv.verified, tv.negotiated.group, tv.rollback, tv.failureReason], [false, null, 'VERIFIED', 'Hybrid TLS verification failed.'])

  assert.equal(workflowOutcome(rolled, UNRECOVERED_V), 'FAILED_RECOVERY_UNVERIFIED')
  assert.equal(outcomeVariant('FAILED_RECOVERY_UNVERIFIED'), 'unverified')
  assert.equal(stageOverlay({ chapterId: 'transformation', sceneId: 'strands', outcome: 'FAILED_RECOVERY_UNVERIFIED' }).state, 'failed')
  assert.equal(cueEvidence(experienceEvidence(rolled, { verification: UNRECOVERED_V })).migrationFailed, true)
})

test('contradictory, stale and missing evidence never produce success', () => {
  // Backend says SUCCESS but the persisted configuration is still classical → manual review.
  const stale = reval('VERIFY', base, { approvals: approval('APPROVED'), configuration: CLASSICAL })
  assert.equal(workflowOutcome(stale, VERIFIED_V), 'MANUAL_REVIEW')
  assert.equal(outcomeVariant('MANUAL_REVIEW'), 'unverified')
  // Malformed or contradictory responses are rejected before anything is shown.
  const bad = [
    [{ ...VERIFIED_V, rollback_status: 'VERIFIED' }, /cannot require a rollback/],
    [{ ...VERIFIED_V, session_id: OTHER }, /different session/],
    [{ ...VERIFIED_V, verification_evidence: { ...VERIFIED_V.verification_evidence, negotiated_group: 'X25519' } }, /hybrid group/],
    [{ ...VERIFIED_V, audit_log_id: 'nope' }, /audit reference/],
    [{ ...VERIFIED_V, status: 'MAYBE' }, /Unknown verification status/],
    [{ ...VERIFIED_V, configuration_after: null }, /Configuration records/],
    [null, /not an object/],
  ]
  for (const [raw, re] of bad) {
    const r = validateVerificationResult(raw, SID)
    assert.equal(r.ok, false)
    assert.match(r.errors.join(' '), re)
  }
  // Evidence for another session is ignored by the adapters.
  const ev = experienceEvidence(reval('VERIFY', base, { approvals: approval('APPROVED'), configuration: HYBRID }), { verification: { ...VERIFIED_V, session_id: OTHER } })
  assert.notEqual(ev.outcome, 'VERIFIED')
  assert.equal(cueEvidence(ev).migrationVerified, false)
  // No session / backend down.
  assert.equal(workflowOutcome({ status: 'unavailable' }, VERIFIED_V), 'NO_SESSION')
  assert.equal(workflowOutcome({ status: 'none' }), 'NO_SESSION')
  // A verification outcome without an approval is never trusted.
  assert.equal(workflowOutcome(reval('VERIFY', base, { configuration: HYBRID }), VERIFIED_V), 'MANUAL_REVIEW')
  // After a reload in VERIFY: outcome not loaded, nothing revealed, no success.
  const reloaded = reval('VERIFY', base, { approvals: approval('APPROVED'), configuration: HYBRID })
  assert.equal(workflowOutcome(reloaded), 'VERIFY_NOT_LOADED')
  assert.equal(transformationView({ verification: null, records: reloaded.records, outcome: 'VERIFY_NOT_LOADED' }).available, false)
  // The persisted workflow report restores the outcome (outcome only; no invented TLS details).
  const report = { phase: 'REPORT', output: { final_status: 'MIGRATION_VERIFIED', migration_outcome: 'SUCCESS', rollback_status: 'NOT_REQUIRED', negotiated_group: 'X25519MLKEM768',
    final_configuration: HYBRID, algorithm_before: 'X25519', algorithm_attempted: 'X25519MLKEM768', verification_audit_id: AUD } }
  const done = reval('REPORT', [...base, report], { approvals: approval('APPROVED'), configuration: HYBRID })
  assert.equal(workflowOutcome(done), 'VERIFIED')
  const tv = transformationView({ verification: null, records: done.records, outcome: 'VERIFIED' })
  assert.deepEqual([tv.source, tv.negotiated.protocol, tv.negotiated.certificateVerified, tv.auditId], ['report', null, null, AUD])
})

// ─── Chapter 4 views ─────────────────────────────────────────────────────────

test('recommendation view: Migration Advisor mode, recorded performance values only, plan with rollback and residual risk', () => {
  assert.equal(recommendationView([]), null, 'nothing recorded → nothing recommended')
  const v = recommendationView([DISCOVERY, INVESTIGATION, PLAN('NO')])
  assert.equal(v.advisor.exec.mode, 'LIVE_LOCAL_LLM')
  assert.equal(v.performance.exec.mode, 'DETERMINISTIC_FALLBACK', 'fallback is labelled, never shown as live AI')
  assert.deepEqual(v.performance.measured, [['hybrid_overhead_percent', 31.4], ['x25519_mean_ms', 0.21]], 'recorded numbers only; internal reasoning excluded')
  assert.deepEqual([v.action, v.algorithm, v.requiresHumanApproval], ['MIGRATE_TO_HYBRID', 'X25519MLKEM768', true])
  assert.deepEqual([v.plan.current.server_group, v.plan.target.server_group, v.plan.authenticationRemainsClassical], ['X25519', 'X25519MLKEM768', true])
  assert.equal(v.plan.rollbackStep, 'Restore the snapshot.')
  const noBench = recommendationView([{ ...INVESTIGATION, output: { ...INVESTIGATION.output, agent_results: { performance_analyst: agent('SKIPPED', 'INSUFFICIENT_EVIDENCE', null) } } }])
  assert.deepEqual(noBench.performance.measured, [], 'no benchmark → no figures')
  assert.equal(noBench.performance.exec.mode, 'INSUFFICIENT_EVIDENCE')
  assert.equal(noBench.plan, null)
})

// ─── Chapter 6: report, integrity, conclusion ────────────────────────────────

test('report lookup, supplemental evidence and integrity: same session only, never invented', () => {
  const list = [
    { report_id: RID, session_id: SID, generated_at: '2026-01-02' },
    { report_id: '99999999-9999-4999-8999-999999999999', session_id: SID, generated_at: '2026-01-03' },
    { report_id: '12121212-1212-4212-8212-121212121212', session_id: OTHER, generated_at: '2026-01-09' },
    { report_id: 'bad', session_id: SID, generated_at: '2026-02-01' },
  ]
  assert.equal(latestSessionReport(list, SID).report_id, '99999999-9999-4999-8999-999999999999', 'newest valid report of this session')
  assert.equal(latestSessionReport(list, '55555555-5555-4555-8555-555555555555'), null)
  assert.equal(latestSessionReport(null, SID), null)
  assert.deepEqual(supplementalCandidates({ tlsAuditId: AUD, hndlAuditId: RID }).map((c) => c.id), [AUD, RID])
  assert.deepEqual(supplementalCandidates({ tlsAuditId: 'x', hndlAuditId: null }), [])

  const r = reval('REPORT', base, { approvals: approval('APPROVED'), configuration: HYBRID })
  const verifiedResult = { report_id: RID, verified: true, content_intact: true, generation_audit_verified: true, unresolved_audit_references: [], stored_hash: 'h', recomputed_hash: 'h' }
  const ev = experienceEvidence(r, { canonical: { reportId: RID, statusLabel: 'Migration verified' }, integrity: verifiedResult })
  assert.equal(ev.items.report.status, 'recorded')
  assert.match(ev.items.integrity.detail, /not a digital signature/)
  assert.equal(cueEvidence(ev).integrityVerified, true)
  assert.equal(experienceEvidence(r, { canonical: { reportId: RID }, integrity: { ...verifiedResult, report_id: OTHER } }).items.integrity.status, 'unexecuted', 'integrity of another report is ignored')
  assert.equal(experienceEvidence(r, { integrity: verifiedResult }).items.integrity.status, 'unexecuted', 'no integrity without the report')
  assert.equal(experienceEvidence({ status: 'unavailable' }, { canonical: { reportId: RID }, integrity: verifiedResult }).items.integrity.status, 'unavailable')
  const failed = experienceEvidence(r, { canonical: { reportId: RID }, integrity: { ...verifiedResult, verified: false, content_intact: false } })
  assert.equal(cueEvidence(failed).integrityVerified, false)

  const seal = sealState({ status: 'done', result: verifiedResult }, [])
  assert.equal(seal.sealed, true)
  assert.equal(sealState({ status: 'idle' }, []).sealed, false)
})

test('final conclusion and seal: green only for a verified migration whose report agrees and whose integrity is verified', () => {
  const view = (status, met = true) => ({ overallStatus: status, criteria: [{ criterion: 'x', met }] })
  assert.equal(archiveOutcome(view('MIGRATION_VERIFIED')).id, 'verified')
  assert.equal(finalVariant('VERIFIED', 'verified'), 'verified')
  assert.equal(finalVariant('VERIFIED', null), 'verified', 'no report yet: the workflow outcome')
  assert.equal(finalVariant('VERIFIED', archiveOutcome(view('MIGRATION_VERIFIED', false)).id), 'unverified', 'criteria not all met → not success')
  assert.equal(finalVariant('VERIFIED', 'rolled_back'), 'unverified', 'disagreement is never success')
  assert.equal(finalVariant('FAILED_ROLLED_BACK', 'rolled_back'), 'rolledBack')
  assert.equal(finalVariant('APPROVAL_REJECTED', 'rejected'), 'rejected')
  assert.equal(finalVariant('APPROVED_NOT_EXECUTED', 'incomplete'), 'incomplete')
  const seal = (o, sealed, rep = null) => stageOverlay({ chapterId: 'final-seal', sceneId: 'seal', outcome: o, sealed, reportOutcomeId: rep }).state
  assert.equal(seal('VERIFIED', true, 'verified'), 'verified')
  assert.equal(seal('VERIFIED', false, 'verified'), 'unsealed', 'integrity not verified → no green seal')
  assert.equal(seal('FAILED_ROLLED_BACK', true, 'rolled_back'), 'rolledBack')
  assert.equal(seal('NO_SESSION', true), 'incomplete')
  const sealScene = CHAPTERS[5].scenes[2]
  assert.equal(scriptFor(sealScene, 'verified').at(-1).text, 'This is QuantumVault AI.')
  assert.equal(scriptFor(sealScene, 'nonsense'), sealScene.narrationVariants.incomplete, 'unknown → the non-success script')
})

// ─── Page wiring ─────────────────────────────────────────────────────────────

test('page: same session, validated responses, refreshed state, report never duplicated, success cues gated', () => {
  const page = read('pages', 'ExperiencePage.jsx')
  const body = (name) => { const s = page.indexOf(`const ${name} = `); return page.slice(s, page.indexOf('\n  })\n', s)) }
  for (const h of ['onPrepare', 'onApprove', 'onReject', 'onExecute', 'onRecordOutcome', 'onGenerateReport']) {
    assert.match(body(h), /const id = reval\.session\.session_id/, `${h}: the linked session`)
    assert.match(body(h), /await refresh\(id\)/, `${h}: authoritative state is read back`)
  }
  assert.match(body('onApprove'), /workflowApi\.approve\(id, plan\.actionItemId, acknowledged === true\)/)
  assert.match(body('onReject'), /workflowApi\.reject\(id, plan\.actionItemId, rejectionReason\.trim\(\)\)/)
  assert.match(body('onExecute'), /const check = validateVerificationResult\(raw, id\)\s*\n\s*if \(check\.ok\) setVerification\(raw\)/, 'nothing shown from an invalid response')
  assert.match(body('onExecute'), /if \(!fresh\) return/, 'no cue from a superseded read')
  assert.match(body('onGenerateReport'), /validateGenerationRequest\(\{ sessionId: id, supplementalIds: suppSelected\.filter\(\(x\) => allowedIds\.includes\(x\)\) \}\)/)
  assert.match(body('onGenerateReport'), /const env = validateEnvelope\(raw\)/)
  assert.match(page, /const row = latestSessionReport\(list\?\.reports, linkedSessionId\)/, 'an existing report is found before offering generation')
  assert.match(page, /if \(finalVariant\(outcome, archive\.ready \? archive\.outcome\.id : null\) !== 'verified'\) return \/\/ success sound only for a verified migration/)
  const runOpBody = page.slice(page.indexOf('const runOp = async'), page.indexOf('// Read the session back after a mutation'))
  assert.match(runOpBody, /\} catch \(err\) \{[\s\S]*\n\s*revalidate\(\)\n/, 'any refused, failed or timed-out operation reloads backend state')
  assert.match(page, /reportsApi\.list\(200, linkedSessionId\)/, 'the existing-report lookup is scoped to this session')
  assert.match(read('api', 'reportsApi.js'), /params: session_id \? \{ limit, session_id \} : \{ limit \}/)
  assert.match(read('experience', 'FinalChapterPanels.jsx'), /'Record the outcome in the workflow'/, 'neutral wording: the outcome may be a failure')
  assert.match(page, /setVerification\(null\); setVerifyError\(null\); setAcknowledged\(false\)/, 'a different session clears in-tab results')
  // Narrative is not workflow: navigation and replay never call operations.
  const nav = page.slice(page.indexOf('// ── Navigation'), page.indexOf('const progress = narrativeProgress'))
  assert.doesNotMatch(nav, /workflowApi|reportsApi|runOp|on(Prepare|Approve|Reject|Execute|RecordOutcome|GenerateReport)\(/)
  assert.match(nav, /const replayExperience = \(\) => \{\s*\n\s*restart\(\)/)
  // The shell and panels make no calls; the finale offers inspect / explore / dashboard / replay.
  const panels = read('experience', 'FinalChapterPanels.jsx')
  for (const label of ['Inspect the report', 'Explore the laboratories', 'Return to the dashboard', 'Replay the experience']) assert.ok(panels.includes(label), label)
  assert.match(panels, /disabled=\{!canApprove\(allowed, plan\.raw, acknowledged\)\}/)
  assert.match(panels, /disabled=\{!allowed\.reject \|\| !rejectionReasonValid\(reason\)\}/)
  assert.match(panels, /not a digital signature|IntegrityCentre/)
  assert.doesNotMatch(panels, /workflowApi|reportsApi\.|fetch\(/)
})

test('progress keeps only validated report and simulation references', () => {
  const m = new Map()
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }
  saveProgress(storage, { chapter: 5, visited: {}, sessionId: SID, reportId: RID, hndlAuditId: AUD })
  assert.deepEqual(loadProgress(storage), { v: 1, chapter: 5, visited: {}, sessionId: SID, hndlAuditId: AUD, reportId: RID })
  saveProgress(storage, { chapter: 5, visited: {}, sessionId: SID, reportId: { report: 'body' }, hndlAuditId: 'x' })
  assert.deepEqual(Object.keys(JSON.parse([...m.values()][0])).sort(), ['chapter', 'sessionId', 'v', 'visited'])
})

test('shell overlay: accessible, slow, paused when inactive, respects reduced motion', () => {
  const shell = read('experience', 'CinematicShell.jsx')
  assert.match(shell, /<StageOverlay overlay=\{overlay\} active=\{active && !reducedMotion\} \/>/)
  assert.match(shell, /\$\{overlay \? ` \$\{overlay\.label\}\.` : ''\}/, 'the stage announces the evidence state')
  const css = read('experience', 'experience.css')
  assert.match(css, /\.qvc3-overlay:not\(\.is-live\) \* \{ animation-play-state: paused !important; \}/)
  for (const m of css.matchAll(/animation: qvc3-(flow|turn|breathe) (\d+(?:\.\d+)?)s/g)) assert.ok(Number(m[2]) >= 12, m[0])
  const rm = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
  assert.match(rm, /animation: none !important/)
  assert.doesNotMatch(css, /blur\(/)
})
