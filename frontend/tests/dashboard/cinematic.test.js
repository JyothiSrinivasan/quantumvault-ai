/**
 * Step 32 — living-painting hero and laboratory card identity tests.
 * Run: npm.cmd test   (or: npm.cmd run test:dashboard)
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { BEAMS, CONDUITS, DOOR, GHOST, HELIX, IMAGE, SPEEDS, SUBJECT, angularSpeed } from '../../src/components/Dashboard/hero/artRig.js'
import { cinematicCrop, imageToStage } from '../../src/components/Dashboard/hero/cinematicLayout.js'
import { parseManifest, textureVariant } from '../../src/components/Dashboard/assets.js'
import { DOMAINS, MODULES, MODULE_HUES, modulesByDomain } from '../../src/components/Dashboard/modules.js'

const here = dirname(fileURLToPath(import.meta.url))
const SRC = join(here, '..', '..', 'src')
const DASH = join(SRC, 'components', 'Dashboard')
const read = (...p) => readFileSync(join(...p), 'utf8')

// ─── Motion speeds requested by the owner ────────────────────────────────────

test('wheel, rings, crystal and ghost move at the requested slow speeds', () => {
  assert.ok(SPEEDS.outerWheel >= 45 && SPEEDS.outerWheel <= 60, 'outer wheel 45–60 s / rev')
  assert.ok(SPEEDS.innerRings >= 25 && SPEEDS.innerRings <= 35, 'inner rings 25–35 s / rev')
  assert.ok(SPEEDS.crystal >= 20 && SPEEDS.crystal <= 30, 'crystal 20–30 s / rev')
  assert.ok(SPEEDS.ghostCycle >= 14 && SPEEDS.ghostCycle <= 20, 'ghost cycle 14–20 s')
  assert.ok(Math.abs(angularSpeed(60) - (2 * Math.PI) / 60) < 1e-12)
  // Nothing turns faster than one revolution per 20 s (no rapid rotation).
  for (const s of [SPEEDS.outerWheel, SPEEDS.innerRings, SPEEDS.crystal]) assert.ok(angularSpeed(s) <= (2 * Math.PI) / 20)
})

test('the rig is anchored inside the artwork and the rings are ordered', () => {
  const inImage = ([u, v]) => u >= 0 && u <= 1 && v >= 0 && v <= 1
  for (const p of [DOOR.center, GHOST.center, ...GHOST.eyes, ...CONDUITS.cyan, ...CONDUITS.violet]) assert.ok(inImage(p), String(p))
  for (const b of BEAMS) assert.ok(inImage(b.from) && inImage(b.to))
  assert.ok(DOOR.crystal < DOOR.sphere && DOOR.sphere < DOOR.orbit && DOOR.orbit < DOOR.tickRing[0])
  assert.ok(DOOR.tickRing[0] < DOOR.tickRing[1] && DOOR.tickRing[1] < DOOR.violetRing)
  assert.ok(DOOR.violetRing < DOOR.ledRing && DOOR.ledRing < DOOR.frame)
  assert.equal(DOOR.clampAngles.length, 8)
  assert.ok(HELIX.bottom > HELIX.top && HELIX.amplitude > 0)
  assert.equal(IMAGE.aspect, 16 / 9)
})

test('the ghost float never moves the door: its mask starts outside the frame', () => {
  assert.ok(GHOST.doorClearance > DOOR.frame)
  // The ghost centre lies right of the door and outside the clearance radius.
  const dx = (GHOST.center[0] - DOOR.center[0]) * IMAGE.aspect
  const dy = GHOST.center[1] - DOOR.center[1]
  assert.ok(dx > 0 && Math.hypot(dx, dy) > GHOST.doorClearance)
  assert.ok(GHOST.floatAmplitude < 0.02, 'gentle float')
})

// ─── Crop: same for the <img> and the shader; door and ghost stay in view ────

const SIZES = [[2560, 1080], [1920, 1080], [1440, 820], [1366, 768], [1024, 576], [800, 600], [400, 300], [360, 270]]

test('the subject window (door to ghost) stays in view at every stage size', () => {
  for (const [w, h] of SIZES) {
    const crop = cinematicCrop(w, h)
    const left = imageToStage(SUBJECT.left, 0.5, crop).x
    const right = imageToStage(0.97, 0.5, crop).x
    const doorTop = imageToStage(DOOR.center[0], DOOR.center[1] - DOOR.frame, crop).y
    const doorBottom = imageToStage(DOOR.center[0], DOOR.center[1] + DOOR.frame, crop).y
    assert.ok(left >= -0.001 && right <= 1.001, `${w}×${h}: door ${left.toFixed(3)} … ghost ${right.toFixed(3)}`)
    assert.ok(doorTop >= -0.02 && doorBottom <= 1.02, `${w}×${h}: door vertically in frame`)
    const eye = imageToStage(GHOST.eyes[1][0], GHOST.eyes[1][1], crop)
    assert.ok(eye.x > 0 && eye.x < 1 && eye.y > 0 && eye.y < 1, `${w}×${h}: ghost eyes visible`)
  }
})

test('object-position strings carry the exact crop used by the shader', () => {
  const c = cinematicCrop(1366, 768)
  const [px, py] = c.objectPosition.split(' ').map((s) => parseFloat(s) / 100)
  assert.ok(Math.abs(px - c.px) < 1e-4 && Math.abs(py - c.py) < 1e-4)
  assert.equal(cinematicCrop(1920, 1080).objectPosition, '50.00% 50.00%')
})

test('texture variant: smallest WebP that covers the stage, else the largest', () => {
  const m = parseManifest({ assets: { 'hero-poster': {
    avif: [{ w: 1280, file: 'hero-poster-1280.avif' }, { w: 2560, file: 'hero-poster-2560.avif' }],
    webp: [{ w: 1280, file: 'hero-poster-1280.webp' }, { w: 2560, file: 'hero-poster-2560.webp' }],
  } } })
  assert.equal(textureVariant(m, 'hero-poster', 900, '/a/').url, '/a/hero-poster-1280.webp')
  assert.equal(textureVariant(m, 'hero-poster', 1800, '/a/').url, '/a/hero-poster-2560.webp')
  assert.equal(textureVariant(m, 'hero-poster', 4000, '/a/').url, '/a/hero-poster-2560.webp')
  assert.equal(textureVariant(m, 'hero-backdrop', 900), null)
})

// ─── Persistence: the artwork is never replaced ──────────────────────────────

test('in living-painting mode the poster is a persistent base layer under the live canvas', () => {
  const stage = read(DASH, 'HeroStage.jsx')
  const cinematicBranch = stage.slice(stage.indexOf('{cinematic ? ('), stage.indexOf(') : (', stage.indexOf('{cinematic ? (')))
  assert.match(cinematicBranch, /id="hero-poster"/)
  assert.doesNotMatch(cinematicBranch, /posterShown|is-hidden/, 'the artwork layer is never hidden')
  assert.match(cinematicBranch, /qvd-hero-live \$\{live \? 'is-live' : ''\}/, 'the live layer fades in only when live')
  assert.match(cinematicBranch, /<CinematicHero/)
  assert.doesNotMatch(cinematicBranch, /<HeroVault/, 'only one WebGL scene can mount at a time')
  const css = read(DASH, 'dashboard.css')
  assert.match(css, /\.qvd-hero-live \{ opacity: 0; transition: opacity 1\.2s ease-in-out; \}/)
  assert.match(css, /\.qvd-hero-live\.is-live \{ opacity: 1; \}/)
})

test('the living painting starts exactly at the painted pose and only ramps overlays in', () => {
  const sh = read(DASH, 'hero', 'cinematicShaders.js')
  // Rotations use plain time (time starts at 0 on the first rendered frame).
  assert.match(sh, /float a = uWCrystal \* t;/)
  assert.match(sh, /float wInner = uWInner \* t;/)
  assert.match(sh, /float wOuter = uWOuter \* t;/)
  assert.doesNotMatch(sh, /uW(Crystal|Inner|Outer) \* t \* K/)
  const hero = read(DASH, 'CinematicHero.jsx')
  assert.match(hero, /clock\.elapsedTime - start\.current/)
  assert.match(hero, /NoColorSpace/, 'texels are written unchanged so the canvas matches the CSS image')
  assert.match(hero, /flat/, 'no tone mapping on the painting')
  assert.match(hero, /createReadyCounter/)
  assert.match(hero, /onShaderError/)
  assert.match(hero, /webglcontextlost/)
})

test('painted rings are relit, not cut: relighting is masked away from the eight clamps', () => {
  const sh = read(DASH, 'hero', 'cinematicShaders.js')
  assert.match(sh, /mod\(ang, PI \* 0\.25\)/)
  assert.match(sh, /\* free \*/)
  // Conduit and helix energy relights painted pixels (base * energy), no separate strand geometry.
  assert.match(sh, /col \+= base \* energy \* nearC/)
  assert.match(sh, /col \+= base \* energy \* region/)
  assert.match(sh, /uDebug/)
})

test('no pow() with a possibly negative base in the living-painting shader (NaN on some GPUs)', () => {
  const sh = read(DASH, 'hero', 'cinematicShaders.js')
  assert.doesNotMatch(sh, /exp\(-pow\(/)
  // Remaining pow() calls take non-negative bases (0.5 + 0.5·cos / sin).
  for (const m of sh.matchAll(/pow\(([^,]+),/g)) assert.match(m[1], /^0\.5 \+ 0\.5 \* (cos|sin)/, m[0])
})

test('the hero texture is chosen only after the stage is measured, with the Vite base path', () => {
  const stage = read(DASH, 'HeroStage.jsx')
  assert.match(stage, /useLayoutEffect/)
  assert.match(stage, /if \(size\.measured\) maxWidth\.current/)
  assert.match(stage, /textureVariant\(manifest, 'hero-poster', maxWidth\.current, ASSET_URL_BASE\)/)
  assert.match(read(DASH, 'CinematicHero.jsx'), /if \(texture\) onLoaded\?\.\(\)/, 'watchdog starts after the texture arrives')
})

test('emblem motion really pauses offscreen, and the radar needle pivots at its centre', () => {
  const css = read(DASH, 'dashboard.css')
  const lift = css.indexOf(".qvd-emblem .qvd-e-lift { animation:")
  const paused = css.indexOf(".qvd-emblem [class*='qvd-e-'] { animation-play-state: paused; }")
  assert.ok(lift > 0 && paused > lift, 'paused rule follows the animation shorthands')
  assert.match(read(DASH, 'Emblems.jsx'), /M24 24L33 15" className="qvd-e-spin" style=\{\{ transformOrigin: '0% 100%' \}\}/)
})

// ─── Laboratory cards: ten identities, continuous motion ─────────────────────

test('all ten modules keep their domains and get distinct identity colours without red', () => {
  assert.equal(MODULES.length, 10)
  assert.equal(DOMAINS.length, 4)
  const hues = MODULES.map((m) => MODULE_HUES[m.id])
  assert.ok(hues.every(Boolean))
  assert.equal(new Set(hues.map((h) => h.toLowerCase())).size, 10)
  for (const h of hues) {
    const r = parseInt(h.slice(1, 3), 16); const g = parseInt(h.slice(3, 5), 16); const b = parseInt(h.slice(5, 7), 16)
    assert.ok(!(r > 180 && g < 90 && b < 90), `${h} looks like a warning red`)
  }
  assert.deepEqual(modulesByDomain().map((d) => d.modules.length), [3, 2, 3, 2])
})

test('every module has a continuous motion layer that runs without hovering', () => {
  const motion = read(DASH, 'CardMotion.jsx')
  for (const m of MODULES) assert.ok(motion.includes(`'${m.id}': () =>`) || motion.includes(`\n  ${m.id}: () =>`), m.id)
  assert.doesNotMatch(motion, /<text\b/)
  const css = read(DASH, 'dashboard.css')
  assert.match(css, /\.qvd-motion-on \.qvd-cardfx \[class\*='qvd-m-'\]/, 'running when on screen')
  assert.match(css, /\.qvd-cardfx \[class\*='qvd-m-'\] \{[^}]*animation-play-state: paused/, 'paused otherwise')
  assert.doesNotMatch(css, /:hover \.qvd-m-/, 'motion is not hover-only')
  const grid = read(DASH, 'ModuleGrid.jsx')
  assert.match(grid, /inView && !hidden \? 'qvd-motion-on' : ''/)
  assert.match(grid, /MODULE_HUES\[m\.id\]/)
})

test('reduced motion still stops every dashboard animation', () => {
  const css = read(DASH, 'dashboard.css')
  const rm = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'))
  assert.match(rm, /animation: none !important/)
  assert.match(rm, /transition: none !important/)
})
