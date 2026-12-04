/**
 * React binding for the pure playback reducer.
 *
 * Stage progress is kept in a ref (not React state) so the 3D scene can read
 * it every frame without re-rendering the page. React state changes only when
 * the stage changes or the user acts.
 */

import { useEffect, useMemo, useReducer, useRef } from 'react'
import { advanceProgress, initialPlayback, playbackReducer } from './playback.js'

export function usePlayback(timeline, { reducedMotion = false } = {}) {
  const [state, dispatch] = useReducer(playbackReducer, initialPlayback)
  const progressRef = useRef(0)

  // A new timeline (new backend evidence) starts at its first stage. With
  // reduced motion it does not autoplay; the user steps manually.
  useEffect(() => {
    dispatch({
      type: 'SET_TIMELINE',
      stageCount: timeline.length,
      autoplay: !reducedMotion,
    })
  }, [timeline, reducedMotion])

  // Reset the progress clock whenever the stage position was set explicitly.
  // Declared before the clock effect so it runs first.
  useEffect(() => {
    progressRef.current = state.finished ? 1 : 0
  }, [state.epoch, state.finished])

  // Playback clock.
  useEffect(() => {
    if (!state.playing || timeline.length === 0) return undefined

    const current = timeline[state.stageIndex]
    if (!current) return undefined

    let frameId = 0
    let last = performance.now()

    const tick = (now) => {
      const dt = (now - last) / 1000
      last = now
      const result = advanceProgress(
        progressRef.current,
        dt,
        state.speed,
        current.duration
      )
      progressRef.current = result.progress
      if (result.done) {
        dispatch({ type: 'STAGE_DONE' })
        return
      }
      frameId = requestAnimationFrame(tick)
    }

    frameId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frameId)
  }, [state.playing, state.stageIndex, state.speed, state.epoch, timeline])

  // dispatch is stable, so these callbacks (and the object) never change.
  const actions = useMemo(
    () => ({
      play: () => dispatch({ type: 'PLAY' }),
      pause: () => dispatch({ type: 'PAUSE' }),
      replay: () => dispatch({ type: 'REPLAY' }),
      next: () => dispatch({ type: 'NEXT' }),
      prev: () => dispatch({ type: 'PREV' }),
      goto: (index) => dispatch({ type: 'GOTO', index }),
      setSpeed: (speed) => dispatch({ type: 'SET_SPEED', speed }),
    }),
    []
  )

  return { state, progressRef, actions }
}
