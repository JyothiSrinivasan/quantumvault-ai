/**
 * Step 30B live integration check (real backend on port 8000).
 *
 * Calls every Step 30A endpoint used by the new pages and feeds each REAL
 * response through the same validators the UI uses. Also verifies every
 * audit reference through the read-only audit API.
 *
 * Usage:  npm.cmd run test:live:30b
 * Output: live-step30b-results.json next to this file (derived summaries
 *         only, no raw responses). Exit code 1 if any check fails.
 *
 * HNDL runs use analyst "rules" so the script does not depend on Ollama;
 * the LLM path is covered by the backend tests and the browser checklist.
 */

import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import {
  TAMPER_ORDER, validateNonce, validateRegionSizes, validateReplay, validateTamper,
} from '../../src/components/SecurityLab/securityModel.js'
import { validateHndl, validateProfiles } from '../../src/components/QuantumGhost/hndlModel.js'
import { checkAuditEvent, validateTlsResult } from '../../src/components/NetworkVisualizer/vizModel.js'

const BASE = process.env.QV_BACKEND_URL || 'http://127.0.0.1:8000'

async function api(path, body) {
  const res = await fetch(`${BASE}${path}`, body === undefined
    ? {}
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  let data = null
  try { data = await res.json() } catch { /* non-JSON */ }
  return { status: res.status, data }
}

const results = []
function record(name, checks, extra = {}) {
  const passed = Object.values(checks).every(Boolean)
  results.push({ name, passed, checks, ...extra })
  const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k)
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}${failed.length ? `\n      failed: ${failed.join(', ')}` : ''}`)
}

async function auditOk(logId, eventType, outcome) {
  const r = await api(`/audit/events/${encodeURIComponent(logId)}`)
  return r.status === 200 && checkAuditEvent(r.data?.event, { logId, eventType, outcome }).ok
}

async function main() {
  console.log(`Backend: ${BASE}\n`)

  // Replay
  {
    const r = await api('/crypto/replay-demo', {})
    const v = r.status === 200 ? validateReplay(r.data) : { ok: false, errors: [`HTTP ${r.status}`] }
    record('replay protection', {
      http_200: r.status === 200,
      validates: v.ok,
      all_checks_matched: r.data?.all_checks_matched === true,
      seven_steps: r.data?.steps?.length === 7,
      audit: r.status === 200 && await auditOk(r.data.audit_log_id, 'CRYPTO_SECURITY_EXPERIMENT', r.data.status),
    }, { errors: v.errors })
  }

  // Nonce reuse
  for (const pair of ['payments', 'telemetry']) {
    const r = await api('/crypto/nonce-reuse-demo', { pair_id: pair })
    const v = r.status === 200 ? validateNonce(r.data) : { ok: false, errors: [`HTTP ${r.status}`], browser: null }
    record(`nonce reuse · ${pair}`, {
      http_200: r.status === 200,
      validates: v.ok,
      browser_relation: v.browser?.relationHolds === true,
      browser_recovery: v.browser?.recoveredMatchesB === true,
      audit: r.status === 200 && await auditOk(r.data.audit_log_id, 'CRYPTO_SECURITY_EXPERIMENT', r.data.status),
    }, { errors: v.errors })
  }

  // Tampering: every region at its first and last byte
  const catalog = await api('/crypto/security-experiments')
  const sizes = catalog.data?.tamper_region_sizes_bytes
  record('security experiment catalogue', { http_200: catalog.status === 200, region_sizes_valid: validateRegionSizes(sizes) })
  if (validateRegionSizes(sizes)) {
    for (const target of TAMPER_ORDER) {
      for (const byteIndex of [0, sizes[target] - 1]) {
        const r = await api('/crypto/tamper-demo', { target, byte_index: byteIndex })
        const v = r.status === 200 ? validateTamper(r.data, { target, byteIndex }) : { ok: false, errors: [`HTTP ${r.status}`] }
        record(`tamper · ${target} byte ${byteIndex}`, {
          http_200: r.status === 200,
          validates: v.ok,
          detected: r.data?.tampering_detected === true,
          no_plaintext: r.data?.plaintext_returned === false,
          audit: r.status === 200 && await auditOk(r.data.audit_log_id, 'CRYPTO_SECURITY_EXPERIMENT', r.data.status),
        }, { errors: v.errors })
      }
    }
    const bad = await api('/crypto/tamper-demo', { target: 'nonce', byte_index: sizes.nonce })
    record('tamper · out-of-range index rejected', { http_422: bad.status === 422 })
  }

  // HNDL
  const profiles = await api('/agents/threat-analyst/hndl/profiles')
  const pv = validateProfiles(profiles.data)
  record('HNDL profiles', { http_200: profiles.status === 200, validates: pv.ok, five_profiles: pv.profiles.length === 5 })

  const cases = [
    { name: 'classical RSA', experiment: 'classical', authentication: 'rsa', expect: 'EXPOSED_BEFORE_EXPIRY', harvest: 'HYPOTHETICAL' },
    { name: 'hybrid ML-DSA-65', experiment: 'hybrid', authentication: 'mldsa65', expect: 'MITIGATED_BY_HYBRID', harvest: 'HYPOTHETICAL' },
    { name: 'rejected untrusted CA', experiment: 'untrusted_ca', authentication: 'ecdsa_p256', expect: 'NO_SESSION_ESTABLISHED', harvest: 'NOT_APPLICABLE' },
  ]
  for (const c of cases) {
    const tls = await api('/crypto/tls/experiment', { experiment: c.experiment, authentication: c.authentication })
    const tlsOk = tls.status === 200 && validateTlsResult(tls.data, { experiment: c.experiment, authentication: c.authentication }).ok
    if (!tlsOk) { record(`HNDL · ${c.name}`, { tls_valid: false }); continue }
    const requested = {
      tlsAuditLogId: tls.data.audit_log_id, profileId: 'health_records', horizon: 15, migration: 3, analyst: 'rules',
    }
    const h = await api('/agents/threat-analyst/hndl', {
      tls_audit_log_id: requested.tlsAuditLogId, data_profile: 'health_records',
      quantum_horizon_years: 15, migration_years: 3, analyst: 'rules',
    })
    const v = h.status === 200 ? validateHndl(h.data, requested) : { ok: false, errors: [`HTTP ${h.status}`] }
    record(`HNDL · ${c.name}`, {
      tls_valid: true,
      http_200: h.status === 200,
      validates: v.ok,
      exposure: h.data?.classification?.harvest_exposure === c.expect,
      harvest_point: h.data?.timeline?.find((p) => p.id === 'harvest')?.kind === c.harvest,
      audit: h.status === 200 && await auditOk(h.data.audit_log_id, 'HNDL_SIMULATION', 'SUCCESS'),
    }, { errors: v.errors })
  }

  const missing = await api('/agents/threat-analyst/hndl', {
    tls_audit_log_id: '00000000-0000-4000-8000-000000000000', data_profile: 'health_records',
    quantum_horizon_years: 15, migration_years: 3, analyst: 'rules',
  })
  record('HNDL · unknown audit reference rejected', { http_404: missing.status === 404 })

  const passed = results.filter((r) => r.passed).length
  const checks = results.reduce((n, r) => n + Object.keys(r.checks).length, 0)
  const checksPassed = results.reduce((n, r) => n + Object.values(r.checks).filter(Boolean).length, 0)
  console.log('\n' + '='.repeat(60))
  console.log(`SCENARIOS PASSED: ${passed}/${results.length}`)
  console.log(`INDIVIDUAL CHECKS PASSED: ${checksPassed}/${checks}`)
  console.log('='.repeat(60))

  const out = fileURLToPath(new URL('./live-step30b-results.json', import.meta.url))
  writeFileSync(out, JSON.stringify({
    generated_at: new Date().toISOString(), backend: BASE,
    scenarios: results.length, scenarios_passed: passed, checks, checks_passed: checksPassed, results,
  }, null, 2), 'utf8')
  console.log(`Results saved to ${out}`)
  if (passed !== results.length) process.exitCode = 1
}

main().catch((err) => { console.error('Live check aborted:', err); process.exit(1) })
