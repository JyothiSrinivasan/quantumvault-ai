/**
 * Screen-space label de-overlap used by the 3D scenes. Run: npm.cmd test
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { rectsOverlap, resolveOverlaps } from '../../src/components/QuantumGhost/labelLayout.js'

const R = (x, y, w = 100, h = 30) => ({ x, y, w, h })

test('non-overlapping labels are all visible', () => {
  const v = resolveOverlaps([
    { id: 'client', priority: 3, rect: R(0, 0) },
    { id: 'server', priority: 3, rect: R(300, 0) },
    { id: 'ghost', priority: 2, rect: R(150, 100) },
  ])
  assert.deepEqual([...v].sort(), ['client', 'ghost', 'server'])
})

test('an overlapping lower-priority label is hidden', () => {
  const v = resolveOverlaps([
    { id: 'client', priority: 3, rect: R(0, 0) },
    { id: 'ghost', priority: 2, rect: R(50, 10) },
    { id: 'archive', priority: 4, rect: R(400, 0) },
  ])
  assert.ok(v.has('client') && v.has('archive'))
  assert.ok(!v.has('ghost'))
})

test('the rejection notice outranks every other label', () => {
  const v = resolveOverlaps([
    { id: 'rejected', priority: 5, rect: R(0, 0) },
    { id: 'client', priority: 3, rect: R(10, 5) },
    { id: 'archive', priority: 4, rect: R(20, 10) },
  ])
  assert.deepEqual([...v], ['rejected'])
})

test('ties are broken deterministically by id', () => {
  const a = resolveOverlaps([{ id: 'b', priority: 1, rect: R(0, 0) }, { id: 'a', priority: 1, rect: R(10, 0) }])
  const b = resolveOverlaps([{ id: 'a', priority: 1, rect: R(10, 0) }, { id: 'b', priority: 1, rect: R(0, 0) }])
  assert.deepEqual([...a], ['a'])
  assert.deepEqual([...b], ['a'])
})

test('a hidden label needs extra clearance to reappear (no flicker)', () => {
  const items = [
    { id: 'client', priority: 3, rect: R(0, 0) },
    { id: 'ghost', priority: 2, rect: R(106, 0) }, // 6 px gap: > pad 4, < pad 4 + reveal 10
  ]
  assert.ok(resolveOverlaps(items, { prevVisible: new Set(['client', 'ghost']) }).has('ghost'))
  assert.ok(!resolveOverlaps(items, { prevVisible: new Set(['client']) }).has('ghost'))
})

test('labels without a measurable rectangle are not placed', () => {
  const v = resolveOverlaps([{ id: 'x', priority: 9, rect: null }, { id: 'y', priority: 1, rect: R(0, 0, 0, 0) }])
  assert.equal(v.size, 0)
})

test('rectsOverlap honours padding', () => {
  assert.equal(rectsOverlap(R(0, 0), R(103, 0)), false)
  assert.equal(rectsOverlap(R(0, 0), R(103, 0), 4), true)
})
