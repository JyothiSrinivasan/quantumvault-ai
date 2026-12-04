/**
 * Step 33A — cinematic experience engine: chapters, narrative state,
 * persistence, evidence adapters, safety boundaries and wiring.
 * Run: npm.cmd run test:experience  (or npm.cmd test)
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { CHAPTERS, INSTITUTION, chapterById } from '../../src/experience/chapters.js'
import {
  PROVENANCE, chapterTimeline, gateState, initialNarrative, narrativeProgress, narrativeReducer, provenanceLabel,
} from '../../src/experience/narrativeModel.js'
import { VERSION, loadProgress, sanitizeProgress, saveProgress } from '../../src/experience/progressStore.js'
import { cueEvidence, experienceEvidence } from '../../src/experience/evidenceAdapters.js'
import { PROFILES } from '../../src/experience/audio/audioProfiles.js'
import { ASSET_SLOTS } from '../../src/components/Dashboard/assets.js'
import { MODULES } from '../../src/components/Dashboard/modules.js'
import { initialPlayback, playbackReducer } from '../../src/components/NetworkVisualizer/playback.js'

const here = dirname(fileURLToPath(import.meta.url))
const read = (...p) => readFileSync(join(here, '..', '..', 'src', ...p), 'utf8')
const SID = '55555555-5555-4555-8555-555555555555'
const reduce = (s, ...a) => a.reduce(narrativeReducer, s)

// ─── Chapters ────────────────────────────────────────────────────────────────

test('six chapters, in order, each with theme, existing artwork, audio profile, lab link and captioned scenes', () => {
  assert.deepEqual(CHAPTERS.map((c) => c.title), ['The Sleeping Vault', 'The Silent Harvest', 'The Awakening', 'The Frankenstein Protocol', 'The Transformation', 'The Final Seal'])
  assert.deepEqual(CHAPTERS.map((c) => c.number), [1, 2, 3, 4, 5, 6])
  const slots = new Set(ASSET_SLOTS.map((s) => s.id))
  const paths = new Set(MODULES.map((m) => m.path))
  for (const c of CHAPTERS) {
    assert.ok(slots.has(c.art.slot), `${c.id}: accepted artwork only`)
    assert.ok(PROFILES[c.audioProfile], c.id)
    assert.ok(paths.has(c.labPath), c.id)
    assert.equal(c.theme.length, 2)
    assert.ok(c.scenes.length >= 3)
    for (const s of c.scenes) {
      assert.ok(s.caption && s.caption.length > 20, `${c.id}/${s.id}: readable caption`)
      assert.match(s.sound, /^\[.+\]$/, `${c.id}/${s.id}: sound described in a caption`)
      assert.ok(PROVENANCE[s.provenance], `${c.id}/${s.id}: provenance`)
      assert.doesNotMatch(s.sound, /verified|success/i, 'no success sound captions in narrative scenes')
    }
  }
  assert.equal(new Set(CHAPTERS.map((c) => c.id)).size, 6)
  assert.equal(chapterById('nope'), null)
  assert.match(INSTITUTION.note, /fictional/i)
  assert.match(INSTITUTION.note, /not a real customer/)
  assert.ok(CHAPTERS[1].scenes.every((s) => s.provenance === 'HYPOTHETICAL'), 'the Silent Harvest is hypothetical')
})

test('approval, verification and integrity scenes are gated by backend evidence', () => {
  const gates = CHAPTERS.flatMap((c) => c.scenes.filter((s) => s.gate).map((s) => s.gate))
  for (const g of ['tlsDiscovery', 'hndl', 'investigation', 'approval', 'verification', 'integrity']) assert.ok(gates.includes(g), g)
})

// ─── Narrative state ─────────────────────────────────────────────────────────

test('chapter navigation is bounded and restart only resets presentation', () => {
  let s = reduce(initialNarrative, { type: 'PREV_CHAPTER' })
  assert.equal(s.chapter, 0)
  s = reduce(s, { type: 'NEXT_CHAPTER' }, { type: 'NEXT_CHAPTER' })
  assert.equal(s.chapter, 2)
  s = reduce(s, { type: 'GOTO_CHAPTER', index: 99 })
  assert.equal(s.chapter, 5)
  assert.equal(reduce(s, { type: 'NEXT_CHAPTER' }), s, 'no change past the last chapter')
  s = reduce(s, { type: 'SCENE_SEEN', scene: 2 }, { type: 'SCENE_SEEN', scene: 1 })
  assert.equal(s.visited['final-seal'], 2, 'visited only grows')
  const r = reduce(s, { type: 'RESTART' })
  assert.deepEqual([r.chapter, Object.keys(r.visited).length], [0, 0])
  assert.equal(reduce(initialNarrative, { type: 'GOTO_CHAPTER', index: -3 }).chapter, 0)
  assert.equal(reduce(initialNarrative, { type: 'GOTO_CHAPTER', index: 'x' }).chapter, 0)
})

test('scene playback reuses the shared reducer: play, pause, resume, replay, step', () => {
  const t = chapterTimeline(0)
  assert.equal(chapterTimeline(0), t, 'stable timeline identity per chapter (no playback resets)')
  let p = playbackReducer(initialPlayback, { type: 'SET_TIMELINE', stageCount: t.length, autoplay: true })
  assert.equal(p.playing, true)
  p = playbackReducer(p, { type: 'PAUSE' })
  assert.equal(p.playing, false)
  p = playbackReducer(p, { type: 'PLAY' })
  p = playbackReducer(p, { type: 'NEXT' })
  assert.equal(p.stageIndex, 1)
  p = playbackReducer(p, { type: 'REPLAY' })
  assert.equal(p.stageIndex, 0)
  assert.ok(t.every((s) => s.duration >= 6), 'scenes are slow enough to read')
})

test('visiting or skipping a gated scene never satisfies its gate (narrative ≠ workflow)', () => {
  const decision = CHAPTERS[3].scenes.find((s) => s.gate === 'approval')
  let s = initialNarrative
  for (let i = 0; i < CHAPTERS.length; i += 1) s = reduce(s, { type: 'GOTO_CHAPTER', index: i }, { type: 'SCENE_SEEN', scene: 9 })
  assert.equal(narrativeProgress(s), CHAPTERS.reduce((n, c) => n + c.scenes.length, 0) / CHAPTERS.reduce((n, c) => n + c.scenes.length, 0))
  assert.ok(!('approval' in s) && !('evidence' in s), 'the narrative holds no workflow state')
  assert.equal(gateState(decision, experienceEvidence({ status: 'none' })), 'unexecuted')
  assert.equal(gateState(decision, experienceEvidence({ status: 'unavailable' })), 'unavailable')
  assert.equal(gateState({ id: 'x' }, null), 'none')
})

// ─── Persistence ─────────────────────────────────────────────────────────────

test('saved progress is versioned, bounded and validated; invalid progress is discarded', () => {
  const m = new Map()
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }
  assert.equal(saveProgress(storage, { chapter: 2, visited: { 'sleeping-vault': 2, awakening: 1, bogus: 4 }, sessionId: SID }), true)
  assert.deepEqual(loadProgress(storage), { v: VERSION, chapter: 2, visited: { 'sleeping-vault': 2, awakening: 1 }, sessionId: SID })
  const stored = JSON.parse([...m.values()][0])
  assert.deepEqual(Object.keys(stored).sort(), ['chapter', 'sessionId', 'v', 'visited'], 'presentation fields only')
  for (const bad of [null, {}, { v: 2, chapter: 0 }, { v: 1, chapter: 9 }, { v: 1, chapter: -1 }, { v: 1, chapter: 1.5 }, 'x']) {
    assert.equal(sanitizeProgress(bad), null, JSON.stringify(bad))
  }
  assert.equal(sanitizeProgress({ v: 1, chapter: 0, sessionId: 'not-a-uuid; token=abc' }).sessionId, null)
  assert.equal(sanitizeProgress({ v: 1, chapter: 0, visited: { 'sleeping-vault': 99 } }).visited['sleeping-vault'], undefined)
  m.set('qv-experience-progress', '{broken')
  assert.equal(loadProgress(storage), null)
})

test('a stored chapter never implies a completed migration: evidence is revalidated from the backend', () => {
  const saved = sanitizeProgress({ v: 1, chapter: 5, visited: { 'final-seal': 2 }, sessionId: SID })
  assert.equal(saved.chapter, 5)
  const before = experienceEvidence({ status: 'none' })
  assert.equal(before.outcome, null)
  assert.equal(cueEvidence(before).migrationVerified, false)
  assert.equal(experienceEvidence({ status: 'missing' }).items.verification.status, 'unexecuted')
  assert.equal(experienceEvidence({ status: 'loading' }).items.report.status, 'unexecuted')
})

// ─── Evidence adapters ───────────────────────────────────────────────────────

const HYBRID = { server_group: 'X25519MLKEM768', client_group: 'X25519MLKEM768', tls_version: 'TLSv1.3', authentication: 'RSA', config_version: 2 }
const rec = (phase, output) => ({ phase, output })
const session = (extra = {}) => ({ session_id: SID, current_phase: 'APPROVE', configuration: { ...HYBRID, server_group: 'X25519', client_group: 'X25519', config_version: 1 }, approvals: [], ...extra })
const discovery = { negotiated_group: 'X25519', certificate_verified: true, http_status: 200 }

test('evidence adapters show only recorded backend items, with provenance', () => {
  const none = experienceEvidence({ status: 'none' })
  assert.ok(Object.values(none.items).every((i) => i.status === 'unexecuted'))
  const down = experienceEvidence({ status: 'unavailable' })
  assert.ok(Object.values(down.items).every((i) => i.status === 'unavailable'))

  const live = experienceEvidence({ status: 'ok', session: session(), records: [
    rec('DISCOVER', discovery),
    rec('INVESTIGATE', { investigation_id: 'inv', agent_results: { crypto_analyst: { status: 'SUCCESS', mode: 'LIVE_LOCAL_LLM', security_events_summary: { fallback_used: false } } } }),
  ] })
  assert.equal(live.items.tlsDiscovery.status, 'recorded')
  assert.equal(live.items.tlsDiscovery.provenance, 'RECORDED_EVIDENCE')
  assert.equal(live.items.investigation.provenance, 'LIVE_LLM')
  assert.equal(live.items.approval.status, 'unexecuted')
  assert.equal(cueEvidence(live).tlsVerified, true)
  const fallback = experienceEvidence({ status: 'ok', session: session(), records: [
    rec('INVESTIGATE', { agent_results: { crypto_analyst: { status: 'SUCCESS', mode: 'DETERMINISTIC_FALLBACK', security_events_summary: { fallback_used: true } } } }),
  ] })
  assert.equal(fallback.items.investigation.provenance, 'DETERMINISTIC_FALLBACK')
})

test('approval is not migration; success requires the recorded verified outcome', () => {
  const approved = experienceEvidence({ status: 'ok', session: session({ approvals: [{ action_item_id: 'migrate-to-hybrid', decision: 'APPROVED' }] }), records: [rec('RECOMMEND', { target_configuration: HYBRID })] })
  const f = cueEvidence(approved)
  assert.equal(f.approvalRecorded, true)
  assert.equal(f.migrationVerified, false)
  assert.equal(approved.outcome, 'APPROVED_NOT_EXECUTED')
  const verified = experienceEvidence({ status: 'ok',
    session: session({ current_phase: 'REPORT', configuration: HYBRID, approvals: [{ action_item_id: 'migrate-to-hybrid', decision: 'APPROVED' }] }),
    records: [rec('REPORT', { final_status: 'MIGRATION_VERIFIED', migration_outcome: 'SUCCESS', rollback_status: 'NOT_REQUIRED', negotiated_group: 'X25519MLKEM768', final_configuration: HYBRID })] })
  assert.equal(verified.outcome, 'VERIFIED')
  assert.equal(cueEvidence(verified).migrationVerified, true)
  const rolledBack = experienceEvidence({ status: 'ok',
    session: session({ current_phase: 'REPORT', configuration: { ...HYBRID, server_group: 'X25519', client_group: 'X25519', config_version: 3 }, approvals: [{ action_item_id: 'migrate-to-hybrid', decision: 'APPROVED' }] }),
    records: [rec('REPORT', { final_status: 'MIGRATION_FAILED_RECOVERY_VERIFIED', migration_outcome: 'FAILURE', rollback_status: 'VERIFIED', final_configuration: { server_group: 'X25519' } })] })
  assert.deepEqual([cueEvidence(rolledBack).rollbackVerified, cueEvidence(rolledBack).migrationVerified], [true, false])
  assert.equal(cueEvidence(experienceEvidence({ status: 'ok', session: session(), records: [rec('REPORT', { final_status: 'MIGRATION_VERIFIED' })] })).integrityVerified, false,
    'a report never implies an integrity success')
})

test('provenance labels cover fiction, concepts, hypotheses, real and recorded evidence, AI modes and missing evidence', () => {
  // Step 37 adds DETERMINISTIC_DISABLED (live inference disabled by the deployment; no model attempt).
  assert.deepEqual(Object.keys(PROVENANCE).sort(), ['CONCEPTUAL', 'DETERMINISTIC_DISABLED', 'DETERMINISTIC_FALLBACK', 'FICTIONAL_NARRATIVE', 'HYPOTHETICAL', 'LIVE_LLM', 'REAL_EXPERIMENT', 'RECORDED_EVIDENCE', 'UNAVAILABLE'])
  assert.equal(provenanceLabel('FICTIONAL_NARRATIVE'), 'Fictional narrative')
  assert.equal(provenanceLabel('nonsense'), 'Missing or unavailable evidence')
})

// ─── Safety boundaries and wiring ────────────────────────────────────────────

// Step 33B: Chapters 1–3 call approved operations, but only from explicit
// button handlers. Everything else in the experience stays call-free.
const ANY_API = /workflowApi\.(createSession|advance|discover|investigate|recommend|approve|reject|verify)|tlsApi|agentsApi|cryptoApi|securityLabApi|reportsApi|hndlApi|auditApi\.run/
// Step 33C: Chapters 4–6 add six explicit, locked handlers on the same session.
const HANDLERS = ['onDiscover', 'onRecordTls', 'onAssess', 'onInvestigate', 'onPrepare', 'onApprove', 'onReject', 'onExecute', 'onRecordOutcome', 'onGenerateReport']
function handlerBody(src, name) {
  const start = src.indexOf(`const ${name} = `)
  assert.ok(start >= 0, `${name} exists`)
  const end = src.indexOf('\n  })\n', start)
  assert.ok(end > start, `${name} is a closed block`)
  return src.slice(start, end + 5)
}

test('the experience never calls a mutating endpoint outside explicit, locked, guarded chapter actions', () => {
  const callFree = [['experience', 'CinematicShell.jsx'], ['experience', 'narrativeModel.js'], ['experience', 'evidenceAdapters.js'],
    ['experience', 'chapters.js'], ['experience', 'progressStore.js'], ['experience', 'audio', 'CinematicAudioProvider.jsx'],
    ['experience', 'chapterActions.js'], ['experience', 'ChapterPanels.jsx'], ['experience', 'narration', 'narrator.js'],
    ['experience', 'finalChapterModel.js'], ['experience', 'FinalChapterPanels.jsx'], ['experience', 'sceneHold.js']]
  for (const f of callFree) {
    const src = read(...f)
    assert.doesNotMatch(src, ANY_API, f.join('/'))
    assert.doesNotMatch(src, /localStorage\.setItem\([^)]*(token|secret|key)/i, f.join('/'))
  }
  const page = read('pages', 'ExperiencePage.jsx')
  assert.doesNotMatch(page, /localStorage\.setItem\([^)]*(token|secret|key)/i)
  // Never anywhere: other laboratories' mutations, the audit runner, or the legacy report endpoint.
  // Step 37 (owner-authorised exception): the Performance Analyst prerequisite may read
  // benchmark readiness and run the existing benchmark endpoint, and only from the explicit,
  // locked onInvestigate handler. Every other cryptoApi use stays forbidden.
  const investigateHandler = handlerBody(page, 'onInvestigate')
  assert.equal([...page.matchAll(/cryptoApi\.benchmark\(/g)].length, 1, 'one benchmark call site')
  assert.match(investigateHandler, /cryptoApi\.benchmark\(algorithm, iterations, payloadBytes\)/, 'benchmarks only inside onInvestigate')
  assert.match(investigateHandler, /if \(prepare !== true\)/, 'benchmarks only when explicitly requested')
  const withoutAllowedBenchmark = page
    .replace(investigateHandler, '')
    .replace(/import \{ cryptoApi \} from '\.\.\/api\/cryptoApi'\n/, '')
    .replace(/cryptoApi\.benchmarkReadiness\(\)/g, '')
  assert.doesNotMatch(withoutAllowedBenchmark, /workflowApi\.getReport|agentsApi|cryptoApi|auditApi\.run|reportsApi\.generate\(/)
  // Mutations appear only inside the explicit handlers; each runs behind the single in-flight lock.
  let rest = page
  for (const h of HANDLERS) {
    const body = handlerBody(page, h)
    assert.match(body, new RegExp(`^const ${h} = \\(\\w*\\) => runOp\\('`), `${h} runs under runOp (lock)`)
    rest = rest.replace(body, '')
  }
  assert.doesNotMatch(rest, /workflowApi\.(createSession|advance|discover|investigate|recommend|approve|reject|verify)|tlsApi\.|hndlApi\.assess|reportsApi\.generateReport/,
    'no operation outside an explicit handler')
  assert.doesNotMatch(rest.replace(/reportsApi\.(list|get|verify)\(/g, ''), /reportsApi\./, 'outside handlers, reports are only read (list, get, verify)')
  assert.match(page, /if \(!lock\.tryAcquire\(\)\) return/)
  assert.match(handlerBody(page, 'onDiscover'), /if \(!allowed\.discover\) return/)
  assert.match(handlerBody(page, 'onInvestigate'), /if \(!allowed\.investigate\) return/)
  assert.match(handlerBody(page, 'onAssess'), /if \(!tlsRecord\?\.auditId\) return/)
  // Every handler of Chapters 4–6 is guarded by finalActions (decided from revalidated backend state).
  assert.match(handlerBody(page, 'onPrepare'), /if \(!final\.prepare\) return/)
  assert.match(handlerBody(page, 'onApprove'), /if \(!plan \|\| !canApprove\(final, plan\.raw, acknowledged\)\) return/)
  assert.match(handlerBody(page, 'onReject'), /if \(!plan \|\| !final\.reject \|\| !rejectionReasonValid\(rejectionReason\)\) return/)
  assert.match(handlerBody(page, 'onExecute'), /if \(!final\.execute\) return/)
  assert.match(handlerBody(page, 'onRecordOutcome'), /if \(!final\.recordOutcome\) return/)
  assert.match(handlerBody(page, 'onGenerateReport'), /if \(!final\.generateReport\) return/)
  // Each phase transition sits only in its own handler, in workflow order.
  const transitions = [...page.matchAll(/workflowApi\.advance\(id, '([A-Z]+)'\)/g)].map((m) => m[1])
  assert.deepEqual(transitions, ['INVESTIGATE', 'RECOMMEND', 'APPROVE', 'REPORT'])
  assert.equal([...page.matchAll(/workflowApi\.advance\(/g)].length, 4)
  assert.match(handlerBody(page, 'onInvestigate'), /workflowApi\.advance\(id, 'INVESTIGATE'\)/)
  assert.match(handlerBody(page, 'onPrepare'), /workflowApi\.advance\(id, 'RECOMMEND'\)[\s\S]*workflowApi\.advance\(id, 'APPROVE'\)/)
  assert.match(handlerBody(page, 'onRecordOutcome'), /workflowApi\.advance\(id, 'REPORT'\)/)
  for (const [h, call] of [['onApprove', 'approve'], ['onReject', 'reject'], ['onExecute', 'verify'], ['onPrepare', 'recommend']]) {
    assert.equal([...page.matchAll(new RegExp(`workflowApi\\.${call}\\(`, 'g'))].length, 1, `${call} is called once`)
    assert.match(handlerBody(page, h), new RegExp(`workflowApi\\.${call}\\(`), `${call} only in ${h}`)
  }
  // Narration and playback effects never call an operation.
  const narration = page.slice(page.indexOf('// ── Narration'), page.indexOf('// ── Progress persistence'))
  assert.doesNotMatch(narration, ANY_API)
  assert.doesNotMatch(narration, /runOp|on(Discover|RecordTls|Assess|Investigate)\(/)
  assert.match(page, /workflowApi\.getSession\(sessionId\), workflowApi\.getEvidence\(sessionId\)/)
  assert.match(page, /if \(mine !== seq\.current\) return/, 'stale responses ignored')
  assert.match(page, /const skip = \(\) => playback\.actions\.goto\(chapter\.scenes\.length - 1\) \/\/ presentation only/)
})

test('route: lazy /experience, homepage entry, Explore still independent, existing routes intact', () => {
  const main = read('main.jsx')
  assert.match(main, /const ExperiencePage = lazy\(\(\) => import\('\.\/pages\/ExperiencePage'\)\)/)
  assert.match(main, /<Route path="\/experience" element=\{<ExperiencePage \/>\} \/>/)
  for (const m of MODULES) assert.ok(main.includes(`path="${m.path}"`), m.path)
  assert.ok(main.indexOf('<ScrollManager />') < main.indexOf('<CinematicAudioProvider>'), 'single scroll manager, unchanged')
  const dash = read('pages', 'DashboardPage.jsx')
  assert.match(dash, /<a href="#qvd-modules" onClick=\{explore\} className="qvd-cta secondary">/)
  assert.doesNotMatch(read('pages', 'ExperiencePage.jsx'), /window\.scrollTo|scrollRestoration/)
})

test('shell: captions on by default, accessible audio controls inside the fullscreen stage, reduced motion', () => {
  const shell = read('experience', 'CinematicShell.jsx')
  for (const label of ['Mute cinematic audio', 'Unmute cinematic audio', 'Cinematic audio volume', 'Resume cinematic audio', 'Show captions', 'Hide captions',
    'Previous chapter', 'Next chapter', 'Skip the narrative animation of this chapter']) {
    assert.ok(shell.includes(label), label)
  }
  assert.match(shell, /role="status"/)
  assert.match(shell, /aria-live="polite"/)
  assert.match(shell, /<StepControls/)
  assert.match(shell, /Muted \(your choice\)/)
  assert.match(shell, /blocked: \{ label: 'Audio blocked by the browser'/)
  const page = read('pages', 'ExperiencePage.jsx')
  const stage = page.slice(page.indexOf('<Stage '), page.indexOf('</Stage>'))
  assert.match(stage, /fullscreen/)
  assert.match(stage, /<CinematicShell/, 'controls are inside the fullscreen element')
  assert.match(read('components', 'LabShell', 'Stage.jsx'), /kindLabel/)
  const css = read('experience', 'experience.css')
  const rm = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
  assert.match(rm, /animation: none !important/)
  for (const m of css.matchAll(/animation: qvc3-(drift|breathe|rise|eq) (\d+(?:\.\d+)?)s/g)) assert.ok(Number(m[2]) >= 2.4, m[0])
  assert.doesNotMatch(css, /blur\(/)
})
