/**
 * QuantumVault AI — route-aware scroll policy (pure; no React, no DOM).
 *
 * The application uses <BrowserRouter>, which performs client-side
 * navigation with history.pushState and has no scroll management of its own.
 * The window therefore kept the dashboard's scroll offset when a laboratory
 * opened, so a long laboratory appeared "near the bottom". ScrollManager.jsx
 * applies the decisions made here, once per navigation (location.key).
 *
 * Policy
 *   - state.scroll === 'preserve'      leave the scroll position alone
 *   - a #hash that names an element    scroll to that element
 *   - state.scroll === 'top'           start at the top (explicit opening)
 *   - first render (direct URL/reload) start at the top (laboratory entrance)
 *   - Back / Forward (POP)             restore that history entry's position
 *   - REPLACE on the same path         leave the scroll position alone
 *   - PUSH to a "return" path (the dashboard) restore its last position
 *   - any other PUSH / REPLACE         start at the top
 *
 * Only navigation decides scrolling. Experiments, API responses, state
 * updates, expanded results and fullscreen never reach this module.
 */

/** Paths that restore their last position when navigated to again (not only via Back). */
export const RETURN_PATHS = Object.freeze(['/'])

/** How long a restore may wait for late content (lazy routes, data) to make the page tall enough. */
export const RESTORE_TIMEOUT_MS = 2500

/** User input that cancels a pending restore, so the page never jumps after the user moved. */
export const CANCEL_EVENTS = Object.freeze(['wheel', 'touchstart', 'keydown', 'pointerdown'])

export const STORAGE_KEY = 'qv-scroll-positions'

const finite = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0

/** Element id named by a location hash, or null. */
export function hashId(hash) {
  if (typeof hash !== 'string' || hash.length < 2 || hash[0] !== '#') return null
  let id
  try { id = decodeURIComponent(hash.slice(1)) } catch { return null }
  return /^[A-Za-z][\w:.-]*$/.test(id) ? id : null
}

/**
 * Decide what one navigation does to the scroll position.
 * Returns { mode: 'top' | 'restore' | 'hash' | 'none', top?, id?, reason }.
 */
export function scrollDecision({
  isInitial = false,
  navigationType = 'PUSH',
  pathname = '/',
  previousPathname = null,
  hash = '',
  state = null,
  savedByKey = null,
  savedByPath = null,
} = {}) {
  const intent = state && typeof state === 'object' ? state.scroll : undefined
  if (intent === 'preserve') return { mode: 'none', reason: 'preserve requested' }

  const id = hashId(hash)
  if (id) return { mode: 'hash', id, reason: 'hash target' }

  if (intent === 'top') return { mode: 'top', reason: 'top requested' }
  if (isInitial) return { mode: 'top', reason: 'direct navigation' }

  if (navigationType === 'POP') {
    return finite(savedByKey)
      ? { mode: 'restore', top: Math.round(savedByKey), reason: 'history traversal' }
      : { mode: 'top', reason: 'history traversal without a saved position' }
  }

  if (navigationType === 'REPLACE' && pathname === previousPathname) {
    return { mode: 'none', reason: 'same-page replace' }
  }

  if (RETURN_PATHS.includes(pathname) && finite(savedByPath)) {
    return { mode: 'restore', top: Math.round(savedByPath), reason: 'return to dashboard' }
  }

  return { mode: 'top', reason: 'new page' }
}

/** True once a restore target is reachable (or reached) on the current page height. */
export function restoreReachable({ target, scrollHeight, viewportHeight }) {
  if (!finite(target)) return true
  return target <= Math.max(0, scrollHeight - viewportHeight) + 1
}

function sanitize(raw) {
  const out = { keys: {}, paths: {}, order: [] }
  if (!raw || typeof raw !== 'object') return out
  const order = Array.isArray(raw.order) ? raw.order.filter((k) => typeof k === 'string') : []
  for (const k of order) {
    const v = raw.keys?.[k]
    if (finite(v) && !(k in out.keys)) { out.keys[k] = v; out.order.push(k) }
  }
  if (raw.paths && typeof raw.paths === 'object') {
    for (const [p, v] of Object.entries(raw.paths)) if (typeof p === 'string' && p.startsWith('/') && finite(v)) out.paths[p] = v
  }
  return out
}

/**
 * Scroll positions per history entry (location.key) and per path.
 * In memory; `flush()` persists to the given Storage (sessionStorage), so
 * Back/Forward still restore after a reload in the same tab. Corrupt or
 * unavailable storage degrades to memory only.
 */
export function createScrollStore(storage = null, { limit = 100, storageKey = STORAGE_KEY } = {}) {
  let data = { keys: {}, paths: {}, order: [] }
  try {
    const raw = storage?.getItem?.(storageKey)
    if (raw) data = sanitize(JSON.parse(raw))
  } catch { data = { keys: {}, paths: {}, order: [] } }
  let dirty = false

  return {
    save(key, pathname, y) {
      if (typeof key !== 'string' || !key || !finite(y)) return
      const v = Math.round(y)
      if (!(key in data.keys)) data.order.push(key)
      data.keys[key] = v
      if (typeof pathname === 'string' && pathname.startsWith('/')) data.paths[pathname] = v
      while (data.order.length > limit) delete data.keys[data.order.shift()]
      dirty = true
    },
    byKey: (key) => (key in data.keys ? data.keys[key] : null),
    byPath: (pathname) => (pathname in data.paths ? data.paths[pathname] : null),
    flush() {
      if (!dirty || !storage?.setItem) return
      try { storage.setItem(storageKey, JSON.stringify(data)); dirty = false } catch { /* quota or privacy mode: memory only */ }
    },
    snapshot: () => JSON.parse(JSON.stringify(data)),
  }
}
