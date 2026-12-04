// Step 37 — Chapter 3 Performance Analyst prerequisite (pure, testable).
//
// The Performance Analyst only analyses a complete, verified, compatible
// X25519 / ML-KEM-768 / hybrid benchmark set (same payload and iterations).
// Readiness comes from GET /crypto/benchmark/readiness, which applies the
// orchestrator's own selection policy to this visitor's history; this module
// never re-implements that policy. It only decides which measurements are
// missing, runs them one at a time through the existing benchmark endpoint,
// re-checks readiness, and then starts the existing investigation.
//
// Nothing here is called automatically: the caller runs it from the explicit
// "Run required benchmarks & investigate" control, under the page's single
// in-flight lock. Failed or uncertain requests are never repeated.

export const REQUIRED_ALGORITHMS = Object.freeze(['x25519', 'mlkem', 'hybrid'])
export const PREP_DEFAULTS = Object.freeze({ iterations: 100, payloadBytes: 1024 })

export const ALGORITHM_LABEL = Object.freeze({
  x25519: 'X25519',
  mlkem: 'ML-KEM-768',
  hybrid: 'hybrid (X25519 + ML-KEM-768)',
})

export const STAGE_LABEL = Object.freeze({
  CHECKING: 'Checking benchmark evidence',
  RUN_x25519: 'Running X25519 benchmark',
  RUN_mlkem: 'Running ML-KEM-768 benchmark',
  RUN_hybrid: 'Running hybrid benchmark',
  VERIFYING: 'Verifying benchmark evidence',
  INVESTIGATING: 'Starting four-agent investigation',
  DONE: 'Investigation completed',
})

export const WHY_MEASUREMENTS =
  'The Performance Analyst only analyses real measurements: one verified benchmark each for X25519, ' +
  'ML-KEM-768 and the hybrid, with the same payload size and iteration count. Without them it is skipped ' +
  'and the recommendation records performance as UNKNOWN.'

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Normalised readiness view, or null for an unusable response. */
export function readinessView(raw) {
  if (!isObject(raw) || typeof raw.ready !== 'boolean') return null
  const runs = Array.isArray(raw.runs) ? raw.runs.filter(isObject) : []
  const present = Array.isArray(raw.present_at_default)
    ? raw.present_at_default.filter((a) => REQUIRED_ALGORITHMS.includes(a))
    : []
  const params = isObject(raw.parameters) ? raw.parameters : null
  return {
    ready: raw.ready === true && runs.length === REQUIRED_ALGORITHMS.length && Boolean(params),
    reason: typeof raw.reason === 'string' ? raw.reason : null,
    parameters: params && Number.isInteger(params.payload_bytes) && Number.isInteger(params.iterations)
      ? { payloadBytes: params.payload_bytes, iterations: params.iterations }
      : null,
    runs: runs.map((r) => ({
      algorithm: r.algorithm,
      label: ALGORITHM_LABEL[r.algorithm] || String(r.algorithm),
      runId: typeof r.run_id === 'string' ? r.run_id : null,
      auditId: typeof r.audit_log_id === 'string' ? r.audit_log_id : null,
      meanMs: typeof r.mean_ms === 'number' ? r.mean_ms : null,
      verificationRatePct: typeof r.verification_rate_pct === 'number' ? r.verification_rate_pct : null,
    })),
    presentAtDefault: present,
  }
}

/** Algorithms still to measure at the default parameters (never re-measure what exists). */
export function benchmarksToRun(view) {
  if (view?.ready) return []
  const present = new Set(view?.presentAtDefault || [])
  return REQUIRED_ALGORITHMS.filter((a) => !present.has(a))
}

export class PrepError extends Error {
  constructor(message, { stage = null, recorded = [], stale = false, status = null } = {}) {
    super(message)
    this.name = 'PrepError'
    this.stage = stage
    this.recorded = recorded
    this.stale = stale
    this.status = status
  }
}

/** Plain-language failure text; never suggests an automatic retry. */
export function describeFailure(err, what) {
  const status = err?.status ?? null
  if (status === 429 && err?.code === 'VISITOR_BUSY') {
    return `${what} was not run: an earlier experiment of yours is still running (possibly in another tab). ` +
      'Measurements already recorded are kept. Wait for it to finish, then choose the action again.'
  }
  if (status === 429) {
    return `${what} was not run: the lab's request limit was reached. Measurements already recorded are kept. ` +
      'Wait a moment, then choose the action again.'
  }
  if (status === 503) {
    return `${what} was not run: the lab is busy. Measurements already recorded are kept. Try again in a few seconds.`
  }
  if (!status && !/timed out|timeout/i.test(String(err?.message || ''))) {
    return `${what} could not reach the backend. Measurements already recorded are kept; nothing was repeated automatically.`
  }
  if (!status || /timed out|timeout/i.test(String(err?.message || ''))) {
    return `${what} did not answer in time, so its outcome is uncertain. Nothing was repeated automatically; ` +
      'the evidence is re-checked before anything else is run.'
  }
  return `${what} failed: ${err?.message || 'unknown error'}. Measurements already recorded are kept.`
}

/**
 * Run the missing benchmarks one at a time, verify readiness, then investigate.
 * deps: { getReadiness, runBenchmark(alg, iterations, payloadBytes), investigate, onStage, isCurrent }.
 * Throws PrepError on any failure (and with stale=true if the chapter or
 * session changed meanwhile, so the caller can drop the result silently).
 */
export async function prepareAndInvestigate({ getReadiness, runBenchmark, investigate, onStage, isCurrent = () => true }) {
  const recorded = []
  const guard = () => {
    if (!isCurrent()) throw new PrepError('Superseded by navigation.', { stale: true, recorded })
  }
  const stage = (id) => { guard(); onStage?.(id) }

  stage('CHECKING')
  let view = readinessView(await getReadiness())
  guard()
  if (!view) throw new PrepError('The benchmark readiness response could not be read.', { stage: 'CHECKING', recorded })

  const plan = benchmarksToRun(view)
  for (const algorithm of plan) {
    stage(`RUN_${algorithm}`)
    const what = `The ${ALGORITHM_LABEL[algorithm]} benchmark`
    let result
    try {
      result = await runBenchmark(algorithm, PREP_DEFAULTS.iterations, PREP_DEFAULTS.payloadBytes)
    } catch (err) {
      throw new PrepError(describeFailure(err, what), { stage: `RUN_${algorithm}`, recorded, status: err?.status ?? null })
    }
    guard()
    if (!isObject(result) || result.status !== 'SUCCESS') {
      throw new PrepError(`${what} completed but did not verify every iteration, so it cannot be used. ` +
        'Measurements already recorded are kept.', { stage: `RUN_${algorithm}`, recorded })
    }
    recorded.push(algorithm)
  }

  if (!view.ready) {
    stage('VERIFYING')
    view = readinessView(await getReadiness())
    guard()
    if (!view?.ready) {
      throw new PrepError(`Benchmark evidence is still incomplete: ${view?.reason || 'no compatible set was found'}. ` +
        'The investigation was not started.', { stage: 'VERIFYING', recorded })
    }
  }

  stage('INVESTIGATING')
  await investigate()
  guard()
  onStage?.('DONE')
  return { recorded, readiness: view }
}

/** Recovery note when the recorded investigation already skipped the Performance Analyst. */
export function skippedPerformanceNote(investigation) {
  const perf = investigation?.agents?.find?.((a) => a.id === 'performance_analyst')
  if (!perf || perf.exec?.mode !== 'INSUFFICIENT_EVIDENCE') return null
  return 'Performance analysis was skipped for this session because no compatible measurements existed when the ' +
    'investigation ran. The recorded investigation is kept unchanged, and the workflow does not re-run it for this ' +
    'session. To include measured performance, run the three benchmarks in the Benchmarks lab, then begin a new story.'
}
