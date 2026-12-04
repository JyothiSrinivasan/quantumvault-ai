/**
 * QuantumVault AI — Benchmarks measurement arena model (pure; Step 32B Group C).
 *
 * Built only from backend benchmark results (POST /crypto/benchmark or the
 * stored history). Nothing is estimated:
 *   - a lane shows statistics only when the result validates; a missing or
 *     malformed statistic is "Not measured";
 *   - a run whose verified_iterations differ from its iterations is a failed
 *     lane and is never compared;
 *   - overheads are computed only between verified lanes measured with the
 *     same payload size and the same iteration count;
 *   - no progress or iteration telemetry exists while a benchmark runs, so
 *     the running state is indeterminate.
 * These are primitive (in-process) measurements, not TLS handshake latency.
 */

// Step 37: methodology disclosure shown on the Benchmarks page (Req 10.9).
export const BENCHMARK_METHODOLOGY =
  'Measurements are actual timings of local cryptographic experiments, not isolated TLS handshake latency ' +
  'or production-network benchmarks. Results depend on the hardware, operating system, system load, Python ' +
  'interpreter overhead and the cryptographic implementation. X25519 and ML-KEM have different operation ' +
  'structures (key agreement between two parties versus key generation, encapsulation and decapsulation), ' +
  'so compare them only across runs with matching parameters and verified results.'

export const ARENA_ALGORITHMS = Object.freeze([
  { id: 'aes', name: 'AES-256-GCM', kind: 'Symmetric authenticated encryption', hue: '#22d3ee' },
  { id: 'x25519', name: 'X25519', kind: 'Classical key agreement', hue: '#60a5fa' },
  { id: 'mlkem', name: 'ML-KEM-768', kind: 'Post-quantum key encapsulation', hue: '#a78bfa' },
  { id: 'hybrid', name: 'Hybrid X25519 + ML-KEM-768', kind: 'Hybrid key establishment', hue: '#c084fc' },
])

/** Key-establishment lanes compared against the classical X25519 baseline. */
export const OVERHEAD_PAIRS = Object.freeze([['mlkem', 'x25519'], ['hybrid', 'x25519']])

export const STAT_KEYS = Object.freeze([
  ['mean_ms', 'Mean'], ['median_ms', 'Median'], ['min_ms', 'Minimum'], ['max_ms', 'Maximum'], ['std_ms', 'Std. deviation'], ['p95_ms', 'P95'],
])

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const fin = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0
const posInt = (v) => Number.isInteger(v) && v > 0

/** Validate one benchmark result. A failed run is valid evidence of failure. */
export function validateBenchmark(r) {
  const errors = []
  if (!isObject(r)) return { ok: false, errors: ['The result is not an object.'] }
  if (!ARENA_ALGORITHMS.some((a) => a.id === r.algorithm_id)) errors.push('Unknown algorithm.')
  if (!posInt(r.iterations)) errors.push('Invalid iteration count.')
  if (!Number.isInteger(r.verified_iterations) || r.verified_iterations < 0 || r.verified_iterations > r.iterations) {
    errors.push('Invalid verified iteration count.')
  }
  if (!posInt(r.payload_bytes)) errors.push('Invalid payload size.')
  if (!isObject(r.measurements) || !isObject(r.measurements.total_experiment)) errors.push('Missing total measurement.')
  return { ok: errors.length === 0, errors }
}

/** Statistics of the total experiment; each value or null ("Not measured"). Inconsistent sets are rejected. */
export function totalStats(r) {
  const t = r?.measurements?.total_experiment
  if (!isObject(t)) return null
  const s = Object.fromEntries(STAT_KEYS.map(([k]) => [k, fin(t[k]) ? t[k] : null]))
  const { mean_ms: mean, median_ms: median, min_ms: min, max_ms: max, p95_ms: p95 } = s
  const ordered = [min, max].every((v) => v !== null)
    ? [mean, median, p95].every((v) => v === null || (v >= min - 1e-12 && v <= max + 1e-12))
    : true
  return ordered ? s : null
}

/** One lane per algorithm, from the given results (latest result per algorithm wins). */
export function arenaView(results = []) {
  const valid = []
  const rejected = []
  for (const r of Array.isArray(results) ? results : []) {
    const v = validateBenchmark(r)
    if (v.ok) valid.push(r)
    else rejected.push({ result: r, errors: v.errors })
  }
  const byAlg = {}
  for (const r of valid) byAlg[r.algorithm_id] = r

  const lanes = ARENA_ALGORITHMS.map((a) => {
    const r = byAlg[a.id]
    if (!r) return { ...a, state: 'not_run', stats: null, result: null }
    const stats = totalStats(r)
    const verified = r.status === 'SUCCESS' && r.verified_iterations === r.iterations
    return {
      ...a,
      result: r,
      state: !verified ? 'failed' : stats ? 'measured' : 'incomplete',
      stats,
      iterations: r.iterations,
      verifiedIterations: r.verified_iterations,
      payloadBytes: r.payload_bytes,
      runId: r.run_id ?? null,
      auditId: r.audit_log_id ?? null,
    }
  })

  const measured = lanes.filter((l) => l.state === 'measured')
  const configs = new Set(measured.map((l) => `${l.payloadBytes}|${l.iterations}`))
  const comparable = measured.length >= 2 && configs.size === 1

  const overheads = OVERHEAD_PAIRS.map(([id, baseId]) => {
    const lane = lanes.find((l) => l.id === id)
    const base = lanes.find((l) => l.id === baseId)
    const ok = comparable && lane.state === 'measured' && base.state === 'measured' &&
      lane.stats.mean_ms !== null && base.stats.mean_ms !== null && base.stats.mean_ms > 0
    if (!ok) {
      const reason = lane.state !== 'measured' || base.state !== 'measured'
        ? 'Both lanes need a verified measurement.'
        : !comparable ? 'Measured with different payload sizes or iteration counts; not comparable.' : 'Mean not measured.'
      return { id, baseId, valid: false, reason }
    }
    const abs = lane.stats.mean_ms - base.stats.mean_ms
    return { id, baseId, valid: true, absMs: abs, pct: (abs / base.stats.mean_ms) * 100 }
  })

  const scaleMax = Math.max(0, ...measured.map((l) => l.stats.max_ms ?? l.stats.mean_ms ?? 0))
  return {
    lanes, comparable, overheads, rejected, scaleMax,
    mixedConfigurations: configs.size > 1,
    hasEvidence: lanes.some((l) => l.state !== 'not_run'),
  }
}

/** Fraction of the lane length for a value on the shared linear scale. */
export const laneFraction = (value, scaleMax) => (value === null || !(scaleMax > 0) ? 0 : Math.min(Math.max(value / scaleMax, 0), 1))

/**
 * Pulse period (seconds) encoding the recorded mean on a relative scale:
 * slower lane, slower pulse. 6 s for the fastest measured lane up to 16 s.
 */
export function pulsePeriod(mean, lanes) {
  const means = lanes.filter((l) => l.state === 'measured' && l.stats.mean_ms !== null).map((l) => l.stats.mean_ms)
  if (mean === null || !means.length) return null
  const lo = Math.min(...means)
  const hi = Math.max(...means)
  return hi === lo ? 10 : 6 + ((mean - lo) / (hi - lo)) * 10
}

/** Playback: one recorded stage per lane that has evidence. */
export function arenaTimeline(view) {
  return view.lanes.filter((l) => l.state !== 'not_run').map((l) => ({
    id: l.id, title: l.name, duration: 3.6,
    text: l.state === 'failed'
      ? `${l.name}: ${l.verifiedIterations}/${l.iterations} iterations verified. The run is not used for comparison.`
      : l.state === 'incomplete'
        ? `${l.name}: the statistics are missing or inconsistent. Nothing is displayed as measured.`
        : `${l.name}: ${l.iterations} verified iterations on a ${l.payloadBytes}-byte payload. Mean ${l.stats.mean_ms?.toFixed(4) ?? 'not measured'} ms.`,
  }))
}
