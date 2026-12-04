/**
 * Hero stage lifecycle (pure; Step 32).
 *
 *   poster   no 3D (not requested yet, or the device gets the still image)
 *   loading  the canvas is mounted behind the poster; nothing is shown yet
 *   live     READY_FRAMES frames have been drawn with draw calls; only now
 *            does the poster cross-fade out
 *   failed   WebGL failed (render error, shader error, context loss, or no
 *            rendered frame within READY_TIMEOUT_MS); the canvas is removed
 *            and the poster stays
 *
 * Root cause this fixes: readiness used to be signalled from the canvas's
 * onCreated callback, i.e. when the renderer existed but before any frame,
 * shader compile or environment render. The poster (which contains a
 * painted vault and Quantum Ghost) began fading out immediately, so the
 * recognisable ghost disappeared within about a second.
 */

export const READY_FRAMES = 3
export const READY_TIMEOUT_MS = 8000

export const initialStage = Object.freeze({ phase: 'poster', failure: null })

export function stageReducer(state, action) {
  switch (action.type) {
    case 'REQUEST':
      return state.phase === 'poster' ? { phase: 'loading', failure: null } : state
    case 'RENDERED':
      return state.phase === 'loading' ? { phase: 'live', failure: null } : state
    case 'FAIL':
      return state.phase === 'loading' || state.phase === 'live'
        ? { phase: 'failed', failure: action.reason || 'unknown' }
        : state
    case 'DISABLE':
      // The device switched to the still image (e.g. reduced motion turned on).
      return state.phase === 'failed' ? state : { phase: 'poster', failure: null }
    default:
      return state
  }
}

export const canvasMounted = (s) => s.phase === 'loading' || s.phase === 'live'
export const posterShown = (s) => s.phase !== 'live'

export const FAILURE_TEXT = Object.freeze({
  'context-lost': 'The 3D renderer lost its graphics context; showing the still image.',
  shader: 'The 3D scene could not compile on this device; showing the still image.',
  'render-error': 'The 3D scene failed to start; showing the still image.',
  timeout: 'The 3D scene did not render in time; showing the still image.',
  texture: 'The artwork could not be loaded into WebGL; showing the still image.',
  unknown: 'The 3D scene is unavailable; showing the still image.',
})

/**
 * Frame counter used by the in-canvas probe: counts only frames that issued
 * draw calls, and reports readiness exactly once.
 */
export function createReadyCounter(needed = READY_FRAMES) {
  let frames = 0
  let done = false
  return (drawCalls) => {
    if (done) return false
    if (drawCalls > 0) frames += 1
    if (frames >= needed) { done = true; return true }
    return false
  }
}
