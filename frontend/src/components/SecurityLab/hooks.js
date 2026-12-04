/**
 * Shared React hooks for the Step 30B laboratories.
 *
 * Playback reuses the tested Network Visualizer reducer (usePlayback). These
 * hooks only add what SVG diagrams need: a re-render on each animation frame
 * while playing, the reduced-motion preference, and audit verification.
 */

import { useCallback, useEffect, useRef, useState } from 'react'

import { auditApi } from '../../api/auditApi'
import { checkAuditEvent, isUuid } from '../NetworkVisualizer/vizModel.js'

export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (e) => setReduced(e.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return reduced
}

/**
 * Mirror a progress ref into React state on every animation frame while
 * `active` is true. With reduced motion the value is pinned to 1 so each
 * stage shows its final state.
 */
export function useFrameProgress(progressRef, active, reducedMotion) {
  const [progress, setProgress] = useState(reducedMotion ? 1 : progressRef.current)

  useEffect(() => {
    if (reducedMotion) { setProgress(1); return undefined }
    setProgress(progressRef.current)
    if (!active) return undefined
    let id = 0
    const tick = () => {
      setProgress(progressRef.current)
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [active, reducedMotion, progressRef])

  return reducedMotion ? 1 : progress
}

const IDLE = { status: 'idle', reasons: [] }

/**
 * Verify an audit reference through the read-only audit API.
 * `expected` = null or { logId, eventType, outcome }.
 */
export function useAuditVerify(expected) {
  const [state, setState] = useState(IDLE)
  const seq = useRef(0)
  const key = expected ? JSON.stringify(expected) : ''

  const verify = useCallback(async () => {
    if (!expected) return
    const mine = ++seq.current
    if (!isUuid(expected.logId)) {
      setState({ status: 'failed', reasons: ['The audit reference is not a valid id.'] })
      return
    }
    setState({ status: 'checking', reasons: [] })
    try {
      const event = await auditApi.getEvent(expected.logId)
      if (mine !== seq.current) return
      const result = checkAuditEvent(event, expected)
      setState({ status: result.ok ? 'verified' : 'failed', reasons: result.reasons })
    } catch (err) {
      if (mine !== seq.current) return
      setState({ status: 'failed', reasons: [err?.message || 'The audit API request failed.'] })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => {
    if (!expected) { seq.current += 1; setState(IDLE); return undefined }
    verify()
    return () => { seq.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, verify])

  return [state, verify]
}

/** Track component mount state for late async replies. */
export function useMounted() {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  return mounted
}
