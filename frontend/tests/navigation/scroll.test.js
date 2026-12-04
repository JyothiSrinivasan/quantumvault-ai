/**
 * Route-aware scroll management. Run: npm.cmd test  (or npm.cmd run test:navigation)
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  CANCEL_EVENTS, RESTORE_TIMEOUT_MS, RETURN_PATHS, STORAGE_KEY,
  createScrollStore, hashId, restoreReachable, scrollDecision,
} from '../../src/navigation/scrollModel.js'
import { MODULES } from '../../src/components/Dashboard/modules.js'

const here = dirname(fileURLToPath(import.meta.url))
const SRC = join(here, '..', '..', 'src')
const read = (...p) => readFileSync(join(SRC, ...p), 'utf8')

const LAB_PATHS = ['/crypto-lab', '/benchmarks', '/tls-lab', '/agents', '/hndl', '/network', '/security-lab', '/monitor', '/migration', '/reports']

function memoryStorage(initial = {}) {
  const m = new Map(Object.entries(initial))
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), raw: m }
}

// ─── Decisions ───────────────────────────────────────────────────────────────

test('opening any laboratory from the dashboard starts at the top', () => {
  assert.deepEqual([...LAB_PATHS].sort(), MODULES.map((m) => m.path).sort(), 'all ten laboratory routes covered')
  for (const pathname of LAB_PATHS) {
    const d = scrollDecision({ navigationType: 'PUSH', pathname, previousPathname: '/', savedByPath: 4200 })
    assert.deepEqual([d.mode, d.top], ['top', undefined], pathname)
  }
})

test('switching between laboratories starts at the top, even if that lab was visited before', () => {
  const d = scrollDecision({ navigationType: 'PUSH', pathname: '/hndl', previousPathname: '/security-lab', savedByPath: 1800, savedByKey: 900 })
  assert.equal(d.mode, 'top')
})

test('direct URL navigation and reload show the entrance', () => {
  for (const navigationType of ['POP', 'PUSH', 'REPLACE']) {
    const d = scrollDecision({ isInitial: true, navigationType, pathname: '/network', savedByKey: 2500, savedByPath: 2500 })
    assert.equal(d.mode, 'top', navigationType)
  }
})

test('Back and Forward restore the saved position of that history entry', () => {
  assert.deepEqual(scrollDecision({ navigationType: 'POP', pathname: '/tls-lab', savedByKey: 1234.6 }), { mode: 'restore', top: 1235, reason: 'history traversal' })
  assert.equal(scrollDecision({ navigationType: 'POP', pathname: '/tls-lab', savedByKey: null }).mode, 'top')
  for (const bad of [-5, NaN, Infinity, '300']) {
    assert.equal(scrollDecision({ navigationType: 'POP', pathname: '/', savedByKey: bad }).mode, 'top', String(bad))
  }
})

test('returning to the dashboard restores its previous position', () => {
  assert.deepEqual(RETURN_PATHS, ['/'])
  const d = scrollDecision({ navigationType: 'PUSH', pathname: '/', previousPathname: '/agents', savedByPath: 3100 })
  assert.deepEqual([d.mode, d.top], ['restore', 3100])
  // First visit to the dashboard (nothing saved) starts at the hero.
  assert.equal(scrollDecision({ navigationType: 'PUSH', pathname: '/', previousPathname: '/agents' }).mode, 'top')
  // An explicit opening request wins (e.g. a future Step 33 entry point).
  assert.equal(scrollDecision({ navigationType: 'PUSH', pathname: '/', savedByPath: 3100, state: { scroll: 'top' } }).mode, 'top')
})

test('explicit intents: hash targets, top and preserve (Step 33 opening positions)', () => {
  assert.deepEqual(scrollDecision({ navigationType: 'PUSH', pathname: '/', hash: '#qvd-modules' }), { mode: 'hash', id: 'qvd-modules', reason: 'hash target' })
  assert.equal(scrollDecision({ isInitial: true, pathname: '/', hash: '#qvd-modules' }).mode, 'hash', 'direct link to a section')
  assert.equal(scrollDecision({ navigationType: 'PUSH', pathname: '/hndl', state: { scroll: 'preserve' }, hash: '#x' }).mode, 'none')
  assert.equal(scrollDecision({ navigationType: 'POP', pathname: '/hndl', savedByKey: 800, state: { scroll: 'top' } }).mode, 'top')
  assert.equal(scrollDecision({ navigationType: 'REPLACE', pathname: '/reports', previousPathname: '/reports' }).mode, 'none', 'same-page replace never resets')
  assert.equal(scrollDecision({ navigationType: 'REPLACE', pathname: '/reports', previousPathname: '/' }).mode, 'top')
})

test('hash ids are validated before use', () => {
  assert.equal(hashId('#qvd-modules'), 'qvd-modules')
  assert.equal(hashId('#Step%2033'), null, 'spaces are not ids')
  for (const bad of ['', '#', 'qvd', '#1abc', '#<img>', '#%E0%A4%A', null]) assert.equal(hashId(bad), null, String(bad))
})

test('a restore waits for the page to become tall enough', () => {
  assert.equal(restoreReachable({ target: 3000, scrollHeight: 1200, viewportHeight: 800 }), false, 'lazy route still loading')
  assert.equal(restoreReachable({ target: 3000, scrollHeight: 3800, viewportHeight: 800 }), true)
  assert.equal(restoreReachable({ target: 0, scrollHeight: 0, viewportHeight: 800 }), true)
  assert.ok(RESTORE_TIMEOUT_MS > 0 && RESTORE_TIMEOUT_MS <= 3000, 'bounded wait')
  for (const e of ['wheel', 'touchstart', 'keydown', 'pointerdown']) assert.ok(CANCEL_EVENTS.includes(e), e)
})

// ─── Position store ──────────────────────────────────────────────────────────

test('positions are stored per history entry and per path, and persisted on flush', () => {
  const storage = memoryStorage()
  const s = createScrollStore(storage)
  s.save('k1', '/', 2400.4)
  s.save('k2', '/agents', 700)
  s.save('k1', '/', 2600)
  assert.equal(s.byKey('k1'), 2600)
  assert.equal(s.byPath('/'), 2600)
  assert.equal(s.byKey('missing'), null)
  assert.equal(storage.raw.size, 0, 'nothing written before flush')
  s.flush()
  const reloaded = createScrollStore(storage)
  assert.equal(reloaded.byKey('k2'), 700)
  assert.equal(reloaded.byPath('/agents'), 700)
  assert.ok(storage.raw.has(STORAGE_KEY))
})

test('invalid values are ignored and the store is bounded', () => {
  const s = createScrollStore(null, { limit: 3 })
  for (const bad of [-1, NaN, Infinity, '10', undefined]) s.save('k', '/', bad)
  assert.equal(s.byKey('k'), null)
  s.save('', '/', 10)
  assert.equal(s.byPath('/'), null)
  for (const k of ['a', 'b', 'c', 'd']) s.save(k, `/${k}`, 1)
  assert.equal(s.byKey('a'), null, 'oldest entry evicted')
  assert.equal(s.byKey('d'), 1)
  s.flush() // no storage: no throw
})

test('corrupt or unavailable session storage degrades to memory only', () => {
  const corrupt = memoryStorage({ [STORAGE_KEY]: '{not json' })
  assert.equal(createScrollStore(corrupt).byKey('x'), null)
  const hostile = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ order: ['a', 5], keys: { a: 'x', b: 9 }, paths: { evil: 3, '/ok': -1, '/fine': 40 } }) })
  const s = createScrollStore(hostile)
  assert.equal(s.byKey('a'), null)
  assert.equal(s.byKey('b'), null, 'keys must be listed in order')
  assert.equal(s.byPath('evil'), null)
  assert.equal(s.byPath('/ok'), null)
  assert.equal(s.byPath('/fine'), 40)
  const throwing = { getItem() { throw new Error('denied') }, setItem() { throw new Error('quota') } }
  const t = createScrollStore(throwing)
  t.save('k', '/', 5)
  t.flush()
  assert.equal(t.byKey('k'), 5)
})

// ─── Wiring ──────────────────────────────────────────────────────────────────

test('one ScrollManager serves every route, mounted inside the router and outside Suspense', () => {
  const main = read('main.jsx')
  assert.match(main, /import ScrollManager from '\.\/navigation\/ScrollManager\.jsx'/)
  const router = main.indexOf('<BrowserRouter>')
  const manager = main.indexOf('<ScrollManager />')
  const suspense = main.indexOf('<Suspense fallback')
  assert.ok(router >= 0 && router < manager && manager < suspense)
  assert.equal(main.match(/<ScrollManager \/>/g).length, 1)
})

test('ScrollManager reacts only to navigation, before paint, and takes over browser restoration', () => {
  const sm = read('navigation', 'ScrollManager.jsx')
  assert.match(sm, /h\.scrollRestoration = 'manual'/)
  assert.match(sm, /\}, \[location\.key\]\)/, 'one decision per history entry')
  assert.equal((sm.match(/\[location\.key\]/g) || []).length, 1)
  assert.match(sm, /useLayoutEffect\(\(\) => \{\s*cancelPending\.current\(\)/, 'applied in a layout effect')
  assert.match(sm, /behavior: 'instant'/)
  assert.doesNotMatch(sm, /behavior: 'smooth'/, 'route changes never animate the scroll')
  assert.match(sm, /if \(fullscreenActive\(\)\) return/, 'fullscreen never records a position')
  assert.match(sm, /CANCEL_EVENTS\.forEach\(\(e\) => window\.addEventListener\(e, stop/, 'user input cancels a pending restore')
  assert.match(sm, /store\.current\.save\(key, pathname, window\.scrollY\)/, 'saved synchronously for the entry being viewed')
})

test('no page duplicates route scroll logic', () => {
  const pages = ['DashboardPage', 'CryptoLabPage', 'BenchmarkPage', 'TLSLabPage', 'MigrationPage', 'AgentsPage', 'SecurityMonitorPage',
    'NetworkVisualizerPage', 'SecurityLabPage', 'HndlPage', 'ReportsPage', 'NotFoundPage']
  for (const p of pages) {
    const src = read('pages', `${p}.jsx`)
    assert.doesNotMatch(src, /scrollRestoration|window\.scrollTo\(|useLocation\(/, p)
  }
  assert.doesNotMatch(read('components', 'LabShell', 'LabShell.jsx'), /scrollTo|scrollIntoView/)
  assert.doesNotMatch(read('components', 'LabShell', 'Stage.jsx'), /scrollTo|scrollIntoView/, 'fullscreen does not scroll')
})

test('the Migration page no longer scrolls to its next step on arrival', () => {
  const page = read('pages', 'MigrationPage.jsx')
  assert.match(page, /const lastWorkflowKey = useRef\(workflowKey\)/)
  assert.match(page, /if \(workflowKey === lastWorkflowKey\.current\) return/)
  // The intentional guidance and approval scrolls are kept.
  assert.match(page, /nextStepRef\.current\?\.scrollIntoView/)
  assert.match(page, /approvalRef\.current\?\.scrollIntoView/)
})

test('intentional in-page scrolling to results and evidence is preserved', () => {
  assert.match(read('pages', 'TLSLabPage.jsx'), /'\.qvt-evidence'\s*\)\?\.scrollIntoView/)
  assert.match(read('pages', 'BenchmarkPage.jsx'), /if \(inspectRequest > 0\) \{\s*evidenceRef\.current\?\.scrollIntoView/)
  const dash = read('pages', 'DashboardPage.jsx')
  assert.match(dash, /getElementById\('qvd-modules'\)\?\.scrollIntoView/)
  assert.match(dash, /focus\(\{ preventScroll: true \}\)/, 'focus never moves the viewport')
})
