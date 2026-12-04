/**
 * Step 32B Group A — shared laboratory layer, Cryptography Lab, TLS & PKI
 * Lab, HNDL & Quantum Ghost. Run: npm.cmd test
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { LAB_IDENTITIES, OUTCOMES, STAGE_KINDS, autoPause, labIdentity } from '../../src/components/LabShell/labTheme.js'
import { MODULES, MODULE_HUES } from '../../src/components/Dashboard/modules.js'
import { CRYPTO_SEQUENCES, chamberView, checkpointStates, cryptoEvidence, sequenceFor } from '../../src/components/CryptoLab/cryptoModel.js'
import { CHECKPOINTS, FAIL_POINT, VERDICT_META, checkpointKind, keyEstablishment, tunnelModel } from '../../src/components/TlsLab/tlsModel.js'
import { ARCHIVE_TEXT, CAPSULES, exposureView } from '../../src/components/HndlLab/exposureModel.js'

const here = dirname(fileURLToPath(import.meta.url))
const SRC = join(here, '..', '..', 'src')
const read = (...p) => readFileSync(join(SRC, ...p), 'utf8')
const UUID = '11111111-1111-4111-8111-111111111111'

// ─── Shared layer ────────────────────────────────────────────────────────────

test('every laboratory has an identity using its homepage card colour and key art', () => {
  for (const m of MODULES) {
    const id = labIdentity(m.id)
    assert.ok(id, m.id)
    assert.equal(id.hue, MODULE_HUES[m.id])
    assert.equal(id.artSlot, `module-${m.id}`)
    assert.equal(id.title.length, 2)
  }
  assert.equal(Object.keys(LAB_IDENTITIES).length, 10)
  assert.equal(labIdentity('nope'), null)
})

test('stage kinds distinguish real, recorded, conceptual and hypothetical content', () => {
  assert.deepEqual(Object.keys(STAGE_KINDS).sort(), ['CONCEPTUAL', 'HYPOTHETICAL', 'REAL', 'RECORDED'])
  assert.equal(OUTCOMES.defended.tone, 'ok')
  assert.equal(OUTCOMES.rejected.tone, 'bad')
  assert.equal(OUTCOMES.failed.tone, 'bad')
  assert.equal(OUTCOMES.warning.tone, 'warn')
})

test('playback pauses offscreen and resumes only if it was playing before', () => {
  assert.deepEqual(autoPause({ active: false, playing: true, pausedByVisibility: false }), { action: 'pause', pausedByVisibility: true })
  assert.deepEqual(autoPause({ active: true, playing: false, pausedByVisibility: true }), { action: 'play', pausedByVisibility: false })
  // A user pause is never undone by visibility changes.
  assert.deepEqual(autoPause({ active: true, playing: false, pausedByVisibility: false }), { action: null, pausedByVisibility: false })
  assert.deepEqual(autoPause({ active: false, playing: false, pausedByVisibility: false }), { action: null, pausedByVisibility: false })
})

test('Stage offers accessible fullscreen that keeps the same element (state preserved)', () => {
  const stage = read('components', 'LabShell', 'Stage.jsx')
  assert.match(stage, /requestFullscreen/)
  assert.match(stage, /exitFullscreen/)
  assert.match(stage, /Escape/)
  assert.match(stage, /aria-pressed=\{expanded\}/)
  assert.match(stage, /Exit fullscreen \(Esc\)/)
  // The children are rendered once in the same section, never remounted into a portal.
  assert.doesNotMatch(stage, /createPortal/)
})

test('reduced motion stops every laboratory-shell animation', () => {
  const css = read('components', 'LabShell', 'labshell.css')
  const rm = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
  assert.match(rm, /\.qvx-shell \*[^{]*\{ animation: none !important; transition: none !important; \}/)
})

// ─── Cryptography Lab ────────────────────────────────────────────────────────

const ok = (extra = {}) => ({
  status: 'SUCCESS', decryption_verified: true, tampering_detected: true, agreement_verified: true,
  classical_agreement_verified: true, pq_agreement_verified: true, encryption_ms: 0.0123, decryption_ms: 0.011,
  ciphertext_size_bytes: 52, nonce_size_bytes: 12, authentication_tag_size_bytes: 16, public_key_size_bytes: 1184,
  kem_ciphertext_size_bytes: 1088, audit_log_id: UUID, ...extra,
})

test('crypto stages keep the original wording and durations', () => {
  assert.deepEqual(sequenceFor('aes').map((s) => s.title), ['Prepare message', 'Generate AES key', 'Encrypt message', 'Transmit ciphertext', 'Decrypt and authenticate', 'Tampering test', 'Final verification'])
  assert.deepEqual(sequenceFor('hybrid').map((s) => s.duration), [2, 3, 3, 2, 3, 4, 3, 3, 2])
  assert.equal(sequenceFor('unknown'), CRYPTO_SEQUENCES.aes)
  for (const seq of Object.values(CRYPTO_SEQUENCES)) assert.equal(new Set(seq.map((s) => s.id)).size, seq.length)
})

test('crypto success uses the original rule; every failure is a failed state', () => {
  assert.equal(cryptoEvidence(ok(), 'hybrid').success, true)
  assert.equal(cryptoEvidence(ok({ tampering_detected: false }), 'hybrid').failedAt, 'tamper')
  assert.equal(cryptoEvidence(ok({ decryption_verified: false }), 'x25519').failedAt, 'decrypt')
  assert.equal(cryptoEvidence(ok({ agreement_verified: false }), 'mlkem').failedAt, 'agreement')
  assert.equal(cryptoEvidence(ok({ status: 'FAILURE' }), 'aes').success, false)
  // AES has no agreement step.
  assert.equal(cryptoEvidence(ok({ agreement_verified: undefined }), 'aes').success, true)
})

test('missing required flags are failures, never passes', () => {
  const e = cryptoEvidence({ status: 'SUCCESS' }, 'x25519')
  assert.equal(e.success, false)
  for (const id of ['agreement', 'decrypt', 'tamper']) assert.equal(e.checks.find((c) => c.id === id).state, 'failed')
  assert.equal(cryptoEvidence(null, 'aes').valid, false)
  assert.equal(cryptoEvidence({ status: 3 }, 'aes').valid, false)
})

test('the chamber never exposes key material, only sizes and flags', () => {
  const e = cryptoEvidence(ok({ shared_secret: 'SYNTHETIC', private_key: 'SYNTHETIC', derived_key: 'SYNTHETIC' }), 'hybrid')
  assert.doesNotMatch(JSON.stringify(e), /SYNTHETIC|secret|private/i)
  assert.equal(e.measured.publicKeyBytes, 1184)
  assert.equal(e.measured.kemCiphertextBytes, 1088)
  const chamber = read('components', 'CryptoLab', 'CryptoChamber.jsx')
  assert.match(chamber, /value never shown/)
  assert.match(chamber, /educational construction, not TLS/)
})

test('the chamber renders before any experiment: value formatters are null-safe', () => {
  const chamber = read('components', 'CryptoLab', 'CryptoChamber.jsx')
  assert.match(chamber, /const fmtMs = \(v\) => \(Number\.isFinite\(v\)/)
  assert.match(chamber, /const fmtB = \(v\) => \(Number\.isFinite\(v\)/)
  assert.doesNotMatch(chamber, /!== null &&/, 'absent (undefined) values must not render as values')
})

test('chamber parts light cumulatively from real evidence; idle is neither verified nor failed', () => {
  const ev = cryptoEvidence(ok(), 'hybrid')
  const seq = sequenceFor('hybrid')
  const at = (id) => chamberView('hybrid', seq.findIndex((s) => s.id === id), ev)
  assert.equal(at('hy-classical').classical, true)
  assert.equal(at('hy-classical').pq, false)
  assert.equal(at('hy-hkdf').hkdf, true)
  assert.equal(at('transmit').classical, true, 'key origin stays lit')
  assert.equal(at('transmit').transit, true)
  assert.equal(at('verify').verified, true)
  const idle = chamberView('hybrid', 0, null)
  assert.equal(idle.idle, true)
  assert.equal(idle.failed, false)
  assert.equal(idle.verified, false)
  const bad = chamberView('hybrid', seq.length - 1, cryptoEvidence(ok({ tampering_detected: false }), 'hybrid'))
  assert.equal(bad.verified, false)
  assert.equal(bad.failed, true)
})

test('checkpoints show their real state only once reached', () => {
  const ev = cryptoEvidence(ok(), 'x25519')
  const seq = sequenceFor('x25519')
  const early = checkpointStates(ev, chamberView('x25519', 0, ev))
  assert.ok(early.every((c) => c.kind === 'pending'))
  const end = checkpointStates(ev, chamberView('x25519', seq.length - 1, ev))
  assert.equal(end.find((c) => c.id === 'tamper').kind, 'defended')
  assert.equal(end.find((c) => c.id === 'decrypt').kind, 'verified')
})

test('CryptoPlayback reuses the shared playback reducer and controls', () => {
  const pb = read('components', 'CryptoPlayback.jsx')
  assert.match(pb, /usePlayback\(timeline/)
  assert.match(pb, /<StepControls/)
  assert.match(pb, /useAutoPause\(active, state, actions\)/)
  assert.doesNotMatch(pb, /setTimeout/, 'no private timer clock')
  assert.match(pb, /kind="CONCEPTUAL" fullscreen/)
})

// ─── TLS & PKI Lab ───────────────────────────────────────────────────────────

const tls = (extra = {}, evidence = {}) => ({
  experiment: 'hybrid', authentication_profile: 'rsa', authentication_algorithm: 'rsa',
  client_group: 'X25519MLKEM768', server_group: 'X25519MLKEM768',
  expected_outcome: 'CONNECTED', actual_outcome: 'CONNECTED', test_passed: true, audit_log_id: UUID,
  evidence: { protocol: 'TLSv1.3', negotiated_group: 'X25519MLKEM768', cipher_suite: 'TLS_AES_256_GCM_SHA384',
    signature_algorithm: 'rsa_pss_rsae_sha256', verified_peername: 'localhost', certificate_verified: true, http_status: 200, ...evidence },
  ...extra,
})

test('application data is shown only for a verified connection', () => {
  const m = tunnelModel(tls())
  assert.equal(m.verdict, 'CONNECTED')
  assert.equal(m.showAppData, true)
  assert.ok(m.checkpoints.every((c) => c.state === 'passed'))
  assert.equal(m.timeline.length, CHECKPOINTS.length)
  for (const variant of [tls({}, { http_status: 500 }), tls({}, { certificate_verified: false }), tls({ test_passed: false })]) {
    const v = tunnelModel(variant)
    assert.equal(v.showAppData, false)
    assert.equal(v.verdict, 'UNVERIFIED')
  }
})

test('each rejection stops at its recorded checkpoint, with no application data', () => {
  for (const [outcome, point] of Object.entries(FAIL_POINT)) {
    const m = tunnelModel(tls({ expected_outcome: outcome, actual_outcome: outcome }, { negotiated_group: null, http_status: null, certificate_verified: false }))
    assert.equal(m.verdict, 'REJECTED', outcome)
    assert.equal(VERDICT_META[m.verdict].kind, 'defended')
    assert.equal(m.failAt, point)
    assert.equal(m.showAppData, false)
    const idx = CHECKPOINTS.findIndex((c) => c.id === point)
    assert.equal(m.timeline.length, idx + 1)
    assert.equal(m.checkpoints[idx].state, 'failed')
    assert.ok(m.checkpoints.slice(idx + 1).every((c) => c.state === 'skipped'))
    assert.ok(m.reason)
  }
})

test('an unexpected rejection is a failed test, not a successful defence', () => {
  const m = tunnelModel(tls({ actual_outcome: 'UNTRUSTED_CA', test_passed: false }))
  assert.equal(m.verdict, 'REJECTED_UNEXPECTEDLY')
  assert.equal(VERDICT_META[m.verdict].kind, 'failed')
})

test('malformed or unknown evidence verifies nothing', () => {
  for (const bad of [null, {}, { actual_outcome: '' }, 'x']) {
    const m = tunnelModel(bad)
    assert.equal(m.valid, false)
    assert.equal(m.showAppData, false)
  }
  const unknown = tunnelModel(tls({ actual_outcome: 'SOMETHING_NEW' }))
  assert.equal(unknown.verdict, 'UNKNOWN')
  assert.equal(unknown.showAppData, false)
  assert.ok(unknown.checkpoints.every((c) => c.state !== 'passed'))
  // Missing evidence object
  assert.equal(tunnelModel({ actual_outcome: 'CONNECTED', test_passed: true }).showAppData, false)
})

test('key establishment and authentication are classified separately', () => {
  assert.equal(keyEstablishment('X25519MLKEM768').kind, 'HYBRID')
  assert.equal(keyEstablishment('X25519').kind, 'CLASSICAL')
  assert.equal(keyEstablishment(null).kind, 'NONE')
  const pq = tunnelModel(tls({}, { signature_algorithm: 'mldsa65' }))
  assert.equal(pq.authentication.kind, 'POST_QUANTUM')
  const classicalAuth = tunnelModel(tls())
  assert.equal(classicalAuth.keyEstablishment.kind, 'HYBRID')
  assert.equal(classicalAuth.authentication.kind, 'CLASSICAL')
  assert.equal(checkpointKind('failed'), 'rejected')
  assert.equal(checkpointKind('skipped'), 'pending')
})

test('the tunnel says it is conceptual playback, not a packet capture', () => {
  const t = read('components', 'TlsLab', 'TlsTunnel.jsx')
  assert.match(t, /not a packet capture/)
  assert.match(t, /model\.showAppData && \(finished \|\| stageIndex >= 6\)/)
  const page = read('pages', 'TLSLabPage.jsx')
  assert.match(page, /<LabShell moduleId="tls-lab"/)
  assert.match(page, /tunnelModel\(activeResult\)/)
  assert.match(page, /fullscreen/)
  // Existing functionality preserved.
  for (const kept of ['exportEvidence', 'Evidence Inspector', 'Run All Tests for Selected Profile', 'Session Test Results', 'Execution Performance']) {
    assert.ok(page.includes(kept), kept)
  }
})

// ─── HNDL & Quantum Ghost ────────────────────────────────────────────────────

test('a rejected TLS session leaves the hypothetical archive empty', () => {
  const v = exposureView({ x: 25, y: 5, z: 15, sessionEstablished: false, keyEstablishment: 'NOT_VERIFIED' })
  assert.equal(v.archive, 'none')
  assert.equal(v.capsules.length, 0)
  assert.match(ARCHIVE_TEXT.none, /rejected/)
})

test('classical capsules still confidential after the horizon are marked exposed; hybrid is mitigated', () => {
  const c = exposureView({ x: 25, y: 5, z: 15, sessionEstablished: true, keyEstablishment: 'CLASSICAL' })
  assert.equal(c.archive, 'sealed')
  assert.equal(c.capsules.length, CAPSULES)
  assert.equal(c.exposedCount, CAPSULES)
  assert.equal(c.outlives, true)
  assert.equal(c.mosca, true)
  const safe = exposureView({ x: 2, y: 1, z: 30, sessionEstablished: true, keyEstablishment: 'CLASSICAL' })
  assert.equal(safe.exposedCount, 0)
  assert.equal(safe.mosca, false)
  const edge = exposureView({ x: 10, y: 8, z: 14, sessionEstablished: true, keyEstablishment: 'CLASSICAL' })
  assert.ok(edge.exposedCount > 0 && edge.exposedCount < CAPSULES, 'only capsules harvested later outlive z')
  const h = exposureView({ x: 25, y: 5, z: 15, sessionEstablished: true, keyEstablishment: 'HYBRID' })
  assert.equal(h.archive, 'lattice')
  assert.ok(h.capsules.every((k) => k.state === 'mitigated'))
  assert.equal(exposureView({ x: NaN, y: 1, z: 2 }).valid, false)
})

test('the procedural Quantum Ghost is hooded, slow and leaves trails instead of an orbit ring', () => {
  const g = read('components', 'QuantumGhost', 'QuantumGhost.jsx')
  assert.match(g, /GHOST_FLOAT_SECONDS = 16/)
  assert.match(g, /GHOST_TURN_SECONDS = 20/)
  assert.match(g, /GHOST_TIME_SCALE = 0\.45/)
  assert.match(g, /\[0\.0, 1\.46\], \[0\.1, 1\.42\]/, 'pointed hood peak')
  assert.match(g, /float life = fract\(/, 'rising spectral trails')
  assert.doesNotMatch(g, /Math\.sin\(t \* 2\.6\)/, 'no fast eye flicker')
})

test('HNDL entrance: dedicated composition keeps the hooded ghost in frame (HNDL only)', () => {
  const css = read('components', 'LabShell', 'labshell.css')
  const hndl = css.slice(css.indexOf('/* ─── HNDL entrance'), css.indexOf('.qvx-body { position: relative; }'))
  assert.ok(hndl.length > 0)
  // Every rule in the block is scoped to the HNDL laboratory.
  for (const m of hndl.matchAll(/^\s*(\.[^{@]+)\{/gm)) {
    for (const sel of m[1].split(',')) assert.match(sel, /\[data-lab='hndl'\]/, sel.trim())
  }
  // Right-hand panel near the artwork's 16:10 shape, anchored high so the hood stays visible.
  assert.match(hndl, /width: min\(62%, 860px\)/)
  assert.match(hndl, /object-position: 56% 14%/)
  // Small screens stack the artwork at 16:10 (no crop).
  assert.match(hndl, /aspect-ratio: 16 \/ 10/)
  // Ambient motion changes only opacity and position: no zoom, no flashing.
  const keyframes = hndl.slice(hndl.indexOf('@keyframes qvx-spectral'))
  assert.doesNotMatch(keyframes, /scale\(/)
  assert.doesNotMatch(hndl, /opacity: 0;/, 'never fades out completely')
  // The generic entrance rules are unchanged for the other laboratories.
  // (Step 32B visual correction: the other labs now use the uncropped split composition, see entrance.test.js.)
  assert.match(css, /\.qvx-entrance-art \.qvd-art-fill img \{ object-position: 50% 50%; \}/)
  assert.match(css, /\.qvx-entrance-spectral, \.qvx-entrance-motes \{ display: none; \}/)
})

/**
 * Crop check with the artwork's measured subject box (module-hndl, 16:10):
 * hood top ≈ 12 %, cloak ≈ 80 % of the height; ghost x ≈ 38–77 %.
 * object-fit: cover with object-position (px, py) on a w×h panel.
 */
function visibleRange(w, h, px = 0.56, py = 0.14, aspect = 1.6) {
  if (w / h >= aspect) {
    const dh = w / aspect
    const off = (dh - h) * py
    return { x: [0, 1], y: [off / dh, (off + h) / dh] }
  }
  const dw = h * aspect
  const off = (dw - w) * px
  return { x: [off / dw, (off + w) / dw], y: [0, 1] }
}

test('at desktop and landscape-tablet sizes the hood, eyes and most of the cloak are visible', () => {
  // [viewport width, entrance height] → panel = min(62 %, 860 px) × height
  for (const [vw, eh] of [[1920, 480], [1440, 414], [1280, 380], [1024, 380]]) {
    const r = visibleRange(Math.min(vw * 0.62, 860), eh)
    assert.ok(r.y[0] <= 0.1, `${vw}: hood top visible (${r.y[0].toFixed(3)})`)
    assert.ok(r.y[1] >= 0.78, `${vw}: cloak visible to ${r.y[1].toFixed(3)}`)
    assert.ok(r.x[0] <= 0.38 && r.x[1] >= 0.77, `${vw}: full ghost width`)
  }
})

test('the HNDL page keeps its simulation, timeline, Mosca analysis and evidence checks', () => {
  const page = read('pages', 'HndlPage.jsx')
  assert.match(page, /<LabShell moduleId="hndl"/)
  assert.match(page, /kind="HYPOTHETICAL" fullscreen/)
  for (const kept of ['<HndlTimeline', 'ThreatAnalystPanel', 'useAuditVerify', 'assessRules(', 'Simulation notice', 'SceneFallback', '<HndlScene']) {
    assert.ok(page.includes(kept), kept)
  }
  assert.match(page, /<ExposureChamber/)
})

test('Group A pages use the shell with their identity and keep one WebGL scene at most', () => {
  const crypto = read('pages', 'CryptoLabPage.jsx')
  assert.match(crypto, /<LabShell moduleId="crypto-lab"/)
  for (const kept of ['runExperiment', 'copyCiphertext', 'Experiment Evidence', 'Security boundary', 'protocol_note']) assert.ok(crypto.includes(kept), kept)
  assert.doesNotMatch(crypto + read('components', 'CryptoLab', 'CryptoChamber.jsx') + read('components', 'TlsLab', 'TlsTunnel.jsx'), /<Canvas\b/)
})
