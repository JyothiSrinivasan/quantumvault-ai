/**
 * QuantumVault AI — Network Visualizer model (pure logic).
 *
 * This module has NO React and NO Three.js imports so it can be unit tested
 * with Node's built-in test runner (`npm.cmd test`).
 *
 * Responsibilities
 *   1. Validate a TLS laboratory response before anything is displayed.
 *   2. Derive display evidence (key establishment, configured vs verified
 *      authentication, outcome verdict) from that response only.
 *   3. Build a conceptual playback timeline that depends on the verified
 *      evidence, never on a hardcoded "happy path".
 *   4. Turn (timeline, stage, progress) into a render "frame" for the scene.
 *
 * Accuracy rules enforced here
 *   - Key establishment, certificate authentication and encrypted application
 *     data are separate concepts with separate timeline stages and visuals.
 *   - A success sequence is only produced for a fully verified connection.
 *   - RSA and ECDSA are classical authentication even with hybrid key
 *     establishment. The text never calls a connection "quantum-safe".
 *   - Nothing here represents a packet capture or exact TLS wire messages.
 */

// ─── Allowlists (mirror the backend experiment and profile catalogue) ─────────

export const EXPERIMENTS = Object.freeze({
  classical: {
    title: 'Classical TLS',
    summary: 'X25519 key establishment. Expected to connect.',
    expectedOutcome: 'CONNECTED',
  },
  hybrid: {
    title: 'Hybrid post-quantum key establishment',
    summary: 'X25519MLKEM768 key establishment. Expected to connect.',
    expectedOutcome: 'CONNECTED',
  },
  hostname_mismatch: {
    title: 'Hostname mismatch',
    summary: 'The client verifies a different server name. Expected to be rejected.',
    expectedOutcome: 'HOSTNAME_MISMATCH',
  },
  untrusted_ca: {
    title: 'Untrusted certificate authority',
    summary: 'The client does not trust the issuing CA. Expected to be rejected.',
    expectedOutcome: 'UNTRUSTED_CA',
  },
  group_mismatch: {
    title: 'Key-exchange group mismatch',
    summary: 'A classical-only client meets a hybrid-only server. Expected to be rejected.',
    expectedOutcome: 'GROUP_MISMATCH',
  },
  signature_mismatch: {
    title: 'Signature algorithm mismatch',
    summary: 'Client and server signature algorithms are incompatible. Expected to be rejected.',
    expectedOutcome: 'SIGNATURE_MISMATCH',
  },
})

export const AUTH_PROFILES = Object.freeze({
  rsa: { label: 'RSA-2048', type: 'CLASSICAL', family: 'RSA' },
  ecdsa_p256: { label: 'ECDSA P-256', type: 'CLASSICAL', family: 'ECDSA' },
  mldsa65: { label: 'ML-DSA-65', type: 'POST_QUANTUM', family: 'ML-DSA' },
})

export const OUTCOMES = Object.freeze([
  'CONNECTED',
  'HOSTNAME_MISMATCH',
  'UNTRUSTED_CA',
  'GROUP_MISMATCH',
  'SIGNATURE_MISMATCH',
  'UNEXPECTED_FAILURE',
  'EVIDENCE_VERIFICATION_FAILED',
])

export const OUTCOME_EXPLANATIONS = Object.freeze({
  CONNECTED:
    'The connection completed and the backend verified the evidence.',
  HOSTNAME_MISMATCH:
    'The client rejected the server certificate because the server name did not match.',
  UNTRUSTED_CA:
    'The client could not build a certificate chain to a trusted authority.',
  GROUP_MISMATCH:
    'Client and server share no key-exchange group, so no key could be established.',
  SIGNATURE_MISMATCH:
    'Client and server share no signature algorithm, so the server could not authenticate.',
  UNEXPECTED_FAILURE:
    'The connection failed in a way the laboratory does not classify.',
  EVIDENCE_VERIFICATION_FAILED:
    'The connection ran, but the backend could not verify the resulting evidence.',
})

const ALLOWED_DIAGNOSTICS = ['NO_COMPATIBLE_SIGNATURE', 'NO_COMPATIBLE_KEY_SHARE']

// ─── Small helpers ────────────────────────────────────────────────────────────

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isString = (v) => typeof v === 'string'
const isNonEmpty = (v) => isString(v) && v.trim().length > 0
const lower = (v) => (isString(v) ? v.trim().toLowerCase() : '')
const nullableString = (v) => v === null || v === undefined || isString(v)

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x)
export const ease = (x) => {
  const t = clamp01(x)
  return t * t * (3 - 2 * t)
}

// ─── Classification ───────────────────────────────────────────────────────────

/**
 * Classify the negotiated TLS key-exchange group. Only the two groups used by
 * the laboratory are recognised; anything else is UNKNOWN (never guessed).
 */
export function classifyKeyEstablishment(group) {
  const g = lower(group)
  if (g === 'x25519mlkem768') return 'HYBRID'
  if (g === 'x25519') return 'CLASSICAL'
  return 'UNKNOWN'
}

// ─── Catalogue filtering ──────────────────────────────────────────────────────

/**
 * Reduce the backend experiment catalogue to the identifiers this visualizer
 * knows how to present. Unknown identifiers are ignored; a profile whose
 * authentication type disagrees with the known mapping is rejected.
 */
export function filterCatalog(raw) {
  const result = { ok: false, experiments: [], profiles: [], errors: [] }

  if (!isObject(raw)) {
    result.errors.push('Catalogue response is not an object.')
    return result
  }

  const experimentIds = Array.isArray(raw.experiments)
    ? raw.experiments.map((e) => (isObject(e) ? e.id : e))
    : []

  result.experiments = Object.keys(EXPERIMENTS).filter((id) =>
    experimentIds.includes(id)
  )

  const profiles = Array.isArray(raw.authentication_profiles)
    ? raw.authentication_profiles
    : []

  for (const p of profiles) {
    if (!isObject(p) || !AUTH_PROFILES[p.id]) continue
    if (p.authentication_type !== AUTH_PROFILES[p.id].type) {
      result.errors.push(
        `Profile ${p.id} reports an unexpected authentication type.`
      )
      continue
    }
    result.profiles.push({
      id: p.id,
      label: AUTH_PROFILES[p.id].label,
      type: AUTH_PROFILES[p.id].type,
      signature: isString(p.signature_algorithm) ? p.signature_algorithm : '',
    })
  }

  if (result.experiments.length === 0) {
    result.errors.push('No supported experiments were reported.')
  }
  if (result.profiles.length === 0) {
    result.errors.push('No supported authentication profiles were reported.')
  }

  result.ok = result.experiments.length > 0 && result.profiles.length > 0
  return result
}

// ─── Response validation ──────────────────────────────────────────────────────

/**
 * Validate a POST /crypto/tls/experiment response. Nothing is displayed or
 * animated from a response that fails this check.
 */
export function validateTlsResult(raw, requested = {}) {
  const errors = []

  if (!isObject(raw)) {
    return { ok: false, errors: ['Response is not an object.'] }
  }

  const experiment = EXPERIMENTS[raw.experiment]
  const profile = AUTH_PROFILES[raw.authentication_profile]

  if (raw.mode !== 'LIVE_LOCAL_TLS_EXPERIMENT') {
    errors.push('Response is not a live laboratory experiment.')
  }
  if (raw.status !== 'SUCCESS' && raw.status !== 'FAILURE') {
    errors.push('Unknown experiment status.')
  }
  if (!experiment) errors.push('Unknown experiment identifier.')
  if (!profile) errors.push('Unknown authentication profile.')

  if (requested.experiment && raw.experiment !== requested.experiment) {
    errors.push('Response does not match the requested experiment.')
  }
  if (
    requested.authentication &&
    raw.authentication_profile !== requested.authentication
  ) {
    errors.push('Response does not match the requested authentication profile.')
  }

  if (profile) {
    if (raw.configured_authentication_type !== profile.type) {
      errors.push('Configured authentication type is inconsistent.')
    }
    if (raw.authentication_algorithm !== profile.label) {
      errors.push('Authentication algorithm label is inconsistent.')
    }
  }

  if (experiment && raw.expected_outcome !== experiment.expectedOutcome) {
    errors.push('Expected outcome is inconsistent with the experiment.')
  }

  if (!OUTCOMES.includes(raw.actual_outcome)) {
    errors.push('Unknown actual outcome.')
  }

  if (typeof raw.test_passed !== 'boolean') {
    errors.push('test_passed is missing.')
  } else {
    if (raw.test_passed !== (raw.actual_outcome === raw.expected_outcome)) {
      errors.push('test_passed contradicts the reported outcomes.')
    }
    if (raw.status !== (raw.test_passed ? 'SUCCESS' : 'FAILURE')) {
      errors.push('status contradicts test_passed.')
    }
  }

  if (!isString(raw.server_group) || !isString(raw.client_group)) {
    errors.push('Key-exchange group configuration is missing.')
  }
  if (
    !isString(raw.server_signature_algorithm) ||
    !isString(raw.client_signature_algorithm)
  ) {
    errors.push('Signature algorithm configuration is missing.')
  }

  const ev = raw.evidence
  if (!isObject(ev)) {
    errors.push('Evidence object is missing.')
  } else {
    if (!nullableString(ev.protocol)) errors.push('evidence.protocol is invalid.')
    if (!nullableString(ev.negotiated_group)) errors.push('evidence.negotiated_group is invalid.')
    if (!nullableString(ev.cipher_suite)) errors.push('evidence.cipher_suite is invalid.')
    if (!nullableString(ev.signature_algorithm)) errors.push('evidence.signature_algorithm is invalid.')
    if (!nullableString(ev.verified_peername)) errors.push('evidence.verified_peername is invalid.')
    if (typeof ev.certificate_verified !== 'boolean') {
      errors.push('evidence.certificate_verified is invalid.')
    }
    if (
      ev.http_status !== null &&
      ev.http_status !== undefined &&
      typeof ev.http_status !== 'number'
    ) {
      errors.push('evidence.http_status is invalid.')
    }
  }

  if (!isNonEmpty(raw.audit_log_id)) {
    errors.push('Audit reference is missing.')
  }

  return { ok: errors.length === 0, errors }
}

// ─── Evidence derivation ──────────────────────────────────────────────────────

function authReason(outcome, verdict) {
  if (verdict === 'INCOMPLETE_EVIDENCE') {
    return 'The connection completed, but the backend evidence is incomplete or inconsistent.'
  }
  if (verdict === 'UNEXPECTED_ACCEPTANCE') {
    return 'The connection was accepted although the laboratory expected it to be rejected.'
  }
  return OUTCOME_EXPLANATIONS[outcome] || 'Authentication was not verified.'
}

function buildPosture(view) {
  if (view.verdict !== 'VERIFIED_CONNECTION') {
    if (view.verdict === 'EXPECTED_REJECTION') {
      return 'The connection was rejected as the laboratory expected. No application data was exchanged.'
    }
    return 'No verified secure connection. Nothing is claimed about the cryptographic posture of this run.'
  }

  const key = view.keyEstablishment
  const pq = view.authentication.configuredType === 'POST_QUANTUM'
  const label = view.authentication.label

  if (key === 'HYBRID' && !pq) {
    return `Hybrid key establishment (X25519 + ML-KEM-768) with classical ${label} authentication. Authentication is not post-quantum, so this connection is not fully post-quantum.`
  }
  if (key === 'HYBRID' && pq) {
    return `Hybrid key establishment (X25519 + ML-KEM-768) with ${label} post-quantum signature authentication. Resistance is based on current cryptographic assumptions; this laboratory makes no claim of complete security.`
  }
  if (key === 'CLASSICAL' && pq) {
    return `Classical X25519 key establishment, which is not post-quantum, with ${label} post-quantum signature authentication. The key exchange itself remains exposed to harvest-now-decrypt-later risk.`
  }
  if (key === 'CLASSICAL') {
    return `Classical X25519 key establishment with classical ${label} authentication. Neither function is post-quantum.`
  }
  return 'The negotiated key-exchange group is not one the laboratory classifies.'
}

/**
 * Derive display evidence from a response that passed validateTlsResult.
 * Verification flags are computed from the backend evidence fields; nothing
 * is assumed successful.
 */
export function deriveEvidence(raw) {
  const ev = raw.evidence
  const profile = AUTH_PROFILES[raw.authentication_profile]
  const groupClass = classifyKeyEstablishment(ev.negotiated_group)

  const checks = {
    protocol: ev.protocol === 'TLSv1.3',
    group:
      groupClass !== 'UNKNOWN' &&
      lower(ev.negotiated_group) === lower(raw.server_group),
    signature:
      isNonEmpty(ev.signature_algorithm) &&
      lower(ev.signature_algorithm) === lower(raw.server_signature_algorithm),
    certificate: ev.certificate_verified === true,
    peer: isNonEmpty(ev.verified_peername),
    http: ev.http_status === 200,
    cipher: isNonEmpty(ev.cipher_suite),
  }
  const allVerified = Object.values(checks).every(Boolean)

  let verdict
  if (raw.actual_outcome === 'CONNECTED') {
    if (raw.expected_outcome !== 'CONNECTED') {
      verdict = 'UNEXPECTED_ACCEPTANCE'
    } else if (raw.test_passed && allVerified) {
      verdict = 'VERIFIED_CONNECTION'
    } else {
      verdict = 'INCOMPLETE_EVIDENCE'
    }
  } else {
    verdict = raw.test_passed ? 'EXPECTED_REJECTION' : 'UNEXPECTED_REJECTION'
  }

  const verified = verdict === 'VERIFIED_CONNECTION'

  let keyEstablishment
  if (verified) keyEstablishment = groupClass
  else if (verdict === 'INCOMPLETE_EVIDENCE' || verdict === 'UNEXPECTED_ACCEPTANCE') {
    keyEstablishment = 'UNVERIFIED'
  } else {
    keyEstablishment = 'NOT_ESTABLISHED'
  }

  const view = {
    experiment: raw.experiment,
    profileId: raw.authentication_profile,
    verdict,
    connected: verified,
    outcome: raw.actual_outcome,
    expectedOutcome: raw.expected_outcome,
    testPassed: raw.test_passed,

    protocol: ev.protocol ?? null,
    negotiatedGroup: ev.negotiated_group ?? null,
    cipherSuite: ev.cipher_suite ?? null,
    httpStatus: typeof ev.http_status === 'number' ? ev.http_status : null,
    certificateVerified: ev.certificate_verified,
    verifiedPeername: ev.verified_peername ?? null,
    reportedSignature: ev.signature_algorithm ?? null,

    clientGroup: raw.client_group,
    serverGroup: raw.server_group,
    clientSignature: raw.client_signature_algorithm,
    serverSignature: raw.server_signature_algorithm,

    keyEstablishment,
    checks,

    authentication: {
      label: profile.label,
      family: profile.family,
      configuredType: profile.type,
      configuredSignature: raw.server_signature_algorithm,
      verified,
      status: verified ? 'VERIFIED' : 'NOT_VERIFIED',
      reason: verified
        ? 'Certificate chain, server name and signature checks passed in the backend experiment.'
        : authReason(raw.actual_outcome, verdict),
    },

    diagnostics: Array.isArray(raw.server_diagnostics)
      ? raw.server_diagnostics.filter((d) => ALLOWED_DIAGNOSTICS.includes(d))
      : [],

    auditRef: raw.audit_log_id,
    executionMs:
      typeof raw.connection_execution_ms === 'number'
        ? raw.connection_execution_ms
        : null,
  }

  view.cipherLabel = cipherLabelOf(view.cipherSuite)
  view.components = buildComponents(view)
  view.posture = buildPosture(view)
  return view
}

// ─── Component breakdown ──────────────────────────────────────────────────────

function cipherLabelOf(cipherSuite) {
  const match = /AES_(128|256)_GCM/i.exec(cipherSuite || '')
  return match ? `AES-${match[1]}-GCM` : null
}

export const KEY_NOT_VERIFIED_REJECTED =
  'Key establishment not verified — connection rejected.'
export const KEY_NOT_VERIFIED = 'Key establishment not verified.'

/**
 * Separate the four cryptographic functions for display. Statuses are derived
 * from the evidence only; the backend reports the negotiated group as a single
 * value, so the X25519 and ML-KEM-768 components are never claimed to be
 * verified individually.
 */
function buildComponents(view) {
  const verified = view.verdict === 'VERIFIED_CONNECTION'
  const rejected =
    view.verdict === 'EXPECTED_REJECTION' || view.verdict === 'UNEXPECTED_REJECTION'
  const notVerified = rejected ? KEY_NOT_VERIFIED_REJECTED : KEY_NOT_VERIFIED
  const key = view.keyEstablishment
  const group = view.negotiatedGroup
  const a = view.authentication
  const authType = a.configuredType === 'POST_QUANTUM' ? 'post-quantum' : 'classical'

  const x25519 = verified && (key === 'CLASSICAL' || key === 'HYBRID')
    ? {
        status: 'NEGOTIATED',
        detail: key === 'HYBRID'
          ? `Classical component of the negotiated group ${group}. The backend reports the combined group, not each component separately.`
          : `Negotiated group ${group}. Classical key exchange, not post-quantum.`,
      }
    : { status: 'NOT_VERIFIED', detail: notVerified }

  let mlkem
  if (!verified) {
    mlkem = { status: 'NOT_VERIFIED', detail: notVerified }
  } else if (key === 'HYBRID') {
    mlkem = {
      status: 'NEGOTIATED',
      detail: `Post-quantum component of the negotiated group ${group}. The backend reports the combined group, not each component separately.`,
    }
  } else {
    mlkem = { status: 'NOT_USED', detail: 'Not part of the negotiated group for this run.' }
  }

  const authentication = verified
    ? {
        status: 'VERIFIED',
        detail: `${a.label} (${authType}) certificate authentication. ${a.reason}`,
      }
    : { status: 'NOT_VERIFIED', detail: a.reason }

  const data = verified
    ? {
        status: 'PROTECTED',
        detail: `Protected by ${view.cipherLabel || view.cipherSuite} (cipher suite ${view.cipherSuite}). HTTP status ${view.httpStatus} was reported.`,
      }
    : {
        status: 'NOT_SHOWN',
        detail: 'No application data exchange is shown or claimed.',
      }

  return {
    x25519: { label: 'X25519 key exchange (classical)', ...x25519 },
    mlkem: { label: 'ML-KEM-768 key exchange (post-quantum)', ...mlkem },
    authentication: { label: `Certificate authentication: ${a.label}`, ...authentication },
    data: { label: 'Encrypted application data (AES-GCM)', ...data },
  }
}

// ─── Timeline ─────────────────────────────────────────────────────────────────

function stage(id, kind, title, explanation, duration, camera) {
  return { id, kind, title, explanation, duration, camera }
}

function authStageText(view) {
  const a = view.authentication
  const type = a.configuredType === 'POST_QUANTUM' ? 'post-quantum' : 'classical'
  return { type, label: a.label }
}

// Rejection stages describe only what the backend reported: the final outcome
// and the configured algorithms. Handshake stages the backend did not observe
// are not drawn, so there is no "certificate presented" or "key exchange
// completed" stage for a rejected connection.
const NOT_OBSERVED =
  ' The backend reported only the final outcome; earlier handshake stages were not observed, so none are drawn.'

function rejectionStages(view, unexpected) {
  const note = unexpected
    ? ` The laboratory expected ${view.expectedOutcome}, so this result is unexpected.`
    : ''
  const suffix = unexpected ? ' (unexpected)' : ''
  const keyNote = ` ${KEY_NOT_VERIFIED_REJECTED}`
  const out = []

  switch (view.outcome) {
    case 'HOSTNAME_MISMATCH':
      out.push(
        stage('reject_hostname', 'reject',
          `Rejected: server name mismatch${suffix}`,
          `${OUTCOME_EXPLANATIONS.HOSTNAME_MISMATCH} Only the name check is reported as failed; the other checks are not reported.${keyNote}${NOT_OBSERVED}${note}`,
          5, 'client')
      )
      break
    case 'UNTRUSTED_CA':
      out.push(
        stage('reject_ca', 'reject',
          `Rejected: untrusted authority${suffix}`,
          `${OUTCOME_EXPLANATIONS.UNTRUSTED_CA} Only the chain check is reported as failed; the other checks are not reported.${keyNote}${NOT_OBSERVED}${note}`,
          5, 'client')
      )
      break
    case 'SIGNATURE_MISMATCH': {
      const detail = view.diagnostics.includes('NO_COMPATIBLE_SIGNATURE')
        ? ' The server reported no compatible signature algorithm.'
        : ''
      out.push(
        stage('reject_signature', 'reject',
          `Rejected: no shared signature algorithm${suffix}`,
          `${OUTCOME_EXPLANATIONS.SIGNATURE_MISMATCH} Configured client signature: ${view.clientSignature}. Configured server signature: ${view.serverSignature}.${detail}${keyNote}${NOT_OBSERVED}${note}`,
          5, 'authLane')
      )
      break
    }
    case 'GROUP_MISMATCH': {
      const detail = view.diagnostics.includes('NO_COMPATIBLE_KEY_SHARE')
        ? ' The server reported no compatible key share.'
        : ''
      out.push(
        stage('reject_group', 'reject',
          `Rejected: no shared key-exchange group${suffix}`,
          `${OUTCOME_EXPLANATIONS.GROUP_MISMATCH} Configured client group: ${view.clientGroup}. Configured server group: ${view.serverGroup}. The strands show these configured groups, not an observed exchange.${detail}${keyNote}${note}`,
          5, 'handshake')
      )
      break
    }
    default:
      out.push(
        stage('reject_generic', 'reject',
          `Connection not verified${suffix}`,
          `${OUTCOME_EXPLANATIONS[view.outcome] || 'The connection was not verified.'}${keyNote}${NOT_OBSERVED}${note}`,
          4.5, 'overview')
      )
  }
  return out
}

/**
 * Build the conceptual playback timeline for a derived evidence view.
 * A success sequence exists only for a VERIFIED_CONNECTION.
 */
export function buildTimeline(view) {
  if (!view) return []

  const timeline = [
    stage('connect', 'intro',
      'Connection attempt',
      'The client contacts the server. This is a conceptual illustration of one TLS connection, not a packet capture.',
      2.5, 'overview'),
  ]

  switch (view.verdict) {
    case 'VERIFIED_CONNECTION': {
      const a = authStageText(view)

      if (view.keyEstablishment === 'HYBRID') {
        timeline.push(
          stage('key_x25519', 'key',
            'Key establishment: X25519 (classical)',
            'The classical X25519 key share is exchanged (cyan strand). Private keys and shared secrets stay inside the backend and are never shown.',
            4, 'handshake'),
          stage('key_mlkem', 'key',
            'Key establishment: ML-KEM-768 (post-quantum)',
            'A second, post-quantum key share is exchanged (violet strand). ML-KEM-768 is designed to resist known quantum attacks under current cryptographic assumptions.',
            4, 'handshake'),
          stage('key_fuse', 'key',
            'Hybrid fusion',
            `Both key-exchange results feed the session keys, so the two strands converge into one protected channel. The backend reported the group ${view.negotiatedGroup}.`,
            5, 'handshake')
        )
      } else {
        timeline.push(
          stage('key_classical', 'key',
            'Key establishment: X25519 (classical)',
            `The classical X25519 key share is exchanged (cyan strand). The backend reported the group ${view.negotiatedGroup}. X25519 is not post-quantum.`,
            4, 'handshake'),
          stage('secured', 'key',
            'Protected channel established',
            'Session keys are derived and the channel becomes protected. Key values are never displayed.',
            2.5, 'handshake')
        )
      }

      timeline.push(
        stage('auth_cert', 'auth',
          `Authentication: ${a.label} (${a.type})`,
          `Certificate authentication runs on its own lane, separate from key establishment. The server proves its identity with a ${a.label} signature. This is ${a.type} authentication${a.type === 'classical' ? ', even when the key exchange is hybrid' : ''}.`,
          4, 'authLane'),
        stage('auth_validate', 'validation',
          'Certificate validation',
          'The client checks the certificate chain, the server name and the signature. The backend reported all checks as verified for this run.',
          3.5, 'client'),
        stage('data', 'data',
          `Encrypted application data (${view.cipherLabel || 'record protection'})`,
          `Application data is protected by ${view.cipherLabel || view.cipherSuite} under the session keys (cipher suite reported: ${view.cipherSuite}; HTTP status ${view.httpStatus}). This is separate from key establishment and from certificate authentication. Packets are locked in transit and unlocked after decryption; they are illustrative.`,
          6, 'data'),
        stage('summary', 'summary',
          'Verified outcome',
          view.posture,
          4, 'overview')
      )
      break
    }

    case 'EXPECTED_REJECTION':
      timeline.push(...rejectionStages(view, false))
      timeline.push(
        stage('summary', 'summary',
          'Connection rejected',
          `${OUTCOME_EXPLANATIONS[view.outcome]} This was the expected result, so the security control worked. ${KEY_NOT_VERIFIED_REJECTED} No application data exchange is shown.`,
          4, 'overview')
      )
      break

    case 'UNEXPECTED_REJECTION':
      timeline.push(...rejectionStages(view, true))
      timeline.push(
        stage('summary', 'summary',
          'Connection rejected (unexpected)',
          `The laboratory expected ${view.expectedOutcome} but the backend reported ${view.outcome}. ${KEY_NOT_VERIFIED_REJECTED} No application data exchange is shown.`,
          4, 'overview')
      )
      break

    case 'UNEXPECTED_ACCEPTANCE':
      timeline.push(
        stage('unexpected', 'warning',
          'Unexpected: connection accepted',
          `The laboratory expected ${view.expectedOutcome} but the connection was accepted. This is reported as a failed security test. No secure-connection animation is shown.`,
          4, 'overview'),
        stage('summary', 'summary',
          'Security test failed',
          'A control that should have rejected the connection did not. Review the backend evidence.',
          4, 'overview')
      )
      break

    default:
      timeline.push(
        stage('incomplete', 'warning',
          'Evidence incomplete',
          'The backend reported a connection, but its evidence is incomplete or inconsistent, so it is not shown as a verified secure connection.',
          4, 'overview'),
        stage('summary', 'summary',
          'Not verified',
          'No verified outcome can be shown for this run.',
          4, 'overview')
      )
  }

  return timeline
}

// ─── Render frames ────────────────────────────────────────────────────────────

const GATE_IDLE = { chain: 'idle', hostname: 'idle', signature: 'idle' }

function emptyFrame() {
  return {
    idle: true,
    pulse: 0,
    strands: { cyan: 0, violet: 0, cyanR: 0, violetR: 0 },
    fuse: 0,
    secured: 0,
    securedColor: 'cyan', // 'cyan' | 'blend'
    auth: { lane: 0, token: 0, kind: null, gateActive: 0, gate: { ...GATE_IDLE } },
    data: { active: false, t: 0 },
    barrier: { kind: null, strength: 0 },
    tone: 'neutral', // 'neutral' | 'success' | 'blocked' | 'warning'
  }
}

export const IDLE_FRAME = emptyFrame()

function deepMerge(base, patch) {
  const out = { ...base }
  for (const key of Object.keys(patch)) {
    const value = patch[key]
    if (isObject(value) && isObject(base[key])) {
      out[key] = deepMerge(base[key], value)
    } else {
      out[key] = value
    }
  }
  return out
}

function gateStep(p, thresholds) {
  // Returns light states for the three checks during a successful validation.
  const state = (t) => (p >= t ? 'ok' : p >= t - 0.25 ? 'checking' : 'idle')
  return {
    chain: state(thresholds[0]),
    hostname: state(thresholds[1]),
    signature: state(thresholds[2]),
  }
}

/** Visual contribution of one stage at progress p (0..1). */
function stageVisual(stg, p, view) {
  switch (stg.id) {
    case 'connect':
      return { idle: false, pulse: Math.sin(Math.PI * clamp01(p)) }

    case 'key_classical':
    case 'key_x25519':
      return { strands: { cyan: ease(p) } }

    case 'key_mlkem':
      return { strands: { violet: ease(p) } }

    case 'key_fuse':
      return {
        fuse: ease(p),
        secured: ease(clamp01((p - 0.4) / 0.6)),
        securedColor: 'blend',
      }

    case 'secured':
      return { secured: ease(p), securedColor: 'cyan' }

    case 'auth_cert':
      return {
        auth: {
          kind: view.profileId,
          lane: ease(clamp01(p * 4)),
          token: ease(p),
        },
      }

    case 'auth_validate':
      return {
        auth: {
          gateActive: ease(clamp01(p * 4)),
          gate: gateStep(p, [0.4, 0.7, 0.95]),
        },
      }

    case 'data':
      return { data: { active: true, t: clamp01(p) }, tone: 'success' }

    case 'summary': {
      let tone = 'warning'
      if (view.verdict === 'VERIFIED_CONNECTION') tone = 'success'
      else if (
        view.verdict === 'EXPECTED_REJECTION' ||
        view.verdict === 'UNEXPECTED_REJECTION'
      ) tone = 'blocked'
      return { tone, data: { active: false, t: 0 } }
    }

    case 'reject_group': {
      const clientClass = classifyKeyEstablishment(view.clientGroup)
      const serverClass = classifyKeyEstablishment(view.serverGroup)
      const reach = ease(p) * 0.46
      return {
        strands: {
          cyan: clientClass !== 'UNKNOWN' ? reach : 0,
          violet: clientClass === 'HYBRID' ? reach : 0,
          cyanR: serverClass !== 'UNKNOWN' ? reach : 0,
          violetR: serverClass === 'HYBRID' ? reach : 0,
        },
        barrier: { kind: 'key', strength: ease(clamp01((p - 0.5) / 0.5)) },
        tone: 'blocked',
      }
    }

    case 'reject_hostname':
      return {
        auth: {
          gateActive: ease(clamp01(p * 3)),
          gate: {
            chain: 'unknown',
            hostname: p > 0.4 ? 'fail' : 'checking',
            signature: 'unknown',
          },
        },
        barrier: { kind: 'identity', strength: ease(clamp01((p - 0.4) / 0.6)) },
        tone: 'blocked',
      }

    case 'reject_ca':
      return {
        auth: {
          gateActive: ease(clamp01(p * 3)),
          gate: {
            chain: p > 0.4 ? 'fail' : 'checking',
            hostname: 'unknown',
            signature: 'unknown',
          },
        },
        barrier: { kind: 'identity', strength: ease(clamp01((p - 0.4) / 0.6)) },
        tone: 'blocked',
      }

    case 'reject_signature':
      // Only the barrier is drawn. No certificate token is shown because the
      // backend did not observe a certificate exchange.
      return {
        auth: { lane: ease(clamp01(p * 3)) },
        barrier: { kind: 'signature', strength: ease(clamp01((p - 0.35) / 0.65)) },
        tone: 'blocked',
      }

    case 'reject_generic':
      return {
        barrier: { kind: 'identity', strength: ease(p) },
        tone: 'blocked',
      }

    case 'unexpected':
    case 'incomplete':
      return { tone: 'warning' }

    default:
      return {}
  }
}

/**
 * Compute the render frame for (timeline, stage index, progress). Earlier
 * stages contribute their end state so the scene accumulates correctly.
 */
export function frameAt(timeline, view, index, progress) {
  if (!Array.isArray(timeline) || timeline.length === 0 || !view) {
    return IDLE_FRAME
  }

  const last = Math.min(Math.max(Math.floor(index) || 0, 0), timeline.length - 1)
  let frame = emptyFrame()

  for (let i = 0; i < last; i += 1) {
    frame = deepMerge(frame, stageVisual(timeline[i], 1, view))
  }
  frame = deepMerge(frame, stageVisual(timeline[last], clamp01(progress), view))
  frame.idle = false
  return frame
}

// ─── Experiment run state (stale-response safe) ───────────────────────────────

export const initialRun = Object.freeze({
  seq: 0,
  status: 'idle', // idle | running | ready | invalid | error
  requested: null,
  raw: null,
  error: null,
  details: null,
})

/**
 * State machine for one experiment run. Every run carries a sequence number;
 * a response that belongs to a superseded run is ignored, so a late reply can
 * never overwrite newer state or resurrect cleared evidence.
 */
export function runReducer(state, action) {
  const current = (a) => a.seq === state.seq && state.status === 'running'

  switch (action.type) {
    case 'START':
      return {
        seq: action.seq,
        status: 'running',
        requested: action.requested,
        raw: null,
        error: null,
        details: null,
      }
    case 'SUCCESS':
      return current(action)
        ? { ...state, status: 'ready', raw: action.raw, error: null, details: null }
        : state
    case 'INVALID':
      return current(action)
        ? { ...state, status: 'invalid', raw: null, error: action.error, details: action.details || null }
        : state
    case 'FAILURE':
      return current(action)
        ? { ...state, status: 'error', raw: null, error: action.error, details: null }
        : state
    case 'RESET':
      return { ...initialRun, seq: Math.max(state.seq, action.seq || 0) + 1 }
    default:
      return state
  }
}

// ─── Audit reference checks ───────────────────────────────────────────────────

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (value) => isString(value) && UUID_PATTERN.test(value.trim())

/**
 * Compare an audit record returned by GET /audit/events/{id} with what the
 * evidence claims. The audit API exposes only safe metadata (no details).
 */
export function checkAuditEvent(event, expected) {
  const reasons = []

  if (!isObject(event)) {
    return { ok: false, reasons: ['No audit record was returned.'] }
  }
  if (event.log_id !== expected.logId) {
    reasons.push('The audit record id does not match the reference.')
  }
  if (expected.eventType && event.event_type !== expected.eventType) {
    reasons.push(`Expected event type ${expected.eventType}, found ${event.event_type}.`)
  }
  if (expected.outcome && event.outcome !== expected.outcome) {
    reasons.push(`Expected outcome ${expected.outcome}, found ${event.outcome}.`)
  }
  if (expected.sessionId && event.session_id !== expected.sessionId) {
    reasons.push('The audit record belongs to a different session.')
  }

  return { ok: reasons.length === 0, reasons }
}

// ─── Persisted migration workflow ─────────────────────────────────────────────

export const MIGRATION_ACTION_ID = 'migrate-to-hybrid'

const WORKFLOW_PHASES = ['DISCOVER', 'INVESTIGATE', 'RECOMMEND', 'APPROVE', 'VERIFY', 'REPORT']
const REPORT_STATUSES = [
  'MIGRATION_VERIFIED',
  'MIGRATION_FAILED_RECOVERY_VERIFIED',
  'MANUAL_REVIEW_REQUIRED',
]

export function validateMigrationSession(session, expectedId) {
  const errors = []
  if (!isObject(session)) return { ok: false, errors: ['Session response is not an object.'] }

  if (!isUuid(session.session_id)) errors.push('Session id is invalid.')
  if (expectedId && session.session_id !== expectedId) errors.push('Session id does not match the request.')
  if (!WORKFLOW_PHASES.includes(session.current_phase)) errors.push('Workflow phase is unknown.')

  const c = session.configuration
  if (!isObject(c) || !isString(c.server_group) || !isString(c.client_group)
      || !isString(c.tls_version) || !isString(c.authentication)) {
    errors.push('Persisted configuration is missing or invalid.')
  }
  if (!Array.isArray(session.approvals)) errors.push('Approvals are missing.')

  return { ok: errors.length === 0, errors }
}

export function validateMigrationReport(report, sessionId) {
  const errors = []
  if (!isObject(report)) return { ok: false, errors: ['Report is not an object.'] }

  if (report.session_id !== sessionId) errors.push('Report belongs to a different session.')
  if (!REPORT_STATUSES.includes(report.final_status)) errors.push('Report status is unknown.')
  if (report.migration_outcome !== 'SUCCESS' && report.migration_outcome !== 'FAILURE') {
    errors.push('Migration outcome is unknown.')
  }
  if (!isString(report.algorithm_before)) errors.push('Algorithm before is missing.')
  if (!nullableString(report.negotiated_group)) errors.push('Negotiated group is invalid.')
  if (!nullableString(report.rollback_status)) errors.push('Rollback status is invalid.')
  if (!isNonEmpty(report.verification_audit_id)) errors.push('Verification audit reference is missing.')
  if (typeof report.authentication_remains_classical !== 'boolean') {
    errors.push('Authentication note is missing.')
  }
  const f = report.final_configuration
  if (!isObject(f) || !isString(f.server_group) || !isString(f.client_group)) {
    errors.push('Final configuration is missing.')
  }

  return { ok: errors.length === 0, errors }
}

/**
 * Describe the persisted migration state. A completed migration is reported
 * only when a persisted verification report agrees with the persisted
 * configuration; an approval on its own is never treated as success.
 */
export function deriveMigrationView(session, report = null) {
  const cfg = session.configuration
  const approval = session.approvals.find((a) => a.action_item_id === MIGRATION_ACTION_ID) || null
  const approvalStatus = approval && (approval.decision === 'APPROVED' || approval.decision === 'REJECTED')
    ? approval.decision
    : 'NONE'

  const bothHybrid = (c) =>
    classifyKeyEstablishment(c.server_group) === 'HYBRID' &&
    classifyKeyEstablishment(c.client_group) === 'HYBRID'
  const bothClassical = (c) =>
    classifyKeyEstablishment(c.server_group) === 'CLASSICAL' &&
    classifyKeyEstablishment(c.client_group) === 'CLASSICAL'

  const view = {
    sessionId: session.session_id,
    phase: session.current_phase,
    completed: Boolean(session.completed_at),
    configuration: {
      serverGroup: cfg.server_group,
      clientGroup: cfg.client_group,
      tlsVersion: cfg.tls_version,
      authentication: cfg.authentication,
      configVersion: cfg.config_version ?? null,
    },
    approval: {
      status: approvalStatus,
      timestamp: approval?.timestamp ?? null,
      actor: approval?.actor ?? null,
    },
    verification: null,
    auditRef: null,
    status: 'NOT_APPROVED',
    statusText: 'No approval has been recorded for the migration.',
    verified: false,
  }

  if (report) {
    const fc = report.final_configuration
    const matchesPersisted =
      fc.server_group === cfg.server_group && fc.client_group === cfg.client_group

    view.verification = {
      finalStatus: report.final_status,
      outcome: report.migration_outcome,
      before: report.algorithm_before,
      attempted: report.algorithm_attempted ?? null,
      negotiatedGroup: report.negotiated_group ?? null,
      finalServerGroup: fc.server_group,
      finalClientGroup: fc.client_group,
      rollbackStatus: report.rollback_status ?? null,
      failureReason: isString(report.failure_reason) ? report.failure_reason : null,
      authenticationRemainsClassical: report.authentication_remains_classical === true,
      generatedAt: report.generated_at ?? null,
    }
    view.auditRef = report.verification_audit_id

    if (!matchesPersisted) {
      view.status = 'INCONSISTENT'
      view.statusText = 'The persisted report disagrees with the persisted configuration. It is not shown as a verified migration.'
    } else if (
      report.final_status === 'MIGRATION_VERIFIED' &&
      report.migration_outcome === 'SUCCESS' &&
      report.rollback_status === 'NOT_REQUIRED' &&
      classifyKeyEstablishment(report.negotiated_group) === 'HYBRID' &&
      bothHybrid(fc) &&
      approvalStatus === 'APPROVED'
    ) {
      view.status = 'VERIFIED'
      view.verified = true
      view.statusText = 'Approved, executed and verified: the persisted configuration and the verification evidence both show hybrid key establishment.'
    } else if (
      report.final_status === 'MIGRATION_FAILED_RECOVERY_VERIFIED' &&
      report.migration_outcome === 'FAILURE' &&
      report.rollback_status === 'VERIFIED' &&
      bothClassical(fc)
    ) {
      view.status = 'FAILED_RECOVERED'
      view.statusText = 'The migration did not verify. The previous classical configuration was restored and the recovery was verified.'
    } else {
      view.status = 'MANUAL_REVIEW'
      view.statusText = 'The persisted evidence does not meet the criteria for a verified migration. Manual review is required.'
    }
  } else if (approvalStatus === 'APPROVED') {
    view.status = 'APPROVED_UNVERIFIED'
    view.statusText = 'Approval is recorded, but no verification report is available for this session. The migration is not shown as completed.'
  } else if (approvalStatus === 'REJECTED') {
    view.status = 'REJECTED'
    view.statusText = 'The migration was rejected by a human decision. No verification report is available for this session.'
  }

  return view
}
