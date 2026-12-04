/**
 * QuantumVault AI — TLS secure-tunnel model (pure; Step 32B).
 *
 * Maps one real TLS experiment result (tlsApi.runExperiment) to the
 * checkpoints of a conceptual TLS 1.3 handshake playback. This is an
 * explanatory sequence built from the recorded outcome, NOT a packet
 * capture: the backend reports the outcome and negotiated parameters, not
 * individual handshake messages.
 *
 * Rules:
 *   - encrypted application data is shown only for a verified connection:
 *     actual_outcome CONNECTED, test_passed true, certificate verified and
 *     HTTP status 200;
 *   - a rejection fails at the checkpoint that matches the recorded reason;
 *     later checkpoints are "not reached";
 *   - an outcome that differs from the expected one is a failed test, never
 *     a success, whatever was negotiated;
 *   - malformed or missing evidence shows nothing as verified.
 */

import { authenticationClass, keyEstablishmentLabel } from '../Reports/reportModel.js'

export const CHECKPOINTS = Object.freeze([
  { id: 'hello', title: 'ClientHello', text: 'The client offers its key-establishment groups and signature algorithms.', duration: 2.6 },
  { id: 'keyshare', title: 'ServerHello · key share', text: 'The server selects a group both sides support and returns its key share.', duration: 3 },
  { id: 'certificate', title: 'Certificate chain', text: 'The client checks that the server certificate chains to a trusted certificate authority.', duration: 2.8 },
  { id: 'identity', title: 'Server identity', text: 'The certificate must name the host the client is connecting to.', duration: 2.4 },
  { id: 'signature', title: 'CertificateVerify · signature', text: 'Both sides must support the signature algorithm; the server proves possession of its private key.', duration: 2.8 },
  { id: 'finished', title: 'Finished', text: 'Both sides confirm the handshake transcript; traffic keys are in use.', duration: 2.2 },
  { id: 'appdata', title: 'Encrypted application data', text: 'An HTTP request and response travel inside the encrypted tunnel.', duration: 3.6 },
])

/** Recorded rejection reasons → the checkpoint where the handshake stops. */
export const FAIL_POINT = Object.freeze({
  GROUP_MISMATCH: 'keyshare',
  UNTRUSTED_CA: 'certificate',
  HOSTNAME_MISMATCH: 'identity',
  SIGNATURE_MISMATCH: 'signature',
})

export const REASON_TEXT = Object.freeze({
  GROUP_MISMATCH: 'No key-establishment group in common: the server requires a group the client does not offer.',
  UNTRUSTED_CA: 'The certificate chains to an authority the client does not trust.',
  HOSTNAME_MISMATCH: 'The certificate does not match the expected server name.',
  SIGNATURE_MISMATCH: 'Client and server support no common signature algorithm.',
})

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v) => (typeof v === 'string' && v ? v : null)

export function keyEstablishment(group) {
  if (group === 'X25519MLKEM768') return { kind: 'HYBRID', group, label: keyEstablishmentLabel(group) }
  if (group === 'X25519') return { kind: 'CLASSICAL', group, label: keyEstablishmentLabel(group) }
  if (group) return { kind: 'OTHER', group, label: group }
  return { kind: 'NONE', group: null, label: 'Not negotiated' }
}

export function tunnelModel(result) {
  if (!isObject(result) || !str(result.actual_outcome)) {
    return { valid: false, verdict: 'INVALID', checkpoints: CHECKPOINTS.map((c) => ({ ...c, state: 'pending' })), showAppData: false }
  }
  const ev = isObject(result.evidence) ? result.evidence : {}
  const outcome = result.actual_outcome
  const passed = result.test_passed === true
  const expected = str(result.expected_outcome)
  const connected = outcome === 'CONNECTED'
  const verifiedConnection = connected && passed && ev.certificate_verified === true && ev.http_status === 200
  const failAt = FAIL_POINT[outcome] || null
  const unexpected = !passed || (expected && expected !== outcome)

  let verdict
  if (verifiedConnection) verdict = 'CONNECTED'
  else if (failAt && passed) verdict = 'REJECTED' // the intended defence happened
  else if (failAt) verdict = 'REJECTED_UNEXPECTEDLY'
  else if (connected) verdict = 'UNVERIFIED' // connected but a required check is missing or the test failed
  else verdict = 'UNKNOWN'

  const failIndex = failAt ? CHECKPOINTS.findIndex((c) => c.id === failAt) : -1
  const checkpoints = CHECKPOINTS.map((c, i) => {
    let state
    if (failIndex >= 0) state = i < failIndex ? 'passed' : i === failIndex ? 'failed' : 'skipped'
    else if (verifiedConnection) state = 'passed'
    else if (connected) state = c.id === 'appdata' ? (ev.http_status === 200 ? 'passed' : 'failed') : (c.id === 'certificate' || c.id === 'identity') && ev.certificate_verified !== true ? 'failed' : 'unverified'
    else state = 'unverified'
    return { ...c, state }
  })

  return {
    valid: true,
    verdict,
    outcome,
    expected,
    passed,
    unexpected: Boolean(unexpected),
    reason: REASON_TEXT[outcome] || null,
    failAt,
    showAppData: verifiedConnection,
    checkpoints,
    // Timeline for playback: up to and including the failing checkpoint.
    timeline: failIndex >= 0 ? CHECKPOINTS.slice(0, failIndex + 1) : CHECKPOINTS,
    offeredGroup: str(result.client_group),
    serverGroup: str(result.server_group),
    // Step 37: key establishment is reported only for a verified connection.
    // A group that OpenSSL reported before a failure is kept as diagnostic
    // evidence (observedGroup), never as an established key.
    keyEstablishment: verifiedConnection
      ? keyEstablishment(str(ev.negotiated_group))
      : {
          kind: 'NOT_ESTABLISHED',
          group: null,
          label: failAt ? 'Not established — connection rejected' : 'Not verified',
        },
    observedGroup: verifiedConnection ? null : str(ev.negotiated_group),
    // Playback strands illustrate the key-share step itself (it passed before
    // a later rejection), so they follow the negotiated group, or else the
    // offered one. They never imply an established session: the
    // keyEstablishment label and showAppData say that.
    strandKind: keyEstablishment(str(ev.negotiated_group) || str(result.client_group)).kind,
    authentication: {
      signature: str(ev.signature_algorithm),
      configured: str(result.server_signature_algorithm) || str(result.authentication_algorithm),
      ...authenticationClass(ev.signature_algorithm),
    },
    cipherSuite: str(ev.cipher_suite),
    protocol: str(ev.protocol),
    peer: str(ev.verified_peername),
    httpStatus: Number.isInteger(ev.http_status) ? ev.http_status : null,
    auditId: str(result.audit_log_id),
  }
}

export const VERDICT_META = Object.freeze({
  CONNECTED: { kind: 'verified', label: 'Verified encrypted connection' },
  REJECTED: { kind: 'defended', label: 'Connection rejected as expected' },
  REJECTED_UNEXPECTEDLY: { kind: 'failed', label: 'Rejected, but not as the experiment expected' },
  UNVERIFIED: { kind: 'failed', label: 'Connected, but the evidence does not verify' },
  UNKNOWN: { kind: 'failed', label: 'Unrecognised outcome' },
  INVALID: { kind: 'failed', label: 'Malformed evidence' },
})

/** Badge kind for a checkpoint state. */
export function checkpointKind(state) {
  return state === 'passed' ? 'verified' : state === 'failed' ? 'rejected' : 'pending'
}
