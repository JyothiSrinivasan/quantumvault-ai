/**
 * Retry accounting shared by the AI interfaces (Agents page, HNDL Threat
 * Analyst panel). Run: npm.cmd test
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { annotateRetryEvents, performedRetries } from '../src/components/agentMetrics.js'

function exhausted() {
  const events = []
  for (const n of [1, 2, 3]) {
    events.push(
      { stage: 'LLM_EXECUTION', decision: 'STARTED', reason: `Model attempt ${n}.` },
      { stage: 'OUTPUT_GUARDRAIL', decision: 'ALLOWED', reason: 'ok' },
      { stage: 'EVIDENCE_VALIDATION', decision: 'BLOCKED', reason: 'contradiction' },
      { stage: 'CORRECTIVE_RETRY', decision: 'REQUIRED', reason: 'EVIDENCE_CONTRADICTION' },
    )
  }
  events.push({ stage: 'FALLBACK', decision: 'STARTED', reason: 'exhausted' })
  return events
}

test('three attempts represent two retries performed', () => {
  assert.equal(performedRetries({ attempts: 3 }), 2)
  assert.equal(performedRetries({ attempts: 3, retryCount: 3 }), 2)
  assert.equal(performedRetries({ attempts: 3, events: exhausted() }), 2)
})

test('attempt markers are used when the attempts field is missing', () => {
  assert.equal(performedRetries({ events: exhausted() }), 2)
})

test('no model attempt means no retry (blocked or skipped agents)', () => {
  assert.equal(performedRetries({ attempts: 0, retryCount: 0 }), 0)
  assert.equal(performedRetries({}), 0)
  assert.equal(performedRetries({ attempts: 1 }), 0)
})

test('an older record without attempts falls back to its stored retry count', () => {
  assert.equal(performedRetries({ retryCount: 2 }), 2)
  assert.equal(performedRetries({ retryCount: -1 }), 0)
})

test('only the final CORRECTIVE_RETRY of an exhausted run is marked limit reached', () => {
  const marked = annotateRetryEvents(exhausted()).filter((e) => e.stage === 'CORRECTIVE_RETRY')
  assert.deepEqual(marked.map((e) => e.limitReached), [false, false, true])
  // Non-retry events are never marked, and inputs are not mutated.
  const input = exhausted()
  const out = annotateRetryEvents(input)
  assert.ok(out.filter((e) => e.stage !== 'CORRECTIVE_RETRY').every((e) => e.limitReached === false))
  assert.ok(!('limitReached' in input[0]))
  assert.deepEqual(annotateRetryEvents(null), [])
})
