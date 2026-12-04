/**
 * Step 32 — visual layer tests (pure parts). Run: npm.cmd test
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ASSET_SLOTS, assetSources, parseManifest } from '../../src/components/Dashboard/assets.js'
import { HOOD, ghostParticles, inFace, veilProfile } from '../../src/components/Dashboard/hero/ghostShape.js'
import { HERO_TIERS } from '../../src/components/Dashboard/dashboardModel.js'
import { DOOR_ANCHOR, cameraDistance, coverMap, heroLayout } from '../../src/components/Dashboard/hero/layout.js'
import { MODULES } from '../../src/components/Dashboard/modules.js'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = join(here, '..', '..')

// ─── Asset slots and manifest ────────────────────────────────────────────────

test('every module has a key-art slot with a brief, size and byte budget', () => {
  for (const m of MODULES) {
    const slot = ASSET_SLOTS.find((s) => s.id === `module-${m.id}`)
    assert.ok(slot, `missing slot for ${m.id}`)
    assert.equal(slot.width, 1200)
    assert.equal(slot.height, 750)
    assert.ok(slot.brief && slot.brief.length > 20)
    assert.ok(slot.budgetKB.avif <= slot.budgetKB.webp)
  }
  for (const id of ['hero-backdrop', 'hero-poster', 'section-agents', 'section-journey']) {
    assert.ok(ASSET_SLOTS.some((s) => s.id === id), id)
  }
  assert.equal(new Set(ASSET_SLOTS.map((s) => s.id)).size, ASSET_SLOTS.length)
})

test('the shipped manifest is valid and lists no files that are not present', () => {
  const raw = JSON.parse(readFileSync(join(ROOT, 'public', 'assets', 'dashboard', 'manifest.json'), 'utf8'))
  const m = parseManifest(raw)
  assert.equal(m.ok, true)
  for (const entry of Object.values(m.assets)) {
    for (const v of [...entry.avif, ...entry.webp, ...entry.jpg]) {
      assert.doesNotThrow(() => readFileSync(join(ROOT, 'public', 'assets', 'dashboard', v.file)), v.file)
    }
  }
})

test('manifest parsing drops unknown slots, unsafe names and entries without a fallback', () => {
  const m = parseManifest({
    assets: {
      'hero-backdrop': {
        avif: [{ w: 2560, file: 'hero-backdrop-2560.avif' }, { w: 1280, file: 'hero-backdrop-1280.avif' }],
        webp: [{ w: 1280, file: 'hero-backdrop-1280.webp' }, { w: 2560, file: 'hero-backdrop-2560.webp' }],
      },
      'module-hndl': { avif: [{ w: 1200, file: 'module-hndl-1200.avif' }] },
      'module-reports': { webp: [{ w: 1200, file: '../secret.webp' }, { w: 600, file: 'Module.webp' }] },
      'not-a-slot': { webp: [{ w: 100, file: 'x.webp' }] },
      'module-agents': { webp: [{ w: 1200, file: 'module-agents.avif' }] },
    },
  })
  assert.deepEqual(Object.keys(m.assets), ['hero-backdrop'])
  assert.deepEqual(m.dropped.sort(), ['module-agents', 'module-hndl', 'module-reports', 'not-a-slot'])
  assert.deepEqual(m.assets['hero-backdrop'].avif.map((v) => v.w), [1280, 2560])
  assert.equal(parseManifest(null).ok, false)
  assert.equal(parseManifest({ assets: 'x' }).ok, false)
})

test('picture sources are built only for installed slots', () => {
  const m = parseManifest({
    assets: {
      'module-tls-lab': {
        avif: [{ w: 600, file: 'module-tls-lab-600.avif' }, { w: 1200, file: 'module-tls-lab-1200.avif' }],
        webp: [{ w: 600, file: 'module-tls-lab-600.webp' }, { w: 1200, file: 'module-tls-lab-1200.webp' }],
      },
    },
  })
  const s = assetSources(m, 'module-tls-lab', '/assets/dashboard/')
  assert.equal(s.avif, '/assets/dashboard/module-tls-lab-600.avif 600w, /assets/dashboard/module-tls-lab-1200.avif 1200w')
  assert.equal(s.src, '/assets/dashboard/module-tls-lab-1200.webp')
  assert.equal(s.width, 1200)
  assert.equal(s.height, 750)
  assert.equal(assetSources(m, 'module-hndl'), null)
  assert.equal(assetSources(null, 'module-hndl'), null)
})

// ─── Installed artwork: real file checks ─────────────────────────────────────

const ASSET_DIR = join(ROOT, 'public', 'assets', 'dashboard')

/** Width/height from a WebP header (VP8, VP8L or VP8X). */
export function webpSize(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff }
  if (chunk === 'VP8L') {
    const b = buf.readUInt32LE(21)
    return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }
  }
  if (chunk === 'VP8X') return { w: buf.readUIntLE(24, 3) + 1, h: buf.readUIntLE(27, 3) + 1 }
  return null
}

/** Largest image spatial extent ('ispe') in an AVIF (HEIF) file. */
export function avifSize(buf) {
  if (buf.toString('ascii', 4, 8) !== 'ftyp') return null
  let best = null
  for (let i = buf.indexOf('ispe'); i !== -1; i = buf.indexOf('ispe', i + 4)) {
    const w = buf.readUInt32BE(i + 8)
    const h = buf.readUInt32BE(i + 12)
    if (!best || w * h > best.w * best.h) best = { w, h }
  }
  return best
}

const INSTALLED = parseManifest(JSON.parse(readFileSync(join(ASSET_DIR, 'manifest.json'), 'utf8')))

test('all 14 slots are installed with AVIF and WebP at every specified width', () => {
  assert.equal(ASSET_SLOTS.length, 14)
  assert.deepEqual(INSTALLED.dropped, [])
  for (const slot of ASSET_SLOTS) {
    const a = INSTALLED.assets[slot.id]
    assert.ok(a, `${slot.id} is not in the manifest`)
    assert.deepEqual(a.avif.map((v) => v.w), slot.variants, `${slot.id} AVIF widths`)
    assert.deepEqual(a.webp.map((v) => v.w), slot.variants, `${slot.id} WebP widths`)
    for (const v of [...a.avif, ...a.webp]) {
      assert.equal(v.file, `${slot.id}-${v.w}.${v.file.split('.').pop()}`, 'file naming')
    }
  }
})

test('every installed file has the declared width, the slot aspect ratio and fits the byte budget', () => {
  const problems = []
  for (const slot of ASSET_SLOTS) {
    const a = INSTALLED.assets[slot.id]
    if (!a) continue
    for (const [ext, list, read] of [['avif', a.avif, avifSize], ['webp', a.webp, webpSize]]) {
      for (const v of list) {
        const buf = readFileSync(join(ASSET_DIR, v.file))
        const dim = read(buf)
        const kb = buf.length / 1024
        const expectedH = Math.round((v.w * slot.height) / slot.width)
        if (!dim) problems.push(`${v.file}: unreadable ${ext} header`)
        else if (dim.w !== v.w || Math.abs(dim.h - expectedH) > 1) problems.push(`${v.file}: ${dim.w}×${dim.h}, expected ${v.w}×${expectedH}`)
        if (kb > slot.budgetKB[ext]) problems.push(`${v.file}: ${kb.toFixed(0)} KB > ${slot.budgetKB[ext]} KB budget`)
      }
    }
  }
  assert.deepEqual(problems, [])
})

test('header readers decode known layouts', () => {
  const vp8x = Buffer.alloc(30)
  vp8x.write('RIFF', 0, 'ascii'); vp8x.write('WEBP', 8, 'ascii'); vp8x.write('VP8X', 12, 'ascii')
  vp8x.writeUIntLE(1199, 24, 3); vp8x.writeUIntLE(749, 27, 3)
  assert.deepEqual(webpSize(vp8x), { w: 1200, h: 750 })
  const avif = Buffer.alloc(40)
  avif.write('ftyp', 4, 'ascii'); avif.write('ispe', 20, 'ascii')
  avif.writeUInt32BE(2560, 28); avif.writeUInt32BE(1440, 32)
  assert.deepEqual(avifSize(avif), { w: 2560, h: 1440 })
  assert.equal(webpSize(Buffer.from('not an image at all, nope')), null)
})

// ─── Hero layout (artwork crop ↔ 3D camera) ──────────────────────────────────

test('on a 16:9 stage the door lands where the artwork puts it', () => {
  const l = heroLayout(1600, 900)
  assert.ok(Math.abs(l.door.fx - DOOR_ANCHOR.u) < 1e-9)
  assert.ok(Math.abs(l.door.fy - DOOR_ANCHOR.v) < 1e-9)
  assert.ok(Math.abs(l.door.h - DOOR_ANCHOR.h) < 1e-9)
  assert.equal(l.objectPosition, '50.0% 50.0%')
})

test('the image crop and the door position agree on every aspect ratio', () => {
  for (const [w, h] of [[2560, 1080], [1920, 1080], [1440, 820], [1280, 960], [820, 600], [400, 560], [360, 380]]) {
    const l = heroLayout(w, h)
    const [px, py] = l.objectPosition.split(' ').map((s) => parseFloat(s) / 100)
    const m = coverMap(DOOR_ANCHOR.u, DOOR_ANCHOR.v, w / h, px, py)
    assert.ok(Math.abs(m.x - l.door.fx) < 0.002 && Math.abs(m.y - l.door.fy) < 0.002, `${w}×${h}`)
    // The whole door stays on the stage.
    const halfW = (l.door.h / 2) * (h / w)
    assert.ok(l.door.fx - halfW > -0.01 && l.door.fx + halfW < 1.01, `${w}×${h} door horizontally in frame`)
    assert.ok(l.door.fy - l.door.h / 2 > -0.01 && l.door.fy + l.door.h / 2 < 1.01, `${w}×${h} door vertically in frame`)
  }
})

test('wide stages keep the door right of centre for the copy; narrow stages centre it', () => {
  assert.ok(heroLayout(1440, 820).door.fx > 0.6)
  assert.ok(Math.abs(heroLayout(1280, 1000).door.fx - 0.68) < 0.01)
  assert.ok(Math.abs(heroLayout(400, 560).door.fx - 0.5) < 0.01)
})

test('camera distance reproduces the requested door height', () => {
  const d = cameraDistance(5.4, 0.58, 34)
  const visible = 2 * d * Math.tan((34 * Math.PI) / 360)
  assert.ok(Math.abs(5.4 / visible - 0.58) < 1e-9)
})

test('every module has a procedural key-art motif as fallback', () => {
  const art = readFileSync(join(ROOT, 'src', 'components', 'Dashboard', 'ModuleArt.jsx'), 'utf8')
  for (const m of MODULES) {
    assert.ok(art.includes(`'${m.id}': (id, c) =>`) || art.includes(`\n  ${m.id}: (id, c) =>`), m.id)
  }
  assert.doesNotMatch(art, /<text\b/, 'key art draws no text')
})

// ─── Quantum Ghost particles ─────────────────────────────────────────────────

test('ghost particles fill the requested count deterministically', () => {
  const a = ghostParticles(3000, 7)
  const b = ghostParticles(3000, 7)
  assert.equal(a.count, 3000)
  assert.deepEqual(Array.from(a.base.slice(0, 30)), Array.from(b.base.slice(0, 30)))
  const kinds = Array.from(a.kind)
  assert.equal(kinds.filter((k) => k === 1).length, 750, 'trail share 25%')
  assert.equal(kinds.filter((k) => k === 2).length, 600, 'cloak streamer share 20%')
  assert.equal(kinds.filter((k) => k === 0).length, 1650, 'body share 55%')
})

test('cloak streamers carry an angle and small radial jitter for the shader', () => {
  const p = ghostParticles(2000, 5)
  for (let i = 0; i < p.count; i += 1) {
    if (p.kind[i] !== 2) continue
    assert.ok(p.base[i * 3] >= 0 && p.base[i * 3] < Math.PI * 2)
    assert.ok(Math.abs(p.base[i * 3 + 2]) <= 0.03)
  }
})

test('the hood keeps an empty face opening and the figure stays in bounds', () => {
  const p = ghostParticles(4000, 3)
  for (let i = 0; i < p.count; i += 1) {
    if (p.kind[i] === 2) continue // streamer base = (angle, 0, jitter), positioned by the shader
    const x = p.base[i * 3]
    const y = p.base[i * 3 + 1]
    const z = p.base[i * 3 + 2]
    if (p.kind[i] === 0) assert.equal(inFace(x, y, z), false)
    assert.ok(y <= HOOD.cy + HOOD.r * 1.25 && y >= -1.5, `y ${y}`)
    assert.ok(Math.abs(x) <= 1.3, `x ${x}`)
  }
})

test('the ghost veil traces a hooded figure: closed crown, hood, widening robe', () => {
  const v = veilProfile()
  const ys = v.map(([, y]) => y)
  for (let i = 1; i < ys.length; i += 1) assert.ok(ys[i] < ys[i - 1], 'top to hem')
  assert.ok(v[0][0] < 0.01, 'crown is closed')
  const hood = v.find(([, y]) => y < HOOD.cy && y > 0.72)
  assert.ok(hood && Math.abs(hood[0] - HOOD.r) < 0.05, 'hood width')
  const [hemR, hemY] = v[v.length - 1]
  assert.ok(Math.abs(hemY + 1.35) < 1e-9 && hemR > 0.75, 'robe widens to the hem')
})

// ─── Render tiers ────────────────────────────────────────────────────────────

test('the mid tier drops extra render passes and lowers particle budgets', () => {
  const { high, mid } = HERO_TIERS
  assert.equal(mid.reflector, false)
  assert.equal(mid.transmission, false)
  assert.ok(mid.ghost < high.ghost)
  assert.ok(mid.strandParticles < high.strandParticles)
  assert.ok(mid.dpr[1] <= high.dpr[1])
  assert.ok(high.ghost <= 8000, 'particle budget stays bounded')
})

test('the hero uses one Canvas and no text inside the scene', () => {
  const dir = join(ROOT, 'src', 'components', 'Dashboard')
  const files = ['HeroVault.jsx', 'hero/Chamber.jsx', 'hero/VaultDoor.jsx', 'hero/EnergyStrands.jsx', 'hero/ParticleGhost.jsx']
  const src = files.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n')
  assert.equal((src.match(/<Canvas\b/g) || []).length, 1)
  assert.doesNotMatch(src, /<(Text|Html|Text3D)\b/)
  assert.match(src, /frameloop=\{active \? 'always' : 'never'\}/)
  assert.match(src, /webglcontextlost/)
  // three r168's Mesh constructor dereferences a null geometry; use undefined.
  assert.doesNotMatch(src, /args=\{\[null/)
})
