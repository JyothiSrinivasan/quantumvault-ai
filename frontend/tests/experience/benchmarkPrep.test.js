// Step 37: Chapter 3 Performance Analyst prerequisite.
// Run: node --test tests/experience/benchmarkPrep.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  PREP_DEFAULTS, REQUIRED_ALGORITHMS, STAGE_LABEL, benchmarksToRun, describeFailure,
  prepareAndInvestigate, readinessView, skippedPerformanceNote,
} from '../../src/experience/benchmarkPrep.js'

const READY = {
  ready: true, reason: null, parameters: { payload_bytes: 1024, iterations: 100 },
  present_at_default: ['hybrid', 'mlkem', 'x25519'],
  runs: ['x25519', 'mlkem', 'hybrid'].map((a) => ({ algorithm: a, run_id: `run-${a}`, audit_log_id: `audit-${a}`, mean_ms: 1, verification_rate_pct: 100 })),
}
const EMPTY = { ready: false, reason: 'No complete compatible benchmark set found.', parameters: null, present_at_default: [], runs: [] }

function harness({ readiness = [EMPTY, READY], benchmark = () => ({ status: 'SUCCESS' }), current = () => true } = {}) {
  const calls = { readiness: 0, benchmarks: [], investigate: 0, stages: [], active: 0, maxActive: 0 }
  const queue = [...readiness]
  return {
    calls,
    deps: {
      getReadiness: async () => { calls.readiness += 1; return queue.length > 1 ? queue.shift() : queue[0] },
      runBenchmark: async (...args) => {
        calls.benchmarks.push(args)
        calls.active += 1
        calls.maxActive = Math.max(calls.maxActive, calls.active)
        await new Promise((r) => setTimeout(r, 1))
        calls.active -= 1
        return benchmark(...args)
      },
      investigate: async () => { calls.investigate += 1 },
      onStage: (s) => calls.stages.push(s),
      isCurrent: current,
    },
  }
}

test('readiness view: only a complete set counts as ready', () => {
  assert.equal(readinessView(null), null)
  assert.equal(readinessView({ ready: 'yes' }), null)
  const ready = readinessView(READY)
  assert.equal(ready.ready, true)
  assert.deepEqual(ready.parameters, { payloadBytes: 1024, iterations: 100 })
  assert.equal(ready.runs.find((r) => r.algorithm === 'mlkem').runId, 'run-mlkem')
  // A response claiming ready with fewer than three runs is not trusted.
  assert.equal(readinessView({ ...READY, runs: READY.runs.slice(0, 2) }).ready, false)
})

test('first-time visitor runs exactly the three required benchmarks (never AES)', () => {
  assert.deepEqual(benchmarksToRun(readinessView(EMPTY)), ['x25519', 'mlkem', 'hybrid'])
  assert.deepEqual(REQUIRED_ALGORITHMS, ['x25519', 'mlkem', 'hybrid'])
  assert.ok(!REQUIRED_ALGORITHMS.includes('aes'))
  assert.deepEqual(benchmarksToRun(readinessView(READY)), [])
  // After a partial failure only the missing measurement is repeated (by the visitor's choice).
  assert.deepEqual(benchmarksToRun(readinessView({ ...EMPTY, present_at_default: ['x25519', 'mlkem'] })), ['hybrid'])
})

test('preparation runs sequentially with the defaults, verifies, then investigates once', async () => {
  const { calls, deps } = harness()
  await prepareAndInvestigate(deps)
  assert.deepEqual(calls.stages, ['CHECKING', 'RUN_x25519', 'RUN_mlkem', 'RUN_hybrid', 'VERIFYING', 'INVESTIGATING', 'DONE'])
  assert.deepEqual(calls.benchmarks, REQUIRED_ALGORITHMS.map((a) => [a, PREP_DEFAULTS.iterations, PREP_DEFAULTS.payloadBytes]))
  assert.equal(PREP_DEFAULTS.iterations, 100)
  assert.equal(PREP_DEFAULTS.payloadBytes, 1024)
  assert.equal(calls.maxActive, 1, 'never more than one benchmark in flight')
  assert.equal(calls.investigate, 1)
  assert.equal(calls.readiness, 2)
  for (const s of calls.stages) assert.ok(STAGE_LABEL[s], s)
})

test('existing compatible evidence is reused without rerunning benchmarks', async () => {
  const { calls, deps } = harness({ readiness: [READY] })
  await prepareAndInvestigate(deps)
  assert.deepEqual(calls.benchmarks, [])
  assert.deepEqual(calls.stages, ['CHECKING', 'INVESTIGATING', 'DONE'])
  assert.equal(calls.investigate, 1)
})

test('rate-limited benchmark stops safely: recorded runs kept, nothing repeated, no investigation', async () => {
  const { calls, deps } = harness({
    benchmark: (a) => { if (a === 'mlkem') { const e = new Error('limited'); e.status = 429; throw e } return { status: 'SUCCESS' } },
  })
  await assert.rejects(prepareAndInvestigate(deps), (err) => {
    assert.equal(err.name, 'PrepError')
    assert.equal(err.stage, 'RUN_mlkem')
    assert.deepEqual(err.recorded, ['x25519'])
    assert.match(err.message, /request limit/)
    assert.match(err.message, /already recorded are kept/)
    return true
  })
  assert.deepEqual(calls.benchmarks.map((b) => b[0]), ['x25519', 'mlkem'], 'mlkem attempted once, hybrid never')
  assert.equal(calls.investigate, 0)
})

test('an unverified benchmark result is never used', async () => {
  const { calls, deps } = harness({ benchmark: (a) => ({ status: a === 'hybrid' ? 'FAILURE' : 'SUCCESS' }) })
  await assert.rejects(prepareAndInvestigate(deps), /did not verify every iteration/)
  assert.equal(calls.investigate, 0)
})

test('evidence still incomplete after measuring: the investigation is not started', async () => {
  const { calls, deps } = harness({ readiness: [EMPTY, { ...EMPTY, reason: 'payload mismatch' }] })
  await assert.rejects(prepareAndInvestigate(deps), (err) => err.stage === 'VERIFYING' && /payload mismatch/.test(err.message))
  assert.equal(calls.investigate, 0)
})

test('navigation away drops the result (stale) and stops further requests', async () => {
  let live = true
  const { calls, deps } = harness({ benchmark: () => { live = false; return { status: 'SUCCESS' } }, current: () => live })
  await assert.rejects(prepareAndInvestigate(deps), (err) => err.stale === true)
  assert.equal(calls.benchmarks.length, 1)
  assert.equal(calls.investigate, 0)
})

test('uncertain outcomes are described as uncertain, never retried', () => {
  assert.match(describeFailure({ message: 'The request timed out. Please try again.' }, 'The X25519 benchmark'), /outcome is uncertain/)
  assert.match(describeFailure({ status: 503 }, 'The X25519 benchmark'), /busy/)
  assert.match(describeFailure({ status: 429, code: 'VISITOR_BUSY' }, 'The X25519 benchmark'), /still running/)
  assert.doesNotMatch(describeFailure({ status: 429, code: 'VISITOR_BUSY' }, 'x'), /request limit/)
  assert.match(describeFailure({ message: 'Backend unavailable' }, 'The X25519 benchmark'), /could not reach the backend/)
  for (const text of [describeFailure({ status: 429 }, 'x'), describeFailure({ status: 500, message: 'boom' }, 'x')]) {
    assert.doesNotMatch(text, /retrying automatically|will retry/i)
  }
})

test('recorded investigation with a skipped Performance Analyst gets a recovery note, nothing else', () => {
  const skipped = { agents: [{ id: 'performance_analyst', exec: { mode: 'INSUFFICIENT_EVIDENCE' } }] }
  assert.match(skippedPerformanceNote(skipped), /kept unchanged/)
  assert.equal(skippedPerformanceNote({ agents: [{ id: 'performance_analyst', exec: { mode: 'DETERMINISTIC_FALLBACK' } }] }), null)
  assert.equal(skippedPerformanceNote(null), null)
})

test('page wiring: explicit action only, shared lock, story flow unchanged', () => {
  const page = readFileSync(new URL('../../src/pages/ExperiencePage.jsx', import.meta.url), 'utf8')
  const panels = readFileSync(new URL('../../src/experience/ChapterPanels.jsx', import.meta.url), 'utf8')
  const flow = readFileSync(new URL('../../src/experience/storyFlow.js', import.meta.url), 'utf8')
  // The combined action is the existing investigate handler, under the same lock and op name.
  assert.match(page, /const onInvestigate = \(prepare\) => runOp\('investigate', async \(\) => \{/)
  assert.match(page, /const onPrepareAndInvestigate = \(\) => onInvestigate\(true\)/)
  assert.match(page, /if \(prepare !== true\) \{\s*await investigateSession\(\)\s*return\s*\}/, 'a click event never triggers benchmarks')
  assert.equal(page.match(/prepareAndInvestigate\(\{/g)?.length, 1, 'called from one place only')
  // Opening the chapter only reads readiness; it never starts benchmarks.
  const effect = page.slice(page.indexOf('const chapter3Open'), page.indexOf('// Chapter 3: advance DISCOVER'))
  assert.ok(effect.length > 0)
  assert.match(effect, /loadReadiness\(\)/)
  assert.doesNotMatch(effect, /cryptoApi\.benchmark\(|prepareAndInvestigate|workflowApi\.investigate/)
  // The visible action and the explicit evidence-insufficient choice.
  assert.match(panels, /Run required benchmarks & investigate/)
  assert.match(panels, /Investigate without benchmarks \(the Performance Analyst will be skipped\)/)
  // Story flow still waits for the recorded investigation and calls no API.
  assert.match(flow, /case 2: return recorded\('investigation'\)/)
  assert.doesNotMatch(flow, /Api\.|fetch\(/)
  // The preparation never approves, executes or changes configuration.
  const prep = readFileSync(new URL('../../src/experience/benchmarkPrep.js', import.meta.url), 'utf8')
  assert.doesNotMatch(prep, /approve|execute|verify\(|advance\(/i)
})
