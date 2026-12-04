/**
 * Live verification of all 18 TLS experiment × authentication combinations.
 *
 * Unlike the unit tests, this script calls the REAL backend (real OpenSSL
 * experiments, real audit log) and feeds every actual response through the
 * Network Visualizer's own model: validation, evidence derivation, timeline,
 * render frames and audit-reference checking. It proves the visualizer's
 * interpretation matches what the backend really returns.
 *
 * Usage (backend running on port 8000):
 *     npm.cmd run test:live
 *
 * Experiments run one after another because the laboratory runs a single
 * OpenSSL experiment at a time. Results are written to
 * live-matrix-results.json next to this file (derived summaries only, no raw
 * responses). Exit code is 1 if any check fails.
 */

import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import {
  AUTH_PROFILES,
  EXPERIMENTS,
  KEY_NOT_VERIFIED_REJECTED,
  buildTimeline,
  checkAuditEvent,
  deriveEvidence,
  filterCatalog,
  frameAt,
  validateTlsResult,
} from '../../src/components/NetworkVisualizer/vizModel.js'

const BASE = process.env.QV_BACKEND_URL || 'http://127.0.0.1:8000'
const PROGRESS = [0, 0.5, 1]

async function api(path, options) {
  const response = await fetch(`${BASE}${path}`, options)
  let body = null
  try { body = await response.json() } catch { /* non-JSON body */ }
  return { status: response.status, body }
}

function evaluate(experiment, authentication, raw, auditResponse) {
  const checks = {}
  const check = (name, condition) => { checks[name] = Boolean(condition) }

  const validation = validateTlsResult(raw, { experiment, authentication })
  check('response_valid', validation.ok)
  if (!validation.ok) return { checks, errors: validation.errors }

  const connectedExpected = EXPERIMENTS[experiment].expectedOutcome === 'CONNECTED'
  const view = deriveEvidence(raw)
  const timeline = buildTimeline(view)
  const ids = timeline.map((s) => s.id)

  check('derived_from_response',
    view.experiment === experiment && view.profileId === authentication)
  check('verdict',
    view.verdict === (connectedExpected ? 'VERIFIED_CONNECTION' : 'EXPECTED_REJECTION'))
  check('test_passed', view.testPassed === true)
  check('key_classification',
    connectedExpected
      ? view.keyEstablishment === (experiment === 'classical' ? 'CLASSICAL' : 'HYBRID')
      : view.keyEstablishment === 'NOT_ESTABLISHED')
  check('auth_type_matches_profile',
    view.authentication.configuredType === AUTH_PROFILES[authentication].type)
  check('auth_verified_only_when_connected',
    view.authentication.verified === connectedExpected)
  check('components_separate',
    connectedExpected
      ? view.components.x25519.status === 'NEGOTIATED'
        && view.components.authentication.status === 'VERIFIED'
        && view.components.data.status === 'PROTECTED'
        && view.components.mlkem.status === (experiment === 'hybrid' ? 'NEGOTIATED' : 'NOT_USED')
      : view.components.x25519.detail === KEY_NOT_VERIFIED_REJECTED
        && view.components.data.status === 'NOT_SHOWN')
  check('data_stage_only_if_verified', ids.includes('data') === connectedExpected)
  check('hybrid_fusion_only_for_hybrid', ids.includes('key_fuse') === (experiment === 'hybrid'))

  if (!connectedExpected) {
    const reject = timeline.find((s) => s.kind === 'reject')
    check('rejection_wording', reject && reject.explanation.includes(KEY_NOT_VERIFIED_REJECTED))
    check('no_inferred_certificate_stage', !ids.includes('auth_cert'))
  }

  // Frame-level guarantees for every stage and a spread of progress values.
  let dataOnlyInDataStage = true
  let rejectedNeverShowsData = true
  let rejectedNeverShowsToken = true
  const dataIndex = ids.indexOf('data')
  for (let i = 0; i < timeline.length; i += 1) {
    for (const p of PROGRESS) {
      const f = frameAt(timeline, view, i, p)
      if (f.data.active !== (i === dataIndex)) dataOnlyInDataStage = false
      if (!connectedExpected && (f.data.active || f.secured > 0 || f.fuse > 0)) {
        rejectedNeverShowsData = false
      }
      if (!connectedExpected && (f.auth.kind !== null || f.auth.token > 0)) {
        rejectedNeverShowsToken = false
      }
    }
  }
  check('frames_data_only_in_data_stage', dataOnlyInDataStage)
  check('frames_rejected_never_show_data', rejectedNeverShowsData)
  check('frames_rejected_never_show_token', rejectedNeverShowsToken)

  const text = [view.posture, ...timeline.map((s) => `${s.title} ${s.explanation}`)].join(' ')
  check('no_quantum_safe_claim', !/quantum[- ]safe/i.test(text))
  if (connectedExpected && AUTH_PROFILES[authentication].type === 'CLASSICAL' && experiment === 'hybrid') {
    check('hybrid_with_classical_auth_not_fully_pq', /not fully post-quantum/.test(view.posture))
  }

  const audit = checkAuditEvent(auditResponse.body?.event, {
    logId: raw.audit_log_id,
    eventType: 'TLS_SECURITY_EXPERIMENT',
    outcome: 'SUCCESS',
  })
  check('audit_reference_verified', auditResponse.status === 200 && audit.ok)

  return {
    checks,
    summary: {
      verdict: view.verdict,
      keyEstablishment: view.keyEstablishment,
      authentication: `${view.authentication.label} (${view.authentication.configuredType})`,
      stages: ids,
    },
  }
}

async function main() {
  console.log(`Backend: ${BASE}`)

  const catalogResponse = await api('/crypto/tls/experiments')
  const catalog = filterCatalog(catalogResponse.body)
  if (!catalog.ok) {
    console.error('Catalogue unavailable or unrecognised:', catalog.errors.join(' '))
    process.exit(1)
  }
  console.log(
    `Catalogue: ${catalog.experiments.length} experiments × ${catalog.profiles.length} profiles ` +
    `= ${catalog.experiments.length * catalog.profiles.length} combinations\n`
  )

  const results = []

  for (const profile of catalog.profiles) {
    for (const experiment of catalog.experiments) {
      const started = Date.now()
      let record

      try {
        const response = await api('/crypto/tls/experiment', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ experiment, authentication: profile.id }),
        })

        if (response.status !== 200 || !response.body) {
          record = {
            authentication: profile.id,
            experiment,
            passed: false,
            checks: { http_200: false },
            error: `HTTP ${response.status}`,
          }
        } else {
          const raw = response.body
          const auditResponse = raw.audit_log_id
            ? await api(`/audit/events/${encodeURIComponent(raw.audit_log_id)}`)
            : { status: 0, body: null }
          const evaluation = evaluate(experiment, profile.id, raw, auditResponse)
          record = {
            authentication: profile.id,
            experiment,
            outcome: raw.actual_outcome,
            ...evaluation,
          }
          record.passed = Object.values(record.checks).every(Boolean)
        }
      } catch (err) {
        record = {
          authentication: profile.id,
          experiment,
          passed: false,
          checks: {},
          error: `${err?.name || 'Error'}: ${err?.message || 'request failed'}`,
        }
      }

      record.ms = Date.now() - started
      results.push(record)

      const failed = Object.entries(record.checks).filter(([, ok]) => !ok).map(([name]) => name)
      console.log(
        `${record.passed ? 'PASS' : 'FAIL'}  ${profile.id.padEnd(11)} ${experiment.padEnd(19)} ` +
        `${String(record.outcome ?? record.error ?? '').padEnd(20)} ${record.ms} ms` +
        (failed.length ? `\n      failed: ${failed.join(', ')}` : '')
      )
    }
  }

  const passedCombos = results.filter((r) => r.passed).length
  const totalChecks = results.reduce((n, r) => n + Object.keys(r.checks).length, 0)
  const passedChecks = results.reduce((n, r) => n + Object.values(r.checks).filter(Boolean).length, 0)

  console.log('\n' + '='.repeat(60))
  console.log(`COMBINATIONS PASSED: ${passedCombos}/${results.length}`)
  console.log(`INDIVIDUAL CHECKS PASSED: ${passedChecks}/${totalChecks}`)
  console.log('='.repeat(60))

  const outPath = fileURLToPath(new URL('./live-matrix-results.json', import.meta.url))
  writeFileSync(
    outPath,
    JSON.stringify({
      generated_at: new Date().toISOString(),
      backend: BASE,
      combinations: results.length,
      combinations_passed: passedCombos,
      checks: totalChecks,
      checks_passed: passedChecks,
      results,
    }, null, 2),
    'utf8'
  )
  console.log(`Results saved to ${outPath}`)

  if (passedCombos !== results.length || results.length === 0) process.exitCode = 1
}

main().catch((err) => {
  console.error('Live matrix aborted:', err)
  process.exit(1)
})
