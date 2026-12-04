/**
 * Hero stage (Step 32).
 *
 * Living-painting mode (hero-poster installed — the normal case):
 *   1. the realistic hero-poster <img> is the PERSISTENT base layer; it is
 *      never faded out or removed;
 *   2. the CinematicHero canvas draws the same artwork at the same crop and
 *      animates it; it fades IN on top only after real frames have rendered.
 *      Its first frame equals the poster, so there is no visible
 *      replacement, no duplicate vault and no duplicate ghost. If WebGL
 *      fails at any point the canvas is removed and the identical still
 *      image remains.
 *
 * Fallback mode (no hero-poster): the earlier procedural 3D vault
 * (HeroVault) over the painted hall or a CSS atmosphere, with the SVG
 * poster until it renders.
 *
 * Reduced motion, data saving and low-power devices get the still image.
 */

import React, { Component, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'

import ArtImage, { ASSET_URL_BASE } from './ArtImage.jsx'
import HeroPoster from './HeroPoster.jsx'
import { assetSources, textureVariant } from './assets.js'
import { heroDecision } from './dashboardModel.js'
import { heroLayout } from './hero/layout.js'
import { cinematicCrop } from './hero/cinematicLayout.js'
import { FAILURE_TEXT, READY_TIMEOUT_MS, canvasMounted, initialStage, posterShown, stageReducer } from './hero/stageState.js'
import { readHeroEnv, useInView, usePageHidden } from './useReveal.js'

const HeroVault = lazy(() => import('./HeroVault.jsx'))
const CinematicHero = lazy(() => import('./CinematicHero.jsx'))

function onIdle(cb) {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(cb, { timeout: 1500 })
    return () => window.cancelIdleCallback(id)
  }
  const id = setTimeout(cb, 300)
  return () => clearTimeout(id)
}

// Measured before paint (layout effect), so the first frame already uses the
// real stage size; `measured` stays false until then.
function useElementSize(ref) {
  const [size, setSize] = useState({ width: 1440, height: 810, measured: false })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const update = () => setSize((s) => (s.measured && s.width === el.clientWidth && s.height === el.clientHeight
      ? s : { width: el.clientWidth, height: el.clientHeight, measured: true }))
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}

/** Catches errors thrown while loading or rendering a WebGL scene. */
class SceneBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    this.props.onFailure?.('render-error')
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

const debugRequested = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('heroDebug')

export default function HeroStage({ manifest }) {
  const box = useRef(null)
  const inView = useInView(box, '100px')
  const hidden = usePageHidden()
  const size = useElementSize(box)
  const [decision, setDecision] = useState(null)
  const [stage, dispatch] = useReducer(stageReducer, initialStage)
  const [backdropState, setBackdropState] = useState('pending')
  const [moduleLoaded, setModuleLoaded] = useState(false)
  const maxWidth = useRef(0)

  const cinematic = Boolean(manifest && assetSources(manifest, 'hero-poster'))
  const layout = useMemo(() => heroLayout(size.width, size.height), [size.width, size.height])
  const crop = useMemo(() => cinematicCrop(size.width, size.height), [size.width, size.height])
  const imgStyle = useMemo(() => ({ objectPosition: cinematic ? crop.objectPosition : layout.objectPosition }),
    [cinematic, crop.objectPosition, layout.objectPosition])

  // Texture size: chosen from the measured stage; it grows with the largest
  // stage seen and never shrinks (no reload churn). Same base path as <img>.
  const dprCap = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.25) : 1
  if (size.measured) maxWidth.current = Math.max(maxWidth.current, size.width * dprCap)
  const texture = cinematic && size.measured ? textureVariant(manifest, 'hero-poster', maxWidth.current, ASSET_URL_BASE) : null
  const textureUrl = texture?.url ?? null

  useEffect(() => {
    setDecision(heroDecision(readHeroEnv()))
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setDecision(heroDecision(readHeroEnv()))
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const wants3d = decision?.mode === 'webgl'
  useEffect(() => { if (decision && !wants3d) dispatch({ type: 'DISABLE' }) }, [decision, wants3d])

  useEffect(() => {
    if (!wants3d || !inView || manifest === null || stage.phase !== 'poster') return undefined
    return onIdle(() => dispatch({ type: 'REQUEST' }))
  }, [wants3d, inView, manifest, stage.phase])

  // Watchdog: once the scene module has loaded, a visible scene that renders
  // nothing within READY_TIMEOUT_MS is treated as a WebGL failure.
  useEffect(() => {
    if (stage.phase !== 'loading' || !moduleLoaded || hidden || !inView) return undefined
    const id = setTimeout(() => dispatch({ type: 'FAIL', reason: 'timeout' }), READY_TIMEOUT_MS)
    return () => clearTimeout(id)
  }, [stage.phase, moduleLoaded, hidden, inView])

  const onLoaded = useCallback(() => setModuleLoaded(true), [])
  const onReady = useCallback(() => dispatch({ type: 'RENDERED' }), [])
  const onFailure = useCallback((reason) => dispatch({ type: 'FAIL', reason }), [])
  const onBackdrop = useCallback((s) => setBackdropState(s), [])

  const composite = Boolean(manifest && assetSources(manifest, 'hero-backdrop')) && backdropState === 'image'
  const active = inView && !hidden
  const live = stage.phase === 'live'

  const note = stage.phase === 'failed' ? FAILURE_TEXT[stage.failure] || FAILURE_TEXT.unknown
    : decision?.mode === 'poster' ? `Still image: ${decision.reason}` : null

  return (
    <div ref={box} className="qvd-hero-stage" role="img" data-hero-phase={stage.phase}
      data-hero-mode={cinematic ? 'living-painting' : 'procedural-3d'}
      aria-label="Conceptual visualization, not measured evidence: a quantum vault chamber where classical and post-quantum energy conduits converge into a hybrid core, watched by a hooded Quantum Ghost.">
      {cinematic ? (
        <>
          {/* Persistent realistic artwork: always present under the live layer. */}
          <div className="qvd-hero-layer" aria-hidden="true">
            <ArtImage manifest={manifest} id="hero-poster" sizes="100vw" className="qvd-art-fill" eager
              imgStyle={imgStyle} fallback={<HeroPoster />} />
          </div>
          {canvasMounted(stage) && textureUrl && (
            <div className={`qvd-hero-layer qvd-hero-live ${live ? 'is-live' : ''}`} aria-hidden="true">
              <SceneBoundary onFailure={onFailure}>
                <Suspense fallback={null}>
                  <CinematicHero url={textureUrl} crop={crop} active={active} debug={debugRequested()}
                    onReady={onReady} onFailure={onFailure} onLoaded={onLoaded} />
                </Suspense>
              </SceneBoundary>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="qvd-hero-layer qvd-hero-backdrop" aria-hidden="true">
            <ArtImage manifest={manifest} id="hero-backdrop" sizes="100vw" className="qvd-art-fill" eager
              imgStyle={imgStyle} onState={onBackdrop} fallback={<div className="qvd-hero-atmosphere" />} />
          </div>
          {canvasMounted(stage) && (
            <div className="qvd-hero-layer qvd-hero-canvas" aria-hidden="true">
              <SceneBoundary onFailure={onFailure}>
                <Suspense fallback={null}>
                  <HeroVault active={active} tier={decision?.tier} composite={composite} layout={layout}
                    onReady={onReady} onFailure={onFailure} onLoaded={onLoaded} />
                </Suspense>
              </SceneBoundary>
            </div>
          )}
          <div className={`qvd-hero-layer qvd-hero-poster ${posterShown(stage) ? '' : 'is-hidden'}`} aria-hidden="true">
            <HeroPoster />
          </div>
        </>
      )}

      <div className="qvd-hero-vignette" aria-hidden="true" />
      <span className="qvd-concept-tag">Conceptual visualization · not measured evidence</span>
      {note && <span className="qvd-hero-note">{note}</span>}
    </div>
  )
}
