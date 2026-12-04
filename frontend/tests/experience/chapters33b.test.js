/**
 * Step 33B — narrated, interactive Chapters 1–3: narration content,
 * evidence views, duplicate-operation prevention, HNDL provenance, agent
 * modes, missing / rejected evidence and no premature approval.
 * Run: npm.cmd run test:experience  (or npm.cmd test)
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import * as chaptersModule from '../../src/experience/chapters.js'

const { CHAPTERS, INSTITUTION } = chaptersModule
import { estimateMs } from '../../src/experience/narration/narrator.js'
import { allowedActions, discoveryView, investigationView } from '../../src/experience/chapterActions.js'
import { cueEvidence, experienceEvidence } from '../../src/experience/evidenceAdapters.js'
import { cueAllowed } from '../../src/experience/audio/audioProfiles.js'
import { loadProgress, saveProgress } from '../../src/experience/progressStore.js'
import { EXPERIMENTS, deriveEvidence, validateTlsResult } from '../../src/components/NetworkVisualizer/vizModel.js'
import { assessRules, previewMarkers, scenario } from '../../src/components/QuantumGhost/hndlModel.js'

const here = dirname(fileURLToPath(import.meta.url))
const read = (...p) => readFileSync(join(here, '..', '..', 'src', ...p), 'utf8')
const SID = '66666666-6666-4666-8666-666666666666'
const AUD = '77777777-7777-4777-8777-777777777777'
const narratedChapters = CHAPTERS.slice(0, 3)
const allLines = (c) => c.scenes.flatMap((s) => s.narration)
const spokenText = (c) => allLines(c).map((l) => l.text).join(' ')

// ─── Narration content ───────────────────────────────────────────────────────

test('Chapters 1–3 are fully narrated with stable line ids; Chapters 4–6 are narrated too (Step 33C)', () => {
  const ids = new Set()
  for (const c of narratedChapters) {
    for (const s of c.scenes) {
      assert.ok(s.narration.length >= 1, `${c.id}/${s.id} narrated`)
      for (const l of s.narration) {
        assert.match(l.id, new RegExp(`^c${c.number}-${s.id}-\\d+$`))
        assert.ok(!ids.has(l.id), `unique ${l.id}`)
        ids.add(l.id)
        assert.ok(l.text.trim().length > 10)
      }
      assert.equal(s.caption, s.narration.map((l) => l.text).join(' '), 'the caption is the full narration (the story never depends on hearing it)')
      const est = s.narration.reduce((n, l) => n + estimateMs(l.say || l.text), 0) / 1000
      assert.ok(s.duration >= est, `${c.id}/${s.id}: the scene lasts long enough for its narration`)
    }
  }
  // Step 33C completes the story: every scene of Chapters 4–6 has narration (details in chapters33c.test.js).
  for (const c of CHAPTERS.slice(3)) assert.ok(c.scenes.every((s) => s.narration.length >= 1), `${c.id} narrated`)
})

test('public presentation: no development banner or step numbers; disclaimer in a discreet footer; no stale preview labels', () => {
  assert.equal('PREVIEW_NOTICE' in chaptersModule, false, 'the development-status banner text is gone')
  const page = read('pages', 'ExperiencePage.jsx')
  assert.doesNotMatch(page, /qvc3-preview|PREVIEW_NOTICE/)
  assert.match(INSTITUTION.note, /^Hollowmere Reserve is a fictional financial institution created for this educational cybersecurity experience\./)
  const footer = page.slice(page.indexOf('<footer className="qvc3-footer">'), page.indexOf('</footer>'))
  assert.match(footer, /\{INSTITUTION\.note\}/)
  // No visible text names development steps (comments may).
  const visible = [
    ...CHAPTERS.flatMap((c) => [c.title, c.purpose, ...c.scenes.flatMap((s) => [s.title, s.caption, s.sound, ...s.narration.map((l) => l.text)])]),
    INSTITUTION.note,
  ].join(' ')
  assert.doesNotMatch(visible, /\bStep \d|\b33[ABC]\b/)
  const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  for (const f of [['pages', 'ExperiencePage.jsx'], ['experience', 'CinematicShell.jsx'], ['experience', 'ChapterPanels.jsx'], ['experience', 'narration', 'narrationStatus.js'],
    ['experience', 'FinalChapterPanels.jsx']]) {
    assert.doesNotMatch(stripComments(read(...f)), /\bStep \d|\b33[ABC]\b/, f.join('/'))
  }
  // All six chapters are complete (Step 33C), so no chapter is labelled a preview any more;
  // the stage still labels every scene with its evidence provenance.
  assert.doesNotMatch(page, /· preview/)
  assert.ok(!CHAPTERS.some((c) => c.scenes.some((s) => /^Preview:/.test(s.caption))))
  assert.match(page, /kindLabel=\{provenanceLabel\(scene\?\.provenance\)\}/)
  for (const v of [...CHAPTERS.flatMap((c) => c.scenes.flatMap((s) => Object.values(s.narrationVariants || {}).flat().map((l) => l.text)))]) {
    assert.doesNotMatch(v, /\bStep \d|\b33[ABC]\b/)
  }
})

test('the requested narration is present, word for word', () => {
  const [c1, c2, c3] = narratedChapters.map(spokenText)
  for (const s of ['Every day, financial institutions transmit sensitive information across digital networks.',
    'Behind every transaction lies a foundation of cryptographic trust.',
    'But what happens when the mathematics protecting that trust faces a new generation of computing?']) assert.ok(c1.includes(s), s)
  for (const s of ['The connection is protected today. Yet encrypted information may remain valuable for years.',
    'An adversary could collect ciphertext now, hoping that future quantum capabilities will make classical key establishment vulnerable.']) assert.ok(c2.includes(s), s)
  for (const s of ['The answer is not panic. It is investigation.',
    'Four specialized analysts examine the evidence, evaluate the risks and determine whether a controlled cryptographic migration should be considered.']) assert.ok(c3.includes(s), s)
})

test('accuracy: classical TLS is never called broken; roles are explained; nothing is approved in Chapters 1–3', () => {
  const c1 = spokenText(CHAPTERS[0])
  for (const l of allLines(CHAPTERS[0])) if (/broken|breakable|cracked/i.test(l.text)) assert.match(l.text, /^Nothing here has been broken\.$/)
  assert.match(c1, /X25519[^.]*key exchange/)
  assert.match(c1, /signed using RSA\. That is authentication: a separate job from key exchange\./)
  assert.match(c1, /AES-256-GCM encrypts and authenticates/)
  assert.match(spokenText(CHAPTERS[1]), /no interception, no quantum computation and no decryption/)
  const c3 = spokenText(CHAPTERS[2])
  assert.match(c3, /cannot approve/)
  assert.match(c3, /require a human decision/)
  for (const c of narratedChapters) {
    assert.doesNotMatch(spokenText(c), /\b(approved|migrated|quantum-safe|quantum-proof|unbreakable)\b/i, c.id)
    for (const l of allLines(c)) if (l.say) assert.notEqual(l.say, l.text, 'say is only used when pronunciation differs')
  }
})

test('provenance: Chapter 2 is entirely hypothetical; experiment scenes are gated', () => {
  assert.ok(CHAPTERS[1].scenes.every((s) => s.provenance === 'HYPOTHETICAL'))
  assert.deepEqual(narratedChapters.map((c) => c.scenes.find((s) => s.gate)?.gate), ['tlsDiscovery', 'hndl', 'investigation'])
  assert.equal(CHAPTERS[0].scenes.find((s) => s.id === 'handshake').provenance, 'CONCEPTUAL')
})

// ─── Duplicate-operation prevention ──────────────────────────────────────────

const session = (phase, extra = {}) => ({ session_id: SID, current_phase: phase, approvals: [], ...extra })
const DISCOVER_OUT = { protocol: 'TLSv1.3', negotiated_group: 'X25519', cipher_suite: 'TLS_AES_256_GCM_SHA384', signature_algorithm: 'rsa_pss_rsae_sha256', certificate_verified: true, http_status: 200, connection_execution_ms: 41.5 }
const ok = (phase, records) => ({ status: 'ok', session: session(phase), records })

test('discovery runs once: never again after it is recorded, never while busy or with the backend down', () => {
  assert.equal(allowedActions({ reval: { status: 'none' } }).discover, true, 'no session yet: create + discover')
  assert.equal(allowedActions({ reval: ok('DISCOVER', []) }).discover, true)
  assert.equal(allowedActions({ reval: ok('DISCOVER', [{ phase: 'DISCOVER', output: DISCOVER_OUT }]) }).discover, false)
  assert.equal(allowedActions({ reval: ok('INVESTIGATE', []) }).discover, false, 'past discovery')
  assert.equal(allowedActions({ reval: { status: 'unavailable' } }).discover, false)
  assert.equal(allowedActions({ reval: { status: 'loading' } }).discover, false)
  assert.equal(allowedActions({ reval: { status: 'none' }, busy: true }).discover, false, 'in-flight lock')
})

test('the investigation needs recorded discovery, runs once, and nothing approves in Chapters 1–3', () => {
  const d = [{ phase: 'DISCOVER', output: DISCOVER_OUT }]
  assert.equal(allowedActions({ reval: { status: 'none' } }).investigate, false)
  assert.equal(allowedActions({ reval: ok('DISCOVER', []) }).investigate, false, 'no investigation before discovery')
  assert.equal(allowedActions({ reval: ok('DISCOVER', d) }).investigate, true)
  assert.equal(allowedActions({ reval: ok('INVESTIGATE', d) }).investigate, true)
  assert.equal(allowedActions({ reval: ok('INVESTIGATE', [...d, { phase: 'INVESTIGATE', output: {} }]) }).investigate, false)
  assert.equal(allowedActions({ reval: ok('RECOMMEND', d) }).investigate, false)
  assert.equal(allowedActions({ reval: ok('DISCOVER', d), busy: true }).investigate, false)
  for (const reval of [{ status: 'none' }, ok('DISCOVER', d), ok('APPROVE', d), ok('RECOMMEND', d)]) {
    const a = allowedActions({ reval, tlsRecord: { auditId: AUD } })
    assert.deepEqual([a.recommend, a.approve, a.reject, a.execute], [false, false, false, false])
  }
  assert.equal(allowedActions({}).assessHndl, false, 'no HNDL without a recorded TLS experiment')
  assert.equal(allowedActions({ tlsRecord: { auditId: AUD } }).assessHndl, true)
})

test('Chapters 1–3 never advance past INVESTIGATE, and each operation is guarded by allowedActions and the lock', () => {
  const page = read('pages', 'ExperiencePage.jsx')
  assert.match(page, /if \(reval\.session\.current_phase === 'DISCOVER'\) await workflowApi\.advance\(id, 'INVESTIGATE'\)/)
  // Later transitions exist only in the Chapter 4–6 handlers (Step 33C); none in the Chapter 1–3 handlers.
  for (const h of ['onDiscover', 'onRecordTls', 'onAssess', 'onInvestigate']) {
    const start = page.indexOf(`const ${h} = `)
    const body = page.slice(start, page.indexOf('\n  })\n', start))
    assert.doesNotMatch(body, /advance\(id, '(RECOMMEND|APPROVE|EXECUTE|VERIFY|REPORT)'\)|workflowApi\.(recommend|approve|reject|verify)\(/, h)
  }
  assert.doesNotMatch(page, /advance\(id, '(EXECUTE|VERIFY)'\)/, 'there is no such transition; execution is the backend /verify operation')
  assert.match(page, /if \(!id\) \{\s*const created = await workflowApi\.createSession\(\)/, 'a session is created only when none is linked')
  assert.match(page, /tlsAuditLogId: tlsRecord\.auditId/, 'HNDL uses the TLS experiment audit record')
  assert.doesNotMatch(page.slice(page.indexOf('const onAssess'), page.indexOf('// Exposure chamber')), /discoveryAuditId/,
    'the discovery record (TLS_DISCOVERY) is never sent to the HNDL endpoint')
  const panels = read('experience', 'ChapterPanels.jsx')
  assert.doesNotMatch(panels, /onApprove|onReject|onRecommend|onExecute|onVerify/)
  assert.match(panels, /disabled=\{!allowed/, 'buttons are disabled unless allowed')
})

// ─── Chapter 1: discovery evidence ───────────────────────────────────────────

test('discovery view shows measured values only; verification needs every recorded check', () => {
  assert.equal(discoveryView([], AUD), null, 'missing evidence → nothing shown')
  const v = discoveryView([{ phase: 'DISCOVER', output: DISCOVER_OUT }], AUD)
  assert.equal(v.verified, true)
  assert.deepEqual([v.protocol, v.group, v.keyEstablishment, v.dataProtection, v.authentication], ['TLSv1.3', 'X25519', 'Classical X25519', 'AES-256-GCM', 'Classical authentication'])
  assert.deepEqual([v.httpStatus, v.executionMs, v.auditId, v.certificateVerified], [200, 41.5, AUD, true])
  for (const bad of [{ certificate_verified: false }, { http_status: 500 }, { protocol: 'TLSv1.2' }, { negotiated_group: 'X25519MLKEM768' }]) {
    assert.equal(discoveryView([{ phase: 'DISCOVER', output: { ...DISCOVER_OUT, ...bad } }]).verified, false, JSON.stringify(bad))
  }
  const sparse = discoveryView([{ phase: 'DISCOVER', output: { negotiated_group: 'X25519' } }])
  assert.deepEqual([sparse.protocol, sparse.cipherSuite, sparse.httpStatus, sparse.executionMs, sparse.auditId, sparse.dataProtection], [null, null, null, null, null, 'Not recorded'])
})

// ─── Chapter 2: TLS record, rejection and HNDL provenance ────────────────────

function tlsRaw(experiment, outcome) {
  const expected = EXPERIMENTS[experiment].expectedOutcome
  const passed = outcome === expected
  const connected = outcome === 'CONNECTED'
  return {
    mode: 'LIVE_LOCAL_TLS_EXPERIMENT', status: passed ? 'SUCCESS' : 'FAILURE', experiment, authentication_profile: 'rsa',
    configured_authentication_type: 'CLASSICAL', authentication_algorithm: 'RSA-2048', expected_outcome: expected, actual_outcome: outcome, test_passed: passed,
    server_group: 'X25519', client_group: 'X25519', server_signature_algorithm: 'rsa_pss_rsae_sha256', client_signature_algorithm: 'rsa_pss_rsae_sha256',
    evidence: connected
      ? { protocol: 'TLSv1.3', negotiated_group: 'X25519', cipher_suite: 'TLS_AES_256_GCM_SHA384', signature_algorithm: 'rsa_pss_rsae_sha256', verified_peername: 'localhost', certificate_verified: true, http_status: 200 }
      : { protocol: null, negotiated_group: null, cipher_suite: null, signature_algorithm: null, verified_peername: null, certificate_verified: false, http_status: null },
    audit_log_id: AUD,
  }
}

test('a rejected TLS connection gives a rejection cue and never produces harvested ciphertext', () => {
  const raw = tlsRaw('untrusted_ca', 'UNTRUSTED_CA')
  assert.equal(validateTlsResult(raw, { experiment: 'untrusted_ca', authentication: 'rsa' }).ok, true)
  const view = deriveEvidence(raw)
  assert.equal(view.verdict, 'EXPECTED_REJECTION')
  const ev = experienceEvidence({ status: 'none' }, { tlsExperiment: { auditId: AUD, raw, view } })
  const facts = cueEvidence(ev)
  assert.equal(facts.tlsRejected, true)
  assert.equal(facts.tlsVerified, false, 'a rejection is never a verified connection')
  assert.equal(cueAllowed('tls_rejected', facts).allowed, true)
  assert.equal(cueAllowed('tls_verified', facts).allowed, false)
  assert.equal(cueAllowed('tls_rejected', {}).allowed, false)
  assert.match(ev.items.tlsExperiment.detail, /Connection not established \(UNTRUSTED_CA\)/)
  // The page previews a rejected record as NOT_VERIFIED: no session, no harvest.
  const profile = { id: 'payment_records', sensitivity: 'HIGH', confidentiality_years: 20 }
  assert.equal(assessRules('NOT_VERIFIED', profile, 15, 3).harvest_exposure, 'NO_SESSION_ESTABLISHED')
  const s = scenario('NOT_VERIFIED', profile, 15, 3)
  assert.equal(s.sessionEstablished, false)
  assert.equal(previewMarkers(s).find((m) => m.id === 'harvest').kind, 'NOT_APPLICABLE')
  const page = read('pages', 'ExperiencePage.jsx')
  assert.match(page, /tlsRecord\.view\.verdict === 'VERIFIED_CONNECTION' \? tlsRecord\.view\.keyEstablishment : 'NOT_VERIFIED'/)
})

test('a verified classical record: harvest is hypothetical; the HNDL item is labelled hypothetical', () => {
  const raw = tlsRaw('classical', 'CONNECTED')
  assert.equal(validateTlsResult(raw, { experiment: 'classical', authentication: 'rsa' }).ok, true)
  const view = deriveEvidence(raw)
  assert.deepEqual([view.verdict, view.keyEstablishment], ['VERIFIED_CONNECTION', 'CLASSICAL'])
  const profile = { id: 'payment_records', sensitivity: 'HIGH', confidentiality_years: 20 }
  assert.equal(previewMarkers(scenario('CLASSICAL', profile, 15, 3)).find((m) => m.id === 'harvest').kind, 'HYPOTHETICAL')
  const hndl = { classification: { harvest_exposure: 'EXPOSED_BEFORE_EXPIRY' } }
  const ev = experienceEvidence({ status: 'none' }, { tlsExperiment: { auditId: AUD, raw, view }, hndl })
  assert.equal(ev.items.hndl.provenance, 'HYPOTHETICAL')
  assert.match(ev.items.hndl.detail, /^Hypothetical assessment/)
  assert.equal(ev.items.tlsExperiment.provenance, 'REAL_EXPERIMENT')
  assert.equal(cueEvidence(ev).tlsRejected, false)
  assert.equal(experienceEvidence({ status: 'none' }, { hndl: { nope: true } }).items.hndl.status, 'unexecuted', 'unvalidated HNDL data is ignored')
  const panels = read('experience', 'ChapterPanels.jsx')
  assert.match(panels, /hypothetical simulation/)
  assert.match(panels, /an assumption, not a prediction/)
  assert.match(panels, /No traffic is captured and nothing is decrypted/)
})

// ─── Chapter 3: agent modes ──────────────────────────────────────────────────

const agent = (status, mode, extra = {}) => ({ status, mode, attempts: 2, execution_ms: 1234, audit_log_id: AUD, execution_id: 'e', security_events_summary: { fallback_used: mode === 'DETERMINISTIC_FALLBACK', retry_count: 1 }, output: { finding: 'x' }, ...extra })

test('investigation view reports each agent mode as recorded, with attempts and retries, and no approval', () => {
  assert.equal(investigationView([]), null)
  const v = investigationView([{ phase: 'INVESTIGATE', output: {
    investigation_id: 'inv-1',
    agent_results: {
      crypto_analyst: agent('SUCCESS', 'LIVE_LOCAL_LLM'),
      threat_analyst: agent('SUCCESS', 'DETERMINISTIC_FALLBACK'),
      performance_analyst: agent('SKIPPED', 'INSUFFICIENT_EVIDENCE', { reason: 'No comparable benchmark set.', output: null }),
      // migration_advisor missing → not reached
    },
    migration_recommendation: { primary_action: 'PLAN_HYBRID_MIGRATION', recommended_algorithm: 'X25519MLKEM768', requires_human_approval: true },
  } }])
  const modes = Object.fromEntries(v.agents.map((a) => [a.id, a.exec.mode]))
  assert.deepEqual(modes, { crypto_analyst: 'LIVE_LOCAL_LLM', threat_analyst: 'DETERMINISTIC_FALLBACK', performance_analyst: 'INSUFFICIENT_EVIDENCE', migration_advisor: 'NOT_REACHED' })
  const crypto = v.agents[0]
  assert.deepEqual([crypto.facts.attempts, crypto.facts.retries, crypto.facts.durationMs], [2, 1, 1234])
  assert.ok(crypto.checks.length > 0)
  assert.equal(v.agents[2].reason, 'No comparable benchmark set.')
  assert.equal(v.agents[3].facts, null)
  assert.equal(v.recommendation.requiresHumanApproval, true)
  assert.equal(v.recommendation.algorithm, 'X25519MLKEM768')

  const blocked = investigationView([{ phase: 'INVESTIGATE', output: { agent_results: {
    crypto_analyst: agent('BLOCKED', 'SECURITY_BLOCK'), threat_analyst: agent('FAILED', 'SAFE_FAILURE'),
    performance_analyst: agent('SUCCESS', 'LIVE_LOCAL_LLM', { security_events_summary: { fallback_used: true } }),
  } } }])
  assert.deepEqual(blocked.agents.slice(0, 3).map((a) => a.exec.mode), ['SECURITY_BLOCK', 'SAFE_FAILURE', 'INCONSISTENT'], 'contradictory records are not trusted')
  assert.equal(blocked.recommendation.requiresHumanApproval, false, 'no recorded recommendation → no approval claim')
})

test('session continuity: the investigation uses the Chapter 1 session and the shared store is refreshed', () => {
  const page = read('pages', 'ExperiencePage.jsx')
  const inv = page.slice(page.indexOf('const onInvestigate'), page.indexOf('// ── Navigation'))
  assert.match(inv, /const id = reval\.session\.session_id/)
  assert.match(inv, /await refresh\(id\)/)
  const refresh = page.slice(page.indexOf('const refresh = async'), page.indexOf('const evidence = useMemo'))
  assert.match(refresh, /hydrateSession\(session\)/)
  assert.match(refresh, /setStoreEvidence\(records\?\.evidence \|\| \[\]\)/)
  assert.match(refresh, /if \(mine !== seq\.current\) return/)
})

// ─── Persistence ─────────────────────────────────────────────────────────────

test('progress stores audit references only as validated UUIDs, never evidence', () => {
  const m = new Map()
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }
  saveProgress(storage, { chapter: 1, visited: {}, sessionId: SID, discoveryAuditId: AUD, tlsAuditId: AUD })
  assert.deepEqual(loadProgress(storage), { v: 1, chapter: 1, visited: {}, sessionId: SID, discoveryAuditId: AUD, tlsAuditId: AUD })
  saveProgress(storage, { chapter: 1, visited: {}, sessionId: SID, discoveryAuditId: 'x; drop', tlsAuditId: { evidence: 1 } })
  assert.deepEqual(Object.keys(JSON.parse([...m.values()][0])).sort(), ['chapter', 'sessionId', 'v', 'visited'])
})
