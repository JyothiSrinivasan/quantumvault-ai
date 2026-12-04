/**
 * QuantumVault AI — Security Experiments Lab model (pure logic, Step 30B).
 *
 * No React and no Three.js imports, so this module runs under Node's built-in
 * test runner (`npm.cmd test`).
 *
 * Responsibilities
 *   1. Validate every backend response before anything is displayed. A
 *      response that is internally inconsistent is rejected, not rendered.
 *   2. Re-verify the nonce-reuse relations independently in the browser from
 *      the returned public values (ciphertexts and synthetic plaintexts).
 *   3. Derive animation states (packet paths, gate lights, byte grids) from
 *      the validated response only. Nothing is hardcoded as "success".
 *
 * All three experiments are REAL AES-256-GCM operations performed by the
 * backend with throwaway keys and fixed synthetic messages. No key, keystream
 * or authentication subkey is ever returned or shown.
 */

// ─── Helpers ──────────────────────────────────────────────────────────────────

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isString = (v) => typeof v === 'string'
const isBool = (v) => typeof v === 'boolean'
const isInt = (v) => Number.isInteger(v)
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HEX_RE = /^(?:[0-9a-f]{2})*$/
const FINGERPRINT_RE = /^[0-9a-f]{16}$/

export const isUuidLike = (v) => isString(v) && UUID_RE.test(v)

export function hexToBytes(hex) {
  if (!isString(hex) || !HEX_RE.test(hex)) return null
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function base64ToBytes(b64) {
  if (!isString(b64) || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 !== 0) return null
  try {
    const bin = atob(b64)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

export function xorBytes(a, b) {
  const n = Math.min(a.length, b.length)
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i += 1) out[i] = a[i] ^ b[i]
  return out
}

const utf8 = (s) => new TextEncoder().encode(s)
const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])

const TAG_BYTES = 16
const NONCE_BYTES = 12

function commonChecks(raw, experiment, errors) {
  if (!isObject(raw)) {
    errors.push('The response is not an object.')
    return false
  }
  if (raw.experiment !== experiment) errors.push('Unexpected experiment identifier.')
  if (raw.mode !== 'LIVE_LOCAL_SECURITY_EXPERIMENT') errors.push('Unexpected experiment mode.')
  if (raw.algorithm !== 'AES-256-GCM') errors.push('Unexpected algorithm.')
  if (!isUuidLike(raw.audit_log_id)) errors.push('Missing or invalid audit reference.')
  if (!isBool(raw.all_checks_matched)) errors.push('Missing overall check result.')
  else if (raw.status !== (raw.all_checks_matched ? 'SUCCESS' : 'FAILURE')) {
    errors.push('Status disagrees with the check results.')
  }
  return true
}

// ─── Replay protection ────────────────────────────────────────────────────────

export const REPLAY_DECISIONS = Object.freeze({
  ACCEPTED: {
    label: 'Accepted',
    tone: 'ok',
    summary: 'Authentic, fresh and new sequence number.',
  },
  ACCEPTED_NO_REPLAY_CHECK: {
    label: 'Accepted · no replay check',
    tone: 'warn',
    summary: 'The receiver has no replay guard, so a duplicate is processed again.',
  },
  REJECTED_DUPLICATE: {
    label: 'Rejected · duplicate',
    tone: 'bad',
    summary: 'The sequence number was already accepted.',
  },
  REJECTED_STALE: {
    label: 'Rejected · stale',
    tone: 'bad',
    summary: 'Sent outside the freshness window.',
  },
  REJECTED_AUTHENTICATION: {
    label: 'Rejected · tag invalid',
    tone: 'bad',
    summary: 'The AES-GCM tag did not verify, so the header or ciphertext was modified.',
  },
})

const REPLAY_KINDS = ['deliver', 'replay', 'replay_unprotected', 'forge_sequence', 'delayed']
const REPLAY_ACTORS = ['Sender', 'Attacker', 'Network']

export function validateReplay(raw) {
  const errors = []
  if (!commonChecks(raw, 'replay_protection', errors)) return { ok: false, errors }

  if (raw.layer !== 'APPLICATION_MESSAGE') errors.push('Unexpected protection layer.')
  if (!isInt(raw.freshness_window_seconds) || raw.freshness_window_seconds <= 0) {
    errors.push('Invalid freshness window.')
  }
  if (!isString(raw.tls_distinction) || !raw.tls_distinction.trim()) {
    errors.push('Missing TLS distinction.')
  }
  if (!Array.isArray(raw.steps) || raw.steps.length === 0 || raw.steps.length > 20) {
    errors.push('Missing or invalid step list.')
    return { ok: false, errors }
  }

  raw.steps.forEach((s, i) => {
    const at = `Step ${i + 1}`
    if (!isObject(s)) { errors.push(`${at} is not an object.`); return }
    if (s.step !== i + 1) errors.push(`${at} is out of order.`)
    if (!REPLAY_KINDS.includes(s.kind)) errors.push(`${at} has an unknown kind.`)
    if (!REPLAY_ACTORS.includes(s.actor)) errors.push(`${at} has an unknown actor.`)
    if (!isInt(s.sequence)) errors.push(`${at} has no sequence number.`)
    if (!isString(s.ciphertext_fingerprint) || !FINGERPRINT_RE.test(s.ciphertext_fingerprint)) {
      errors.push(`${at} has an invalid ciphertext fingerprint.`)
    }
    if (!isNum(s.message_age_s) || !isNum(s.receiver_clock_offset_s)) errors.push(`${at} has invalid timing.`)
    if (!isBool(s.replay_guard_enabled) || !isBool(s.aead_valid) || !isBool(s.accepted)) {
      errors.push(`${at} has invalid flags.`)
    }
    if (!(s.decision in REPLAY_DECISIONS) || !(s.expected_decision in REPLAY_DECISIONS)) {
      errors.push(`${at} has an unknown decision.`)
      return
    }
    // Internal consistency: the flags must agree with the decision.
    if (s.accepted !== s.decision.startsWith('ACCEPTED')) errors.push(`${at}: accepted flag contradicts the decision.`)
    if (s.aead_valid !== (s.decision !== 'REJECTED_AUTHENTICATION')) errors.push(`${at}: tag result contradicts the decision.`)
    if ((s.decision === 'ACCEPTED_NO_REPLAY_CHECK') !== (s.aead_valid && !s.replay_guard_enabled)) {
      errors.push(`${at}: replay guard flag contradicts the decision.`)
    }
    if (s.matches_expected !== (s.decision === s.expected_decision)) errors.push(`${at}: expectation flag is inconsistent.`)
    if (!isString(s.action) || !isString(s.explanation)) errors.push(`${at} is missing text.`)
  })

  if (errors.length === 0 && raw.all_checks_matched !== raw.steps.every((s) => s.matches_expected)) {
    errors.push('Overall result disagrees with the steps.')
  }
  return { ok: errors.length === 0, errors }
}

// Diagram waypoints (SVG units, viewBox 0 0 760 300).
export const REPLAY_POINTS = Object.freeze({
  Sender: { x: 70, y: 90 },
  Attacker: { x: 70, y: 220 },
  Network: { x: 230, y: 155 },
  aead: { x: 430, y: 120 },
  guard: { x: 560, y: 120 },
  receiver: { x: 690, y: 120 },
  bypass: { x: 560, y: 235 },
  unprotected: { x: 690, y: 235 },
})

/**
 * Turn one validated step into what the diagram shows: the packet's route,
 * where it stops, and the state of each gate. Derived from the backend
 * decision only.
 */
export function replayStepView(step, steps) {
  const P = REPLAY_POINTS
  const origin = P[step.actor]
  const route = [origin, P.aead]
  let stop = 'aead'

  if (step.aead_valid) {
    if (!step.replay_guard_enabled) {
      route.push(P.bypass, P.unprotected)
      stop = 'unprotected'
    } else {
      route.push(P.guard)
      stop = 'guard'
      if (step.accepted) {
        route.push(P.receiver)
        stop = 'receiver'
      }
    }
  }

  const aeadGate = step.aead_valid ? 'pass' : 'fail'
  const guardGate = !step.aead_valid
    ? 'not_reached'
    : !step.replay_guard_enabled
      ? 'disabled'
      : step.accepted ? 'pass' : 'fail'

  // Highest sequence accepted by the PROTECTED receiver after this step.
  const index = steps.indexOf(step)
  let highest = 0
  for (let i = 0; i <= index; i += 1) {
    const s = steps[i]
    if (s.replay_guard_enabled && s.accepted) highest = Math.max(highest, s.sequence)
  }

  const identicalTo = steps
    .filter((s) => s !== step && s.ciphertext_fingerprint === step.ciphertext_fingerprint)
    .map((s) => s.step)

  return {
    route,
    stop,
    aeadGate,
    guardGate,
    highestAccepted: highest,
    identicalTo,
    packetTone: step.kind === 'forge_sequence' ? 'forged'
      : step.kind.startsWith('replay') ? 'copy'
        : step.kind === 'delayed' ? 'late' : 'authentic',
    decision: REPLAY_DECISIONS[step.decision],
  }
}

/** Point along a polyline route at progress t in [0, 1] (by length). */
export function pointOnRoute(route, t) {
  if (route.length === 1) return { ...route[0] }
  const lens = []
  let total = 0
  for (let i = 1; i < route.length; i += 1) {
    const d = Math.hypot(route[i].x - route[i - 1].x, route[i].y - route[i - 1].y)
    lens.push(d)
    total += d
  }
  let target = Math.min(Math.max(t, 0), 1) * total
  for (let i = 0; i < lens.length; i += 1) {
    if (target <= lens[i] || i === lens.length - 1) {
      const k = lens[i] === 0 ? 1 : Math.min(target / lens[i], 1)
      return {
        x: route[i].x + (route[i + 1].x - route[i].x) * k,
        y: route[i].y + (route[i + 1].y - route[i].y) * k,
      }
    }
    target -= lens[i]
  }
  return { ...route[route.length - 1] }
}

// ─── Nonce reuse ──────────────────────────────────────────────────────────────

export const NONCE_STAGES = Object.freeze([
  { id: 'reuse', title: 'Same key, same nonce, two messages',
    text: 'AES-GCM encrypts by XOR-ing the message with a keystream derived from the key and nonce. Reusing the nonce reuses the keystream.' },
  { id: 'xor', title: 'XOR of the two ciphertexts',
    text: 'The keystream cancels out: ciphertext A ⊕ ciphertext B equals plaintext A ⊕ plaintext B. No key is needed to compute this.' },
  { id: 'recover', title: 'Known-plaintext recovery',
    text: 'An observer who knows or guesses message A XORs it in and recovers message B, without the key.' },
  { id: 'ledger', title: 'Nonce ledger: detect and block',
    text: 'An application-level ledger of (key, nonce) pairs flags the second use. In enforcing mode it refuses to encrypt.' },
  { id: 'fresh', title: 'A fresh nonce breaks the relation',
    text: 'With a new random nonce the keystreams differ and the XOR no longer reveals the plaintexts.' },
])

const NONCE_FLAGS = [
  'xor_relation_verified',
  'known_plaintext_recovery_verified',
  'ledger_detected_reuse',
  'enforcing_ledger_blocked_reuse',
  'fresh_nonce_breaks_relation',
]

/**
 * Validate the nonce-reuse response AND recompute the XOR relations in the
 * browser from the returned public values.
 */
export function validateNonce(raw) {
  const errors = []
  if (!commonChecks(raw, 'nonce_reuse', errors)) return { ok: false, errors, browser: null }

  if (raw.synthetic_data !== true) errors.push('The response is not marked as synthetic data.')
  if (!isString(raw.plaintext_a) || !isString(raw.plaintext_b)) errors.push('Missing synthetic plaintexts.')
  for (const flag of NONCE_FLAGS) if (!isBool(raw[flag])) errors.push(`Missing flag ${flag}.`)
  if (!isString(raw.authenticity_note) || !/not demonstrated/i.test(raw.authenticity_note)) {
    errors.push('The authenticity note must state that tag forgery was not demonstrated.')
  }

  const nonce = base64ToBytes(raw.nonce_base64)
  const ctA = base64ToBytes(raw.ciphertext_a_base64)
  const ctB = base64ToBytes(raw.ciphertext_b_base64)
  const xorCt = hexToBytes(raw.xor_of_ciphertexts_hex)
  const xorPt = hexToBytes(raw.xor_of_plaintexts_hex)

  if (!nonce || nonce.length !== NONCE_BYTES) errors.push('Invalid nonce.')
  if (!ctA || !ctB || ctA.length <= TAG_BYTES || ctB.length <= TAG_BYTES) errors.push('Invalid ciphertexts.')
  if (!xorCt || !xorPt) errors.push('Invalid XOR values.')
  if (!isInt(raw.compared_bytes) || (xorCt && raw.compared_bytes !== xorCt.length)) {
    errors.push('Compared byte count is inconsistent.')
  }
  if (errors.length) return { ok: false, errors, browser: null }

  // Independent browser-side verification.
  const bodyA = ctA.slice(0, ctA.length - TAG_BYTES)
  const bodyB = ctB.slice(0, ctB.length - TAG_BYTES)
  const ptA = utf8(raw.plaintext_a)
  const ptB = utf8(raw.plaintext_b)
  const browserXorCt = xorBytes(bodyA, bodyB)
  const browserXorPt = xorBytes(ptA, ptB)
  const recovered = xorBytes(browserXorCt, ptA)

  const browser = {
    xorMatchesCiphertexts: sameBytes(browserXorCt, xorCt),
    xorMatchesPlaintexts: sameBytes(browserXorPt, xorPt),
    relationHolds: sameBytes(browserXorCt, browserXorPt),
    recoveredMatchesB: sameBytes(recovered, ptB.slice(0, recovered.length)),
  }

  if (!browser.xorMatchesCiphertexts) errors.push('The returned XOR does not match the returned ciphertexts.')
  if (!browser.xorMatchesPlaintexts) errors.push('The returned plaintext XOR does not match the plaintexts.')
  if (raw.xor_relation_verified !== browser.relationHolds) errors.push('The XOR relation flag contradicts the values.')
  if (raw.known_plaintext_recovery_verified !== browser.recoveredMatchesB) errors.push('The recovery flag contradicts the values.')
  if (raw.all_checks_matched !== NONCE_FLAGS.every((f) => raw[f] === true)) errors.push('Overall result disagrees with the flags.')

  return { ok: errors.length === 0, errors, browser }
}

const printable = (b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '·')

/** Byte columns for the animated grid. */
export function nonceColumns(raw) {
  const ctA = base64ToBytes(raw.ciphertext_a_base64)
  const ctB = base64ToBytes(raw.ciphertext_b_base64)
  const ptA = utf8(raw.plaintext_a)
  const ptB = utf8(raw.plaintext_b)
  const xor = hexToBytes(raw.xor_of_ciphertexts_hex)
  const recovered = xorBytes(xor, ptA)
  const cols = []
  for (let i = 0; i < raw.compared_bytes; i += 1) {
    cols.push({
      i,
      a: printable(ptA[i]),
      b: printable(ptB[i]),
      ctA: ctA[i].toString(16).padStart(2, '0'),
      ctB: ctB[i].toString(16).padStart(2, '0'),
      xor: xor[i].toString(16).padStart(2, '0'),
      recovered: printable(recovered[i]),
      differs: ptA[i] !== ptB[i],
    })
  }
  return cols
}

// ─── Tampering ────────────────────────────────────────────────────────────────

export const TAMPER_TARGETS = Object.freeze({
  aad: {
    label: 'Associated data',
    short: 'AAD',
    color: '#fbbf24',
    explain:
      'Associated data is sent in the clear but authenticated. Changing one bit changes the authentication input, so the computed tag no longer matches.',
  },
  nonce: {
    label: 'Nonce',
    short: 'Nonce',
    color: '#e879f9',
    explain:
      'The nonce selects the counter blocks and the tag mask. A different nonce gives a different keystream and a different expected tag, so verification fails.',
  },
  ciphertext: {
    label: 'Ciphertext',
    short: 'Ciphertext',
    color: '#00D4FF',
    explain:
      'The tag covers every ciphertext bit. One flipped bit changes the authentication input, so decryption is refused before any plaintext is released.',
  },
  tag: {
    label: 'Authentication tag',
    short: 'Tag',
    color: '#34d399',
    explain:
      'The receiver recomputes the 16-byte tag and compares it with the one received. A modified tag cannot match.',
  },
})

export const TAMPER_ORDER = ['aad', 'nonce', 'ciphertext', 'tag']

export function validateRegionSizes(sizes) {
  if (!isObject(sizes)) return false
  return TAMPER_ORDER.every((k) => isInt(sizes[k]) && sizes[k] > 0 && sizes[k] <= 4096) &&
    sizes.nonce === NONCE_BYTES && sizes.tag === TAG_BYTES
}

export function validateTamper(raw, requested) {
  const errors = []
  if (!commonChecks(raw, 'tampering', errors)) return { ok: false, errors }

  if (raw.synthetic_data !== true) errors.push('The response is not marked as synthetic data.')
  if (!(raw.target in TAMPER_TARGETS)) errors.push('Unknown tamper target.')
  if (requested && (raw.target !== requested.target || raw.byte_index !== requested.byteIndex)) {
    errors.push('The response is for a different modification than requested.')
  }
  if (!validateRegionSizes(raw.region_sizes_bytes)) errors.push('Invalid region sizes.')
  else if (raw.region_size_bytes !== raw.region_sizes_bytes[raw.target]) errors.push('Region size is inconsistent.')
  if (!isInt(raw.byte_index) || raw.byte_index < 0 || raw.byte_index >= raw.region_size_bytes) {
    errors.push('Byte index is out of range.')
  }

  const before = hexToBytes(raw.original_byte_hex)
  const after = hexToBytes(raw.tampered_byte_hex)
  if (!before || !after || before.length !== 1 || after.length !== 1) errors.push('Invalid byte values.')
  else if ((before[0] ^ after[0]) !== 0x01) errors.push('The modification is not a single-bit flip.')

  if (!isBool(raw.untampered_decryption_verified) || !isBool(raw.tampering_detected)) errors.push('Missing check results.')
  if (raw.plaintext_returned !== false) errors.push('A tampered decryption must never return plaintext.')
  if (raw.tampering_detected && !(isString(raw.error) && /InvalidTag/.test(raw.error))) errors.push('Missing authentication error.')
  if (!raw.tampering_detected && raw.error !== null) errors.push('Error present without detection.')
  if (raw.all_checks_matched !== (raw.untampered_decryption_verified === true && raw.tampering_detected === true)) {
    errors.push('Overall result disagrees with the checks.')
  }
  return { ok: errors.length === 0, errors }
}

/**
 * Plaintext release gate of the tamper chamber (Step 32B Group C), derived
 * only from a validated tamper result. The modified message is never shown
 * as released: validateTamper already guarantees plaintext_returned === false.
 * stage: 0 flip, 1 recompute, 2 refuse, 3 control.
 */
export function tamperRelease(raw, stage) {
  if (!isObject(raw)) return { state: 'idle', label: 'Release gate closed · no experiment yet', released: false }
  if (stage < 2) return { state: 'pending', label: 'Release gate closed · tag being verified', released: false }
  if (raw.tampering_detected === true) {
    return { state: 'withheld', label: 'Plaintext withheld · authentication failed', released: false }
  }
  return { state: 'failed', label: 'Tampering not detected · security test failed (no plaintext returned)', released: false }
}

/** Cells for the sealed-message strip, in wire order. */
export function tamperCells(sizes, selected) {
  const cells = []
  for (const region of TAMPER_ORDER) {
    for (let i = 0; i < sizes[region]; i += 1) {
      cells.push({
        region,
        index: i,
        selected: Boolean(selected && selected.target === region && selected.byteIndex === i),
      })
    }
  }
  return cells
}
