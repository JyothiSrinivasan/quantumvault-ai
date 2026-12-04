/**
 * QuantumVault AI — cinematic living-painting hero (Step 32). Lazy-loaded.
 * Conceptual visualization; nothing here is measured data.
 *
 * The realistic hero-poster artwork is the persistent picture. This canvas
 * draws the same artwork at the same crop and animates it continuously
 * (cinematicShaders.js; anchors in hero/artRig.js):
 *   - outer wheel: LED chase and metallic glint, 52 s per revolution;
 *   - inner rings: relit dial ticks, violet ring and dashed orbit, 30 s;
 *   - core sphere and crystal: rotating, 24 s per revolution;
 *   - cyan / violet energy flowing through the painted conduits and helix;
 *   - the painted hooded Quantum Ghost floating on a 16 s cycle, with cloak
 *     ripple, glowing eyes, spectral haze and rising motes;
 *   - swaying ceiling beams, drifting floor fog and dust.
 *
 * Because the first frame equals the poster, the cross-fade from the CSS
 * image to this canvas is invisible: no replacement, no duplicate vault or
 * ghost. One Canvas; frameloop stops offscreen and in a hidden tab.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { PerformanceMonitor } from '@react-three/drei'
import * as THREE from 'three'

import { BEAMS, CONDUITS, DOOR, GHOST, HELIX, IMAGE, SPEEDS, angularSpeed } from './hero/artRig.js'
import { FULLSCREEN_VERT, MOTES_FRAG, MOTES_VERT, PAINTING_FRAG } from './hero/cinematicShaders.js'
import { seeded } from './hero/ghostShape.js'
import { createReadyCounter } from './hero/stageState.js'
import { shader, useDisposable } from './hero/util.js'

export const EMERGE_SECONDS = 1.2
const MOTES = 260

const vec2 = ([x, y]) => new THREE.Vector2(x, y)

function useArtTexture(url, onFailure) {
  const [texture, setTexture] = useState(null)
  useEffect(() => {
    let live = true
    let loaded = null
    new THREE.TextureLoader().load(
      url,
      (tex) => {
        // Sample the stored sRGB values directly and write them out unchanged,
        // so the canvas matches the CSS image exactly.
        tex.colorSpace = THREE.NoColorSpace
        tex.minFilter = THREE.LinearMipmapLinearFilter
        tex.magFilter = THREE.LinearFilter
        tex.generateMipmaps = true
        tex.anisotropy = 4
        loaded = tex
        if (live) setTexture(tex)
        else tex.dispose()
      },
      undefined,
      () => { if (live) onFailure?.('texture') },
    )
    return () => { live = false; loaded?.dispose() }
  }, [url, onFailure])
  return texture
}

function Painting({ texture, crop, debug, onReady, onFailure }) {
  const gl = useThree((s) => s.gl)
  const size = useThree((s) => s.size)
  const counter = useMemo(() => createReadyCounter(), [])
  const start = useRef(null)

  const paint = useDisposable(() => shader({
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: PAINTING_FRAG,
    additive: false,
    uniforms: {
      uArt: { value: texture },
      uTime: { value: 0 },
      uCycle: { value: SPEEDS.ghostCycle },
      uIntensity: { value: 0 },
      uDebug: { value: debug ? 1 : 0 },
      uStageAspect: { value: 1 },
      uImgAspect: { value: IMAGE.aspect },
      uCrop: { value: new THREE.Vector2(0.5, 0.5) },
      uDoor: { value: vec2(DOOR.center) },
      uSphere: { value: DOOR.sphere },
      uOrbit: { value: DOOR.orbit },
      uTick: { value: vec2(DOOR.tickRing) },
      uVioletR: { value: DOOR.violetRing },
      uLed: { value: DOOR.ledRing },
      uFrame: { value: DOOR.frame },
      uClampHalf: { value: DOOR.clampHalfWidth },
      uWOuter: { value: angularSpeed(SPEEDS.outerWheel) },
      uWInner: { value: angularSpeed(SPEEDS.innerRings) },
      uWCrystal: { value: angularSpeed(SPEEDS.crystal) },
      uGhost: { value: vec2(GHOST.center) },
      uGhostR: { value: vec2(GHOST.radii) },
      uGhostFloat: { value: GHOST.floatAmplitude },
      uGhostClear: { value: GHOST.doorClearance },
      uEyeL: { value: vec2(GHOST.eyes[0]) },
      uEyeR: { value: vec2(GHOST.eyes[1]) },
      uCyan: { value: CONDUITS.cyan.map(vec2) },
      uViolet: { value: CONDUITS.violet.map(vec2) },
      uHelix: { value: new THREE.Vector4(HELIX.x, HELIX.bottom, HELIX.amplitude, HELIX.wavelength) },
      uBeamFrom: { value: BEAMS.map((b) => vec2(b.from)) },
      uBeamTo: { value: BEAMS.map((b) => vec2(b.to)) },
      uBeamW: { value: BEAMS.map((b) => b.width) },
    },
  }), [texture, debug])

  const [motesGeo, motesMat] = useDisposable(() => {
    const rand = seeded(11)
    const g = new THREE.BufferGeometry()
    const home = new Float32Array(MOTES * 2)
    const seed = new Float32Array(MOTES)
    const kind = new Float32Array(MOTES)
    const rate = new Float32Array(MOTES)
    for (let i = 0; i < MOTES; i += 1) {
      const ghost = i < MOTES * 0.45
      kind[i] = ghost ? 1 : 0
      if (ghost) { home[i * 2] = rand() * 2 - 1; home[i * 2 + 1] = rand() }
      else { home[i * 2] = 0.3 + rand() * 0.7; home[i * 2 + 1] = 0.05 + rand() * 0.85 }
      seed[i] = rand()
      // Integer cycles per ghost cycle: the motes loop with everything else.
      rate[i] = (1 + Math.floor(rand() * 3)) / SPEEDS.ghostCycle
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOTES * 3), 3))
    g.setAttribute('aHome', new THREE.BufferAttribute(home, 2))
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1))
    g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1))
    g.setAttribute('aRate', new THREE.BufferAttribute(rate, 1))
    const m = shader({
      vertexShader: MOTES_VERT,
      fragmentShader: MOTES_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uCycle: { value: SPEEDS.ghostCycle },
        uIntensity: { value: 0 },
        uSize: { value: 3.2 },
        uPixelRatio: { value: 1 },
        uStageAspect: { value: 1 },
        uImgAspect: { value: IMAGE.aspect },
        uCrop: { value: new THREE.Vector2(0.5, 0.5) },
        uGhost: { value: vec2(GHOST.center) },
        uGhostR: { value: vec2(GHOST.radii) },
      },
    })
    return [g, m]
  }, [])

  useEffect(() => {
    const lost = (e) => { e.preventDefault(); onFailure?.('context-lost') }
    const el = gl.domElement
    el.addEventListener('webglcontextlost', lost)
    const previous = gl.debug.onShaderError
    gl.debug.onShaderError = (ctx, program, vs, fs) => {
      console.warn('QuantumVault hero: a shader failed to compile; using the still image.')
      if (typeof previous === 'function') previous(ctx, program, vs, fs)
      onFailure?.('shader')
    }
    return () => { el.removeEventListener('webglcontextlost', lost); gl.debug.onShaderError = previous }
  }, [gl, onFailure])

  useFrame(({ clock }) => {
    if (counter(gl.info.render.calls)) onReady?.()
    if (start.current === null) start.current = clock.elapsedTime
    const t = clock.elapsedTime - start.current
    const x = Math.min(1, t / EMERGE_SECONDS)
    const k = x * x * (3 - 2 * x)
    const aspect = size.width / Math.max(1, size.height)
    for (const m of [paint, motesMat]) {
      m.uniforms.uTime.value = t
      m.uniforms.uIntensity.value = k
      m.uniforms.uStageAspect.value = aspect
      m.uniforms.uCrop.value.set(crop.px, crop.py)
    }
    motesMat.uniforms.uPixelRatio.value = gl.getPixelRatio()
  })

  return (
    <>
      <mesh material={paint} frustumCulled={false} renderOrder={0}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <points geometry={motesGeo} material={motesMat} frustumCulled={false} renderOrder={1} />
    </>
  )
}

export default function CinematicHero({ url, crop, active = true, debug = false, onReady, onFailure, onLoaded }) {
  const [dpr, setDpr] = useState(1.25)
  const texture = useArtTexture(url, onFailure)
  // The stage's no-render watchdog starts only once the artwork texture has
  // arrived, so a slow download is never mistaken for a WebGL failure.
  useEffect(() => { if (texture) onLoaded?.() }, [texture, onLoaded])

  return (
    <Canvas
      frameloop={active ? 'always' : 'never'}
      dpr={dpr}
      flat
      gl={{ alpha: false, antialias: false, powerPreference: 'default' }}
      onCreated={({ gl }) => gl.setClearColor('#090D1B', 1)}
      aria-hidden="true"
    >
      <PerformanceMonitor onDecline={() => setDpr(1)} onIncline={() => setDpr(1.25)} />
      {texture && <Painting texture={texture} crop={crop} debug={debug} onReady={onReady} onFailure={onFailure} />}
    </Canvas>
  )
}
