/**
 * Step 32 — hero lifecycle, persistent Quantum Ghost and placement tests.
 * Run: npm.cmd test   (or: npm.cmd run test:dashboard)
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  FAILURE_TEXT, READY_FRAMES, canvasMounted, createReadyCounter, initialStage, posterShown, stageReducer,
} from '../../src/components/Dashboard/hero/stageState.js'
import {
  EMERGE_SECONDS, GHOST_CYCLE, MIN_LUMINOSITY, cycleRate, emergence, ghostEnvelope,
} from '../../src/components/Dashboard/hero/ghostMotion.js'
import { GHOST_HEIGHT, GHOST_HEM, GHOST_TOP, ghostParticles } from '../../src/components/Dashboard/hero/ghostShape.js'
import { cameraDistance, ghostScreen, ghostWorld, heroLayout } from '../../src/components/Dashboard/hero/layout.js'

const here = dirname(fileURLToPath(import.meta.url))
const DASH = join(here, '..', '..', 'src', 'components', 'Dashboard')

// ─── Poster → WebGL lifecycle (the root cause of the vanishing ghost) ────────

const run = (actions, from = initialStage) => actions.reduce((s, a) => stageReducer(s, a), from)

test('the poster stays until the scene has actually rendered frames', () => {
  const loading = run([{ type: 'REQUEST' }])
  assert.equal(loading.phase, 'loading')
  assert.equal(canvasMounted(loading), true)
  assert.equal(posterShown(loading), true, 'mounting alone never hides the poster')
  const live = stageReducer(loading, { type: 'RENDERED' })
  assert.equal(live.phase, 'live')
  assert.equal(posterShown(live), false)
})

test('readiness is not reported before READY_FRAMES frames with draw calls', () => {
  const ready = createReadyCounter()
  const results = [0, 0, 5, 0, 7].map((calls) => ready(calls))
  assert.deepEqual(results, [false, false, false, false, false])
  assert.equal(ready(9), true, `ready after ${READY_FRAMES} drawn frames`)
  assert.equal(ready(9), false, 'reported only once')
})

test('every WebGL failure keeps the poster and removes the canvas', () => {
  for (const reason of ['context-lost', 'shader', 'render-error', 'timeout']) {
    for (const from of [run([{ type: 'REQUEST' }]), run([{ type: 'REQUEST' }, { type: 'RENDERED' }])]) {
      const s = stageReducer(from, { type: 'FAIL', reason })
      assert.equal(s.phase, 'failed')
      assert.equal(posterShown(s), true)
      assert.equal(canvasMounted(s), false)
      assert.ok(FAILURE_TEXT[s.failure])
    }
  }
})

test('a failed scene is not retried, and stray events do not change state', () => {
  const failed = run([{ type: 'REQUEST' }, { type: 'FAIL', reason: 'shader' }])
  assert.equal(stageReducer(failed, { type: 'REQUEST' }).phase, 'failed')
  assert.equal(stageReducer(failed, { type: 'RENDERED' }).phase, 'failed')
  assert.equal(stageReducer(failed, { type: 'DISABLE' }).phase, 'failed')
  assert.equal(stageReducer(initialStage, { type: 'RENDERED' }).phase, 'poster')
  assert.equal(stageReducer(initialStage, { type: 'FAIL' }).phase, 'poster')
})

test('switching to the still image (e.g. reduced motion) unmounts the scene', () => {
  const live = run([{ type: 'REQUEST' }, { type: 'RENDERED' }])
  const s = stageReducer(live, { type: 'DISABLE' })
  assert.equal(s.phase, 'poster')
  assert.equal(canvasMounted(s), false)
})

test('HeroStage and HeroVault use rendered-frame readiness, not onCreated', () => {
  const vault = readFileSync(join(DASH, 'HeroVault.jsx'), 'utf8')
  const stage = readFileSync(join(DASH, 'HeroStage.jsx'), 'utf8')
  assert.doesNotMatch(vault, /onCreated=\{[^}]*onReady/, 'onReady must not fire at renderer creation')
  assert.match(vault, /gl\.info\.render\.calls/)
  assert.match(vault, /onShaderError/)
  assert.match(stage, /SceneBoundary/)
  assert.match(stage, /READY_TIMEOUT_MS/)
})

// ─── Persistent ghost: seamless 14 s loop, never fades ───────────────────────

test('the ghost envelope repeats exactly every 14 seconds', () => {
  for (const t of [3, 7.25, 20, 101.5]) {
    const a = ghostEnvelope(t, 0)
    const b = ghostEnvelope(t + GHOST_CYCLE, 0)
    for (const k of ['luminosity', 'floatY', 'swayX', 'yaw', 'breathe', 'eyes']) {
      assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${k} at t=${t}`)
    }
  }
})

test('after emergence the ghost never drops below 80% luminosity over 60 s', () => {
  for (let t = EMERGE_SECONDS; t <= 60 + EMERGE_SECONDS; t += 0.05) {
    const e = ghostEnvelope(t, 0)
    assert.equal(e.emerge, 1)
    assert.ok(e.luminosity >= MIN_LUMINOSITY - 1e-12 && e.luminosity <= 1 + 1e-12, `t=${t.toFixed(2)}`)
    assert.ok(e.eyes >= 0.64, 'eyes keep glowing')
  }
})

test('emergence is smooth and monotonic, and matches the poster cross-fade', () => {
  assert.equal(emergence(0, 0), 0)
  let last = 0
  for (let t = 0; t <= EMERGE_SECONDS; t += 0.01) {
    const v = emergence(t, 0)
    assert.ok(v >= last - 1e-12)
    last = v
  }
  assert.equal(emergence(EMERGE_SECONDS + 5, 0), 1)
  const css = readFileSync(join(DASH, 'dashboard.css'), 'utf8')
  assert.match(css, new RegExp(`\\.qvd-hero-poster \\{ transition: opacity ${EMERGE_SECONDS}s`))
})

test('motion amplitudes are gentle (slow float, subtle sway)', () => {
  let maxFloat = 0
  let maxSway = 0
  for (let t = 0; t < GHOST_CYCLE; t += 0.05) {
    const e = ghostEnvelope(t)
    maxFloat = Math.max(maxFloat, Math.abs(e.floatY))
    maxSway = Math.max(maxSway, Math.abs(e.swayX))
  }
  assert.ok(maxFloat <= 0.16 && maxSway <= 0.2)
})

test('every particle lifetime loops an integer number of times per 14 s', () => {
  assert.equal(cycleRate(0), 1 / 14)
  assert.equal(cycleRate(9), 3 / 14)
  const p = ghostParticles(3000, 7)
  // Rates live in a Float32Array (WebGL attribute). k/14 is not exactly
  // representable in binary32 (e.g. 3/14 is stored as 0.2142857164…, so
  // rate·14 = 3.00000003). Float32 relative rounding error is ≤ 2^-24
  // (≈ 6e-8), so for k ≤ 3 the absolute error of rate·14 is ≤ 3·6e-8 ≈ 1.8e-7.
  // Round to the intended integer FIRST, bound the integer, and allow only
  // that representation error (1e-6 > 1.8e-7, far below any wrong rate:
  // the nearest wrong values differ by whole cycles).
  const FLOAT32_TOLERANCE = 1e-6
  const seen = new Set()
  for (const r of p.rate) {
    const cycles = r * GHOST_CYCLE
    const k = Math.round(cycles)
    assert.ok(k >= 1 && k <= 3, `rate ${r} → ${k} cycles per 14 s`)
    assert.ok(Math.abs(cycles - k) < FLOAT32_TOLERANCE, `rate ${r} is not an integer number of cycles per 14 s`)
    // The stored value is exactly the Float32 rounding of k/14 — nothing else.
    assert.equal(r, Math.fround(k / GHOST_CYCLE))
    seen.add(k)
  }
  assert.deepEqual([...seen].sort(), [1, 2, 3], 'all three loop rates are used')
})

test('the ghost shaders use only 14 s harmonics and the emergence / luminosity uniforms', () => {
  const src = readFileSync(join(DASH, 'hero', 'shaders.js'), 'utf8')
  const ghost = src.slice(src.indexOf('export const GHOST_VERT'), src.indexOf('// Hybrid heart'))
  assert.doesNotMatch(ghost, /uTime\s*\*\s*\d/, 'no free-running uTime frequencies')
  assert.match(ghost, /uTime \* aRate/)
  assert.match(ghost, /uLum \* uEmerge/)
})

test('every hero shader gets a smoothstep that is defined for falling edges', () => {
  const util = readFileSync(join(DASH, 'hero', 'util.js'), 'utf8')
  assert.match(util, /vertexShader: SAFE_SMOOTHSTEP \+ vertexShader/)
  assert.match(util, /fragmentShader: SAFE_SMOOTHSTEP \+ fragmentShader/)
  assert.match(util, /#define smoothstep qvSmoothstep/)
  // All hero ShaderMaterials are created through util.shader().
  for (const f of ['Chamber.jsx', 'VaultDoor.jsx', 'EnergyStrands.jsx', 'ParticleGhost.jsx']) {
    assert.doesNotMatch(readFileSync(join(DASH, 'hero', f), 'utf8'), /new THREE\.ShaderMaterial/, f)
  }
  // The replacement formula matches GLSL for rising edges and mirrors it for falling ones.
  const s = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t) }
  assert.equal(s(0, 1, 0.5), 0.5)
  assert.ok(Math.abs(s(0, -1.3, -0.65) - 0.5) < 1e-12)
  assert.equal(s(0.5, 0, 0), 1)
  assert.equal(s(0.5, 0, 0.6), 0)
})

// ─── Placement: right of the vault, in frame, clear of the interface ─────────

const FOV = 34
const ELEV = (8 * Math.PI) / 180

function place(w, h) {
  const layout = heroLayout(w, h)
  const dist = cameraDistance(5.4, layout.door.h, FOV)
  const screen = ghostScreen(layout, 0.62)
  const world = ghostWorld({
    screen, door: layout.door, aspect: layout.aspect, dist, fovDeg: FOV, elevation: ELEV, depthBehind: 3.4,
    doorCenter: [0, 2.35, -1.2], ghostHeight: GHOST_HEIGHT, ghostCenterY: (GHOST_TOP + GHOST_HEM) / 2,
  })
  return { layout, dist, screen, world }
}

/** Pinhole projection with the HeroVault camera (yaw 0, pitch ELEV, view offset). */
function project([px, py, pz], layout, dist) {
  const door = [0, 2.35, -1.2]
  const cam = [door[0], door[1] + Math.sin(ELEV) * dist, door[2] + Math.cos(ELEV) * dist]
  const v = [px - cam[0], py - cam[1], pz - cam[2]]
  const f = [0, -Math.sin(ELEV), -Math.cos(ELEV)]
  const u = [0, Math.cos(ELEV), -Math.sin(ELEV)]
  const z = v[0] * f[0] + v[1] * f[1] + v[2] * f[2]
  const y = v[0] * u[0] + v[1] * u[1] + v[2] * u[2]
  const t = Math.tan((FOV * Math.PI) / 360)
  return { fx: layout.door.fx + v[0] / (z * 2 * t * layout.aspect), fy: layout.door.fy - y / (z * 2 * t) }
}

const SIZES = [[2560, 1080], [1920, 1080], [1440, 820], [1280, 960], [1024, 768], [820, 600], [400, 560], [360, 380]]

test('the solved world position projects onto the intended screen place', () => {
  for (const [w, h] of SIZES) {
    const { layout, dist, screen, world } = place(w, h)
    const centre = [world.position[0], world.position[1] + ((GHOST_TOP + GHOST_HEM) / 2) * world.scale, world.position[2]]
    const p = project(centre, layout, dist)
    assert.ok(Math.abs(p.fx - screen.fx) < 0.012 && Math.abs(p.fy - screen.fy) < 0.012, `${w}×${h}: ${p.fx.toFixed(3)},${p.fy.toFixed(3)}`)
  }
})

test('the ghost stays inside the frame and below the top bar at every size', () => {
  for (const [w, h] of SIZES) {
    const { layout, screen } = place(w, h)
    const halfW = ((screen.h * 0.62) / 2) / layout.aspect
    assert.ok(screen.fx + halfW <= 0.99, `${w}×${h} right edge`)
    assert.ok(screen.fy - screen.h / 2 >= 0.11, `${w}×${h} top bar`)
    assert.ok(screen.fy + screen.h / 2 <= 0.99, `${w}×${h} bottom`)
  }
})

test('on wide screens the ghost is right of the vault centre, clear of the headline column', () => {
  for (const [w, h] of SIZES) {
    const { layout, screen } = place(w, h)
    if (!layout.wide) continue
    const halfW = ((screen.h * 0.62) / 2) / layout.aspect
    assert.ok(screen.fx > layout.door.fx, `${w}×${h} right of the door centre`)
    assert.ok(screen.fx - halfW > 0.58, `${w}×${h} clear of the copy (left 58%)`)
  }
})

test('where the door fills the width, the hooded head rises above the door rim', () => {
  for (const [w, h] of SIZES) {
    const { layout, screen } = place(w, h)
    if (layout.aspect >= 1.6) continue
    const ghostTop = screen.fy - screen.h / 2
    const doorTop = layout.door.fy - layout.door.h / 2
    assert.ok(ghostTop < doorTop - 0.04, `${w}×${h}: head visible above the door`)
    assert.ok(screen.fx > layout.door.fx, `${w}×${h}: on the right side`)
  }
})

test('on a 16:9 stage the live ghost lands on the painted ghost (no jump at the cross-fade)', () => {
  const { screen } = place(1920, 1080)
  assert.ok(Math.abs(screen.fx - 0.885) < 0.03, `fx ${screen.fx}`)
  assert.ok(Math.abs(screen.fy - 0.42) < 0.02, `fy ${screen.fy}`)
})
