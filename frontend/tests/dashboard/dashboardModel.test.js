/**
 * Step 32 — dashboard model tests. Run: npm.cmd test
 *
 * Fixtures mirror the backend responses:
 *   /health                      backend/app/main.py
 *   /audit/summary, /audit/events, /audit/security-tests, /audit/permissions
 *                                backend/app/routers/audit.py
 *   /reports                     backend/app/routers/reports.py
 *   /workflow/sessions/{id}      backend/app/services/workflow_engine.py
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  JOURNEY, SECTION, TELEMETRY_NOTE, WINDOW, agentRoster, freshness, heroDecision, journeyView, latestSuite,
  migrationOutcomes, ollamaView, parseEventWindow, parseHealth, parseSummary, reportsOverview, resourceError,
  scopeLabel, sectionState, testHistory, windowComplete,
} from '../../src/components/Dashboard/dashboardModel.js'
import { DOMAINS, MODULES, modulesByDomain } from '../../src/components/Dashboard/modules.js'

const here = dirname(fileURLToPath(import.meta.url))
const SRC = join(here, '..', '..', 'src')

const SID = '97a4ddc6-6b89-4f9f-ad55-b2e8e8780e79'
const RID = '12aa1ae0-7c0f-45c8-acbb-ebedd7793865'
const uuid = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
const ts = (min) => new Date(Date.UTC(2026, 0, 1, 12, min)).toISOString()

function ev(type, outcome, i, extra = {}) {
  return { log_id: uuid(i), timestamp: ts(i % 60), event_type: type, actor: 'local_lab_operator', session_id: null, outcome, ...extra }
}
const win = (events) => ({ status: 'SUCCESS', count: events.length, events })

const OK = (data) => ({ status: 'ok', data, error: null, at: ts(0) })
const ERR = (status = 500) => ({ status: 'error', data: null, error: { message: 'boom', status }, at: ts(0) })
const LOADING = { status: 'loading', data: null, error: null, at: null }

// ─── Section states ──────────────────────────────────────────────────────────

test('sectionState distinguishes loading, unavailable, empty and valid', () => {
  assert.equal(sectionState([LOADING], { parsed: { ok: true } }), SECTION.LOADING)
  assert.equal(sectionState([OK({}), LOADING], { parsed: { ok: true } }), SECTION.LOADING)
  assert.equal(sectionState([ERR()], { parsed: { ok: true } }), SECTION.UNAVAILABLE)
  assert.equal(sectionState([OK({})], { parsed: { ok: false } }), SECTION.UNAVAILABLE)
  assert.equal(sectionState([OK({})], { parsed: null }), SECTION.UNAVAILABLE)
  assert.equal(sectionState([OK({})], { parsed: { ok: true }, empty: true }), SECTION.EMPTY)
  assert.equal(sectionState([OK({})], { parsed: { ok: true }, empty: false }), SECTION.VALID)
})

test('resourceError names the endpoint and HTTP status', () => {
  assert.equal(resourceError(OK({}), 'GET /x'), null)
  assert.match(resourceError(ERR(503), 'GET /health').message, /GET \/health returned HTTP 503/)
  assert.match(resourceError({ status: 'error', error: { message: 'Backend unavailable' } }, 'GET /reports').message, /Backend unavailable/)
})

test('freshness labels and invalid timestamps', () => {
  const now = Date.parse(ts(30))
  assert.equal(freshness(ts(30), now).label, 'just now')
  assert.equal(freshness(ts(20), now).label, '10 min ago')
  assert.equal(freshness(new Date(now - 3 * 3600e3).toISOString(), now).label, '3 h ago')
  assert.equal(freshness(new Date(now - 3 * 86400e3).toISOString(), now).label, '3 days ago')
  assert.equal(freshness(null, now).valid, false)
  assert.equal(freshness('not a date', now).label, 'Invalid timestamp')
  assert.equal(freshness(new Date(now + 3600e3).toISOString(), now).valid, false)
})

// ─── /health and Ollama ──────────────────────────────────────────────────────

const HEALTH_BASE = { status: 'ok', python_version: '3.12.4 (main) [MSC]', cryptography_version: '43.0.1', openssl_version: 'OpenSSL 3.3.1' }
const probe = (o) => ({ ...HEALTH_BASE, ollama_available: o.reachable, ollama: { model: 'llama3:latest', checked_at: ts(1), cached: true, cache_age_seconds: 12, ...o } })

test('parseHealth reads versions and rejects non-ok responses', () => {
  const h = parseHealth({ ...HEALTH_BASE, ollama_available: false })
  assert.equal(h.ok, true)
  assert.equal(h.python, '3.12.4')
  assert.equal(h.openssl, 'OpenSSL 3.3.1')
  assert.equal(parseHealth({ status: 'degraded' }).ok, false)
  assert.equal(parseHealth(null).ok, false)
})

test('Ollama connectivity is distinguished from model readiness', () => {
  const ready = ollamaView(probe({ reachable: true, model_available: true, inference_verified: false }))
  assert.equal(ready.state, 'MODEL_INSTALLED')
  assert.equal(ready.label, 'Reachable · model installed')
  assert.doesNotMatch(ready.label, /ready/i)
  assert.equal(ready.connectivity, 'Reachable')
  assert.equal(ready.readiness, 'Installed')
  assert.equal(ready.inferenceVerified, false)
  assert.equal(ready.inference, 'Not tested by this check')
  assert.equal(ready.model, 'llama3:latest')
  assert.equal(ready.cached, true)

  const missing = ollamaView(probe({ reachable: true, model_available: false }))
  assert.equal(missing.state, 'MODEL_MISSING')
  assert.equal(missing.reachable, true)
  assert.equal(missing.readiness, 'Not installed')

  const unknown = ollamaView(probe({ reachable: true, model_available: null }))
  assert.equal(unknown.state, 'MODEL_UNKNOWN')

  const down = ollamaView(probe({ reachable: false, model_available: null }))
  assert.equal(down.state, 'UNREACHABLE')
  assert.match(down.readiness, /Unknown/)
  assert.equal(down.modelAvailable, null)
})

test('Ollama state is derived from booleans, not trusted from a state string', () => {
  const v = ollamaView(probe({ reachable: false, model_available: true, state: 'MODEL_INSTALLED' }))
  assert.equal(v.state, 'UNREACHABLE')
  // A missing or non-boolean inference flag never counts as verified.
  assert.equal(ollamaView(probe({ reachable: true, model_available: true, inference_verified: 'yes' })).inferenceVerified, false)
  assert.equal(ollamaView({ ...HEALTH_BASE, ollama_available: true }).inferenceVerified, false)
})

test('older backends without the probe object fall back to ollama_available', () => {
  const legacy = ollamaView({ ...HEALTH_BASE, ollama_available: true })
  assert.equal(legacy.source, 'legacy')
  assert.equal(legacy.state, 'LEGACY_REACHABLE')
  assert.match(legacy.readiness, /Not reported/)
  assert.equal(ollamaView({ ...HEALTH_BASE, ollama_available: false }).state, 'UNREACHABLE')
  assert.equal(ollamaView({ ...HEALTH_BASE }).state, 'UNKNOWN')
})

// ─── /audit/summary ──────────────────────────────────────────────────────────

const SUMMARY = {
  status: 'SUCCESS',
  total_events: 1234,
  outcomes: { SUCCESS: 900, MIGRATION_VERIFIED: 3, REJECTED: 1 },
  event_types: { WORKFLOW_SESSION_CREATED: 7, WORKFLOW_REPORT_COMPLETED: 4, HUMAN_MIGRATION_DECISION: 5, AGENT_EXECUTION: 40, ADVERSARIAL_SECURITY_TEST: 6 },
}

test('parseSummary validates counts and treats absent types as zero', () => {
  const s = parseSummary(SUMMARY)
  assert.equal(s.ok, true)
  assert.equal(s.total, 1234)
  assert.equal(s.count('AGENT_EXECUTION'), 40)
  assert.equal(s.count('NEVER_RECORDED'), 0)
  assert.equal(parseSummary({ total_events: -1, outcomes: {}, event_types: {} }).ok, false)
  assert.equal(parseSummary({ total_events: 3, outcomes: { A: 'x' }, event_types: {} }).ok, false)
  assert.equal(parseSummary({ total_events: 3 }).ok, false)
})

// ─── Event windows ───────────────────────────────────────────────────────────

test('parseEventWindow drops malformed and mismatched events and sorts newest first', () => {
  const w = parseEventWindow(win([
    ev('AGENT_EXECUTION', 'SUCCESS', 1),
    ev('AGENT_EXECUTION', 'SUCCESS', 5),
    ev('TOOL_DISPATCH', 'ALLOWED', 3),
    { log_id: 'x' },
    null,
  ]), 'AGENT_EXECUTION')
  assert.equal(w.ok, true)
  assert.equal(w.events.length, 2)
  assert.equal(w.events[0].log_id, uuid(5))
  assert.equal(w.dropped, 3)
  assert.equal(w.returned, 5)
  assert.equal(parseEventWindow({ events: 'no' }).ok, false)
})

test('a window at the limit is never treated as complete unless the all-time count matches', () => {
  const full = parseEventWindow(win(Array.from({ length: WINDOW }, (_, i) => ev('AGENT_EXECUTION', 'SUCCESS', i))), 'AGENT_EXECUTION')
  assert.equal(windowComplete(full, null), false)
  assert.equal(windowComplete(full, 950), false)
  assert.equal(windowComplete(full, WINDOW), true)
  const partial = parseEventWindow(win([ev('AGENT_EXECUTION', 'SUCCESS', 1)]), 'AGENT_EXECUTION')
  assert.equal(windowComplete(partial, null), true)
  assert.equal(scopeLabel(false), 'latest 200 records')
  assert.equal(scopeLabel(true), 'all recorded')
})

// ─── Migration outcomes ──────────────────────────────────────────────────────

function migrationFixture() {
  const reports = parseEventWindow(win([
    ev('WORKFLOW_REPORT_COMPLETED', 'MIGRATION_VERIFIED', 1),
    ev('WORKFLOW_REPORT_COMPLETED', 'MIGRATION_VERIFIED', 2),
    ev('WORKFLOW_REPORT_COMPLETED', 'MIGRATION_FAILED_RECOVERY_VERIFIED', 3),
    ev('WORKFLOW_REPORT_COMPLETED', 'MANUAL_REVIEW_REQUIRED', 4),
  ]), 'WORKFLOW_REPORT_COMPLETED')
  const decisions = parseEventWindow(win([
    ev('HUMAN_MIGRATION_DECISION', 'APPROVED', 5),
    ev('HUMAN_MIGRATION_DECISION', 'APPROVED', 6),
    ev('HUMAN_MIGRATION_DECISION', 'APPROVED', 7),
    ev('HUMAN_MIGRATION_DECISION', 'APPROVED', 8),
    ev('HUMAN_MIGRATION_DECISION', 'REJECTED', 9),
  ]), 'HUMAN_MIGRATION_DECISION')
  return { summary: parseSummary(SUMMARY), reportWindow: reports, decisionWindow: decisions }
}

test('migration outcomes separate verified, rolled back, manual review, rejected and incomplete', () => {
  const m = migrationOutcomes(migrationFixture())
  assert.equal(m.sessions, 7)
  assert.equal(m.verified, 2)
  assert.equal(m.rolledBack, 1)
  assert.equal(m.manualReview, 1)
  assert.equal(m.failed, 2)
  assert.equal(m.rejected, 1)
  assert.equal(m.approved, 4)
  assert.equal(m.exact, true)
  // 7 sessions - 4 completed reports - 1 rejection
  assert.equal(m.incomplete, 2)
  assert.equal(m.empty, false)
})

test('incomplete migrations are not computed from a truncated window', () => {
  const f = migrationFixture()
  const big = parseEventWindow(win(Array.from({ length: WINDOW }, (_, i) => ev('WORKFLOW_REPORT_COMPLETED', 'MIGRATION_VERIFIED', i))), 'WORKFLOW_REPORT_COMPLETED')
  const m = migrationOutcomes({ ...f, summary: parseSummary({ ...SUMMARY, event_types: { ...SUMMARY.event_types, WORKFLOW_SESSION_CREATED: 400, WORKFLOW_REPORT_COMPLETED: 350 } }), reportWindow: big })
  assert.equal(m.reportsComplete, false)
  assert.equal(m.exact, false)
  assert.equal(m.incomplete, null)
  assert.equal(m.verified, WINDOW)
})

test('without the summary the incomplete count is unknown, other counts still shown', () => {
  const m = migrationOutcomes({ ...migrationFixture(), summary: null })
  assert.equal(m.incomplete, null)
  assert.equal(m.sessions, null)
  assert.equal(m.verified, 2)
})

test('unrecognised report statuses are counted separately, not as verified', () => {
  const f = migrationFixture()
  const reports = parseEventWindow(win([ev('WORKFLOW_REPORT_COMPLETED', 'SOMETHING_NEW', 1)]), 'WORKFLOW_REPORT_COMPLETED')
  const m = migrationOutcomes({ ...f, reportWindow: reports })
  assert.equal(m.verified, 0)
  assert.equal(m.otherReported, 1)
})

test('no sessions recorded is the empty state; zero verified within sessions is a valid zero', () => {
  const empty = migrationOutcomes({
    summary: parseSummary({ total_events: 0, outcomes: {}, event_types: {} }),
    reportWindow: parseEventWindow(win([]), 'WORKFLOW_REPORT_COMPLETED'),
    decisionWindow: parseEventWindow(win([]), 'HUMAN_MIGRATION_DECISION'),
  })
  assert.equal(empty.empty, true)
  assert.equal(empty.incomplete, 0)
  const zero = migrationOutcomes({ ...migrationFixture(), reportWindow: parseEventWindow(win([]), 'WORKFLOW_REPORT_COMPLETED') })
  assert.equal(zero.empty, false)
  assert.equal(zero.verified, 0)
})

// ─── Security tests ──────────────────────────────────────────────────────────

const RUN_A = ts(10)
const RUN_B = ts(40)
function testsFixture() {
  const rows = []
  for (let i = 0; i < 25; i += 1) rows.push({ test_id: uuid(100 + i), test_category: 'c', input_category: 'i', guardrail_decision: 'BLOCKED', expected_decision: 'BLOCKED', passed: i !== 3, run_at: RUN_A })
  for (let i = 0; i < 25; i += 1) rows.push({ test_id: uuid(200 + i), test_category: 'c', input_category: 'i', guardrail_decision: 'BLOCKED', expected_decision: 'BLOCKED', passed: true, run_at: RUN_B })
  return { status: 'SUCCESS', count: rows.length, passed_tests: 49, failed_tests: 1, results: rows }
}

test('latest suite comes from the newest suite audit record, matched to its rows by run_at', () => {
  const suiteWin = parseEventWindow(win([{ ...ev('ADVERSARIAL_SECURITY_TEST', 'SUCCESS', 1), timestamp: RUN_B }]), 'ADVERSARIAL_SECURITY_TEST', 1)
  const s = latestSuite(suiteWin, testsFixture())
  assert.equal(s.ok, true)
  assert.equal(s.allPassed, true)
  assert.equal(s.passed, 25)
  assert.equal(s.total, 25)
  assert.equal(s.runAt, RUN_B)
})

test('a failed latest suite is reported as failed, and missing rows are not invented', () => {
  const failing = parseEventWindow(win([{ ...ev('ADVERSARIAL_SECURITY_TEST', 'FAILURE', 1), timestamp: RUN_A }]), 'ADVERSARIAL_SECURITY_TEST', 1)
  const s = latestSuite(failing, testsFixture())
  assert.equal(s.allPassed, false)
  assert.equal(s.passed, 24)
  const orphan = parseEventWindow(win([{ ...ev('ADVERSARIAL_SECURITY_TEST', 'SUCCESS', 1), timestamp: ts(59) }]), 'ADVERSARIAL_SECURITY_TEST', 1)
  const o = latestSuite(orphan, testsFixture())
  assert.equal(o.rowsAvailable, false)
  assert.equal(o.passed, null)
  assert.equal(o.total, null)
  const noRows = latestSuite(orphan, null)
  assert.equal(noRows.rowsAvailable, false)
})

test('no suite recorded is empty; an unavailable window is not ok', () => {
  assert.equal(latestSuite(parseEventWindow(win([]), 'ADVERSARIAL_SECURITY_TEST', 1), testsFixture()).empty, true)
  assert.equal(latestSuite(null, testsFixture()).ok, false)
})

test('historical test records are counted as rows with their scope', () => {
  const h = testHistory(testsFixture())
  assert.equal(h.records, 50)
  assert.equal(h.passed, 49)
  assert.equal(h.failed, 1)
  assert.equal(h.runs, 2)
  assert.equal(h.complete, true)
  const full = testsFixture()
  full.results = Array.from({ length: WINDOW }, (_, i) => ({ ...full.results[0], test_id: uuid(i) }))
  assert.equal(testHistory(full).complete, false)
  assert.equal(testHistory({ results: 'x' }).ok, false)
  assert.equal(testHistory({ results: [] }).empty, true)
})

// ─── Agents ──────────────────────────────────────────────────────────────────

const PERMISSIONS = {
  status: 'SUCCESS',
  policy: 'DENY_BY_DEFAULT',
  agent_permissions: {
    crypto_analyst: ['read_crypto_evidence', 'read_tls_evidence'],
    threat_analyst: ['read_hndl_scenario', 'read_security_test_evidence', 'read_tls_evidence'],
    performance_analyst: ['read_benchmark_evidence'],
    migration_advisor: ['read_benchmark_evidence', 'read_crypto_evidence', 'read_migration_policy', 'read_security_test_evidence', 'read_tls_evidence'],
  },
  prohibited_tools: ['approve_migration', 'execute_shell'],
}

test('agent roster shows the last recorded execution per agent from the actor field', () => {
  const w = parseEventWindow(win([
    { ...ev('AGENT_EXECUTION', 'SUCCESS', 10), actor: 'crypto_analyst' },
    { ...ev('AGENT_EXECUTION', 'FAILED', 20), actor: 'crypto_analyst' },
    { ...ev('AGENT_EXECUTION', 'SUCCESS', 15), actor: 'threat_analyst' },
  ]), 'AGENT_EXECUTION')
  const r = agentRoster({ permissions: PERMISSIONS, agentWindow: w, summary: parseSummary({ ...SUMMARY, event_types: { AGENT_EXECUTION: 3 } }) })
  const crypto = r.agents.find((a) => a.id === 'crypto_analyst')
  assert.equal(crypto.last.outcome, 'FAILED')
  assert.equal(crypto.last.timestamp, ts(20))
  assert.deepEqual(crypto.tools, ['read_crypto_evidence', 'read_tls_evidence'])
  assert.equal(r.agents.find((a) => a.id === 'performance_analyst').note, 'No recorded execution')
  assert.equal(r.complete, true)
  assert.equal(r.policy, 'DENY_BY_DEFAULT')
})

test('agents are never described as idle or active', () => {
  const r = agentRoster({ permissions: PERMISSIONS, agentWindow: parseEventWindow(win([]), 'AGENT_EXECUTION') })
  for (const a of r.agents) {
    assert.equal('active' in a, false)
    assert.equal('idle' in a, false)
    assert.doesNotMatch(JSON.stringify(a), /\b(idle|active|running|busy)\b/i)
  }
  assert.equal(TELEMETRY_NOTE, 'No live activity telemetry')
})

test('a truncated agent window says "latest N", not "never executed"', () => {
  const events = Array.from({ length: WINDOW }, (_, i) => ({ ...ev('AGENT_EXECUTION', 'SUCCESS', i), actor: 'crypto_analyst' }))
  const r = agentRoster({ permissions: PERMISSIONS, agentWindow: parseEventWindow(win(events), 'AGENT_EXECUTION'), summary: parseSummary({ ...SUMMARY, event_types: { AGENT_EXECUTION: 900 } }) })
  assert.equal(r.complete, false)
  assert.match(r.agents.find((a) => a.id === 'migration_advisor').note, /latest 200/)
})

test('permissions and history fail independently', () => {
  const noPerms = agentRoster({ permissions: null, agentWindow: parseEventWindow(win([{ ...ev('AGENT_EXECUTION', 'SUCCESS', 1), actor: 'threat_analyst' }]), 'AGENT_EXECUTION') })
  assert.equal(noPerms.permissionsAvailable, false)
  assert.equal(noPerms.agents.length, 4)
  assert.equal(noPerms.agents.find((a) => a.id === 'threat_analyst').last.outcome, 'SUCCESS')
  assert.equal(noPerms.agents[0].tools, null)

  const noHistory = agentRoster({ permissions: PERMISSIONS, agentWindow: null })
  assert.equal(noHistory.historyAvailable, false)
  assert.equal(noHistory.agents[0].note, 'Execution history unavailable')
  assert.equal(noHistory.agents[0].tools.length, 2)
})

test('recorded actors outside the permission matrix are listed, not hidden', () => {
  const w = parseEventWindow(win([{ ...ev('AGENT_EXECUTION', 'SUCCESS', 1), actor: 'hndl_threat_analyst' }]), 'AGENT_EXECUTION')
  const r = agentRoster({ permissions: PERMISSIONS, agentWindow: w })
  const extra = r.agents.find((a) => a.id === 'hndl_threat_analyst')
  assert.ok(extra)
  assert.deepEqual(extra.tools, [])
})

// ─── Reports ─────────────────────────────────────────────────────────────────

test('reports overview uses the newest report and marks limited lists', () => {
  const list = {
    status: 'SUCCESS', count: 2,
    reports: [
      { report_id: uuid(1), generated_at: ts(1), overall_status: 'MIGRATION_REJECTED' },
      { report_id: RID, generated_at: ts(30), overall_status: 'MIGRATION_VERIFIED' },
      { report_id: 'bad' },
    ],
  }
  const o = reportsOverview(list)
  assert.equal(o.count, 2)
  assert.equal(o.complete, true)
  assert.equal(o.latest.id, RID)
  assert.equal(o.latest.status.short, 'Verified')
  const many = { reports: Array.from({ length: WINDOW }, (_, i) => ({ report_id: uuid(i), generated_at: ts(i % 60) })) }
  assert.equal(reportsOverview(many).complete, false)
  assert.equal(reportsOverview({ reports: [] }).empty, true)
  assert.equal(reportsOverview({}).ok, false)
})

// ─── Journey ─────────────────────────────────────────────────────────────────

const session = (phase, approvals = []) => ({ session_id: SID, current_phase: phase, approvals, configuration: {}, created_at: ts(0), completed_at: null })
const sev = (type, outcome, i) => ({ ...ev(type, outcome, i), session_id: SID })
const states = (v) => v.stages.map((s) => s.state)

test('journey without a session is conceptual only', () => {
  const v = journeyView(null)
  assert.equal(v.mode, 'NONE')
  assert.equal(v.stages.length, 6)
  assert.deepEqual(v.stages.map((s) => s.id), ['DISCOVER', 'INVESTIGATE', 'RECOMMEND', 'APPROVE', 'VERIFY', 'REPORT'])
  assert.ok(states(v).every((s) => s === 'concept'))
  assert.equal(JOURNEY.length, 6)
})

test('journey in progress marks earlier phases done and the current phase', () => {
  const v = journeyView(session('RECOMMEND'))
  assert.equal(v.mode, 'IN_PROGRESS')
  assert.deepEqual(states(v), ['done', 'done', 'current', 'pending', 'pending', 'pending'])
})

test('a rejected migration stops at APPROVE', () => {
  const v = journeyView(session('APPROVE', [{ action_item_id: 'migrate-to-hybrid', decision: 'REJECTED' }]))
  assert.equal(v.mode, 'REJECTED')
  assert.deepEqual(states(v), ['done', 'done', 'done', 'rejected', 'stopped', 'stopped'])
})

test('approved but not executed is not shown as verified', () => {
  const v = journeyView(session('APPROVE', [{ action_item_id: 'migrate-to-hybrid', decision: 'APPROVED' }]))
  assert.deepEqual(states(v), ['done', 'done', 'done', 'done', 'pending', 'pending'])
  assert.match(v.stages[3].detail, /not yet executed/)
})

test('verified migration completes every stage', () => {
  const v = journeyView(session('REPORT', [{ action_item_id: 'migrate-to-hybrid', decision: 'APPROVED' }]), [
    sev('MIGRATION_VERIFICATION', 'SUCCESS', 1), sev('WORKFLOW_REPORT_COMPLETED', 'MIGRATION_VERIFIED', 2),
  ])
  assert.equal(v.mode, 'COMPLETED')
  assert.deepEqual(states(v), ['done', 'done', 'done', 'done', 'done', 'done'])
  assert.equal(v.finalStatus, 'MIGRATION_VERIFIED')
})

test('failed verification with verified rollback is distinguished from manual review', () => {
  const rolled = journeyView(session('REPORT', [{ action_item_id: 'migrate-to-hybrid', decision: 'APPROVED' }]), [
    sev('MIGRATION_ROLLBACK', 'VERIFIED', 1), sev('MIGRATION_VERIFICATION', 'FAILURE', 2),
    sev('WORKFLOW_REPORT_COMPLETED', 'MIGRATION_FAILED_RECOVERY_VERIFIED', 3),
  ])
  assert.equal(rolled.stages[4].state, 'rolled_back')
  assert.equal(rolled.stages[5].state, 'rolled_back')

  const review = journeyView(session('VERIFY', [{ action_item_id: 'migrate-to-hybrid', decision: 'APPROVED' }]), [
    sev('MIGRATION_ROLLBACK', 'RECOVERY_NOT_VERIFIED', 1), sev('MIGRATION_VERIFICATION', 'FAILURE', 2),
  ])
  assert.equal(review.stages[4].state, 'failed')
  assert.equal(review.mode, 'IN_PROGRESS')
})

test('an unrecognised phase is not mapped onto the journey', () => {
  const v = journeyView(session('SOMEWHERE'))
  assert.equal(v.mode, 'UNKNOWN_PHASE')
  assert.ok(states(v).every((s) => s === 'concept'))
})

// ─── Hero decision ───────────────────────────────────────────────────────────

test('hero uses the SVG poster for unsupported, reduced-motion, data-saving and low-power cases', () => {
  const capable = { webgl: true, reducedMotion: false, saveData: false, deviceMemory: 8, cores: 8, width: 1440 }
  assert.deepEqual(heroDecision(capable), { mode: 'webgl', reason: null, tier: 'high' })
  assert.equal(heroDecision({ ...capable, webgl: false }).mode, 'poster')
  assert.equal(heroDecision({ ...capable, reducedMotion: true }).mode, 'poster')
  assert.equal(heroDecision({ ...capable, saveData: true }).mode, 'poster')
  assert.equal(heroDecision({ ...capable, effectiveType: '2g' }).mode, 'poster')
  assert.equal(heroDecision({ ...capable, deviceMemory: 2 }).mode, 'poster')
  assert.equal(heroDecision({ ...capable, cores: 2 }).mode, 'poster')
  assert.equal(heroDecision({}).mode, 'poster')
})

test('tablets and capable phones get the 3D hero at a lighter tier', () => {
  assert.equal(heroDecision({ webgl: true, width: 820, cores: 8, deviceMemory: 8 }).tier, 'mid')
  assert.equal(heroDecision({ webgl: true, width: 400, cores: 6 }).tier, 'mid')
  // Unknown capabilities (Safari exposes no deviceMemory) do not count against the device.
  assert.equal(heroDecision({ webgl: true, width: 1440 }).tier, 'high')
})

// ─── Modules and routes ──────────────────────────────────────────────────────

test('all ten modules are kept, in the approved domains', () => {
  assert.equal(MODULES.length, 10)
  assert.equal(new Set(MODULES.map((m) => m.id)).size, 10)
  const byDomain = Object.fromEntries(modulesByDomain().map((d) => [d.title, d.modules.map((m) => m.title)]))
  assert.deepEqual(byDomain, {
    'Cryptographic Engineering': ['Cryptography Lab', 'Benchmarks', 'TLS & PKI Lab'],
    'AI & Threat Intelligence': ['AI Investigation', 'HNDL & Quantum Ghost'],
    'Security & Defence': ['Network Visualizer', 'Security Experiments', 'AI Security Monitor'],
    'Migration & Governance': ['Migration Workflow', 'Reports & Evidence Centre'],
  })
  assert.equal(DOMAINS.length, 4)
})

test('every module path is a route declared in main.jsx', () => {
  const main = readFileSync(join(SRC, 'main.jsx'), 'utf8')
  const routes = new Set([...main.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]))
  for (const m of MODULES) assert.ok(routes.has(m.path), `${m.path} is not a route`)
  assert.ok(routes.has('/migration'), 'the hero CTA target exists')
})

test('every module emblem is defined', () => {
  const emblems = readFileSync(join(SRC, 'components', 'Dashboard', 'Emblems.jsx'), 'utf8')
  for (const m of MODULES) assert.match(emblems, new RegExp(`\\n  ${m.emblem}: \\(\\) =>`), m.emblem)
})

test('the hero is labelled conceptual and the evidence flow decorative', () => {
  const stage = readFileSync(join(SRC, 'components', 'Dashboard', 'HeroStage.jsx'), 'utf8')
  assert.match(stage, /Conceptual visualization · not measured evidence/)
  const agents = readFileSync(join(SRC, 'components', 'Dashboard', 'AgentCommandCentre.jsx'), 'utf8')
  assert.match(agents, /Decorative animation of the evidence pipeline/)
  const page = readFileSync(join(SRC, 'pages', 'DashboardPage.jsx'), 'utf8')
  assert.match(page, /Reinventing digital trust for the/)
  assert.match(page, /to="\/experience"/)
  assert.match(page, /href="#qvd-modules"/)
})

test('the dashboard data layer only issues GET requests', () => {
  const api = readFileSync(join(SRC, 'api', 'dashboardApi.js'), 'utf8')
  assert.doesNotMatch(api, /apiClient\.(post|put|patch|delete)/)
  assert.match(api, /apiClient\.get/)
})
