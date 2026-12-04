/**
 * Step 30B — Security Experiments Lab model tests.
 * Run: npm.cmd test
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  REPLAY_POINTS,
  base64ToBytes,
  nonceColumns,
  pointOnRoute,
  replayStepView,
  tamperCells,
  validateNonce,
  validateRegionSizes,
  validateReplay,
  validateTamper,
  xorBytes,
} from '../../src/components/SecurityLab/securityModel.js'

const UUID = '3f2b6c1e-8a4d-4f0e-9b7a-1c2d3e4f5a6b'

// ─── Replay fixture (same shape as POST /crypto/replay-demo) ─────────────────
function replayFixture() {
  const fp = (n) => n.toString(16).padStart(16, '0')
  const step = (i, kind, actor, seq, fpN, guard, aead, decision, expected, age = 0) => ({
    step: i, kind, actor, action: `action ${i}`, sequence: seq,
    ciphertext_fingerprint: fp(fpN), receiver_clock_offset_s: i, message_age_s: age,
    replay_guard_enabled: guard, aead_valid: aead, decision,
    accepted: decision.startsWith('ACCEPTED'), expected_decision: expected,
    matches_expected: decision === expected, explanation: `why ${i}`,
  })
  return {
    status: 'SUCCESS', mode: 'LIVE_LOCAL_SECURITY_EXPERIMENT', audit_log_id: UUID,
    experiment: 'replay_protection', layer: 'APPLICATION_MESSAGE', algorithm: 'AES-256-GCM',
    freshness_window_seconds: 30, virtual_clock: true,
    steps: [
      step(1, 'deliver', 'Sender', 1, 1, true, true, 'ACCEPTED', 'ACCEPTED'),
      step(2, 'deliver', 'Sender', 2, 2, true, true, 'ACCEPTED', 'ACCEPTED'),
      step(3, 'replay', 'Attacker', 2, 2, true, true, 'REJECTED_DUPLICATE', 'REJECTED_DUPLICATE', 4),
      step(4, 'replay_unprotected', 'Attacker', 2, 2, false, true, 'ACCEPTED_NO_REPLAY_CHECK', 'ACCEPTED_NO_REPLAY_CHECK', 4),
      step(5, 'forge_sequence', 'Attacker', 99, 2, true, false, 'REJECTED_AUTHENTICATION', 'REJECTED_AUTHENTICATION', 4),
      step(6, 'deliver', 'Sender', 3, 3, true, true, 'ACCEPTED', 'ACCEPTED'),
      step(7, 'delayed', 'Network', 4, 4, true, true, 'REJECTED_STALE', 'REJECTED_STALE', 120),
    ],
    replay_identical_ciphertext: true,
    all_checks_matched: true,
    tls_distinction: 'Application-level. This experiment did not run TLS.',
    limitations: 'Request scoped.',
  }
}

test('replay: a genuine backend response validates', () => {
  const r = validateReplay(replayFixture())
  assert.equal(r.ok, true, r.errors.join(' '))
})

test('replay: an accepted flag that contradicts the decision is rejected', () => {
  const raw = replayFixture()
  raw.steps[2].accepted = true
  assert.equal(validateReplay(raw).ok, false)
})

test('replay: a valid tag paired with an authentication rejection is rejected', () => {
  const raw = replayFixture()
  raw.steps[4].aead_valid = true
  assert.equal(validateReplay(raw).ok, false)
})

test('replay: status SUCCESS with a mismatched step is rejected', () => {
  const raw = replayFixture()
  raw.steps[6].decision = 'ACCEPTED'
  raw.steps[6].accepted = true
  raw.steps[6].matches_expected = false
  assert.equal(validateReplay(raw).ok, false)
})

test('replay: unknown decisions, missing audit id and wrong layer are rejected', () => {
  for (const mutate of [
    (r) => { r.steps[0].decision = 'MAYBE' },
    (r) => { r.audit_log_id = 'x' },
    (r) => { r.layer = 'TLS_RECORD' },
    (r) => { r.mode = 'SIMULATED' },
  ]) {
    const raw = replayFixture()
    mutate(raw)
    assert.equal(validateReplay(raw).ok, false)
  }
})

test('replay: an authentication failure stops the packet at the tag gate', () => {
  const raw = replayFixture()
  const v = replayStepView(raw.steps[4], raw.steps)
  assert.equal(v.stop, 'aead')
  assert.equal(v.aeadGate, 'fail')
  assert.equal(v.guardGate, 'not_reached')
  assert.equal(v.packetTone, 'forged')
  assert.equal(v.route.at(-1), REPLAY_POINTS.aead)
})

test('replay: a duplicate passes the tag gate and stops at the replay guard', () => {
  const raw = replayFixture()
  const v = replayStepView(raw.steps[2], raw.steps)
  assert.equal(v.aeadGate, 'pass')
  assert.equal(v.guardGate, 'fail')
  assert.equal(v.stop, 'guard')
  assert.deepEqual(v.identicalTo, [2, 4, 5])
})

test('replay: the unprotected receiver bypasses the guard', () => {
  const raw = replayFixture()
  const v = replayStepView(raw.steps[3], raw.steps)
  assert.equal(v.guardGate, 'disabled')
  assert.equal(v.stop, 'unprotected')
  // The unprotected receiver does not raise the protected receiver's counter.
  assert.equal(v.highestAccepted, 2)
})

test('replay: the protected receiver counter follows accepted steps only', () => {
  const raw = replayFixture()
  assert.equal(replayStepView(raw.steps[5], raw.steps).highestAccepted, 3)
  assert.equal(replayStepView(raw.steps[6], raw.steps).highestAccepted, 3)
})

test('pointOnRoute interpolates by length and clamps', () => {
  const route = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]
  assert.deepEqual(pointOnRoute(route, 0), { x: 0, y: 0 })
  assert.deepEqual(pointOnRoute(route, 0.5), { x: 10, y: 0 })
  assert.deepEqual(pointOnRoute(route, 1), { x: 10, y: 10 })
  assert.deepEqual(pointOnRoute(route, 2), { x: 10, y: 10 })
})

// ─── Nonce fixture: CTR property (ct = pt XOR keystream) + 16-byte tag ───────
function nonceFixture() {
  const a = 'PAY-0042 transfer INR 50000 to ACC-7781'
  const b = 'PAY-0043 transfer INR 99000 to ACC-1204'
  const ks = Buffer.from(Array.from({ length: a.length }, (_, i) => (i * 37 + 11) & 0xff))
  const pa = Buffer.from(a)
  const pb = Buffer.from(b)
  const ctA = Buffer.concat([Buffer.from(pa.map((x, i) => x ^ ks[i])), Buffer.alloc(16, 1)])
  const ctB = Buffer.concat([Buffer.from(pb.map((x, i) => x ^ ks[i])), Buffer.alloc(16, 2)])
  const xor = Buffer.from(pa.map((x, i) => x ^ pb[i])).toString('hex')
  return {
    status: 'SUCCESS', mode: 'LIVE_LOCAL_SECURITY_EXPERIMENT', audit_log_id: UUID,
    experiment: 'nonce_reuse', algorithm: 'AES-256-GCM', pair_id: 'payments',
    plaintext_a: a, plaintext_b: b, synthetic_data: true,
    nonce_base64: Buffer.alloc(12, 7).toString('base64'),
    ciphertext_a_base64: ctA.toString('base64'),
    ciphertext_b_base64: ctB.toString('base64'),
    compared_bytes: a.length,
    xor_of_ciphertexts_hex: xor,
    xor_of_plaintexts_hex: xor,
    xor_relation_verified: true,
    known_plaintext_recovery_verified: true,
    recovered_plaintext_b: b,
    ledger_detected_reuse: true,
    enforcing_ledger_blocked_reuse: true,
    fresh_nonce_breaks_relation: true,
    all_checks_matched: true,
    authenticity_note: 'Tag forgery is explained here but was not demonstrated.',
    limitations: 'Request scoped.',
  }
}

test('nonce: the browser independently confirms the XOR relation and recovery', () => {
  const r = validateNonce(nonceFixture())
  assert.equal(r.ok, true, r.errors.join(' '))
  assert.deepEqual(r.browser, {
    xorMatchesCiphertexts: true,
    xorMatchesPlaintexts: true,
    relationHolds: true,
    recoveredMatchesB: true,
  })
})

test('nonce: a returned XOR that does not match the ciphertexts is rejected', () => {
  const raw = nonceFixture()
  raw.xor_of_ciphertexts_hex = 'ff' + raw.xor_of_ciphertexts_hex.slice(2)
  assert.equal(validateNonce(raw).ok, false)
})

test('nonce: claiming the relation for ciphertexts made with different nonces is rejected', () => {
  const raw = nonceFixture()
  // Re-encrypt B with a different keystream: the relation must no longer hold.
  const pb = Buffer.from(raw.plaintext_b)
  raw.ciphertext_b_base64 = Buffer.concat([Buffer.from(pb.map((x, i) => x ^ ((i * 91 + 3) & 0xff))), Buffer.alloc(16)]).toString('base64')
  const r = validateNonce(raw)
  assert.equal(r.ok, false)
})

test('nonce: missing synthetic marker, missing caveat and malformed base64 are rejected', () => {
  for (const mutate of [
    (r) => { r.synthetic_data = false },
    (r) => { r.authenticity_note = 'Nonce reuse breaks GCM.' },
    (r) => { r.ciphertext_a_base64 = 'not base64!' },
    (r) => { r.nonce_base64 = Buffer.alloc(8).toString('base64') },
    (r) => { r.fresh_nonce_breaks_relation = false },
  ]) {
    const raw = nonceFixture()
    mutate(raw)
    assert.equal(validateNonce(raw).ok, false)
  }
})

test('nonce: grid columns expose ciphertext bytes, XOR and recovery, never a key', () => {
  const raw = nonceFixture()
  const cols = nonceColumns(raw)
  assert.equal(cols.length, raw.compared_bytes)
  assert.equal(cols.map((c) => c.recovered).join(''), raw.plaintext_b)
  assert.ok(cols.every((c) => /^[0-9a-f]{2}$/.test(c.xor)))
  assert.ok(!('key' in cols[0]) && !('keystream' in cols[0]))
})

test('byte helpers', () => {
  assert.deepEqual(Array.from(base64ToBytes('AQID')), [1, 2, 3])
  assert.equal(base64ToBytes('abc'), null)
  assert.deepEqual(Array.from(xorBytes(new Uint8Array([1, 2, 3]), new Uint8Array([1, 0]))), [0, 2])
})

// ─── Tamper fixture ──────────────────────────────────────────────────────────
const SIZES = { ciphertext: 40, tag: 16, nonce: 12, aad: 22 }

function tamperFixture(target = 'tag', index = 15) {
  return {
    status: 'SUCCESS', mode: 'LIVE_LOCAL_SECURITY_EXPERIMENT', audit_log_id: UUID,
    experiment: 'tampering', algorithm: 'AES-256-GCM',
    message: 'Synthetic transfer INR 50000 to ACC-7781', synthetic_data: true,
    target, byte_index: index, region_size_bytes: SIZES[target], region_sizes_bytes: SIZES,
    bit_flipped: 0, original_byte_hex: '4a', tampered_byte_hex: '4b',
    untampered_decryption_verified: true, tampering_detected: true, plaintext_returned: false,
    error: 'InvalidTag: authentication tag mismatch', all_checks_matched: true,
  }
}

test('tamper: every region validates for a genuine response', () => {
  for (const [target, size] of Object.entries(SIZES)) {
    for (const index of [0, size - 1]) {
      const r = validateTamper(tamperFixture(target, index), { target, byteIndex: index })
      assert.equal(r.ok, true, `${target}: ${r.errors.join(' ')}`)
    }
  }
})

test('tamper: returned plaintext is never accepted', () => {
  const raw = tamperFixture()
  raw.plaintext_returned = true
  assert.equal(validateTamper(raw, { target: 'tag', byteIndex: 15 }).ok, false)
})

test('tamper: a response for a different byte than requested is rejected', () => {
  assert.equal(validateTamper(tamperFixture('tag', 15), { target: 'tag', byteIndex: 3 }).ok, false)
  assert.equal(validateTamper(tamperFixture('tag', 15), { target: 'aad', byteIndex: 15 }).ok, false)
})

test('tamper: more than a single-bit change, missing error and out-of-range index are rejected', () => {
  for (const mutate of [
    (r) => { r.tampered_byte_hex = '4c' },
    (r) => { r.error = null },
    (r) => { r.byte_index = 16 },
    (r) => { r.region_sizes_bytes = { ...SIZES, nonce: 16 } },
    (r) => { r.tampering_detected = false; r.error = null },
  ]) {
    const raw = tamperFixture()
    mutate(raw)
    assert.equal(validateTamper(raw).ok, false)
  }
})

test('tamper: region sizes and the sealed strip layout', () => {
  assert.equal(validateRegionSizes(SIZES), true)
  assert.equal(validateRegionSizes({ ...SIZES, tag: 12 }), false)
  const cells = tamperCells(SIZES, { target: 'nonce', byteIndex: 4 })
  assert.equal(cells.length, 40 + 16 + 12 + 22)
  assert.deepEqual(cells.map((c) => c.region).filter((r, i, a) => a.indexOf(r) === i), ['aad', 'nonce', 'ciphertext', 'tag'])
  const sel = cells.filter((c) => c.selected)
  assert.equal(sel.length, 1)
  assert.equal(sel[0].region, 'nonce')
  assert.equal(sel[0].index, 4)
})
