/**
 * QuantumVault AI — centralized route-aware scroll management.
 *
 * Mounted once inside <BrowserRouter> (main.jsx), outside the route
 * <Suspense>, so it serves all routes, eager and lazy. It reacts to one
 * thing only: a new history entry (location.key). Page state, API
 * responses, expanded panels and fullscreen never trigger it, and pages keep
 * their own intentional scrollIntoView calls (e.g. "Inspect" evidence).
 *
 *   - history.scrollRestoration is set to 'manual' so the browser does not
 *     race this component with its own (asynchronous) restoration;
 *   - the decision is applied in a layout effect, before the browser paints
 *     the new route, so a new page never flashes at the old offset. A lazy
 *     route's fallback is already at the top when its chunk arrives;
 *   - restores wait (bounded) for late content to make the page tall enough,
 *     and stop as soon as the user scrolls, taps or types;
 *   - positions are not recorded while an element is fullscreen.
 */

import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

import {
  CANCEL_EVENTS, RESTORE_TIMEOUT_MS, createScrollStore, restoreReachable, scrollDecision,
} from './scrollModel.js'

function sessionStore() {
  try {
    const s = window.sessionStorage
    const probe = '__qv_probe__'
    s.setItem(probe, '1')
    s.removeItem(probe)
    return s
  } catch {
    return null
  }
}

// Instant, regardless of any CSS scroll-behavior; old engines take the numeric form.
function jumpTo(top) {
  try {
    window.scrollTo({ top, left: 0, behavior: 'instant' })
  } catch {
    window.scrollTo(0, top)
  }
}

const fullscreenActive = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement)

/**
 * Keep re-applying `attempt` while the page grows, until it reports done,
 * the timeout passes, or the user interacts. Returns a cancel function.
 */
function retryWhileGrowing(attempt) {
  if (attempt()) return () => {}
  let done = false
  let observer = null
  const stop = () => {
    if (done) return
    done = true
    observer?.disconnect()
    clearTimeout(timer)
    CANCEL_EVENTS.forEach((e) => window.removeEventListener(e, stop, true))
  }
  const timer = setTimeout(stop, RESTORE_TIMEOUT_MS)
  CANCEL_EVENTS.forEach((e) => window.addEventListener(e, stop, { capture: true, passive: true }))
  if (typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(() => { if (!done && attempt()) stop() })
    observer.observe(document.body)
  }
  return stop
}

export default function ScrollManager() {
  const location = useLocation()
  const navigationType = useNavigationType()
  const store = useRef(null)
  if (store.current === null) store.current = createScrollStore(sessionStore())
  const current = useRef({ key: null, pathname: null })
  const cancelPending = useRef(() => {})

  // Take over from the browser's automatic restoration.
  useLayoutEffect(() => {
    const h = window.history
    if (!('scrollRestoration' in h)) return undefined
    const previous = h.scrollRestoration
    h.scrollRestoration = 'manual'
    return () => { h.scrollRestoration = previous }
  }, [])

  // Record positions for the entry being viewed (synchronously, so a late
  // event can never be attributed to the next route), persist per frame.
  useEffect(() => {
    let frame = 0
    const flush = () => { frame = 0; store.current.flush() }
    const onScroll = () => {
      if (fullscreenActive()) return
      const { key, pathname } = current.current
      if (key) store.current.save(key, pathname, window.scrollY)
      if (!frame) frame = requestAnimationFrame(flush)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('pagehide', flush)
      cancelAnimationFrame(frame)
      store.current.flush()
    }
  }, [])

  // One decision per navigation, applied before paint.
  useLayoutEffect(() => {
    cancelPending.current()
    const previous = current.current
    const decision = scrollDecision({
      isInitial: previous.key === null,
      navigationType,
      pathname: location.pathname,
      previousPathname: previous.pathname,
      hash: location.hash,
      state: location.state,
      savedByKey: store.current.byKey(location.key),
      savedByPath: store.current.byPath(location.pathname),
    })
    current.current = { key: location.key, pathname: location.pathname }

    const record = () => {
      if (!fullscreenActive()) store.current.save(location.key, location.pathname, window.scrollY)
    }

    if (decision.mode === 'top') {
      jumpTo(0)
      record()
    } else if (decision.mode === 'restore') {
      cancelPending.current = retryWhileGrowing(() => {
        jumpTo(decision.top)
        return restoreReachable({
          target: decision.top,
          scrollHeight: document.documentElement.scrollHeight,
          viewportHeight: window.innerHeight,
        })
      })
    } else if (decision.mode === 'hash') {
      let first = true
      cancelPending.current = retryWhileGrowing(() => {
        const el = document.getElementById(decision.id)
        if (el) {
          try { el.scrollIntoView({ block: 'start', behavior: 'instant' }) } catch { el.scrollIntoView(true) }
          return true
        }
        if (first) { first = false; jumpTo(0) }
        return false
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key])

  useEffect(() => () => cancelPending.current(), [])

  return null
}
