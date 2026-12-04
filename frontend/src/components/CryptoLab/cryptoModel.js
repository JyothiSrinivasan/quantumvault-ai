/**
 * QuantumVault AI — Cryptography chamber model (pure; Step 32B).
 *
 * Stage sequences keep the wording and durations of the original
 * CryptoPlayback. Every checkpoint and outcome comes from the backend
 * experiment result (status, decryption_verified, tampering_detected,
 * agreement flags, sizes, timings). Keys, shared secrets and derived keys
 * are never part of the result and never displayed.
 */

const START = { id: 'prepare', title: 'Prepare message', text: 'The sender prepares the synthetic message.', duration: 2 }
const COMMON = [
  { id: 'encrypt', title: 'Encrypt message', text: 'AES-256-GCM encrypts the plaintext and creates an authentication tag.', duration: 3 },
  { id: 'transmit', title: 'Transmit ciphertext', text: 'The encrypted message travels toward the receiver in this educational visualization.', duration: 4 },
  { id: 'decrypt', title: 'Decrypt and authenticate', text: 'The receiver checks authenticity and recovers the original message.', duration: 3 },
  { id: 'tamper', title: 'Tampering test', text: 'Modified ciphertext is tested against the authentication mechanism.', duration: 3 },
  { id: 'verify', title: 'Final verification', text: 'Review the actual backend experiment evidence.', duration: 2 },
]

export const CRYPTO_SEQUENCES = Object.freeze({
  aes: [START, { id: 'aes-key', title: 'Generate AES key', text: 'A 256-bit symmetric key is generated inside the backend.', duration: 2 }, ...COMMON],
  x25519: [
    START,
    { id: 'x-keypairs', title: 'Generate key pairs', text: 'Both parties generate X25519 key pairs.', duration: 3 },
    { id: 'x-exchange', title: 'Exchange public keys', text: 'Public keys can be exchanged without revealing private keys.', duration: 3 },
    { id: 'x-secret', title: 'Establish shared secret', text: 'Both parties compute matching shared secrets and derive encryption keys.', duration: 3 },
    ...COMMON,
  ],
  mlkem: [
    START,
    { id: 'kem-keys', title: 'Generate ML-KEM keys', text: 'The receiver generates an ML-KEM-768 key pair.', duration: 3 },
    { id: 'kem-encap', title: 'Encapsulation', text: 'The sender uses the public key to produce a shared secret and KEM ciphertext.', duration: 3 },
    { id: 'kem-decap', title: 'Decapsulation', text: 'The receiver uses its private key to recover the shared secret.', duration: 3 },
    ...COMMON,
  ],
  hybrid: [
    START,
    { id: 'hy-classical', title: 'Classical key agreement', text: 'X25519 establishes matching classical shared secrets.', duration: 3 },
    { id: 'hy-pq', title: 'Post-quantum key establishment', text: 'ML-KEM-768 performs encapsulation and decapsulation.', duration: 3 },
    { id: 'hy-hkdf', title: 'Hybrid key derivation', text: 'HKDF-SHA256 combines the shared secrets to derive encryption keys. Educational construction — not a TLS handshake.', duration: 2 },
    ...COMMON,
  ],
})

export const sequenceFor = (algorithm) => CRYPTO_SEQUENCES[algorithm] || CRYPTO_SEQUENCES.aes

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const num = (v) => (Number.isFinite(v) ? v : null)
const tri = (v) => (v === true ? 'verified' : v === false ? 'failed' : 'na')

/**
 * Evidence view of a backend experiment result.
 * success uses exactly the original CryptoPlayback rule.
 */
export function cryptoEvidence(result, algorithm) {
  if (!isObject(result) || typeof result.status !== 'string') {
    return { valid: false, success: false, checks: [], failedAt: null, measured: {}, hybrid: algorithm === 'hybrid' }
  }
  const keyed = algorithm !== 'aes'
  const checks = []
  if (keyed) checks.push({ id: 'agreement', label: 'Key agreement', state: tri(result.agreement_verified) })
  if (algorithm === 'hybrid') {
    checks.push({ id: 'classical', label: 'Classical (X25519) agreement', state: tri(result.classical_agreement_verified) })
    checks.push({ id: 'pq', label: 'Post-quantum (ML-KEM-768) agreement', state: tri(result.pq_agreement_verified) })
  }
  checks.push({ id: 'decrypt', label: 'Authenticated decryption', state: tri(result.decryption_verified) })
  checks.push({
    id: 'tamper',
    label: 'Tampered ciphertext',
    state: result.tampering_detected === true ? 'defended' : result.tampering_detected === false ? 'failed' : 'na',
  })
  // Missing required flags count as unverified, never as passed.
  for (const c of checks) {
    if (c.state === 'na' && (c.id === 'decrypt' || c.id === 'tamper' || (c.id === 'agreement' && keyed))) c.state = 'failed'
  }
  const success = result.status === 'SUCCESS' &&
    result.decryption_verified === true &&
    result.tampering_detected === true &&
    (!keyed || result.agreement_verified === true)
  const failed = checks.find((c) => c.state === 'failed')
  return {
    valid: true,
    success,
    status: result.status,
    checks,
    failedAt: success ? null : (failed?.id ?? 'status'),
    hybrid: algorithm === 'hybrid',
    measured: {
      encryptionMs: num(result.encryption_ms),
      decryptionMs: num(result.decryption_ms),
      ciphertextBytes: num(result.ciphertext_size_bytes),
      nonceBytes: num(result.nonce_size_bytes),
      tagBytes: num(result.authentication_tag_size_bytes),
      publicKeyBytes: num(result.public_key_size_bytes),
      kemCiphertextBytes: num(result.kem_ciphertext_size_bytes),
      nistCategory: result.nist_security_category ?? null,
    },
    auditId: typeof result.audit_log_id === 'string' ? result.audit_log_id : null,
  }
}

/**
 * Checkpoint badges for the current view: a check shows its real state only
 * once the playback has reached it; before that it is "pending".
 */
export function checkpointStates(evidence, view) {
  return (evidence?.checks || []).map((c) => {
    const reached = c.id === 'tamper' ? view.tamper : c.id === 'decrypt' ? view.decrypt : (view.aesKey || view.decrypt)
    const kind = !reached ? 'pending'
      : c.state === 'defended' ? 'defended'
        : c.state === 'verified' ? 'verified'
          : c.state === 'failed' ? 'failed' : 'pending'
    return { id: c.id, label: c.label, kind }
  })
}

const KEY_STAGES = {
  'aes-key': ['aesKey'],
  'x-keypairs': ['classical'], 'x-exchange': ['classical'], 'x-secret': ['classical', 'secret'],
  'kem-keys': ['pq'], 'kem-encap': ['pq'], 'kem-decap': ['pq', 'secret'],
  'hy-classical': ['classical'], 'hy-pq': ['classical', 'pq'], 'hy-hkdf': ['classical', 'pq', 'hkdf', 'secret'],
}

/**
 * Which parts of the chamber are lit for a stage. Key-establishment parts
 * stay lit once reached (cumulative), so later stages show where the key
 * came from. A failed experiment never shows a verified end state.
 */
export function chamberView(algorithm, stageIndex, evidence) {
  const seq = sequenceFor(algorithm)
  const idx = Math.max(0, Math.min(seq.length - 1, stageIndex | 0))
  const reached = new Set(seq.slice(0, idx + 1).map((s) => s.id))
  const lit = new Set()
  for (const id of reached) for (const part of KEY_STAGES[id] || []) lit.add(part)
  const stage = seq[idx].id
  const ok = Boolean(evidence?.success)
  const hasEvidence = Boolean(evidence?.valid)
  return {
    stage,
    plaintext: stage === 'prepare' || stage === 'encrypt',
    aesKey: lit.has('aesKey') || (algorithm !== 'aes' && lit.has('secret')),
    classical: lit.has('classical'),
    pq: lit.has('pq'),
    hkdf: lit.has('hkdf'),
    cipher: reached.has('encrypt'),
    transit: stage === 'transmit',
    decrypt: reached.has('decrypt'),
    tamper: stage === 'tamper' || stage === 'verify',
    verified: stage === 'verify' && ok,
    // Idle (no result yet) is neither verified nor failed.
    failed: hasEvidence && !ok,
    idle: !hasEvidence,
  }
}
