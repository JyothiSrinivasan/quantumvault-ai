/**
 * Step 30B — HNDL simulation model tests.
 * Run: npm.cmd test
 *
 * The rule vectors below are the same values the backend tests assert
 * (backend/tests/test_hndl.py) and that the owner verified live, so the
 * browser mirror cannot silently drift from the backend rules.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ANALYST_MODES,
  EXPOSURE,
  PHASE_CAPTIONS,
  PHASE_PROVENANCE,
  analystSummary,
  archiveLook,
  assessRules,
  confidentialityComparison,
  ghostState,
  moscaText,
  networkGhost,
  phaseAt,
  phaseProvenance,
  previewMarkers,
  scenario,
  validateHndl,
  validateProfiles,
  yearRate,
} from '../../src/components/QuantumGhost/hndlModel.js'

const UUID_A = '11111111-2222-4333-8444-555555555555'
const UUID_B = '66666666-7777-4888-9999-aaaaaaaaaaaa'

const PROFILES = {
  session_telemetry: { id: 'session_telemetry', label: 'Synthetic session telemetry', sensitivity: 'LOW', confidentiality_years: 0, example: 'x' },
  payment_records: { id: 'payment_records', label: 'Synthetic payment records', sensitivity: 'HIGH', confidentiality_years: 7, example: 'x' },
  product_designs: { id: 'product_designs', label: 'Synthetic product designs', sensitivity: 'HIGH', confidentiality_years: 15, example: 'x' },
  health_records: { id: 'health_records', label: 'Synthetic health records', sensitivity: 'CRITICAL', confidentiality_years: 25, example: 'x' },
  government_archive: { id: 'government_archive', label: 'Synthetic classified archive', sensitivity: 'CRITICAL', confidentiality_years: 50, example: 'x' },
}

const c4 = (e, u, m, s) => ({ harvest_exposure: e, migration_urgency: u, mosca_condition: m, sensitivity: s })

test('rules mirror matches the backend vectors', () => {
  const P = PROFILES
  assert.deepEqual(assessRules('CLASSICAL', P.health_records, 15, 3), c4('EXPOSED_BEFORE_EXPIRY', 'IMMEDIATE', 'AT_RISK', 'CRITICAL'))
  assert.deepEqual(assessRules('CLASSICAL', P.payment_records, 15, 10), c4('EXPIRES_BEFORE_HORIZON', 'SHORT_TERM', 'AT_RISK', 'HIGH'))
  assert.deepEqual(assessRules('CLASSICAL', P.session_telemetry, 15, 3), c4('EXPIRES_BEFORE_HORIZON', 'LONG_TERM', 'NOT_AT_RISK', 'LOW'))
  assert.deepEqual(assessRules('CLASSICAL', P.product_designs, 15, 0), c4('EXPIRES_BEFORE_HORIZON', 'LONG_TERM', 'NOT_AT_RISK', 'HIGH'))
  assert.deepEqual(assessRules('HYBRID', P.health_records, 15, 3), c4('MITIGATED_BY_HYBRID', 'LONG_TERM', 'AT_RISK', 'CRITICAL'))
  assert.deepEqual(assessRules('HYBRID', P.government_archive, 5, 15), c4('MITIGATED_BY_HYBRID', 'LONG_TERM', 'AT_RISK', 'CRITICAL'))
  assert.deepEqual(assessRules('NOT_VERIFIED', P.health_records, 15, 3), c4('NO_SESSION_ESTABLISHED', 'INSUFFICIENT_EVIDENCE', 'AT_RISK', 'CRITICAL'))
})

// Build a response shaped exactly like POST /agents/threat-analyst/hndl.
function response(kind = 'CLASSICAL', profileId = 'health_records', z = 15, y = 3, analyst = 'RULES_ONLY') {
  const profile = PROFILES[profileId]
  const s = scenario(kind, profile, z, y)
  const c = assessRules(kind, profile, z, y)
  const timeline = previewMarkers(s).map((m) => ({ ...m, detail: `${m.label} detail` }))
  timeline.push({ id: 'outcome', year: z, label: 'Simulated outcome', kind: 'HYPOTHETICAL', detail: 'outcome' })
  timeline.sort((a, b) => a.year - b.year)
  return {
    status: 'SUCCESS',
    mode: 'EDUCATIONAL_SIMULATION',
    disclaimer: 'Educational simulation of a hypothetical future scenario. No decryption was attempted.',
    audit_log_id: UUID_B,
    tls_evidence: {
      audit_log_id: UUID_A,
      key_establishment: kind,
      session_established: kind !== 'NOT_VERIFIED',
      negotiated_group: kind === 'HYBRID' ? 'X25519MLKEM768' : kind === 'CLASSICAL' ? 'X25519' : null,
    },
    parameters: { data_profile: profile, quantum_horizon_years: z, migration_years: y },
    classification: c,
    timeline,
    commentary: ['line'],
    comparison: ['CLASSICAL', 'HYBRID'].map((k) => ({
      key_establishment: k, from_your_experiment: k === kind, ...assessRules(k, profile, z, y),
    })),
    comparison_note: 'Rule comparison.',
    threat_analyst: analyst === 'RULES_ONLY'
      ? { agent_name: 'Threat Intelligence Analyst', status: 'NOT_REQUESTED', mode: 'RULES_ONLY', output: null, security_events: [] }
      : { agent_name: 'Threat Intelligence Analyst', status: 'SUCCESS', mode: analyst, attempts: 1, output: { ...c }, security_events: [] },
  }
}

const req = (kind, profileId = 'health_records', z = 15, y = 3, analyst = 'rules') =>
  ({ tlsAuditLogId: UUID_A, profileId, horizon: z, migration: y, analyst })

test('validateHndl accepts genuine classical, hybrid and rejected responses', () => {
  for (const kind of ['CLASSICAL', 'HYBRID', 'NOT_VERIFIED']) {
    const r = validateHndl(response(kind), req(kind))
    assert.equal(r.ok, true, `${kind}: ${r.errors.join(' ')}`)
  }
  const live = validateHndl(response('CLASSICAL', 'health_records', 15, 3, 'LIVE_LOCAL_LLM'), req('CLASSICAL', 'health_records', 15, 3, 'llm'))
  assert.equal(live.ok, true, live.errors.join(' '))
})

test('validateHndl rejects a rejected session that shows harvested ciphertext', () => {
  const raw = response('NOT_VERIFIED')
  raw.timeline.find((p) => p.id === 'harvest').kind = 'HYPOTHETICAL'
  const r = validateHndl(raw, req('NOT_VERIFIED'))
  assert.equal(r.ok, false)
  assert.ok(r.errors.some((e) => /rejected connection must not show harvested/.test(e)))
})

test('validateHndl rejects a classification that contradicts the rules', () => {
  const raw = response('CLASSICAL')
  raw.classification = { ...raw.classification, harvest_exposure: 'MITIGATED_BY_HYBRID' }
  assert.equal(validateHndl(raw, req('CLASSICAL')).ok, false)
})

test('validateHndl rejects evidence for another experiment and changed parameters', () => {
  assert.equal(validateHndl(response(), { ...req('CLASSICAL'), tlsAuditLogId: UUID_B }).ok, false)
  assert.equal(validateHndl(response(), { ...req('CLASSICAL'), horizon: 16 }).ok, false)
  assert.equal(validateHndl(response(), { ...req('CLASSICAL'), profileId: 'payment_records' }).ok, false)
})

test('validateHndl rejects a missing simulation label, wrong provenance and analyst drift', () => {
  for (const mutate of [
    (r) => { r.mode = 'LIVE_ATTACK' },
    (r) => { r.disclaimer = 'Quantum decryption complete.' },
    (r) => { r.comparison[1].from_your_experiment = true },
    (r) => { r.tls_evidence.session_established = false },
    (r) => { r.threat_analyst.mode = 'AUTONOMOUS' },
  ]) {
    const raw = response('CLASSICAL')
    mutate(raw)
    assert.equal(validateHndl(raw, req('CLASSICAL')).ok, false)
  }
  const drift = response('CLASSICAL', 'health_records', 15, 3, 'LIVE_LOCAL_LLM')
  drift.threat_analyst.output.migration_urgency = 'LONG_TERM'
  assert.equal(validateHndl(drift, req('CLASSICAL', 'health_records', 15, 3, 'llm')).ok, false)
})

test('a rejected session never harvests, at any year', () => {
  const s = scenario('NOT_VERIFIED', PROFILES.health_records, 15, 3)
  const c = assessRules('NOT_VERIFIED', PROFILES.health_records, 15, 3)
  for (let year = 0; year <= s.endYear; year += 0.5) {
    const g = ghostState(s, c, year)
    assert.equal(g.harvesting, false)
    assert.equal(g.trafficFlowing, false)
    assert.equal(g.storedFraction, 0)
    assert.equal(g.atRisk, false)
    assert.equal(archiveLook(g), 'empty')
    assert.ok(!/stores copies|harvested ciphertext|established session/i.test(g.caption), g.caption)
  }
  const harvest = previewMarkers(s).find((m) => m.id === 'harvest')
  assert.equal(harvest.kind, 'NOT_APPLICABLE')
})

test('classical exposed story: harvest, storage, then hypothetical exposure', () => {
  const s = scenario('CLASSICAL', PROFILES.health_records, 15, 3)
  const c = assessRules('CLASSICAL', PROFILES.health_records, 15, 3)
  assert.equal(phaseAt(s, c, 0), 'harvest')
  assert.equal(ghostState(s, c, 0.2).harvesting, true)
  assert.equal(phaseAt(s, c, 5), 'storage')
  const g = ghostState(s, c, 15)
  assert.equal(g.phase, 'horizon_exposed')
  assert.equal(g.atRisk, true)
  assert.equal(archiveLook(g), 'atRisk')
  assert.match(g.caption, /No decryption is shown or performed/)
})

test('hybrid story is shielded and never at risk', () => {
  const s = scenario('HYBRID', PROFILES.government_archive, 15, 3)
  const c = assessRules('HYBRID', PROFILES.government_archive, 15, 3)
  for (const year of [0.3, 5, 15, 40]) {
    const g = ghostState(s, c, year)
    assert.equal(g.atRisk, false)
    if (g.storedFraction > 0) assert.equal(archiveLook(g), 'shielded')
  }
  assert.equal(phaseAt(s, c, 20), 'horizon_shielded')
  assert.match(ghostState(s, c, 20).caption, /not a guarantee/)
})

test('expired data is shown as expired, not at risk', () => {
  const s = scenario('CLASSICAL', PROFILES.payment_records, 15, 10)
  const c = assessRules('CLASSICAL', PROFILES.payment_records, 15, 10)
  assert.equal(phaseAt(s, c, 8), 'storage_expired')
  const g = ghostState(s, c, 16)
  assert.equal(g.phase, 'horizon_expired')
  assert.equal(archiveLook(g), 'expired')
})

test('captions never claim quantum safety, unbreakability or performed decryption', () => {
  const kinds = ['CLASSICAL', 'HYBRID', 'NOT_VERIFIED']
  for (const kind of kinds) {
    for (const p of Object.values(PROFILES)) {
      const s = scenario(kind, p, 15, 3)
      const c = assessRules(kind, p, 15, 3)
      for (let year = 0; year <= s.endYear; year += 1) {
        const text = ghostState(s, c, year).caption
        assert.ok(!/quantum[- ]safe|unbreakable|was decrypted|decrypted the|guarantees? (absolute|complete)/i.test(text), text)
      }
    }
  }
})

test('Mosca text and timeline markers', () => {
  const s = scenario('CLASSICAL', PROFILES.payment_records, 15, 10)
  assert.deepEqual(
    { holds: moscaText(s).holds, expression: moscaText(s).expression },
    { holds: true, expression: '7 + 10 > 15' }
  )
  const t = scenario('CLASSICAL', PROFILES.session_telemetry, 15, 3)
  assert.equal(moscaText(t).expression, '0 + 3 ≤ 15')
  const marks = previewMarkers(scenario('CLASSICAL', PROFILES.health_records, 15, 3))
  assert.equal(marks.find((m) => m.id === 'migration_window_expires').year, 28)
  const years = marks.map((m) => m.year)
  assert.deepEqual(years, [...years].sort((a, b) => a - b))
})

test('profile catalogue validation', () => {
  const ok = validateProfiles({ mode: 'EDUCATIONAL_SIMULATION', profiles: Object.values(PROFILES) })
  assert.equal(ok.ok, true)
  assert.equal(ok.profiles.length, 5)
  const bad = validateProfiles({ mode: 'EDUCATIONAL_SIMULATION', profiles: [{ id: 'x', label: 'x', sensitivity: 'EXTREME', confidentiality_years: 1 }] })
  assert.equal(bad.ok, false)
  assert.equal(validateProfiles({ mode: 'LIVE', profiles: Object.values(PROFILES) }).ok, false)
})

// BaseAgent's real event pattern for three contradicted attempts.
function exhaustedEvents() {
  const events = [{ stage: 'INPUT_GUARDRAIL', decision: 'ALLOWED', reason: 'ok' }]
  for (const n of [1, 2, 3]) {
    events.push(
      { stage: 'LLM_EXECUTION', decision: 'STARTED', reason: `Model attempt ${n}.` },
      { stage: 'EVIDENCE_VALIDATION', decision: 'BLOCKED', reason: 'HNDL classification contradicts the evidence and parameters.' },
      { stage: 'CORRECTIVE_RETRY', decision: 'REQUIRED', reason: 'EVIDENCE_CONTRADICTION' },
    )
  }
  events.push(
    { stage: 'FALLBACK', decision: 'STARTED', reason: 'Model attempts exhausted.' },
    { stage: 'FALLBACK', decision: 'COMPLETED', reason: 'ok' },
  )
  return events
}

test('analyst summary: three attempts are two retries, and the last retry event is marked limit reached', () => {
  const sum = analystSummary({ mode: 'DETERMINISTIC_FALLBACK', attempts: 3, security_events: exhaustedEvents() })
  assert.equal(sum.mode, ANALYST_MODES.DETERMINISTIC_FALLBACK)
  assert.equal(sum.attempts, 3)
  assert.equal(sum.retries, 2)
  assert.equal(sum.blocked, 3)
  assert.equal(sum.fallbackUsed, true)
  const retryEvents = sum.events.filter((e) => e.stage === 'CORRECTIVE_RETRY')
  assert.equal(retryEvents.length, 3)
  assert.deepEqual(retryEvents.map((e) => e.limitReached), [false, false, true])
})

test('analyst summary: a first-attempt success has no retries', () => {
  const sum = analystSummary({
    mode: 'LIVE_LOCAL_LLM',
    attempts: 1,
    security_events: [
      { stage: 'LLM_EXECUTION', decision: 'STARTED', reason: 'Model attempt 1.' },
      { stage: 'LLM_EXECUTION', decision: 'COMPLETED', reason: 'ok' },
    ],
  })
  assert.equal(sum.retries, 0)
  assert.equal(sum.fallbackUsed, false)
})

test('confidentiality boundary: x = z is stated as a boundary, not as "before" the horizon', () => {
  const eq = confidentialityComparison(scenario('CLASSICAL', PROFILES.product_designs, 15, 0))
  assert.equal(eq.relation, '=')
  assert.equal(eq.exposed, false)
  assert.match(eq.text, /x = z = 15/)
  assert.match(eq.text, /boundary/)
  assert.equal(confidentialityComparison(scenario('CLASSICAL', PROFILES.health_records, 15, 3)).relation, '>')
  assert.equal(confidentialityComparison(scenario('CLASSICAL', PROFILES.payment_records, 15, 3)).relation, '<')
  // The x = z rule result agrees: not exposed.
  assert.equal(assessRules('CLASSICAL', PROFILES.product_designs, 15, 0).harvest_exposure, 'EXPIRES_BEFORE_HORIZON')
  assert.equal(EXPOSURE.EXPIRES_BEFORE_HORIZON.label, 'Expires by the horizon')
  assert.match(EXPOSURE.EXPIRES_BEFORE_HORIZON.text, /no later than/)
  assert.doesNotMatch(EXPOSURE.EXPIRES_BEFORE_HORIZON.text, /before the assumed horizon/)
})

test('provenance: evidence, hypothetical harvesting and future outcomes are distinguished', () => {
  const s = scenario('CLASSICAL', PROFILES.health_records, 15, 3)
  const c = assessRules('CLASSICAL', PROFILES.health_records, 15, 3)
  assert.equal(phaseProvenance(ghostState(s, c, 0.2).phase), 'HARVEST')
  assert.equal(phaseProvenance(ghostState(s, c, 5).phase), 'HARVEST')
  assert.equal(phaseProvenance(ghostState(s, c, 15).phase), 'FUTURE')
  const r = scenario('NOT_VERIFIED', PROFILES.health_records, 15, 3)
  const rc = assessRules('NOT_VERIFIED', PROFILES.health_records, 15, 3)
  assert.equal(phaseProvenance(ghostState(r, rc, 0).phase), 'EVIDENCE')
  assert.equal(phaseProvenance('idle'), null)
  // "Recorded" is reserved for the real session; hypothetical captions say "harvested".
  for (const [phase, caption] of Object.entries(PHASE_CAPTIONS)) {
    if (PHASE_PROVENANCE[phase] !== 'EVIDENCE') assert.doesNotMatch(caption, /recorded ciphertext|records the/i, phase)
    if (PHASE_PROVENANCE[phase] === 'HARVEST' || PHASE_PROVENANCE[phase] === 'FUTURE') assert.match(caption, /^Hypothetical/, phase)
  }
})

test('rejected session markers never imply an established session or harvesting', () => {
  const marks = previewMarkers(scenario('NOT_VERIFIED', PROFILES.health_records, 15, 3))
  assert.equal(marks.find((m) => m.id === 'today_session').label, 'Today: lab TLS connection rejected')
  assert.equal(marks.find((m) => m.id === 'harvest').kind, 'NOT_APPLICABLE')
  assert.ok(marks.every((m) => !/harvested/i.test(m.label)))
  const ok = previewMarkers(scenario('CLASSICAL', PROFILES.health_records, 15, 3))
  assert.equal(ok.find((m) => m.id === 'harvest').label, 'Hypothetical: ciphertext harvested')
})

test('network Ghost harvests only during a verified connection\u2019s application-data stage', () => {
  assert.equal(networkGhost({ enabled: false, verdict: 'VERIFIED_CONNECTION', stageId: 'data' }), null)
  assert.deepEqual(networkGhost({ enabled: true, verdict: 'VERIFIED_CONNECTION', stageId: 'data' }), { harvesting: true, rejected: false })
  assert.deepEqual(networkGhost({ enabled: true, verdict: 'VERIFIED_CONNECTION', stageId: 'key_fuse' }), { harvesting: false, rejected: false })
  for (const verdict of ['EXPECTED_REJECTION', 'UNEXPECTED_ACCEPTANCE', 'UNEXPECTED_REJECTION', 'INCOMPLETE_EVIDENCE']) {
    for (const stageId of ['intro', 'data', 'reject_ca', 'summary', null]) {
      const g = networkGhost({ enabled: true, verdict, stageId })
      assert.equal(g.harvesting, false, `${verdict}/${stageId}`)
      assert.equal(g.rejected, true)
    }
  }
  assert.deepEqual(networkGhost({ enabled: true, verdict: null, stageId: null }), { harvesting: false, rejected: false })
})

test('story clock plays the present slowly, then years faster', () => {
  assert.ok(yearRate(0.2) < yearRate(5))
})
