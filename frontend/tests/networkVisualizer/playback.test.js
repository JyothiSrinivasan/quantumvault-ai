/**
 * Regression tests for Network Visualizer playback state (pure logic).
 *
 * Playback must stay independent of backend experiment execution: these tests
 * exercise only the reducer, which has no way to call the API.
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  SPEEDS,
  advanceProgress,
  initialPlayback,
  playbackReducer,
} from '../../src/components/NetworkVisualizer/playback.js'

const reduce = (state, ...actions) => actions.reduce(playbackReducer, state)

const loaded = (count = 4, autoplay = true) =>
  reduce(initialPlayback, { type: 'SET_TIMELINE', stageCount: count, autoplay })

// ─── Timeline loading ─────────────────────────────────────────────────────────
test('a new timeline starts at stage 0 and autoplays only when asked', () => {
  const auto = loaded(4, true)
  assert.equal(auto.stageIndex, 0)
  assert.equal(auto.playing, true)
  assert.equal(auto.finished, false)

  const manual = loaded(4, false)
  assert.equal(manual.playing, false)
})

test('an empty timeline never plays', () => {
  const state = reduce(initialPlayback, { type: 'SET_TIMELINE', stageCount: 0, autoplay: true })
  assert.equal(state.playing, false)
  assert.equal(reduce(state, { type: 'PLAY' }), state)
  assert.equal(reduce(state, { type: 'REPLAY' }), state)
  assert.equal(reduce(state, { type: 'NEXT' }), state)
  assert.equal(reduce(state, { type: 'PREV' }), state)
})

test('loading a timeline resets position and bumps the epoch', () => {
  const midway = reduce(loaded(5), { type: 'GOTO', index: 3 })
  const reloaded = reduce(midway, { type: 'SET_TIMELINE', stageCount: 3, autoplay: false })
  assert.equal(reloaded.stageIndex, 0)
  assert.equal(reloaded.stageCount, 3)
  assert.ok(reloaded.epoch > midway.epoch)
})

test('CLEAR empties the timeline but keeps the chosen speed', () => {
  const state = reduce(loaded(4), { type: 'SET_SPEED', speed: 2 }, { type: 'CLEAR' })
  assert.equal(state.stageCount, 0)
  assert.equal(state.playing, false)
  assert.equal(state.speed, 2)
})

// ─── Play, pause, resume ──────────────────────────────────────────────────────
test('pause and resume keep the stage position', () => {
  const paused = reduce(loaded(4), { type: 'STAGE_DONE' }, { type: 'PAUSE' })
  assert.equal(paused.playing, false)
  assert.equal(paused.stageIndex, 1)

  const resumed = reduce(paused, { type: 'PLAY' })
  assert.equal(resumed.playing, true)
  assert.equal(resumed.stageIndex, 1)
  assert.equal(resumed.epoch, paused.epoch) // no progress reset on resume
})

test('PAUSE and PLAY are idempotent', () => {
  const playing = loaded(3)
  assert.equal(reduce(playing, { type: 'PLAY' }), playing)
  const paused = reduce(playing, { type: 'PAUSE' })
  assert.equal(reduce(paused, { type: 'PAUSE' }), paused)
})

// ─── Stage progression ────────────────────────────────────────────────────────
test('STAGE_DONE advances while playing and finishes on the last stage', () => {
  let state = loaded(3)
  state = reduce(state, { type: 'STAGE_DONE' })
  assert.equal(state.stageIndex, 1)
  state = reduce(state, { type: 'STAGE_DONE' })
  assert.equal(state.stageIndex, 2)
  assert.equal(state.playing, true)

  state = reduce(state, { type: 'STAGE_DONE' })
  assert.equal(state.stageIndex, 2)
  assert.equal(state.playing, false)
  assert.equal(state.finished, true)
})

test('STAGE_DONE is ignored while paused', () => {
  const paused = reduce(loaded(3), { type: 'PAUSE' })
  assert.equal(reduce(paused, { type: 'STAGE_DONE' }), paused)
})

test('PLAY after the animation finished restarts from the first stage', () => {
  const finished = reduce(loaded(2), { type: 'STAGE_DONE' }, { type: 'STAGE_DONE' })
  assert.equal(finished.finished, true)

  const again = reduce(finished, { type: 'PLAY' })
  assert.equal(again.stageIndex, 0)
  assert.equal(again.finished, false)
  assert.equal(again.playing, true)
  assert.ok(again.epoch > finished.epoch)
})

// ─── Replay and stepping ──────────────────────────────────────────────────────
test('REPLAY restarts the animation only; it changes no data other than playback position', () => {
  const before = reduce(loaded(4), { type: 'STAGE_DONE' }, { type: 'STAGE_DONE' })
  const after = reduce(before, { type: 'REPLAY' })

  assert.equal(after.stageIndex, 0)
  assert.equal(after.playing, true)
  assert.equal(after.finished, false)
  assert.equal(after.stageCount, before.stageCount)
  assert.equal(after.speed, before.speed)
  assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort())
})

test('stepping forward and back pauses and stays within bounds', () => {
  let state = loaded(3)

  state = reduce(state, { type: 'NEXT' })
  assert.equal(state.stageIndex, 1)
  assert.equal(state.playing, false)

  state = reduce(state, { type: 'NEXT' }, { type: 'NEXT' })
  assert.equal(state.stageIndex, 2)
  assert.equal(state.finished, true)

  state = reduce(state, { type: 'PREV' })
  assert.equal(state.stageIndex, 1)
  assert.equal(state.finished, false)

  state = reduce(state, { type: 'PREV' }, { type: 'PREV' }, { type: 'PREV' })
  assert.equal(state.stageIndex, 0)
})

test('GOTO clamps to the timeline and ignores invalid numbers', () => {
  const state = loaded(4)
  assert.equal(reduce(state, { type: 'GOTO', index: 99 }).stageIndex, 3)
  assert.equal(reduce(state, { type: 'GOTO', index: -4 }).stageIndex, 0)
  assert.equal(reduce(state, { type: 'GOTO', index: 'abc' }).stageIndex, 0)
  assert.equal(reduce(state, { type: 'GOTO', index: 2 }).playing, false)
})

// ─── Speed ────────────────────────────────────────────────────────────────────
test('only the offered speeds are accepted', () => {
  const state = loaded(3)
  for (const speed of SPEEDS) {
    assert.equal(reduce(state, { type: 'SET_SPEED', speed }).speed, speed)
  }
  for (const bad of [0, -1, 3, 100, '2', null, undefined, NaN]) {
    assert.equal(reduce(state, { type: 'SET_SPEED', speed: bad }).speed, 1, String(bad))
  }
})

test('changing speed does not move the stage or reset progress', () => {
  const state = reduce(loaded(4), { type: 'STAGE_DONE' })
  const faster = reduce(state, { type: 'SET_SPEED', speed: 2 })
  assert.equal(faster.stageIndex, state.stageIndex)
  assert.equal(faster.epoch, state.epoch)
  assert.equal(faster.playing, true)
})

// ─── Purity ───────────────────────────────────────────────────────────────────
test('the reducer never mutates state and ignores unknown actions', () => {
  const state = loaded(3)
  const snapshot = JSON.stringify(state)
  playbackReducer(state, { type: 'NEXT' })
  playbackReducer(state, { type: 'REPLAY' })
  assert.equal(JSON.stringify(state), snapshot)
  assert.equal(playbackReducer(state, { type: 'RUN_EXPERIMENT' }), state)
  assert.equal(Object.isFrozen(initialPlayback), true)
})

// ─── Progress clock ───────────────────────────────────────────────────────────
test('advanceProgress moves proportionally to time, speed and duration', () => {
  const r1 = advanceProgress(0, 0.1, 1, 4)
  assert.ok(Math.abs(r1.progress - 0.025) < 1e-9)
  assert.equal(r1.done, false)

  const r2 = advanceProgress(0, 0.1, 2, 4)
  assert.ok(Math.abs(r2.progress - 0.05) < 1e-9)
})

test('advanceProgress clamps long time steps so a stage cannot be skipped', () => {
  const r = advanceProgress(0, 30, 1, 4) // e.g. a hidden tab
  assert.ok(r.progress < 0.05)
  assert.equal(r.done, false)
})

test('advanceProgress completes a stage and handles bad input', () => {
  assert.deepEqual(advanceProgress(0.99, 0.1, 1, 1), { progress: 1, done: true })
  assert.deepEqual(advanceProgress(0.2, 0.1, 1, 0), { progress: 1, done: true })
  assert.deepEqual(advanceProgress(0.2, -5, 1, 4), { progress: 0.2, done: false })
  assert.deepEqual(advanceProgress(0.2, NaN, 1, 4), { progress: 0.2, done: false })
})
