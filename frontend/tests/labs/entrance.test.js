/**
 * Step 32B visual correction — laboratory entrance artwork composition.
 * Run: npm.cmd run test:labs  (or npm.cmd test)
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  ART_ASPECT, ART_MAX_WIDTH, ART_SOURCE_WIDTH, ENTRANCE_ART, SPLIT_BREAKPOINT,
  artGeometry, artSizes, copySpace, entranceArt, visibleBox,
} from '../../src/components/LabShell/labTheme.js'
import { ASSET_SLOTS } from '../../src/components/Dashboard/assets.js'
import { MODULES } from '../../src/components/Dashboard/modules.js'

const here = dirname(fileURLToPath(import.meta.url))
const SRC = join(here, '..', '..', 'src')
const read = (...p) => readFileSync(join(SRC, ...p), 'utf8')

const VIEWPORTS = [390, 768, 1024, 1440, 1920]
const SPLIT = Object.entries(ENTRANCE_ART).filter(([, a]) => a.layout === 'split')

test('all ten laboratories have an entrance composition; HNDL keeps its dedicated one', () => {
  assert.deepEqual(Object.keys(ENTRANCE_ART).sort(), MODULES.map((m) => m.id).sort())
  assert.equal(entranceArt('hndl').layout, 'custom')
  assert.equal(SPLIT.length, 9)
  assert.equal(entranceArt('nope'), null)
})

test('the composition matches the installed artwork shape (16:10, 1200 px largest)', () => {
  for (const m of MODULES) {
    const slot = ASSET_SLOTS.find((s) => s.id === `module-${m.id}`)
    assert.equal(slot.width / slot.height, ART_ASPECT, m.id)
    assert.equal(Math.max(...slot.variants), ART_SOURCE_WIDTH, m.id)
  }
  // The motion layer is drawn for the same 16:10 frame, so it stays aligned with the artwork.
  assert.match(read('components', 'Dashboard', 'CardMotion.jsx'), /viewBox="0 0 400 250"/)
})

test('at 390, 768, 1024, 1440 and 1920 px every main subject is fully visible (no crop)', () => {
  for (const [id, art] of SPLIT) {
    for (const vw of VIEWPORTS) {
      const g = artGeometry(art, vw)
      assert.ok(Math.abs(g.width / g.height - ART_ASPECT) < 1e-9, `${id} @${vw}: keeps 16:10`)
      const box = visibleBox(g.width, g.height)
      const { x, y } = art.subject
      assert.ok(box.x[0] <= x[0] / 100 + 1e-9 && box.x[1] >= x[1] / 100 - 1e-9, `${id} @${vw}: subject width`)
      assert.ok(box.y[0] <= y[0] / 100 + 1e-9 && box.y[1] >= y[1] / 100 - 1e-9, `${id} @${vw}: subject top and bottom`)
    }
  }
})

test('the previous full-width banner would have cropped the Network globe (regression guard)', () => {
  // Old: 16:10 art across the viewport at ~420 px high, object-position 70% 50%.
  const old = visibleBox(1440, 420, '70% 50%')
  assert.ok(old.y[0] > ENTRANCE_ART.network.subject.y[0] / 100, 'globe top was cut')
  const now = visibleBox(...Object.values(artGeometry(ENTRANCE_ART.network, 1440)).slice(1))
  assert.deepEqual(now, { x: [0, 1], y: [0, 1] })
})

test('the artwork is never enlarged at 1× pixel density', () => {
  for (const [id, art] of SPLIT) {
    for (const vw of [...VIEWPORTS, SPLIT_BREAKPOINT - 1, SPLIT_BREAKPOINT, 2560]) {
      const g = artGeometry(art, vw)
      assert.ok(g.width <= ART_SOURCE_WIDTH, `${id} @${vw}: ${g.width}px`)
      if (g.layout === 'split') assert.ok(g.width <= ART_MAX_WIDTH)
    }
  }
})

test('text and artwork are separated: copy keeps ≥ 280 px beside the artwork', () => {
  for (const [id, art] of SPLIT) {
    for (const vw of [SPLIT_BREAKPOINT, 1024, 1280, 1440, 1920]) {
      assert.ok(copySpace(art, vw) >= 280, `${id} @${vw}: ${copySpace(art, vw).toFixed(0)}px`)
    }
    // Stacked below the breakpoint: the copy is below the artwork.
    assert.equal(artGeometry(art, 768).layout, 'stacked')
  }
})

test('the soft edge never reaches the subject, and framing is individual per lab', () => {
  for (const [id, art] of SPLIT) assert.ok(art.fade < art.subject.x[0], `${id}: fade ${art.fade}% vs subject ${art.subject.x[0]}%`)
  const signatures = new Set(SPLIT.map(([, a]) => `${a.pct}/${a.fade}`))
  assert.ok(signatures.size >= 6, 'not one identical framing for every artwork')
})

test('responsive image selection follows the displayed size', () => {
  assert.equal(artSizes(ENTRANCE_ART.network), '(min-width: 960px) min(60vw, 880px), 100vw')
  assert.equal(artSizes(ENTRANCE_ART.hndl), '(min-width: 1001px) min(62vw, 860px), 100vw')
  const shell = read('components', 'LabShell', 'LabShell.jsx')
  assert.match(shell, /sizes=\{artSizes\(art\)\}/)
  assert.doesNotMatch(shell, /sizes="100vw"/)
  assert.match(shell, /data-art-layout=\{art\?\.layout \|\| 'split'\}/)
  assert.match(shell, /'--qvx-art-pct': art\.pct, '--qvx-art-fade': `\$\{art\.fade\}%`/)
})

test('shared CSS: uncropped 16:10 panel, localized fades only, aligned motion, no blur', () => {
  const css = read('components', 'LabShell', 'labshell.css')
  const block = css.slice(css.indexOf('/* ─── Entrance artwork composition'), css.indexOf('/* ─── HNDL entrance'))
  assert.ok(block.length > 0)
  assert.match(block, /--qvx-art-w: min\(calc\(var\(--qvx-art-pct, 60\) \* 1vw\), 880px\)/)
  assert.match(block, /width: var\(--qvx-art-w\); aspect-ratio: 16 \/ 10;/)
  assert.match(block, /min-height: calc\(var\(--qvx-art-w\) \/ 1\.6\)/)
  assert.match(block, /mask-image: linear-gradient\(90deg, transparent 0%, #000 var\(--qvx-art-fade, 10%\)\)/)
  assert.match(block, /\.qvx-entrance-motion \{ inset: 0; width: 100%; \}/)
  assert.match(block, /\.qvx-entrance-scrim \{ background: linear-gradient\(0deg, var\(--qvx-navy\) 0%, rgba\(9, 13, 27, 0\) 10%\); \}/)
  assert.match(block, /@media \(max-width: 959px\)[\s\S]*aspect-ratio: 16 \/ 10/)
  // Every rule targets the split layout; HNDL (custom) is never affected.
  for (const m of block.matchAll(/^\s*(\.[^{@]+)\{/gm)) {
    for (const sel of m[1].split(',')) assert.match(sel, /\[data-art-layout='split'\]/, sel.trim())
  }
  assert.doesNotMatch(css, /blur\(|filter:\s*(brightness|contrast)/, 'no blur or tone filters on entrance artwork')
  assert.doesNotMatch(block, /scale\(/, 'no zoom')
})

test('navigation still opens every laboratory at its entrance', () => {
  const main = read('main.jsx')
  assert.ok(main.indexOf('<BrowserRouter>') < main.indexOf('<ScrollManager />'))
  assert.ok(main.indexOf('<ScrollManager />') < main.indexOf('<Suspense fallback'))
})
