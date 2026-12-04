/**
 * QuantumVault AI — cinematic hero: the quantum vault (Step 32).
 * Lazy-loaded. Conceptual visualization; nothing here is measured data.
 *
 * Two compositions:
 *   - composite (painted hero-backdrop installed): the artwork supplies the
 *     hall, columns, ceiling and floor circle; the canvas is transparent and
 *     renders the live foreground (vault door, energy conduits, Quantum
 *     Ghost, dust, low floor mist, a soft top light, contact shadow, floor
 *     glow);
 *   - standalone (no backdrop): the full procedural chamber.
 *
 * Framing: hero/layout.js gives the door's and the ghost's on-screen places
 * for the current stage size, matched to the artwork crop. The camera
 * distance reproduces the door height and a view offset puts the door
 * centre in place; the ghost's world position is solved for its screen
 * place, so on wide screens it lands on the painted ghost of the poster.
 *
 * Readiness: onReady fires only after READY_FRAMES frames with draw calls
 * (shaders compiled, environment rendered), never at mount. Shader errors,
 * context loss and render errors call onFailure so the poster stays.
 *
 * Budget: one Canvas; rendering stops offscreen or in a hidden tab;
 * resolution drops when the frame rate declines.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { ContactShadows, Environment, Lightformer, PerformanceMonitor, Sparkles } from '@react-three/drei'
import * as THREE from 'three'

import { HERO_TIERS } from './dashboardModel.js'
import Chamber, { GroundGlow, Mist, Shafts } from './hero/Chamber.jsx'
import VaultDoor from './hero/VaultDoor.jsx'
import EnergyStrands from './hero/EnergyStrands.jsx'
import ParticleGhost from './hero/ParticleGhost.jsx'
import { GHOST_HEIGHT, GHOST_HEM, GHOST_TOP } from './hero/ghostShape.js'
import { cameraDistance, ghostScreen, ghostWorld, heroLayout } from './hero/layout.js'
import { createReadyCounter } from './hero/stageState.js'
import { PALETTE as C } from './hero/util.js'

const DOOR_CENTER = new THREE.Vector3(0, 2.35, -1.2)
const DOOR_DIAMETER = 5.4 // frame plus locking clamps, matching the artwork's door
const FOV = 34
const ELEVATION = (8 * Math.PI) / 180 // matches the painted floor ellipse
const GHOST_DEPTH_BEHIND = 3.4
const GHOST_BODY_RATIO = 0.62 // robe width / height, used to keep the figure in frame
const GOAL = new THREE.Vector3() // reused every frame (no per-frame allocation)

function CameraRig({ door, dist }) {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const smooth = useRef({ x: 0, y: 0 })
  const placed = useRef(false)

  useEffect(() => {
    const { width: w, height: h } = size
    camera.setViewOffset(w, h, (0.5 - door.fx) * w, (0.5 - door.fy) * h, w, h)
    camera.updateProjectionMatrix()
    return () => { camera.clearViewOffset(); camera.updateProjectionMatrix() }
  }, [camera, size, door.fx, door.fy])

  useFrame(({ clock, pointer }, delta) => {
    const t = clock.elapsedTime
    // Pointer input is low-pass filtered so parallax glides rather than jitters.
    const k = 1 - Math.exp(-Math.min(delta, 0.1) * 2.5)
    smooth.current.x += (pointer.x - smooth.current.x) * k
    smooth.current.y += (pointer.y - smooth.current.y) * k
    const yaw = Math.sin(t * 0.05) * 0.045 + smooth.current.x * 0.045
    const pitch = ELEVATION + Math.sin(t * 0.07) * 0.008 + smooth.current.y * 0.015
    const d = dist * (1 + Math.sin(t * 0.06) * 0.006)
    GOAL.set(
      DOOR_CENTER.x + Math.sin(yaw) * Math.cos(pitch) * d,
      DOOR_CENTER.y + Math.sin(pitch) * d,
      DOOR_CENTER.z + Math.cos(yaw) * Math.cos(pitch) * d,
    )
    // Start exactly on the framing (the poster cross-fade must not show the
    // door drifting into place); ease only the later parallax.
    if (!placed.current) { camera.position.copy(GOAL); placed.current = true }
    else camera.position.lerp(GOAL, 0.08)
    camera.lookAt(DOOR_CENTER)
  })
  return null
}

/** Reports readiness after real frames were drawn, and WebGL failures. */
function RenderProbe({ onReady, onFailure }) {
  const gl = useThree((s) => s.gl)
  const counter = useMemo(() => createReadyCounter(), [])

  useEffect(() => {
    const el = gl.domElement
    const lost = (e) => { e.preventDefault(); onFailure?.('context-lost') }
    el.addEventListener('webglcontextlost', lost)
    const previous = gl.debug.onShaderError
    gl.debug.onShaderError = (ctx, program, vs, fs) => {
      // Keep a concise console record, then fall back to the poster.
      console.warn('QuantumVault hero: a shader failed to compile; using the still image.')
      if (typeof previous === 'function') previous(ctx, program, vs, fs)
      onFailure?.('shader')
    }
    return () => {
      el.removeEventListener('webglcontextlost', lost)
      gl.debug.onShaderError = previous
    }
  }, [gl, onFailure])

  // Runs before each render: gl.info holds the previous frame's draw calls.
  useFrame(() => {
    if (counter(gl.info.render.calls)) onReady?.()
  })
  return null
}

function Lighting() {
  return (
    <>
      <Environment resolution={256} frames={1}>
        <Lightformer form="rect" intensity={3} color={C.cyan} scale={[5, 9]} position={[-7, 3, 1]} target={[0, 2, -1]} />
        <Lightformer form="rect" intensity={3} color={C.violet} scale={[5, 9]} position={[7, 3, 1]} target={[0, 2, -1]} />
        <Lightformer form="rect" intensity={2} color="#e8eeff" scale={[12, 1.5]} position={[0, 10, 1]} rotation-x={Math.PI / 2} />
        <Lightformer form="ring" intensity={1.2} color={C.hybrid} scale={4} position={[0, 2.5, 9]} />
        {/* Broad, dim front softbox: long specular sweeps across the machined metal. */}
        <Lightformer form="rect" intensity={1.1} color="#dfe6ff" scale={[10, 4]} position={[0, 5, 9]} target={[0, 2, -1]} />
      </Environment>
      <ambientLight intensity={0.15} />
      <spotLight position={[0, 10, 5]} angle={0.4} penumbra={0.9} intensity={160} distance={26} decay={2} color="#cdd8ff" />
      <pointLight position={[-5.5, 2, 1]} color={C.cyan} intensity={26} distance={13} decay={2} />
      <pointLight position={[5.5, 2, 1]} color={C.violet} intensity={26} distance={13} decay={2} />
      {/* Close fills that catch bolts, clamps and dial edges without lifting the shadows. */}
      <pointLight position={[-2.6, 4.2, 2.2]} color="#bfefff" intensity={14} distance={8} decay={2} />
      <pointLight position={[2.6, 0.9, 2.2]} color="#dcc8ff" intensity={12} distance={8} decay={2} />
    </>
  )
}

const FALLBACK_LAYOUT = heroLayout(1600, 900)

export default function HeroVault({ active = true, tier = 'high', composite = false, layout = FALLBACK_LAYOUT, onReady, onFailure, onLoaded }) {
  const cfg = HERO_TIERS[tier] || HERO_TIERS.mid
  // The lazy module has loaded: the stage's no-render watchdog starts now,
  // so slow chunk downloads are not mistaken for a WebGL failure.
  useEffect(() => { onLoaded?.() }, [onLoaded])
  const [dpr, setDpr] = useState(cfg.dpr[1])
  const dist = cameraDistance(DOOR_DIAMETER, layout.door.h, FOV)

  const ghost = useMemo(() => ghostWorld({
    screen: ghostScreen(layout, GHOST_BODY_RATIO),
    door: layout.door,
    aspect: layout.aspect,
    dist,
    fovDeg: FOV,
    elevation: ELEVATION,
    depthBehind: GHOST_DEPTH_BEHIND,
    doorCenter: DOOR_CENTER.toArray(),
    ghostHeight: GHOST_HEIGHT,
    ghostCenterY: (GHOST_TOP + GHOST_HEM) / 2,
  }), [layout, dist])

  return (
    <Canvas
      frameloop={active ? 'always' : 'never'}
      dpr={dpr}
      camera={{ position: [0, 4, 12], fov: FOV, near: 0.1, far: 90 }}
      gl={{ alpha: true, antialias: tier === 'high', powerPreference: tier === 'high' ? 'high-performance' : 'default' }}
      onCreated={({ gl }) => { gl.setClearColor(0x000000, 0); gl.toneMappingExposure = 1.12 }}
      aria-hidden="true"
    >
      <PerformanceMonitor onDecline={() => setDpr(cfg.dpr[0])} onIncline={() => setDpr(cfg.dpr[1])} />
      <RenderProbe onReady={onReady} onFailure={onFailure} />
      {!composite && <fog attach="fog" args={[C.navy, 14, 38]} />}
      <CameraRig door={layout.door} dist={dist} />
      <Lighting />

      {composite ? (
        <>
          <ContactShadows position={[0, 0.01, DOOR_CENTER.z]} scale={9} opacity={0.75} blur={2.6} far={3.5}
            resolution={256} frames={1} color="#02030a" />
          <GroundGlow />
          <Mist strength={0.6} floorOnly />
          <Shafts strength={0.5} />
        </>
      ) : (
        <Chamber reflector={cfg.reflector} />
      )}

      <ParticleGhost count={cfg.ghost} position={ghost.position} scale={ghost.scale} />
      <VaultDoor position={DOOR_CENTER.toArray()} transmission={cfg.transmission} />
      <EnergyStrands segments={cfg.segments} particles={cfg.strandParticles} />
      <Sparkles count={cfg.sparkles} scale={[14, 7, 10]} position={[0, 3.4, -1.5]} size={2.4} speed={0.25}
        opacity={0.5} color="#a9b8ff" noise={0.6} />
    </Canvas>
  )
}
