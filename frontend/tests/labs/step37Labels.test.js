// Step 37: honest execution modes, HNDL selector, rejected TLS wording,
// UNSUPPORTED state and benchmark methodology.
// Run: node --test tests/labs/step37Labels.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  DISABLED_ANALYSIS, EXECUTION_MODES, checkpoints, classifyExecution,
} from '../../src/components/AgentLab/agentModel.js'
import {
  ANALYST_DISABLED, ANALYST_MODES, analystModeMeta, analystSummary, defaultAnalyst,
} from '../../src/components/QuantumGhost/hndlModel.js'
import { tunnelModel } from '../../src/components/TlsLab/tlsModel.js'
import { isUnsupported, unsupportedMessage } from '../../src/api/labStatus.js'
import { BENCHMARK_METHODOLOGY } from '../../src/components/BenchLab/benchModel.js'
import { PROVENANCE } from '../../src/experience/narrativeModel.js'
import { PROVENANCE_META } from '../../src/components/Reports/reportModel.js'

const read = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), 'utf8')
const summary = (model_inference, extra = {}) => ({ fallback_used: true, security_event_count: 3, model_inference, ...extra })

test('case 1: live local LLM inference completed and validated', () => {
  const e = classifyExecution({ status: 'SUCCESS', mode: 'LIVE_LOCAL_LLM', attempts: 1,
    security_events_summary: { fallback_used: false, model_inference: 'ATTEMPTED' } })
  assert.equal(e.label, EXECUTION_MODES.LIVE_LOCAL_LLM.label)
  assert.equal(e.kind, 'verified')
})

test('case 2: model attempted, deterministic fallback required', () => {
  const e = classifyExecution({ status: 'SUCCESS', mode: 'DETERMINISTIC_FALLBACK', attempts: 3, security_events_summary: summary('ATTEMPTED') })
  assert.equal(e.label, 'Deterministic fallback')
  assert.equal(e.reason, 'MODEL_REJECTED')
  const model = checkpoints('crypto_analyst', { status: 'SUCCESS', mode: 'DETERMINISTIC_FALLBACK', attempts: 3, security_events_summary: summary('ATTEMPTED') })
    .find((c) => c.id === 'model')
  assert.match(model.text, /No validated model output after 3 attempt/)
})

test('case 3: live inference disabled by deployment is not a failed model', () => {
  const data = { status: 'SUCCESS', mode: 'DETERMINISTIC_FALLBACK', attempts: 0, security_events_summary: summary('DISABLED_BY_DEPLOYMENT') }
  const e = classifyExecution(data)
  assert.equal(e.label, 'Deterministic analysis — live model disabled on this deployment')
  assert.equal(e.text, 'No live model inference was attempted. Validated deterministic rules produced this analysis from recorded evidence.')
  assert.equal(e.label, DISABLED_ANALYSIS.label)
  assert.notEqual(e.kind, 'warning')
  const cps = checkpoints('crypto_analyst', data)
  const text = cps.map((c) => c.text).join(' ')
  assert.doesNotMatch(text, /rejected or unavailable|No validated model output after 0/)
  assert.match(cps.find((c) => c.id === 'model').text, /Not attempted: live model inference is disabled/)
})

test('case 4: rules-only analysis explicitly selected (HNDL)', () => {
  assert.equal(analystModeMeta({ mode: 'RULES_ONLY', model_inference: 'NOT_REQUESTED' }), ANALYST_MODES.RULES_ONLY)
  assert.equal(analystModeMeta({ mode: 'DETERMINISTIC_FALLBACK', model_inference: 'DISABLED_BY_DEPLOYMENT' }), ANALYST_DISABLED)
  assert.equal(analystModeMeta({ mode: 'DETERMINISTIC_FALLBACK', model_inference: 'ATTEMPTED' }), ANALYST_MODES.DETERMINISTIC_FALLBACK)
  const sum = analystSummary({ mode: 'DETERMINISTIC_FALLBACK', model_inference: 'DISABLED_BY_DEPLOYMENT', attempts: 0, security_events: [] })
  assert.equal(sum.liveModelDisabled, true)
  assert.equal(sum.mode.label, 'Deterministic analysis — live model disabled on this deployment')
})

test('historical records: neutral wording when the reason is unknown; skipped stays skipped', () => {
  const old = classifyExecution({ status: 'SUCCESS', mode: 'DETERMINISTIC_FALLBACK', attempts: 0,
    security_events_summary: { fallback_used: true } })
  assert.equal(old.label, 'Deterministic analysis')
  assert.match(old.text, /does not state whether a live model was attempted/)
  const oldAttempted = classifyExecution({ status: 'SUCCESS', mode: 'DETERMINISTIC_FALLBACK', attempts: 2,
    security_events_summary: { fallback_used: true } })
  assert.equal(oldAttempted.label, 'Deterministic fallback')
  const skipped = classifyExecution({ status: 'SKIPPED', mode: 'INSUFFICIENT_EVIDENCE', attempts: 0 })
  assert.equal(skipped.label, 'Skipped execution')
  // Inconsistency detection is unchanged.
  assert.equal(classifyExecution({ status: 'SUCCESS', mode: 'DETERMINISTIC_FALLBACK', security_events_summary: { fallback_used: false, model_inference: 'DISABLED_BY_DEPLOYMENT' } }).mode, 'INCONSISTENT')
})

test('provenance labels exist for disabled inference in experience and reports', () => {
  assert.match(PROVENANCE.DETERMINISTIC_DISABLED.label, /live model disabled/)
  assert.match(PROVENANCE_META.AI_DETERMINISTIC_LIVE_MODEL_DISABLED.label, /live model disabled/)
  const archive = read('components/ReportsLab/archiveModel.js')
  assert.match(archive, /AI_DETERMINISTIC_LIVE_MODEL_DISABLED: 'ai_disabled'/)
  assert.match(read('pages/MigrationPage.jsx'), /\{classifyExecution\(result\)\.label\}/)
})

test('public-mode HNDL selector: rules by default, live LLM unavailable', () => {
  assert.equal(defaultAnalyst(false), 'rules')
  assert.equal(defaultAnalyst(true), 'llm')
  assert.equal(defaultAnalyst(null), 'llm')
  const hndl = read('pages/HndlPage.jsx')
  assert.match(hndl, /disabled=\{liveModelEnabled === false\}/)
  assert.match(hndl, /if \(!enabled\) setAnalyst\(defaultAnalyst\(false\)\)/)
  const panels = read('experience/ChapterPanels.jsx')
  assert.match(panels, /<option value="llm" disabled=\{liveModelEnabled === false\}>/)
  const page = read('pages/ExperiencePage.jsx')
  assert.match(page, /setHndlParams\(\(p\) => \(\{ \.\.\.p, analyst: defaultAnalyst\(false\) \}\)\)/)
})

test('rejected TLS never shows an established key exchange or application data', () => {
  const rejected = tunnelModel({
    actual_outcome: 'UNTRUSTED_CA', expected_outcome: 'UNTRUSTED_CA', test_passed: true,
    client_group: 'X25519MLKEM768', server_group: 'X25519MLKEM768',
    evidence: { negotiated_group: 'X25519MLKEM768', certificate_verified: false, http_status: null },
  })
  assert.equal(rejected.verdict, 'REJECTED')
  assert.equal(rejected.keyEstablishment.kind, 'NOT_ESTABLISHED')
  assert.match(rejected.keyEstablishment.label, /Not established — connection rejected/)
  assert.equal(rejected.observedGroup, 'X25519MLKEM768') // diagnostic evidence kept, labelled separately
  assert.equal(rejected.offeredGroup, 'X25519MLKEM768')
  assert.equal(rejected.showAppData, false)
  // The key-share playback strands keep their offered-group appearance (visual unchanged).
  assert.equal(rejected.strandKind, 'HYBRID')
  assert.match(read('components/TlsLab/TlsTunnel.jsx'), /const hybrid = \(model\.strandKind \?\? model\.keyEstablishment\?\.kind\) === 'HYBRID'/)

  const verified = tunnelModel({
    actual_outcome: 'CONNECTED', expected_outcome: 'CONNECTED', test_passed: true,
    evidence: { negotiated_group: 'X25519MLKEM768', certificate_verified: true, http_status: 200 },
  })
  assert.equal(verified.keyEstablishment.kind, 'HYBRID')
  assert.equal(verified.observedGroup, null)
  assert.equal(verified.showAppData, true)
  assert.match(read('components/TlsLab/TlsTunnel.jsx'), /diagnostic only, not a verified key exchange/)
})

test('UNSUPPORTED is shown as unsupported, not as a failed experiment or rejection', () => {
  const err = { status: 503, detail: { outcome: 'UNSUPPORTED', reason: 'This experiment requires OpenSSL 3.5 or newer.' } }
  assert.equal(isUnsupported(err), true)
  assert.match(unsupportedMessage(err), /^Unsupported on this server \(not a security rejection\): This experiment requires OpenSSL 3\.5/)
  assert.match(unsupportedMessage(err, { migration: true }), /your approval is unchanged/)
  assert.equal(unsupportedMessage({ status: 503, detail: 'busy' }), null)
  assert.equal(unsupportedMessage({ status: 500 }), null)
  assert.match(read('pages/TLSLabPage.jsx'), /unsupportedMessage\(err\) \|\|/)
  assert.match(read('pages/MigrationPage.jsx'), /unsupportedMessage\(err, \{ migration: true \}\) \|\|/)
})

test('benchmark methodology disclosure and no stale Performance Analyst claim', () => {
  for (const phrase of [/actual timings of local cryptographic experiments/, /not isolated TLS handshake latency/,
    /hardware, operating system, system load, Python/, /different operation\s+structures/, /matching parameters and verified results/]) {
    assert.match(BENCHMARK_METHODOLOGY, phrase)
  }
  const page = read('pages/BenchmarkPage.jsx')
  assert.match(page, /\{BENCHMARK_METHODOLOGY\}/)
  assert.doesNotMatch(page, /will be\s+introduced in the next agent milestone/)
})
