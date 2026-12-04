/**
 * QuantumVault AI — HNDL simulation 3D scene (Step 30B). Loaded lazily.
 *
 * Every visual state comes from `ghost` (hndlModel.ghostState), which is
 * derived from the validated backend classification and the year cursor:
 *   - encrypted packets flow only if the recorded TLS session was
 *     established; a rejected session shows a red barrier and no traffic;
 *   - the harvest stream runs only in the hypothetical "harvest" phase of
 *     an established session;
 *   - archive shards follow the classification (confidential, expired,
 *     hypothetically at risk, or wrapped in the ML-KEM-768 lattice layer).
 * No decryption is depicted and no security guarantee is implied.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, Stars } from '@react-three/drei'
import * as THREE from 'three'

import { CipherArchive, GhostFigure, HarvestStream } from './QuantumGhost.jsx'
import { ArbitratedLabel, LabelArbiter } from './LabelArbiter.jsx'
import { archiveLook } from './hndlModel.js'

const C = {
  navy: '#0A0E1A', navyLight: '#141828', navyMid: '#1E2438',
  violet: '#7B2FBE', violetLight: '#9B4FDE', cyan: '#00D4FF', red: '#f87171',
}

// Endpoint labels describe recorded evidence only.
function endpointSub(ghost) {
  if (ghost.phase === 'idle') return 'lab TLS endpoint · no evidence yet'
  return ghost.rejected
    ? 'recorded evidence · connection rejected'
    : 'recorded evidence · TLS session established'
}

const GHOST_POS = [0, 3.0, -1.6]
const HEM = [0, 1.95, -1.6]
const ARCHIVE_POS = [2.7, 2.5, -1.9]

function makeChannel() {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(-3.2, 0.3, 0),
    new THREE.Vector3(-1.6, 0.8, 0.25),
    new THREE.Vector3(0, 1.0, 0),
    new THREE.Vector3(1.6, 0.8, -0.25),
    new THREE.Vector3(3.2, 0.3, 0),
  ])
}

function usePageHidden() {
  const [hidden, setHidden] = useState(typeof document !== 'undefined' && document.hidden)
  useEffect(() => {
    const onChange = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return hidden
}

function ContextGuard({ onLost }) {
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    const el = gl.domElement
    const handler = (e) => { e.preventDefault(); onLost?.() }
    el.addEventListener('webglcontextlost', handler)
    return () => el.removeEventListener('webglcontextlost', handler)
  }, [gl, onLost])
  return null
}

function Invalidator({ deps }) {
  const invalidate = useThree((s) => s.invalidate)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { invalidate() }, deps)
  return null
}

function Pylon({ id, x, color, title, sub, reducedMotion }) {
  const core = useRef()
  const ring = useRef()
  useFrame(({ clock }) => {
    if (reducedMotion) return
    const t = clock.elapsedTime
    if (core.current) core.current.rotation.y = t * 0.8
    if (ring.current) ring.current.rotation.z = t * 0.5
  })
  return (
    <group position={[x, 0, 0]}>
      <mesh position={[0, -0.9, 0]}>
        <cylinderGeometry args={[1.0, 1.15, 0.12, 40]} />
        <meshStandardMaterial color={C.navyLight} metalness={0.6} roughness={0.45} />
      </mesh>
      <mesh position={[0, -0.83, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.05, 0.02, 8, 64]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      <mesh position={[0, -0.25, 0]}>
        <cylinderGeometry args={[0.18, 0.32, 1.1, 16]} />
        <meshStandardMaterial color={C.navyMid} emissive={color} emissiveIntensity={0.25} metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh ref={core} position={[0, 0.55, 0]}>
        <octahedronGeometry args={[0.38, 0]} />
        <meshStandardMaterial color={C.navyLight} emissive={color} emissiveIntensity={1.1} metalness={0.3} roughness={0.3} />
      </mesh>
      <mesh ref={ring} position={[0, 0.55, 0]} rotation={[Math.PI / 2.4, 0, 0]}>
        <torusGeometry args={[0.7, 0.012, 6, 64]} />
        <meshBasicMaterial color={color} transparent opacity={0.6} />
      </mesh>
      <pointLight position={[0, 0.8, 1.2]} color={color} intensity={6} distance={6} />
      {/* Solid border = recorded evidence (dashed borders are hypothetical). */}
      <ArbitratedLabel id={id} priority={3} position={[0, 1.45, 0]}>
        <div aria-hidden="true" className="px-3 py-1 rounded border bg-navy/90 text-center whitespace-nowrap"
          style={{ borderColor: color, textShadow: '0 1px 2px rgba(0,0,0,0.9)' }}>
          <div className="text-xs font-bold tracking-widest" style={{ color }}>{title}</div>
          <div className="text-[10px] text-gray-100">{sub}</div>
        </div>
      </ArbitratedLabel>
    </group>
  )
}

const PACKETS = 7

function Channel({ curve, flowing, rejected, hybrid, reducedMotion }) {
  const packets = useRef()
  const rings = useRef()
  const tube = useRef()
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const v = useMemo(() => new THREE.Vector3(), [])

  useFrame(({ clock }) => {
    const t = reducedMotion ? 0.35 : clock.elapsedTime * 0.12
    for (const [mesh, offset, scale] of [[packets.current, 0, 1], [rings.current, 0, hybrid ? 1 : 0]]) {
      if (!mesh) continue
      for (let i = 0; i < PACKETS; i += 1) {
        const u = (t + i / PACKETS + offset) % 1
        curve.getPointAt(u, v)
        dummy.position.copy(v)
        dummy.rotation.set(t * 6 + i, t * 4, 0)
        dummy.scale.setScalar(flowing ? scale * (0.7 + Math.sin(u * Math.PI) * 0.5) : 0)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
    }
    if (tube.current) {
      tube.current.material.emissive.set(rejected ? C.red : hybrid ? '#6f7bff' : C.cyan)
      tube.current.material.emissiveIntensity = rejected ? 0.5 : flowing ? 1.1 : 0.35
    }
  })

  return (
    <group>
      <mesh ref={tube}>
        <tubeGeometry args={[curve, 90, 0.05, 8, false]} />
        <meshStandardMaterial color={C.navyMid} emissive={C.cyan} emissiveIntensity={0.4} transparent opacity={0.75} />
      </mesh>
      {/* Locked encrypted packets */}
      <instancedMesh ref={packets} args={[null, null, PACKETS]} frustumCulled={false}>
        <boxGeometry args={[0.18, 0.18, 0.18]} />
        <meshStandardMaterial color={C.navyLight} emissive={C.cyan} emissiveIntensity={1.4} toneMapped={false} />
      </instancedMesh>
      {/* Hybrid: an ML-KEM-768 ring around each packet */}
      <instancedMesh ref={rings} args={[null, null, PACKETS]} frustumCulled={false}>
        <torusGeometry args={[0.2, 0.018, 6, 24]} />
        <meshBasicMaterial color={C.violetLight} toneMapped={false} />
      </instancedMesh>
      {rejected && (
        <group position={[0, 1.0, 0]}>
          <mesh rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.45, 0.04, 8, 48]} />
            <meshBasicMaterial color={C.red} toneMapped={false} />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 4]}>
            <boxGeometry args={[0.07, 0.8, 0.07]} />
            <meshBasicMaterial color={C.red} toneMapped={false} />
          </mesh>
          <ArbitratedLabel id="rejected" priority={5} position={[0, -0.75, 0.3]}>
            <div aria-hidden="true" className="px-2.5 py-1 rounded border border-red-500/70 bg-navy/90 text-[10px] text-red-200 whitespace-nowrap">
              Recorded evidence: connection rejected · no application data
            </div>
          </ArbitratedLabel>
        </group>
      )}
    </group>
  )
}

function Environment() {
  return (
    <>
      <color attach="background" args={[C.navy]} />
      <fog attach="fog" args={[C.navy, 14, 32]} />
      <ambientLight intensity={0.45} />
      <hemisphereLight args={['#6f7bff', C.navy, 0.35]} />
      <directionalLight position={[3, 8, 5]} intensity={0.5} />
      <gridHelper args={[24, 24, C.navyMid, C.navyLight]} position={[0, -1.0, 0]} />
      <Stars radius={45} depth={25} count={600} factor={2.5} fade speed={0.3} />
    </>
  )
}

// Memoized: the page re-renders on every year-cursor frame, but the scene
// only changes when the (quantized) ghost state or options change.
export default React.memo(HndlScene)

function HndlScene({ ghost, reducedMotion = false, cinematic = true, onContextLost }) {
  const hidden = usePageHidden()
  const curve = useMemo(makeChannel, [])
  const frameloop = hidden ? 'never' : reducedMotion ? 'demand' : 'always'

  const look = archiveLook(ghost)

  return (
    <Canvas
      frameloop={frameloop}
      dpr={[1, 1.5]}
      camera={{ position: [0, 3.0, 10.5], fov: 50, near: 0.1, far: 80 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <ContextGuard onLost={onContextLost} />
      <Invalidator deps={[ghost.phase, ghost.storedFraction, look, reducedMotion]} />
      <Environment />
      <OrbitControls
        makeDefault
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minDistance={5}
        maxDistance={17}
        minPolarAngle={0.2}
        maxPolarAngle={Math.PI * 0.6}
        target={[0, 1.3, 0]}
        autoRotate={cinematic && !reducedMotion}
        autoRotateSpeed={0.35}
      />

      <LabelArbiter>
        <Pylon id="client" x={-4.1} color={C.violetLight} title="CLIENT" sub={endpointSub(ghost)} reducedMotion={reducedMotion} />
        <Pylon id="server" x={4.1} color={C.cyan} title="SERVER" sub={endpointSub(ghost)} reducedMotion={reducedMotion} />
        <Channel curve={curve} flowing={ghost.trafficFlowing && ghost.phase === 'harvest'}
          rejected={ghost.rejected} hybrid={ghost.hybrid} reducedMotion={reducedMotion} />

        <GhostFigure
          position={GHOST_POS}
          intensity={ghost.intensity}
          alert={ghost.atRisk ? 1 : 0}
          dormant={ghost.rejected}
          reducedMotion={reducedMotion}
          labelText={ghost.rejected ? 'Hypothetical adversary · nothing to harvest' : 'Hypothetical future adversary · simulation'}
        />
        <HarvestStream channelCurve={curve} target={ARCHIVE_POS} hemPoint={HEM}
          active={ghost.harvesting && ghost.trafficFlowing} reducedMotion={reducedMotion} />
        <CipherArchive position={ARCHIVE_POS} fraction={ghost.storedFraction} look={look} reducedMotion={reducedMotion} />
      </LabelArbiter>
    </Canvas>
  )
}
