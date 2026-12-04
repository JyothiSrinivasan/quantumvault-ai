/**
 * Regression tests for the Network Visualizer model (pure logic).
 *
 * Run with Node's built-in test runner (no extra dependencies):
 *     npm.cmd test
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  AUTH_PROFILES,
  EXPERIMENTS,
  IDLE_FRAME,
  KEY_NOT_VERIFIED,
  KEY_NOT_VERIFIED_REJECTED,
  buildTimeline,
  checkAuditEvent,
  classifyKeyEstablishment,
  deriveEvidence,
  deriveMigrationView,
  filterCatalog,
  frameAt,
  initialRun,
  isUuid,
  runReducer,
  validateMigrationReport,
  validateMigrationSession,
  validateTlsResult,
} from '../../src/components/NetworkVisualizer/vizModel.js'

// ─── Fixtures ─────────────────────────────────────────────────────────────────
const SIGNATURES = {
  rsa: 'rsa_pss_rsae_sha256',
  ecdsa_p256: 'ecdsa_secp256r1_sha256',
  mldsa65: 'mldsa65',
}

const PROGRESS_SAMPLES = [0, 0.25, 0.5, 0.75, 1]

function connectedEvidence(group, signature) {
  return {
    protocol: 'TLSv1.3',
    negotiated_group: group,
    cipher_suite: 'TLS_AES_256_GCM_SHA384',
    signature_algorithm: signature,
    verified_peername: 'localhost',
    certificate_verified: true,
    http_status: 200,
  }
}

const EMPTY_EVIDENCE = {
  protocol: null,
  negotiated_group: null,
  cipher_suite: null,
  signature_algorithm: null,
  verified_peername: null,
  certificate_verified: false,
  http_status: null,
}

/** Build a backend-shaped TLS experiment response. */
function makeResult({ experiment = 'hybrid', auth = 'rsa', outcome, ...overrides } = {}) {
  const exp = EXPERIMENTS[experiment]
  const profile = AUTH_PROFILES[auth]
  const serverGroup = experiment === 'classical' ? 'X25519' : 'X25519MLKEM768'
  const clientGroup = experiment === 'group_mismatch' ? 'X25519' : serverGroup
  const actual = outcome ?? exp.expectedOutcome
  const passed = actual === exp.expectedOutcome

  return {
    status: passed ? 'SUCCESS' : 'FAILURE',
    mode: 'LIVE_LOCAL_TLS_EXPERIMENT',
    experiment,
    authentication_profile: auth,
    authentication_algorithm: profile.label,
    configured_authentication_type: profile.type,
    server_signature_algorithm: SIGNATURES[auth],
    client_signature_algorithm:
      experiment === 'signature_mismatch' ? 'other_signature' : SIGNATURES[auth],
    expected_outcome: exp.expectedOutcome,
    actual_outcome: actual,
    test_passed: passed,
    server_group: serverGroup,
    client_group: clientGroup,
    server_diagnostics: [],
    connection_execution_ms: 12.3,
    evidence:
      actual === 'CONNECTED'
        ? connectedEvidence(serverGroup, SIGNATURES[auth])
        : { ...EMPTY_EVIDENCE },
    audit_log_id: '11111111-2222-3333-4444-555555555555',
    ...overrides,
  }
}

function derive(options) {
  const raw = makeResult(options)
  const check = validateTlsResult(raw)
  assert.equal(check.ok, true, `fixture must validate: ${check.errors}`)
  return deriveEvidence(raw)
}

function ids(timeline) {
  return timeline.map((s) => s.id)
}

function stageIndex(timeline, id) {
  const i = ids(timeline).indexOf(id)
  assert.notEqual(i, -1, `stage ${id} must exist`)
  return i
}

// ─── Key-establishment classification ─────────────────────────────────────────
test('classifyKeyEstablishment recognises only the two laboratory groups', () => {
  assert.equal(classifyKeyEstablishment('X25519MLKEM768'), 'HYBRID')
  assert.equal(classifyKeyEstablishment('x25519mlkem768'), 'HYBRID')
  assert.equal(classifyKeyEstablishment('X25519'), 'CLASSICAL')
  assert.equal(classifyKeyEstablishment(' x25519 '), 'CLASSICAL')
  for (const other of ['MLKEM768', 'secp256r1', '', null, undefined, 42]) {
    assert.equal(classifyKeyEstablishment(other), 'UNKNOWN', String(other))
  }
})

// ─── Catalogue filtering ──────────────────────────────────────────────────────
test('filterCatalog keeps only allowlisted experiments and profiles', () => {
  const result = filterCatalog({
    experiments: [{ id: 'classical' }, { id: 'hybrid' }, { id: 'rm_rf' }],
    authentication_profiles: [
      { id: 'rsa', authentication_type: 'CLASSICAL', signature_algorithm: SIGNATURES.rsa },
      { id: 'evil', authentication_type: 'CLASSICAL' },
    ],
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.experiments, ['classical', 'hybrid'])
  assert.deepEqual(result.profiles.map((p) => p.id), ['rsa'])
})

test('filterCatalog rejects a profile whose authentication type is wrong', () => {
  const result = filterCatalog({
    experiments: [{ id: 'classical' }],
    authentication_profiles: [{ id: 'mldsa65', authentication_type: 'CLASSICAL' }],
  })
  assert.equal(result.ok, false)
  assert.equal(result.profiles.length, 0)
  assert.ok(result.errors.some((e) => /unexpected authentication type/.test(e)))
})

test('filterCatalog fails safely on invalid or empty input', () => {
  assert.equal(filterCatalog(null).ok, false)
  assert.equal(filterCatalog('nope').ok, false)
  assert.equal(filterCatalog({}).ok, false)
})

// ─── Response validation ──────────────────────────────────────────────────────
test('validateTlsResult accepts a well-formed live response', () => {
  assert.deepEqual(validateTlsResult(makeResult()), { ok: true, errors: [] })
})

test('validateTlsResult accepts every experiment and profile combination', () => {
  for (const experiment of Object.keys(EXPERIMENTS)) {
    for (const auth of Object.keys(AUTH_PROFILES)) {
      const result = validateTlsResult(makeResult({ experiment, auth }), {
        experiment,
        authentication: auth,
      })
      assert.equal(result.ok, true, `${experiment}/${auth}: ${result.errors}`)
    }
  }
})

test('validateTlsResult rejects malformed or inconsistent responses', () => {
  const bad = [
    ['not an object', null],
    ['array', []],
    ['not live', makeResult({ mode: 'SIMULATED' })],
    ['unknown experiment', { ...makeResult(), experiment: 'drop_tables' }],
    ['unknown profile', makeResult({ authentication_profile: 'blake' })],
    ['unknown outcome', makeResult({ actual_outcome: 'TOTALLY_FINE', test_passed: false, status: 'FAILURE' })],
    ['auth type mismatch', makeResult({ auth: 'mldsa65', configured_authentication_type: 'CLASSICAL' })],
    ['algorithm label mismatch', makeResult({ authentication_algorithm: 'RSA-4096' })],
    ['expected outcome mismatch', makeResult({ expected_outcome: 'HOSTNAME_MISMATCH' })],
    ['test_passed contradicts outcomes', makeResult({ test_passed: false, status: 'FAILURE' })],
    ['status contradicts test_passed', makeResult({ status: 'FAILURE' })],
    ['missing audit reference', makeResult({ audit_log_id: '' })],
    ['missing evidence', makeResult({ evidence: null })],
    ['bad certificate flag', makeResult({ evidence: { ...connectedEvidence('X25519MLKEM768', SIGNATURES.rsa), certificate_verified: 'yes' } })],
    ['missing group config', makeResult({ server_group: undefined })],
  ]
  for (const [name, raw] of bad) {
    assert.equal(validateTlsResult(raw).ok, false, name)
  }
})

test('validateTlsResult rejects a response for a different request', () => {
  const raw = makeResult({ experiment: 'classical', auth: 'rsa' })
  assert.equal(validateTlsResult(raw, { experiment: 'hybrid', authentication: 'rsa' }).ok, false)
  assert.equal(validateTlsResult(raw, { experiment: 'classical', authentication: 'mldsa65' }).ok, false)
})

// ─── Evidence derivation and cryptographic classification ─────────────────────
test('hybrid key establishment with RSA is classical authentication, not fully post-quantum', () => {
  const view = derive({ experiment: 'hybrid', auth: 'rsa' })
  assert.equal(view.verdict, 'VERIFIED_CONNECTION')
  assert.equal(view.connected, true)
  assert.equal(view.keyEstablishment, 'HYBRID')
  assert.equal(view.authentication.configuredType, 'CLASSICAL')
  assert.equal(view.authentication.verified, true)
  assert.match(view.posture, /not fully post-quantum/)
  assert.doesNotMatch(view.posture, /quantum[- ]safe/i)
})

test('hybrid key establishment with ECDSA stays classical authentication', () => {
  const view = derive({ experiment: 'hybrid', auth: 'ecdsa_p256' })
  assert.equal(view.keyEstablishment, 'HYBRID')
  assert.equal(view.authentication.configuredType, 'CLASSICAL')
  assert.match(view.posture, /not fully post-quantum/)
})

test('hybrid key establishment with ML-DSA reports post-quantum signature authentication without overclaiming', () => {
  const view = derive({ experiment: 'hybrid', auth: 'mldsa65' })
  assert.equal(view.authentication.configuredType, 'POST_QUANTUM')
  assert.equal(view.authentication.verified, true)
  assert.match(view.posture, /ML-DSA-65/)
  assert.match(view.posture, /no claim of complete security/)
  assert.doesNotMatch(view.posture, /quantum[- ]safe/i)
})

test('classical key establishment is labelled as not post-quantum', () => {
  const view = derive({ experiment: 'classical', auth: 'rsa' })
  assert.equal(view.keyEstablishment, 'CLASSICAL')
  assert.match(view.posture, /Neither function is post-quantum/)

  const mixed = derive({ experiment: 'classical', auth: 'mldsa65' })
  assert.equal(mixed.keyEstablishment, 'CLASSICAL')
  assert.match(mixed.posture, /harvest-now-decrypt-later/)
})

test('configured and verified authentication are separate facts', () => {
  const ok = derive({ experiment: 'hybrid', auth: 'rsa' })
  assert.equal(ok.authentication.label, 'RSA-2048')
  assert.equal(ok.authentication.status, 'VERIFIED')

  const rejected = derive({ experiment: 'hostname_mismatch', auth: 'rsa' })
  assert.equal(rejected.authentication.label, 'RSA-2048') // still configured
  assert.equal(rejected.authentication.status, 'NOT_VERIFIED')
  assert.equal(rejected.authentication.verified, false)
})

test('an expected rejection is a passed security test with no established key', () => {
  for (const experiment of ['hostname_mismatch', 'untrusted_ca', 'group_mismatch', 'signature_mismatch']) {
    const view = derive({ experiment, auth: 'rsa' })
    assert.equal(view.verdict, 'EXPECTED_REJECTION', experiment)
    assert.equal(view.connected, false, experiment)
    assert.equal(view.keyEstablishment, 'NOT_ESTABLISHED', experiment)
    assert.equal(view.authentication.verified, false, experiment)
    assert.equal(view.testPassed, true, experiment)
  }
})

test('an unexpected acceptance is never shown as a verified connection', () => {
  const view = derive({ experiment: 'hostname_mismatch', outcome: 'CONNECTED' })
  assert.equal(view.verdict, 'UNEXPECTED_ACCEPTANCE')
  assert.equal(view.connected, false)
  assert.equal(view.authentication.verified, false)
  assert.equal(view.keyEstablishment, 'UNVERIFIED')
  assert.equal(view.testPassed, false)
})

test('an unexpected rejection is reported as a failed test', () => {
  const view = derive({ experiment: 'hybrid', outcome: 'HOSTNAME_MISMATCH' })
  assert.equal(view.verdict, 'UNEXPECTED_REJECTION')
  assert.equal(view.connected, false)
  assert.equal(view.testPassed, false)
})

test('a connection with incomplete evidence is not verified', () => {
  const variants = [
    { certificate_verified: false },
    { http_status: 500 },
    { protocol: 'TLSv1.2' },
    { signature_algorithm: 'other_signature' },
    { negotiated_group: 'X25519' }, // differs from the server group
    { verified_peername: null },
    { cipher_suite: null },
  ]
  for (const patch of variants) {
    const base = makeResult({ experiment: 'hybrid', auth: 'rsa' })
    const raw = { ...base, evidence: { ...base.evidence, ...patch } }
    const view = deriveEvidence(raw)
    assert.equal(view.verdict, 'INCOMPLETE_EVIDENCE', JSON.stringify(patch))
    assert.equal(view.connected, false, JSON.stringify(patch))
    assert.equal(view.authentication.verified, false, JSON.stringify(patch))
    assert.equal(view.keyEstablishment, 'UNVERIFIED', JSON.stringify(patch))
  }
})

test('server diagnostics are filtered to the known allowlist', () => {
  const view = derive({
    experiment: 'signature_mismatch',
    server_diagnostics: ['NO_COMPATIBLE_SIGNATURE', '<script>alert(1)</script>', 'PRIVATE_KEY=abc'],
  })
  assert.deepEqual(view.diagnostics, ['NO_COMPATIBLE_SIGNATURE'])
})

// ─── Timeline ─────────────────────────────────────────────────────────────────
test('buildTimeline returns nothing without evidence', () => {
  assert.deepEqual(buildTimeline(null), [])
  assert.deepEqual(buildTimeline(undefined), [])
})

test('verified hybrid timeline fuses two key strands before authentication and data', () => {
  const t = buildTimeline(derive({ experiment: 'hybrid' }))
  assert.deepEqual(ids(t), [
    'connect', 'key_x25519', 'key_mlkem', 'key_fuse',
    'auth_cert', 'auth_validate', 'data', 'summary',
  ])
})

test('verified classical timeline has no post-quantum strand', () => {
  const t = buildTimeline(derive({ experiment: 'classical' }))
  assert.deepEqual(ids(t), [
    'connect', 'key_classical', 'secured',
    'auth_cert', 'auth_validate', 'data', 'summary',
  ])
})

test('key establishment, authentication and data are separate stage kinds', () => {
  const kinds = new Set(buildTimeline(derive({ experiment: 'hybrid' })).map((s) => s.kind))
  for (const kind of ['key', 'auth', 'validation', 'data']) {
    assert.ok(kinds.has(kind), kind)
  }
})

test('authentication stage text reflects the configured type', () => {
  const rsa = buildTimeline(derive({ experiment: 'hybrid', auth: 'rsa' }))
  const auth = rsa[stageIndex(rsa, 'auth_cert')]
  assert.match(auth.title, /RSA-2048 \(classical\)/)
  assert.match(auth.explanation, /even when the key exchange is hybrid/)

  const ecdsa = buildTimeline(derive({ experiment: 'hybrid', auth: 'ecdsa_p256' }))
  assert.match(ecdsa[stageIndex(ecdsa, 'auth_cert')].title, /ECDSA P-256 \(classical\)/)

  const pq = buildTimeline(derive({ experiment: 'hybrid', auth: 'mldsa65' }))
  const pqStage = pq[stageIndex(pq, 'auth_cert')]
  assert.match(pqStage.title, /ML-DSA-65 \(post-quantum\)/)
  assert.doesNotMatch(pqStage.explanation, /even when the key exchange is hybrid/)
})

test('no timeline text ever calls a connection quantum-safe', () => {
  for (const experiment of Object.keys(EXPERIMENTS)) {
    for (const auth of Object.keys(AUTH_PROFILES)) {
      const t = buildTimeline(derive({ experiment, auth }))
      for (const s of t) {
        assert.doesNotMatch(`${s.title} ${s.explanation}`, /quantum[- ]safe/i, `${experiment}/${auth}/${s.id}`)
      }
    }
  }
})

test('rejected connections never include key fusion, protection or data stages', () => {
  for (const experiment of ['hostname_mismatch', 'untrusted_ca', 'group_mismatch', 'signature_mismatch']) {
    for (const auth of Object.keys(AUTH_PROFILES)) {
      const t = buildTimeline(derive({ experiment, auth }))
      for (const forbidden of ['key_fuse', 'key_mlkem', 'key_classical', 'key_x25519', 'secured', 'data', 'auth_validate']) {
        assert.ok(!ids(t).includes(forbidden), `${experiment}/${auth} must not include ${forbidden}`)
      }
    }
  }
})

test('each rejection has its own specific stage and no inferred handshake stages', () => {
  assert.deepEqual(ids(buildTimeline(derive({ experiment: 'hostname_mismatch' }))),
    ['connect', 'reject_hostname', 'summary'])
  assert.deepEqual(ids(buildTimeline(derive({ experiment: 'untrusted_ca' }))),
    ['connect', 'reject_ca', 'summary'])
  assert.deepEqual(ids(buildTimeline(derive({ experiment: 'signature_mismatch' }))),
    ['connect', 'reject_signature', 'summary'])
  assert.deepEqual(ids(buildTimeline(derive({ experiment: 'group_mismatch' }))),
    ['connect', 'reject_group', 'summary'])
})

test('an unexpected rejection is labelled as unexpected', () => {
  const t = buildTimeline(derive({ experiment: 'hybrid', outcome: 'HOSTNAME_MISMATCH' }))
  assert.match(t[stageIndex(t, 'reject_hostname')].title, /unexpected/)
  assert.match(t[stageIndex(t, 'summary')].title, /unexpected/)
})

test('unexpected acceptance and incomplete evidence produce warning timelines without success visuals', () => {
  const accepted = buildTimeline(derive({ experiment: 'hostname_mismatch', outcome: 'CONNECTED' }))
  assert.deepEqual(ids(accepted), ['connect', 'unexpected', 'summary'])

  const base = makeResult({ experiment: 'hybrid' })
  const incomplete = buildTimeline(deriveEvidence({
    ...base, evidence: { ...base.evidence, certificate_verified: false },
  }))
  assert.deepEqual(ids(incomplete), ['connect', 'incomplete', 'summary'])
})

// ─── Render frames ────────────────────────────────────────────────────────────
test('frameAt returns the idle frame without a timeline or evidence', () => {
  assert.equal(frameAt([], null, 0, 0), IDLE_FRAME)
  assert.equal(IDLE_FRAME.idle, true)
  assert.equal(IDLE_FRAME.data.active, false)
})

test('hybrid frames build the strands in order and then fuse them', () => {
  const view = derive({ experiment: 'hybrid' })
  const t = buildTimeline(view)

  const afterX = frameAt(t, view, stageIndex(t, 'key_x25519'), 1)
  assert.equal(afterX.strands.cyan, 1)
  assert.equal(afterX.strands.violet, 0)
  assert.equal(afterX.fuse, 0)

  const afterM = frameAt(t, view, stageIndex(t, 'key_mlkem'), 1)
  assert.equal(afterM.strands.cyan, 1)
  assert.equal(afterM.strands.violet, 1)
  assert.equal(afterM.fuse, 0)

  const fused = frameAt(t, view, stageIndex(t, 'key_fuse'), 1)
  assert.equal(fused.fuse, 1)
  assert.equal(fused.secured, 1)
  assert.equal(fused.securedColor, 'blend')

  // Later stages keep the accumulated key-establishment state.
  const authStart = frameAt(t, view, stageIndex(t, 'auth_cert'), 0)
  assert.equal(authStart.strands.cyan, 1)
  assert.equal(authStart.strands.violet, 1)
  assert.equal(authStart.fuse, 1)
})

test('classical frames never show a post-quantum strand', () => {
  const view = derive({ experiment: 'classical' })
  const t = buildTimeline(view)
  for (let i = 0; i < t.length; i += 1) {
    for (const p of PROGRESS_SAMPLES) {
      const f = frameAt(t, view, i, p)
      assert.equal(f.strands.violet, 0, `${t[i].id}@${p}`)
      assert.equal(f.fuse, 0, `${t[i].id}@${p}`)
      assert.equal(f.securedColor, 'cyan', `${t[i].id}@${p}`)
    }
  }
})

test('authentication token kind follows the configured profile', () => {
  for (const auth of Object.keys(AUTH_PROFILES)) {
    const view = derive({ experiment: 'hybrid', auth })
    const t = buildTimeline(view)
    const f = frameAt(t, view, stageIndex(t, 'auth_cert'), 1)
    assert.equal(f.auth.kind, auth)
    assert.equal(f.auth.token, 1)
    assert.equal(f.auth.lane, 1)
  }
})

test('validation lights turn green only for a verified connection', () => {
  const view = derive({ experiment: 'hybrid' })
  const t = buildTimeline(view)
  const f = frameAt(t, view, stageIndex(t, 'auth_validate'), 1)
  assert.deepEqual(f.auth.gate, { chain: 'ok', hostname: 'ok', signature: 'ok' })
})

test('application data is active only during the data stage of a verified connection', () => {
  const view = derive({ experiment: 'hybrid' })
  const t = buildTimeline(view)
  const dataIndex = stageIndex(t, 'data')

  for (let i = 0; i < t.length; i += 1) {
    for (const p of PROGRESS_SAMPLES) {
      const f = frameAt(t, view, i, p)
      assert.equal(f.data.active, i === dataIndex, `${t[i].id}@${p}`)
    }
  }
})

test('no frame of a rejected, unexpected or incomplete run ever shows application data or protection', () => {
  const base = makeResult({ experiment: 'hybrid' })
  const views = [
    ...['hostname_mismatch', 'untrusted_ca', 'group_mismatch', 'signature_mismatch']
      .flatMap((experiment) => Object.keys(AUTH_PROFILES).map((auth) => derive({ experiment, auth }))),
    derive({ experiment: 'hostname_mismatch', outcome: 'CONNECTED' }),
    derive({ experiment: 'hybrid', outcome: 'UNTRUSTED_CA' }),
    deriveEvidence({ ...base, evidence: { ...base.evidence, certificate_verified: false } }),
  ]

  for (const view of views) {
    const t = buildTimeline(view)
    for (let i = 0; i < t.length; i += 1) {
      for (const p of PROGRESS_SAMPLES) {
        const f = frameAt(t, view, i, p)
        const where = `${view.experiment}/${view.outcome}/${t[i].id}@${p}`
        assert.equal(f.data.active, false, where)
        assert.equal(f.secured, 0, where)
        assert.equal(f.fuse, 0, where)
        assert.notEqual(f.tone, 'success', where)
      }
    }
  }
})

test('a group mismatch stops both key strands at a barrier', () => {
  const view = derive({ experiment: 'group_mismatch' })
  const t = buildTimeline(view)
  const f = frameAt(t, view, stageIndex(t, 'reject_group'), 1)

  assert.equal(f.barrier.kind, 'key')
  assert.equal(f.barrier.strength, 1)
  assert.equal(f.tone, 'blocked')
  // Classical client: cyan only. Hybrid server: cyan and violet. Neither reaches the other side.
  assert.ok(f.strands.cyan > 0 && f.strands.cyan <= 0.46)
  assert.equal(f.strands.violet, 0)
  assert.ok(f.strands.cyanR > 0 && f.strands.cyanR <= 0.46)
  assert.ok(f.strands.violetR > 0 && f.strands.violetR <= 0.46)
})

test('certificate rejections fail only the check the backend reported', () => {
  const host = derive({ experiment: 'hostname_mismatch' })
  const ht = buildTimeline(host)
  const hf = frameAt(ht, host, stageIndex(ht, 'reject_hostname'), 1)
  assert.deepEqual(hf.auth.gate, { chain: 'unknown', hostname: 'fail', signature: 'unknown' })
  assert.equal(hf.barrier.kind, 'identity')

  const ca = derive({ experiment: 'untrusted_ca' })
  const ct = buildTimeline(ca)
  const cf = frameAt(ct, ca, stageIndex(ct, 'reject_ca'), 1)
  assert.deepEqual(cf.auth.gate, { chain: 'fail', hostname: 'unknown', signature: 'unknown' })
})

test('a signature mismatch draws only the barrier and never a certificate token', () => {
  const view = derive({ experiment: 'signature_mismatch', auth: 'ecdsa_p256' })
  const t = buildTimeline(view)
  const f = frameAt(t, view, stageIndex(t, 'reject_signature'), 1)
  assert.equal(f.barrier.kind, 'signature')
  assert.equal(f.auth.kind, null)
  assert.equal(f.auth.token, 0)
  assert.equal(f.tone, 'blocked')
})

test('rejections never draw a certificate token for any experiment or profile', () => {
  for (const experiment of ['hostname_mismatch', 'untrusted_ca', 'group_mismatch', 'signature_mismatch']) {
    for (const auth of Object.keys(AUTH_PROFILES)) {
      const view = derive({ experiment, auth })
      const t = buildTimeline(view)
      for (let i = 0; i < t.length; i += 1) {
        for (const p of PROGRESS_SAMPLES) {
          const f = frameAt(t, view, i, p)
          assert.equal(f.auth.kind, null, `${experiment}/${auth}/${t[i].id}@${p}`)
          assert.equal(f.auth.token, 0, `${experiment}/${auth}/${t[i].id}@${p}`)
        }
      }
    }
  }
})

test('summary tone distinguishes success, expected rejection and warnings', () => {
  const lastTone = (view) => {
    const t = buildTimeline(view)
    return frameAt(t, view, t.length - 1, 1).tone
  }
  assert.equal(lastTone(derive({ experiment: 'hybrid' })), 'success')
  assert.equal(lastTone(derive({ experiment: 'hostname_mismatch' })), 'blocked')
  assert.equal(lastTone(derive({ experiment: 'hostname_mismatch', outcome: 'CONNECTED' })), 'warning')
})

test('frameAt clamps out-of-range stage indexes and progress', () => {
  const view = derive({ experiment: 'classical' })
  const t = buildTimeline(view)
  const last = frameAt(t, view, t.length - 1, 1)
  assert.deepEqual(frameAt(t, view, 999, 5), last)
  assert.deepEqual(frameAt(t, view, -5, -1), frameAt(t, view, 0, 0))
})

// ─── Rejection wording (no inferred handshake stages) ─────────────────────────
test('the exact rejected-connection wording is used', () => {
  assert.equal(KEY_NOT_VERIFIED_REJECTED, 'Key establishment not verified — connection rejected.')
  assert.equal(KEY_NOT_VERIFIED, 'Key establishment not verified.')
})

test('every rejection stage and summary says key establishment was not verified', () => {
  for (const experiment of ['hostname_mismatch', 'untrusted_ca', 'group_mismatch', 'signature_mismatch']) {
    const t = buildTimeline(derive({ experiment }))
    const rejectStage = t.find((s) => s.kind === 'reject')
    assert.ok(rejectStage, experiment)
    assert.ok(rejectStage.explanation.includes(KEY_NOT_VERIFIED_REJECTED), `${experiment} reject stage`)
    const summary = t[t.length - 1]
    assert.ok(summary.explanation.includes(KEY_NOT_VERIFIED_REJECTED), `${experiment} summary`)
  }
})

test('rejection stages that rely on a single outcome say earlier stages were not observed', () => {
  for (const experiment of ['hostname_mismatch', 'untrusted_ca', 'signature_mismatch']) {
    const t = buildTimeline(derive({ experiment }))
    const rejectStage = t.find((s) => s.kind === 'reject')
    assert.match(rejectStage.explanation, /not observed/, experiment)
  }
})

test('a rejected run never contains a certificate-presented or key-exchange-completed stage', () => {
  for (const experiment of ['hostname_mismatch', 'untrusted_ca', 'group_mismatch', 'signature_mismatch']) {
    const t = buildTimeline(derive({ experiment }))
    for (const s of t) {
      assert.doesNotMatch(s.title, /presented|completed|established|protected channel/i, `${experiment}/${s.id}`)
    }
  }
})

test('the group-mismatch strands are described as configured groups, not an observed exchange', () => {
  const t = buildTimeline(derive({ experiment: 'group_mismatch' }))
  assert.match(t[stageIndex(t, 'reject_group')].explanation, /configured groups, not an observed exchange/)
})

// ─── Component breakdown ──────────────────────────────────────────────────────
test('a verified hybrid run separates the four cryptographic components', () => {
  const view = derive({ experiment: 'hybrid', auth: 'rsa' })
  const c = view.components
  assert.equal(c.x25519.status, 'NEGOTIATED')
  assert.equal(c.mlkem.status, 'NEGOTIATED')
  assert.equal(c.authentication.status, 'VERIFIED')
  assert.match(c.authentication.label, /RSA-2048/)
  assert.equal(c.data.status, 'PROTECTED')
  assert.equal(view.cipherLabel, 'AES-256-GCM')
  assert.match(c.data.detail, /AES-256-GCM/)
  // The backend reports a single group, so components are not verified separately.
  assert.match(c.x25519.detail, /not each component separately/)
  assert.match(c.mlkem.detail, /not each component separately/)
})

test('a verified classical run does not use ML-KEM', () => {
  const c = derive({ experiment: 'classical', auth: 'ecdsa_p256' }).components
  assert.equal(c.x25519.status, 'NEGOTIATED')
  assert.equal(c.mlkem.status, 'NOT_USED')
  assert.match(c.authentication.label, /ECDSA P-256/)
})

test('a rejected run marks key establishment, authentication and data as not verified or not shown', () => {
  for (const experiment of ['hostname_mismatch', 'untrusted_ca', 'group_mismatch', 'signature_mismatch']) {
    const c = derive({ experiment, auth: 'mldsa65' }).components
    assert.equal(c.x25519.status, 'NOT_VERIFIED', experiment)
    assert.equal(c.mlkem.status, 'NOT_VERIFIED', experiment)
    assert.equal(c.x25519.detail, KEY_NOT_VERIFIED_REJECTED, experiment)
    assert.equal(c.authentication.status, 'NOT_VERIFIED', experiment)
    assert.equal(c.data.status, 'NOT_SHOWN', experiment)
  }
})

test('an unexpected acceptance uses the non-rejection wording and shows no data', () => {
  const c = derive({ experiment: 'hostname_mismatch', outcome: 'CONNECTED' }).components
  assert.equal(c.x25519.detail, KEY_NOT_VERIFIED)
  assert.equal(c.data.status, 'NOT_SHOWN')
})

test('the cipher label is parsed from the reported suite and never invented', () => {
  const base = makeResult({ experiment: 'hybrid' })
  const aes128 = deriveEvidence({ ...base, evidence: { ...base.evidence, cipher_suite: 'TLS_AES_128_GCM_SHA256' } })
  assert.equal(aes128.cipherLabel, 'AES-128-GCM')

  const chacha = deriveEvidence({ ...base, evidence: { ...base.evidence, cipher_suite: 'TLS_CHACHA20_POLY1305_SHA256' } })
  assert.equal(chacha.cipherLabel, null)
  assert.match(chacha.components.data.detail, /TLS_CHACHA20_POLY1305_SHA256/)
})

// ─── Playback comes from the returned result, never the selection ─────────────
test('evidence and timeline depend only on the returned response', () => {
  // The function takes no selection at all: two different responses give
  // different timelines regardless of anything else.
  const hybrid = derive({ experiment: 'hybrid', auth: 'mldsa65' })
  const classical = derive({ experiment: 'classical', auth: 'rsa' })
  assert.equal(hybrid.experiment, 'hybrid')
  assert.equal(hybrid.profileId, 'mldsa65')
  assert.ok(ids(buildTimeline(hybrid)).includes('key_fuse'))
  assert.equal(classical.profileId, 'rsa')
  assert.ok(!ids(buildTimeline(classical)).includes('key_fuse'))
})

test('a response for a different request is rejected before it can be displayed', () => {
  const raw = makeResult({ experiment: 'classical', auth: 'rsa' })
  const selected = { experiment: 'hybrid', authentication: 'mldsa65' }
  assert.equal(validateTlsResult(raw, selected).ok, false)
})

// ─── Run state: clearing and stale responses ──────────────────────────────────
test('starting a run clears previous evidence immediately', () => {
  const raw = makeResult()
  let s = runReducer(initialRun, { type: 'START', seq: 1, requested: { experiment: 'hybrid', authentication: 'rsa' } })
  s = runReducer(s, { type: 'SUCCESS', seq: 1, raw })
  assert.equal(s.status, 'ready')
  assert.ok(s.raw)

  s = runReducer(s, { type: 'START', seq: 2, requested: { experiment: 'classical', authentication: 'rsa' } })
  assert.equal(s.status, 'running')
  assert.equal(s.raw, null)
  assert.equal(s.error, null)
})

test('a late response from a superseded run is ignored', () => {
  const oldRaw = makeResult({ experiment: 'hybrid' })
  const newRaw = makeResult({ experiment: 'classical' })
  let s = runReducer(initialRun, { type: 'START', seq: 1, requested: {} })
  s = runReducer(s, { type: 'START', seq: 2, requested: {} })

  const afterStale = runReducer(s, { type: 'SUCCESS', seq: 1, raw: oldRaw })
  assert.equal(afterStale, s)
  assert.equal(afterStale.status, 'running')

  const afterStaleFailure = runReducer(s, { type: 'FAILURE', seq: 1, error: 'late' })
  assert.equal(afterStaleFailure, s)

  const done = runReducer(s, { type: 'SUCCESS', seq: 2, raw: newRaw })
  assert.equal(done.status, 'ready')
  assert.equal(done.raw.experiment, 'classical')
})

test('a result cannot be applied twice or after a failure', () => {
  const raw = makeResult()
  let s = runReducer(initialRun, { type: 'START', seq: 1, requested: {} })
  s = runReducer(s, { type: 'FAILURE', seq: 1, error: 'Backend unavailable' })
  assert.equal(s.status, 'error')
  assert.equal(s.raw, null)
  assert.equal(runReducer(s, { type: 'SUCCESS', seq: 1, raw }), s)

  let ok = runReducer(initialRun, { type: 'START', seq: 3, requested: {} })
  ok = runReducer(ok, { type: 'SUCCESS', seq: 3, raw })
  assert.equal(runReducer(ok, { type: 'SUCCESS', seq: 3, raw: makeResult({ experiment: 'classical' }) }), ok)
})

test('invalid and failed runs keep no evidence', () => {
  let s = runReducer(initialRun, { type: 'START', seq: 1, requested: {} })
  s = runReducer(s, { type: 'INVALID', seq: 1, error: 'bad', details: ['x'] })
  assert.equal(s.status, 'invalid')
  assert.equal(s.raw, null)
  assert.deepEqual(s.details, ['x'])

  s = runReducer(initialRun, { type: 'START', seq: 1, requested: {} })
  s = runReducer(s, { type: 'FAILURE', seq: 1, error: 'timeout' })
  assert.equal(s.raw, null)
  assert.equal(s.error, 'timeout')
})

test('RESET returns to idle and unknown actions are ignored', () => {
  const s = runReducer(initialRun, { type: 'START', seq: 4, requested: {} })
  const reset = runReducer(s, { type: 'RESET' })
  assert.equal(reset.status, 'idle')
  assert.ok(reset.seq > s.seq)
  assert.equal(runReducer(s, { type: 'DELETE_EVERYTHING' }), s)
  assert.equal(Object.isFrozen(initialRun), true)
})

// ─── Audit references ─────────────────────────────────────────────────────────
const LOG_ID = '11111111-2222-3333-4444-555555555555'

test('isUuid accepts only well-formed ids', () => {
  assert.equal(isUuid(LOG_ID), true)
  assert.equal(isUuid(` ${LOG_ID} `), true)
  for (const bad of ['', 'abc', '../../etc/passwd', `${LOG_ID}x`, null, undefined, 7]) {
    assert.equal(isUuid(bad), false, String(bad))
  }
})

test('checkAuditEvent confirms a matching audit record', () => {
  const event = {
    log_id: LOG_ID,
    event_type: 'TLS_SECURITY_EXPERIMENT',
    outcome: 'SUCCESS',
    session_id: null,
  }
  assert.deepEqual(
    checkAuditEvent(event, { logId: LOG_ID, eventType: 'TLS_SECURITY_EXPERIMENT', outcome: 'SUCCESS' }),
    { ok: true, reasons: [] }
  )
})

test('checkAuditEvent reports every kind of mismatch', () => {
  const event = {
    log_id: LOG_ID,
    event_type: 'CRYPTO_BENCHMARK',
    outcome: 'FAILURE',
    session_id: 'other-session',
  }
  const result = checkAuditEvent(event, {
    logId: 'different',
    eventType: 'TLS_SECURITY_EXPERIMENT',
    outcome: 'SUCCESS',
    sessionId: 'expected-session',
  })
  assert.equal(result.ok, false)
  assert.equal(result.reasons.length, 4)

  assert.equal(checkAuditEvent(null, { logId: LOG_ID }).ok, false)
  assert.equal(checkAuditEvent('text', { logId: LOG_ID }).ok, false)
})

// ─── Persisted migration workflow ─────────────────────────────────────────────
const SID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const AUDIT_ID = '99999999-8888-7777-6666-555555555555'

const HYBRID_CONFIG = {
  server_group: 'X25519MLKEM768',
  client_group: 'X25519MLKEM768',
  tls_version: 'TLSv1.3',
  authentication: 'RSA',
  config_version: 2,
}
const CLASSICAL_CONFIG = { ...HYBRID_CONFIG, server_group: 'X25519', client_group: 'X25519', config_version: 1 }

function makeSession(over = {}) {
  return {
    session_id: SID,
    actor: 'local_lab_operator',
    current_phase: 'REPORT',
    configuration: { ...HYBRID_CONFIG },
    approvals: [{
      approval_id: 'ap-1',
      action_item_id: 'migrate-to-hybrid',
      decision: 'APPROVED',
      actor: 'local_lab_operator',
      timestamp: '2026-01-01T00:00:00+00:00',
    }],
    completed_at: '2026-01-01T00:05:00+00:00',
    ...over,
  }
}

function makeReport(over = {}) {
  return {
    session_id: SID,
    final_status: 'MIGRATION_VERIFIED',
    migration_outcome: 'SUCCESS',
    verification_id: 'v-1',
    verification_audit_id: AUDIT_ID,
    algorithm_before: 'X25519',
    algorithm_attempted: 'X25519MLKEM768',
    negotiated_group: 'X25519MLKEM768',
    final_configuration: { ...HYBRID_CONFIG },
    rollback_status: 'NOT_REQUIRED',
    failure_reason: null,
    authentication_remains_classical: true,
    generated_at: '2026-01-01T00:05:00+00:00',
    ...over,
  }
}

test('validateMigrationSession accepts a valid session and rejects bad ones', () => {
  assert.equal(validateMigrationSession(makeSession(), SID).ok, true)
  assert.equal(validateMigrationSession(makeSession(), 'bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee').ok, false)
  assert.equal(validateMigrationSession(makeSession({ current_phase: 'PWNED' }), SID).ok, false)
  assert.equal(validateMigrationSession(makeSession({ configuration: null }), SID).ok, false)
  assert.equal(validateMigrationSession(makeSession({ approvals: null }), SID).ok, false)
  assert.equal(validateMigrationSession(null, SID).ok, false)
})

test('validateMigrationReport accepts a valid report and rejects bad ones', () => {
  assert.equal(validateMigrationReport(makeReport(), SID).ok, true)
  assert.equal(validateMigrationReport(makeReport({ session_id: 'other' }), SID).ok, false)
  assert.equal(validateMigrationReport(makeReport({ final_status: 'SUCCESS!!' }), SID).ok, false)
  assert.equal(validateMigrationReport(makeReport({ migration_outcome: 'MAYBE' }), SID).ok, false)
  assert.equal(validateMigrationReport(makeReport({ verification_audit_id: '' }), SID).ok, false)
  assert.equal(validateMigrationReport(makeReport({ final_configuration: null }), SID).ok, false)
  assert.equal(validateMigrationReport(undefined, SID).ok, false)
})

test('a migration is shown as verified only when report, configuration and approval agree', () => {
  const view = deriveMigrationView(makeSession(), makeReport())
  assert.equal(view.status, 'VERIFIED')
  assert.equal(view.verified, true)
  assert.equal(view.verification.before, 'X25519')
  assert.equal(view.verification.negotiatedGroup, 'X25519MLKEM768')
  assert.equal(view.auditRef, AUDIT_ID)
  assert.equal(view.verification.authenticationRemainsClassical, true)
})

test('approval alone is never shown as a successful migration', () => {
  const noReport = deriveMigrationView(
    makeSession({ current_phase: 'APPROVE', configuration: { ...CLASSICAL_CONFIG }, completed_at: null }),
    null
  )
  assert.equal(noReport.status, 'APPROVED_UNVERIFIED')
  assert.equal(noReport.verified, false)
  assert.equal(noReport.verification, null)
  assert.match(noReport.statusText, /not shown as completed/)

  // Even if the persisted configuration already reads hybrid, without a
  // verification report the migration is not claimed.
  const hybridNoReport = deriveMigrationView(makeSession({ completed_at: null }), null)
  assert.equal(hybridNoReport.verified, false)
  assert.equal(hybridNoReport.status, 'APPROVED_UNVERIFIED')
})

test('no approval and a human rejection are reported as such', () => {
  const none = deriveMigrationView(makeSession({ approvals: [], configuration: { ...CLASSICAL_CONFIG } }), null)
  assert.equal(none.status, 'NOT_APPROVED')
  assert.equal(none.approval.status, 'NONE')

  const rejected = deriveMigrationView(
    makeSession({
      configuration: { ...CLASSICAL_CONFIG },
      approvals: [{ approval_id: 'x', action_item_id: 'migrate-to-hybrid', decision: 'REJECTED', actor: 'a', timestamp: 't' }],
    }),
    null
  )
  assert.equal(rejected.status, 'REJECTED')
  assert.equal(rejected.verified, false)

  const unknown = deriveMigrationView(
    makeSession({ approvals: [{ action_item_id: 'migrate-to-hybrid', decision: 'MAYBE' }], configuration: { ...CLASSICAL_CONFIG } }),
    null
  )
  assert.equal(unknown.approval.status, 'NONE')
})

test('a report that contradicts the persisted configuration is flagged, not trusted', () => {
  const view = deriveMigrationView(
    makeSession({ configuration: { ...CLASSICAL_CONFIG } }),
    makeReport() // report claims hybrid, persisted configuration is classical
  )
  assert.equal(view.status, 'INCONSISTENT')
  assert.equal(view.verified, false)
})

test('a verified-looking report without matching criteria needs manual review', () => {
  const cases = [
    makeReport({ negotiated_group: 'X25519' }),
    makeReport({ rollback_status: 'VERIFIED' }),
    makeReport({ migration_outcome: 'FAILURE' }),
    makeReport({ final_status: 'MANUAL_REVIEW_REQUIRED' }),
  ]
  for (const report of cases) {
    const view = deriveMigrationView(makeSession(), report)
    assert.equal(view.status, 'MANUAL_REVIEW', JSON.stringify(report))
    assert.equal(view.verified, false)
  }

  const noApproval = deriveMigrationView(makeSession({ approvals: [] }), makeReport())
  assert.equal(noApproval.status, 'MANUAL_REVIEW')
  assert.equal(noApproval.verified, false)
})

test('a failed migration with a verified rollback is reported as recovered, not migrated', () => {
  const report = makeReport({
    final_status: 'MIGRATION_FAILED_RECOVERY_VERIFIED',
    migration_outcome: 'FAILURE',
    rollback_status: 'VERIFIED',
    negotiated_group: null,
    final_configuration: { ...CLASSICAL_CONFIG },
    failure_reason: 'Hybrid verification did not succeed.',
  })
  const view = deriveMigrationView(makeSession({ configuration: { ...CLASSICAL_CONFIG } }), report)
  assert.equal(view.status, 'FAILED_RECOVERED')
  assert.equal(view.verified, false)
  assert.equal(view.verification.failureReason, 'Hybrid verification did not succeed.')
})