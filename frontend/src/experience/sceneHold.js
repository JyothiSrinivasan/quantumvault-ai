/**
 * QuantumVault AI — scene hold controller (pure; Step 33B).
 *
 * The scene clock must never cut off narration. When a scene reaches the end
 * of its time while its script is still running, the page calls hold() and
 * pauses playback. When that script ends, scriptEnded() waits afterMs (the
 * background's gentle return) and then continues the story, or defers it
 * while the page is hidden (isActive is wired to page visibility, never to
 * the stage's viewport, so scrolling never pauses the story).
 *
 * Race and staleness rules:
 *   - scriptEnded() without an active hold does nothing (a script that ends
 *     before the scene's time is up needs no hold);
 *   - only one continuation can be pending, and clear() (pause, scene move,
 *     chapter change, skip, restart, unmount) cancels it; a generation
 *     counter makes any callback from before a clear() a no-op;
 *   - a user pause is never overridden.
 */

import { TIMING } from './audio/audioPolicy.js'

const defaultTimers = { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (id) => clearTimeout(id) }

export function createSceneHold({
  timers = defaultTimers,
  afterMs = TIMING.afterNarrationMs,
  onContinue = () => {},
  onDefer = () => {},
  onChange = () => {},
  isActive = () => true,
  isUserPaused = () => false,
} = {}) {
  let holding = false
  let timer = null
  let generation = 0

  const clearTimer = () => { if (timer !== null) { timers.clearTimeout(timer); timer = null } }
  const setHolding = (on) => { if (holding !== on) { holding = on; onChange(on) } }

  return {
    get holding() { return holding },
    get pending() { return timer !== null },

    /** Hold the scene (call together with pausing playback). Returns false if already held. */
    hold() {
      if (holding) return false
      generation += 1
      setHolding(true)
      return true
    },

    /** The held scene's script has ended: continue after the background has returned. */
    scriptEnded() {
      if (!holding || timer !== null) return
      const mine = generation
      timer = timers.setTimeout(() => {
        timer = null
        if (mine !== generation || !holding || isUserPaused()) return
        setHolding(false)
        if (isActive()) onContinue()
        else onDefer()
      }, afterMs)
    },

    /** Cancel the hold and any pending continuation; stale callbacks become no-ops. */
    clear() {
      generation += 1
      clearTimer()
      setHolding(false)
    },

    dispose() { this.clear() },
  }
}
