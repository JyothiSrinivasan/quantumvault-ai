// Laboratory entrance header alignment: back link in the upper-left,
// copy group centred against the artwork. Shared by all ten laboratories.
// Run: node --test tests/labs/entranceHeader.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (...parts) => readFileSync(new URL(`../../src/${parts.join('/')}`, import.meta.url), 'utf8')
const shell = read('components', 'LabShell', 'LabShell.jsx')
const css = read('components', 'LabShell', 'labshell.css')

const LAB_PAGES = {
  'CryptoLabPage.jsx': 'crypto-lab',
  'BenchmarkPage.jsx': 'benchmarks',
  'TLSLabPage.jsx': 'tls-lab',
  'AgentsPage.jsx': 'agents',
  'MigrationPage.jsx': 'migration',
  'SecurityMonitorPage.jsx': 'monitor',
  'NetworkVisualizerPage.jsx': 'network',
  'SecurityLabPage.jsx': 'security-lab',
  'HndlPage.jsx': 'hndl',
  'ReportsPage.jsx': 'reports',
}

function rule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))
  assert.ok(match, `missing rule ${selector}`)
  return match[1]
}

test('all ten laboratories render the shared LabShell header', () => {
  for (const [page, id] of Object.entries(LAB_PAGES)) {
    const source = read('pages', page)
    assert.match(source, new RegExp(`<LabShell[\\s\\S]*?moduleId="${id}"`), page)
  }
})

test('back link is separate from the copy group and comes first in the header', () => {
  const nav = shell.indexOf('className="qvx-entrance-nav"')
  const art = shell.indexOf('className="qvx-entrance-art"')
  const copyStart = shell.indexOf('className="qvx-entrance-copy"')
  assert.ok(nav > 0 && nav < art && art < copyStart)
  assert.equal(shell.match(/className="qvx-back"/g)?.length, 1)
  assert.ok(shell.indexOf('className="qvx-back"') < art, 'link lives in the nav wrapper')

  // The copy group keeps its original order and wording.
  const copy = shell.slice(copyStart, shell.indexOf('</header>'))
  assert.doesNotMatch(copy, /qvx-back/)
  const order = ['qvx-eyebrow', 'qvx-title', 'qvx-intro', 'qvx-chips'].map(c => copy.indexOf(`className="${c}"`))
  assert.ok(order.every(i => i > 0), 'eyebrow, title, intro and chips present')
  assert.deepEqual([...order].sort((a, b) => a - b), order)
  assert.match(copy, /QuantumVault AI · \{id\?\.eyebrow\}/)
  assert.match(shell, /<ArrowLeft size=\{16\} aria-hidden="true" \/> Dashboard<\/Link>/)
})

test('copy group is vertically centred, not bottom-aligned', () => {
  const entrance = rule('.qvx-entrance')
  assert.match(entrance, /display: flex/)
  assert.match(entrance, /align-items: center/)
  assert.doesNotMatch(entrance, /flex-end/)
})

test('desktop: link pinned to the upper-left of the content column, copy reserves room for it', () => {
  const nav = rule('.qvx-entrance-nav')
  assert.match(nav, /position: absolute/)
  assert.match(nav, /top: 0; left: 0; right: 0/)
  assert.match(nav, /max-width: 1320px; margin: 0 auto/)      // same column as .qvx-entrance-copy
  assert.match(nav, /pointer-events: none/)
  assert.match(nav, /animation: qvx-enter 0\.9s ease-out both/) // same entrance fade as before
  assert.match(css, /\.qvx-entrance-nav \.qvx-back \{[^}]*pointer-events: auto/)
  assert.match(css, /@media \(min-width: 768px\) \{ \.qvx-entrance-nav \{ padding: 22px 40px 0; \} \}/)
  // Copy padding-top (72px) exceeds the link's footprint (22px offset + ~28px link).
  assert.match(css, /@media \(min-width: 960px\) \{ \.qvx-entrance-copy \{ padding-top: 72px; padding-bottom: 48px; \} \}/)
})

test('narrow screens: link in normal flow above the stacked artwork (split and HNDL)', () => {
  assert.match(css, /@media \(max-width: 959px\) \{\s*\.qvx-shell\[data-art-layout='split'\] \.qvx-entrance-nav \{ position: relative;/)
  assert.match(css, /@media \(max-width: 1000px\) \{\s*\.qvx-shell\[data-lab='hndl'\] \.qvx-entrance-nav \{ position: relative;/)
})

test('shared back-link style, artwork framing and the experience page are unchanged', () => {
  assert.match(css, /\.qvx-back \{ display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: #c5cee2; margin-bottom: 18px; \}/)
  assert.match(css, /\.qvx-eyebrow \{ font-size: 11px; letter-spacing: 3px; text-transform: uppercase; color: var\(--qvx-hue\); margin-bottom: 10px; \}/)
  assert.match(css, /aspect-ratio: 16 \/ 10/)
  assert.match(css, /object-position: 56% 14%/)
  const experience = read('pages', 'ExperiencePage.jsx')
  assert.match(experience, /className="qvx-back"/)
  assert.doesNotMatch(experience, /qvx-entrance-nav/)
  // No scrolling side effects added to the shell (route scroll policy stays in ScrollManager).
  assert.doesNotMatch(shell, /scrollTo|scrollIntoView/)
})
