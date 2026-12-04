/**
 * QuantumVault AI — Network Visualizer 3D scene.
 *
 * This module (with CryptoLayers.jsx) is the only code that imports Three.js
 * and React Three Fiber. It is loaded lazily by NetworkVisualizerPage so the
 * 3D bundle stays out of the main application bundle.
 *
 * Everything drawn here is procedural geometry (no textures, fonts or other
 * external assets). The scene is a CONCEPTUAL visualization:
 *   - with no evidence it shows the idle topology;
 *   - with evidence it plays the conceptual timeline built from the verified
 *     backend response (see vizModel.js). It is never a packet capture and
 *     never shows key material.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, Html, Stars, Edges } from '@react-three/drei'
import * as THREE from 'three'

import { frameAt, IDLE_FRAME } from './vizModel.js'
import { GhostFigure, HarvestStream } from '../QuantumGhost/QuantumGhost.jsx'
import { ArbitratedLabel, LabelArbiter } from '../QuantumGhost/LabelArbiter.jsx'
import {
  AuthLane,
  BarrierFx,
  CLIENT_X,
  COLORS,
  DataPackets,
  HoloCaption,
  KeyStrands,
  SERVER_X,
  makeAuthCurve,
  makeChannelCurve,
} from './CryptoLayers.jsx'

const CLIENT_POS = [CLIENT_X, 0, 0]
const SERVER_POS = [SERVER_X, 0, 0]

const MIN_DISTANCE = 4
const MAX_DISTANCE = 18

// Optional Quantum Ghost (hypothetical adversary), behind and above the channel.
const GHOST_POS = [0, 3.1, -1.8]
const GHOST_HEM = [0, 2.05, -1.8]
const GHOST_TARGET = [0, 3.0, -1.8]

const CAMERA_PRESETS = {
  overview:  { position: [0, 2.6, 10.5], target: [0, 0.2, 0] },
  client:    { position: [-7.4, 1.8, 4.4], target: [-4.2, 0.2, 0] },
  server:    { position: [7.4, 1.8, 4.4], target: [4.2, 0.2, 0] },
  top:       { position: [0, 12, 0.01], target: [0, 0, 0] },
  // Used by the cinematic camera plan (not shown as buttons).
  handshake: { position: [0, 1.5, 8.6], target: [0, 0.5, 0] },
  authLane:  { position: [-0.8, 1.3, 7.6], target: [-0.8, -0.1, 0.8] },
  data:      { position: [2.4, 3.0, 9.4], target: [0, 0.3, 0] },
}

// ─── Page visibility (pause rendering while the tab is hidden) ────────────────
function usePageHidden() {
  const [hidden, setHidden] = useState(
    typeof document !== 'undefined' && document.hidden
  )
  useEffect(() => {
    const onChange = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return hidden
}

// ─── Camera rig: OrbitControls + smooth presets and zoom commands ─────────────
// Reference aspect ratio the camera presets are composed for. Narrower
// canvases pull the camera back so the client and server stay in frame.
const REFERENCE_ASPECT = 1.45

function framedPreset(name, fit) {
  const preset = CAMERA_PRESETS[name]
  if (!preset) return null
  const target = new THREE.Vector3(...preset.target)
  const offset = new THREE.Vector3(...preset.position).sub(target).multiplyScalar(fit)
  if (offset.length() > MAX_DISTANCE) offset.setLength(MAX_DISTANCE)
  return { position: target.clone().add(offset), target }
}

function CameraRig({ command, reducedMotion }) {
  const { camera, invalidate } = useThree()
  const size = useThree((s) => s.size)
  const controlsRef = useRef(null)
  const goal = useRef(null)
  const lastSeq = useRef(0)
  const lastPreset = useRef('overview')
  const userMoved = useRef(false)

  const aspect = size.width / Math.max(size.height, 1)
  const fit = THREE.MathUtils.clamp(REFERENCE_ASPECT / aspect, 1, 1.7)
  const fitRef = useRef(fit)
  fitRef.current = fit

  // Keep the default framing correct when the canvas is resized, unless the
  // user has taken manual control of the camera.
  useEffect(() => {
    const controls = controlsRef.current
    if (!controls || userMoved.current || goal.current) return
    const framed = framedPreset(lastPreset.current, fit)
    if (!framed) return
    camera.position.copy(framed.position)
    controls.target.copy(framed.target)
    controls.update()
    invalidate()
  }, [fit, camera, invalidate])

  useEffect(() => {
    const controls = controlsRef.current
    if (!command || !controls || command.seq === lastSeq.current) return
    lastSeq.current = command.seq

    if (command.kind === 'preset') {
      const framed = framedPreset(command.name, fitRef.current)
      if (!framed) return
      lastPreset.current = command.name
      userMoved.current = false
      goal.current = {
        position: framed.position,
        target: framed.target,
        rate: command.rate || 6,
      }
    } else if (command.kind === 'zoom') {
      const offset = camera.position.clone().sub(controls.target)
      const distance = THREE.MathUtils.clamp(
        offset.length() * command.factor,
        MIN_DISTANCE,
        MAX_DISTANCE
      )
      offset.setLength(distance)
      goal.current = {
        position: controls.target.clone().add(offset),
        target: controls.target.clone(),
        rate: 6,
      }
    }

    if (reducedMotion && goal.current) {
      // No camera animation: jump straight to the requested view.
      camera.position.copy(goal.current.position)
      controls.target.copy(goal.current.target)
      controls.update()
      goal.current = null
    }
    invalidate()
  }, [command, camera, invalidate, reducedMotion])

  useFrame((_, delta) => {
    const controls = controlsRef.current
    const g = goal.current
    if (!controls || !g) return

    const k = 1 - Math.exp(-g.rate * delta)
    camera.position.lerp(g.position, k)
    controls.target.lerp(g.target, k)
    controls.update()

    if (
      camera.position.distanceTo(g.position) < 0.02 &&
      controls.target.distanceTo(g.target) < 0.02
    ) {
      camera.position.copy(g.position)
      controls.target.copy(g.target)
      controls.update()
      goal.current = null
    }
    invalidate()
  })

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enablePan={false}
      enableDamping
      dampingFactor={0.08}
      minDistance={MIN_DISTANCE}
      maxDistance={MAX_DISTANCE}
      minPolarAngle={0.05}
      maxPolarAngle={Math.PI * 0.62}
      target={CAMERA_PRESETS.overview.target}
      // User input always wins over an in-progress camera animation.
      onStart={() => {
        goal.current = null
        userMoved.current = true
      }}
    />
  )
}

// ─── WebGL context guard ──────────────────────────────────────────────────────
// Reports a lost context to the page, and detaches the listener before the
// canvas is torn down. React Three Fiber force-loses the context when the
// canvas unmounts; without detaching first, a normal remount ("Reload 3D
// view") would look like a fresh context loss and show the fallback again.
function ContextGuard({ onLost }) {
  const gl = useThree((s) => s.gl)

  useEffect(() => {
    const element = gl.domElement
    const handler = (event) => {
      event.preventDefault()
      onLost?.()
    }
    element.addEventListener('webglcontextlost', handler)
    return () => element.removeEventListener('webglcontextlost', handler)
  }, [gl, onLost])

  return null
}

// ─── Director: computes the render frame once per animation frame ─────────────
function Director({ frameRef, timeline, view, stageIndex, progressRef, reducedMotion }) {
  const invalidate = useThree((s) => s.invalidate)

  useFrame(() => {
    // Reduced motion shows each stage's final state instead of animating it.
    const p = reducedMotion ? 1 : progressRef.current
    frameRef.current = frameAt(timeline, view, stageIndex, p)
  }, -1)

  // Redraw on demand when the stage or evidence changes (static modes).
  useEffect(() => { invalidate() }, [timeline, view, stageIndex, invalidate])

  return null
}

// ─── Node labels (DOM overlays — no font files are loaded) ────────────────────
function NodeLabel({ y, title, subtitle, tone }) {
  const border = tone === 'violet' ? 'border-violet/70' : 'border-cyan-qv/70'
  const text = tone === 'violet' ? 'text-violet-light' : 'text-cyan-qv'
  const glow = tone === 'violet' ? 'rgba(155,79,222,0.25)' : 'rgba(0,212,255,0.22)'
  return (
    <ArbitratedLabel id={`node-${title}`} priority={3} position={[0, y, 0]}>
      <div
        aria-hidden="true"
        className={`px-3.5 py-1.5 rounded border ${border} bg-navy/90 text-center whitespace-nowrap`}
        style={{ boxShadow: `0 0 18px ${glow}`, textShadow: '0 1px 2px rgba(0,0,0,0.9)' }}
      >
        <div className={`text-sm font-bold tracking-widest ${text}`}>{title}</div>
        <div className="text-xs text-gray-100">{subtitle}</div>
      </div>
    </ArbitratedLabel>
  )
}

// ─── Platform with rim light and soft light beam ──────────────────────────────
function Platform({ color }) {
  return (
    <group position={[0, -0.98, 0]}>
      <mesh>
        <cylinderGeometry args={[1.75, 1.9, 0.08, 48]} />
        <meshStandardMaterial color={COLORS.navyLight} metalness={0.6} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.045, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.78, 0.02, 8, 64]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      <mesh position={[0, 1.2, 0]}>
        <cylinderGeometry args={[0.05, 1.5, 2.4, 32, 1, true]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.045}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  )
}

// ─── Client: workstation with scanning screen, hologram panels, orbit ring ────
function ClientNode() {
  const ring = useRef()
  const scan = useRef()
  const panels = useRef()

  // Step 32B: ambient motion slowed (continuous, never flashing).
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (ring.current) {
      ring.current.rotation.z = t * 0.28
      ring.current.rotation.x = Math.PI / 2 + Math.sin(t * 0.25) * 0.18
    }
    if (scan.current) {
      // Sweep across the screen face (screen spans roughly y = 0 .. 0.9).
      scan.current.position.y = ((t * 0.2) % 1) * 0.9
    }
    if (panels.current) {
      panels.current.rotation.y = t * 0.16
      panels.current.position.y = 0.95 + Math.sin(t * 0.45) * 0.06
    }
  })

  return (
    <group position={CLIENT_POS}>
      <Platform color={COLORS.violetLight} />

      {/* Screen */}
      <mesh position={[0, 0.45, 0]}>
        <boxGeometry args={[1.8, 1.15, 0.12]} />
        <meshStandardMaterial
          color={COLORS.navyLight}
          emissive={COLORS.violet}
          emissiveIntensity={0.4}
          metalness={0.4}
          roughness={0.4}
        />
        <Edges color={COLORS.violetLight} />
      </mesh>

      {/* Scan line sweeping the screen (decorative, not data) */}
      <mesh ref={scan} position={[0, 0.45, 0.07]}>
        <planeGeometry args={[1.6, 0.05]} />
        <meshBasicMaterial
          color={COLORS.violetLight}
          transparent
          opacity={0.7}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      {/* Stand, pedestal and keyboard */}
      <mesh position={[0, -0.3, 0]}>
        <cylinderGeometry args={[0.07, 0.1, 0.5, 12]} />
        <meshStandardMaterial color={COLORS.navyMid} metalness={0.6} roughness={0.4} />
      </mesh>
      <mesh position={[0, -0.72, 0]}>
        <cylinderGeometry args={[0.45, 0.55, 0.32, 24]} />
        <meshStandardMaterial
          color={COLORS.navyLight}
          emissive={COLORS.violet}
          emissiveIntensity={0.18}
          metalness={0.5}
          roughness={0.45}
        />
        <Edges color={COLORS.violet} />
      </mesh>
      <mesh position={[0, -0.56, 0.5]}>
        <boxGeometry args={[1.25, 0.05, 0.42]} />
        <meshStandardMaterial
          color={COLORS.navyMid}
          emissive={COLORS.violet}
          emissiveIntensity={0.25}
          metalness={0.4}
          roughness={0.5}
        />
        <Edges color={COLORS.violetLight} />
      </mesh>

      {/* Floating hologram panels */}
      <group ref={panels} position={[0, 0.95, 0]}>
        {[0, (2 * Math.PI) / 3, (4 * Math.PI) / 3].map((a) => (
          <mesh key={a} position={[Math.cos(a) * 1.25, 0.2, Math.sin(a) * 1.25]} rotation={[0, -a + Math.PI / 2, 0]}>
            <planeGeometry args={[0.32, 0.2]} />
            <meshBasicMaterial
              color={COLORS.violetLight}
              transparent
              opacity={0.22}
              side={THREE.DoubleSide}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        ))}
      </group>

      {/* Orbiting ring */}
      <mesh ref={ring} position={[0, 0.2, 0]}>
        <torusGeometry args={[1.45, 0.015, 8, 64]} />
        <meshBasicMaterial color={COLORS.violetLight} transparent opacity={0.55} />
      </mesh>

      <pointLight position={[0, 0.5, 1.6]} color={COLORS.violet} intensity={9} distance={7} />

      <NodeLabel y={1.85} title="CLIENT" subtitle="Initiates the connection" tone="violet" />
    </group>
  )
}

// ─── Server: rack with status LEDs and beacon ─────────────────────────────────
const RACK_UNITS = [0.55, 0.15, -0.25, -0.65]

function ServerNode() {
  const leds = useRef([])
  const ring = useRef()
  const beacon = useRef()

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    // Slow status breathing (no blinking).
    leds.current.forEach((mesh, i) => {
      if (mesh) {
        mesh.material.emissiveIntensity = 0.95 + Math.sin(t * 0.8 + i * 1.7) * 0.4
      }
    })
    if (ring.current) {
      ring.current.rotation.z = -t * 0.22
      ring.current.rotation.x = Math.PI / 2 + Math.cos(t * 0.2) * 0.15
    }
    if (beacon.current) {
      beacon.current.material.emissiveIntensity = 1.1 + Math.sin(t * 1.1) * 0.45
    }
  })

  return (
    <group position={SERVER_POS}>
      <Platform color={COLORS.cyan} />

      <mesh position={[0, -0.87, 0]}>
        <boxGeometry args={[1.85, 0.12, 1.15]} />
        <meshStandardMaterial
          color={COLORS.navyMid}
          emissive={COLORS.cyan}
          emissiveIntensity={0.1}
          metalness={0.6}
          roughness={0.45}
        />
        <Edges color={COLORS.cyan} />
      </mesh>

      {RACK_UNITS.map((y, i) => (
        <group key={y} position={[0, y, 0]}>
          <mesh>
            <boxGeometry args={[1.6, 0.32, 0.95]} />
            <meshStandardMaterial
              color={COLORS.navyLight}
              emissive={COLORS.cyan}
              emissiveIntensity={0.14}
              metalness={0.5}
              roughness={0.45}
            />
            <Edges color={COLORS.cyan} />
          </mesh>
          <mesh ref={(m) => { leds.current[i] = m }} position={[0.6, 0, 0.49]}>
            <boxGeometry args={[0.12, 0.06, 0.02]} />
            <meshStandardMaterial color={COLORS.cyan} emissive={COLORS.cyan} emissiveIntensity={1} />
          </mesh>
          <mesh position={[-0.2, 0, 0.49]}>
            <boxGeometry args={[0.9, 0.04, 0.02]} />
            <meshStandardMaterial color={COLORS.navyMid} />
          </mesh>
        </group>
      ))}

      {/* Antenna and beacon */}
      <mesh position={[0, 0.95, 0]}>
        <cylinderGeometry args={[0.02, 0.02, 0.4, 8]} />
        <meshStandardMaterial color={COLORS.navyMid} />
      </mesh>
      <mesh ref={beacon} position={[0, 1.2, 0]}>
        <sphereGeometry args={[0.07, 12, 12]} />
        <meshStandardMaterial color={COLORS.cyan} emissive={COLORS.cyan} emissiveIntensity={1} />
      </mesh>

      <mesh ref={ring} position={[0, 0, 0]}>
        <torusGeometry args={[1.5, 0.015, 8, 64]} />
        <meshBasicMaterial color={COLORS.cyan} transparent opacity={0.5} />
      </mesh>

      <pointLight position={[0, 0.5, 1.6]} color={COLORS.cyan} intensity={9} distance={7} />

      <NodeLabel y={1.75} title="SERVER" subtitle="Accepts the connection" tone="cyan" />
    </group>
  )
}

// ─── Connection channel: protected sheath + idle carrier pulses ───────────────
const PULSE_COUNT = 6

function Channel({ curve, frameRef, hasEvidence }) {
  const pulses = useRef()
  const tube = useRef()
  const sheath = useRef()
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const target = useMemo(() => new THREE.Color(), [])

  useFrame(({ clock }) => {
    const f = frameRef.current

    // Idle carrier pulses: decorative only, hidden once evidence is loaded.
    const mesh = pulses.current
    if (mesh) {
      const t = clock.elapsedTime * 0.1
      for (let i = 0; i < PULSE_COUNT; i += 1) {
        const u = (t + i / PULSE_COUNT) % 1
        dummy.position.copy(curve.getPointAt(u))
        dummy.scale.setScalar(f.idle ? 0.55 + Math.sin(u * Math.PI) * 0.7 : 0)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
    }

    const blocked = f.tone === 'blocked' || f.barrier.strength > 0.02
    if (blocked) target.set(COLORS.fail)
    else if (f.securedColor === 'blend') target.set(COLORS.blend)
    else target.set(COLORS.cyan)

    if (tube.current) {
      tube.current.material.emissive.copy(target)
      tube.current.material.emissiveIntensity = blocked
        ? 0.25 + 0.45 * f.barrier.strength
        : 0.3 + 1.1 * f.secured + 1.2 * f.pulse
    }
    if (sheath.current) {
      sheath.current.material.color.copy(target)
      sheath.current.material.opacity = blocked ? 0.08 : 0.28 * f.secured
      sheath.current.visible = blocked || f.secured > 0.01
    }
  })

  return (
    <group>
      <mesh ref={tube}>
        <tubeGeometry args={[curve, 80, 0.045, 8, false]} />
        <meshStandardMaterial
          color={COLORS.navyMid}
          emissive={COLORS.cyan}
          emissiveIntensity={0.3}
          transparent
          opacity={0.6}
        />
      </mesh>

      {/* Protected-channel sheath (appears when the key exchange completes) */}
      <mesh ref={sheath} visible={false}>
        <tubeGeometry args={[curve, 80, 0.115, 12, false]} />
        <meshBasicMaterial
          color={COLORS.cyan}
          transparent
          opacity={0}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>

      <instancedMesh
        ref={pulses}
        args={[null, null, PULSE_COUNT]}
        frustumCulled={false}
      >
        <sphereGeometry args={[0.1, 12, 12]} />
        <meshBasicMaterial color={COLORS.carrier} />
      </instancedMesh>

      <ArbitratedLabel id="channel" priority={1} position={[0, 1.35, 0]}>
        <div
          aria-hidden="true"
          className="px-2.5 py-1 rounded border border-gray-400/60 bg-navy/90 text-[11px] text-gray-100 whitespace-nowrap"
          style={{ textShadow: '0 1px 2px rgba(0,0,0,0.9)' }}
        >
          {hasEvidence
            ? 'Network channel · conceptual playback'
            : 'Network channel · conceptual · idle'}
        </div>
      </ArbitratedLabel>
    </group>
  )
}

// ─── Environment ──────────────────────────────────────────────────────────────
const DUST_COUNT = 180

function DustMotes() {
  const ref = useRef()
  const { positions, speeds } = useMemo(() => {
    const pos = new Float32Array(DUST_COUNT * 3)
    const spd = new Float32Array(DUST_COUNT)
    for (let i = 0; i < DUST_COUNT; i += 1) {
      pos[i * 3] = (Math.random() - 0.5) * 20
      pos[i * 3 + 1] = Math.random() * 5 - 1
      pos[i * 3 + 2] = (Math.random() - 0.5) * 10
      spd[i] = 0.05 + Math.random() * 0.12
    }
    return { positions: pos, speeds: spd }
  }, [])

  useFrame((_, delta) => {
    const geo = ref.current?.geometry
    if (!geo) return
    const arr = geo.attributes.position.array
    for (let i = 0; i < DUST_COUNT; i += 1) {
      arr[i * 3 + 1] += speeds[i] * delta
      if (arr[i * 3 + 1] > 4) arr[i * 3 + 1] = -1
    }
    geo.attributes.position.needsUpdate = true
  })

  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          array={positions}
          count={DUST_COUNT}
          itemSize={3}
        />
      </bufferGeometry>
      <pointsMaterial
        size={0.035}
        color={COLORS.cyan}
        transparent
        opacity={0.45}
        sizeAttenuation
        depthWrite={false}
        toneMapped={false}
      />
    </points>
  )
}

// Soft indigo floor glow under the channel, for depth (static geometry).
function ChamberFloor() {
  return (
    <group position={[0, -1.19, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh>
        <circleGeometry args={[7.5, 64]} />
        <meshBasicMaterial
          color="#6366F1"
          transparent
          opacity={0.06}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh>
        <ringGeometry args={[6.9, 7.0, 96]} />
        <meshBasicMaterial color="#6366F1" transparent opacity={0.25} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  )
}

function Environment() {
  return (
    <>
      <color attach="background" args={[COLORS.navy]} />
      <fog attach="fog" args={[COLORS.navy, 14, 34]} />
      <ambientLight intensity={0.5} />
      <hemisphereLight args={['#6f7bff', COLORS.navy, 0.35]} />
      <directionalLight position={[3, 8, 5]} intensity={0.55} />
      <directionalLight position={[-6, 3, -6]} intensity={0.3} color={COLORS.violetLight} />
      {/* Step 32B depth lighting: soft key light over the chamber, a cool
          fill over the channel and an indigo rim behind it. */}
      <spotLight position={[0, 7.5, 4.5]} angle={0.65} penumbra={0.9} intensity={22} distance={24} color="#c7d2fe" />
      <pointLight position={[0, 2.4, 2.4]} color={COLORS.blend} intensity={3.5} distance={9} />
      <pointLight position={[0, 1.2, -4.5]} color="#6366F1" intensity={6} distance={12} />
      <gridHelper args={[26, 26, COLORS.navyMid, COLORS.navyLight]} position={[0, -1.2, 0]} />
      <ChamberFloor />
      <Stars radius={45} depth={25} count={700} factor={2.5} fade speed={0.2} />
      <DustMotes />
    </>
  )
}

// ─── Optional measured performance probe ──────────────────────────────────────
function PerformanceProbe({ onStats }) {
  const gl = useThree((s) => s.gl)
  const acc = useRef({ time: 0, frames: 0 })

  useFrame((_, delta) => {
    const a = acc.current
    a.time += delta
    a.frames += 1
    if (a.time >= 1) {
      onStats({
        fps: Math.round(a.frames / a.time),
        drawCalls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        pixelRatio: Number(gl.getPixelRatio().toFixed(2)),
        // GPU resources currently allocated; useful to confirm a remount or a
        // new experiment does not leak geometry or textures.
        geometries: gl.info.memory.geometries,
        textures: gl.info.memory.textures,
      })
      a.time = 0
      a.frames = 0
    }
  })

  return null
}

// ─── Scene (default export, lazily loaded) ────────────────────────────────────
const NO_PROGRESS = { current: 0 }
const NO_TIMELINE = []
const GATE_STAGES = new Set(['auth_validate', 'reject_hostname', 'reject_ca'])

export default function Scene({
  command,
  reducedMotion = false,
  paused = false,
  onStats,
  onContextLost,
  timeline = NO_TIMELINE,
  view = null,
  stageIndex = 0,
  progressRef = NO_PROGRESS,
  // null (off, the default) or { harvesting, rejected } from the page.
  ghost = null,
  // True while the stage is offscreen: rendering stops entirely.
  suspended = false,
}) {
  const hidden = usePageHidden()
  const frameRef = useRef(IDLE_FRAME)
  const channelCurve = useMemo(() => makeChannelCurve(), [])
  const authCurve = useMemo(() => makeAuthCurve(), [])

  // Hidden tab: stop rendering. Reduced motion or paused: render on demand
  // only (camera interaction still redraws the scene).
  const frameloop = hidden || suspended
    ? 'never'
    : reducedMotion || paused
      ? 'demand'
      : 'always'

  const stage = timeline[stageIndex]
  const showGateLabels = timeline.some(
    (s, i) => i <= stageIndex && GATE_STAGES.has(s.id)
  )

  return (
    <Canvas
      frameloop={frameloop}
      dpr={[1, 1.5]}
      camera={{
        position: CAMERA_PRESETS.overview.position,
        fov: 50,
        near: 0.1,
        far: 80,
      }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <ContextGuard onLost={onContextLost} />
      <Environment />
      <Director
        frameRef={frameRef}
        timeline={timeline}
        view={view}
        stageIndex={stageIndex}
        progressRef={progressRef}
        reducedMotion={reducedMotion}
      />
      <CameraRig command={command} reducedMotion={reducedMotion} />

      <LabelArbiter>
      <Channel curve={channelCurve} frameRef={frameRef} hasEvidence={Boolean(view)} />
      <KeyStrands curve={channelCurve} frameRef={frameRef} />
      <AuthLane curve={authCurve} frameRef={frameRef} showGateLabels={showGateLabels} />
      <DataPackets curve={channelCurve} frameRef={frameRef} />
      <BarrierFx frameRef={frameRef} />

      <ClientNode />
      <ServerNode />

      {ghost && (
        <>
          <GhostFigure
            position={GHOST_POS}
            intensity={0.8}
            dormant={ghost.rejected}
            reducedMotion={reducedMotion}
            labelText={ghost.rejected
              ? 'Hypothetical · connection rejected, nothing to record'
              : 'Hypothetical future adversary · simulation'}
          />
          <HarvestStream
            channelCurve={channelCurve}
            target={GHOST_TARGET}
            hemPoint={GHOST_HEM}
            active={ghost.harvesting}
            reducedMotion={reducedMotion}
          />
        </>
      )}
      </LabelArbiter>

      <HoloCaption stage={stage} />

      {onStats && frameloop === 'always' && (
        <PerformanceProbe onStats={onStats} />
      )}
    </Canvas>
  )
}
