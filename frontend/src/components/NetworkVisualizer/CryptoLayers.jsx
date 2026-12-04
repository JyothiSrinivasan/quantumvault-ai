/**
 * QuantumVault AI — cryptographic scene layers (conceptual).
 *
 * Every layer reads the current render "frame" (see vizModel.frameAt) from a
 * ref each animation frame. Nothing here talks to the backend, and nothing
 * here represents a packet capture or an exact TLS wire message.
 *
 * Layers (kept visually separate on purpose):
 *   KeyStrands   key establishment   cyan = X25519, violet = ML-KEM-768,
 *                                    braided + stitched = hybrid fusion
 *   AuthLane     certificate authentication on its own lower lane, with a
 *                                    distinct token shape/colour per profile
 *   DataPackets  encrypted application data, locked in transit, unlocked on
 *                                    arrival, only for a verified connection
 *   BarrierFx    rejected connections
 */

import React, { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html, Edges } from '@react-three/drei'
import * as THREE from 'three'

// ─── Theme and layout (shared with Scene.jsx) ─────────────────────────────────
export const COLORS = {
  navy: '#0A0E1A',
  navyLight: '#141828',
  navyMid: '#1E2438',
  violet: '#7B2FBE',
  violetLight: '#9B4FDE',
  cyan: '#00D4FF',
  blend: '#6f7bff', // cyan + violet fusion
  carrier: '#8ab4c4',
  ok: '#34d399',
  fail: '#f87171',
  warn: '#fbbf24',
  idle: '#475569',
  plain: '#f1f5f9',
}

// Distinct colour and shape per authentication profile.
export const AUTH_COLORS = {
  rsa: '#fbbf24',
  ecdsa_p256: '#fb923c',
  mldsa65: '#e879f9',
}

export const CLIENT_X = -4.2
export const SERVER_X = 4.2

const GATE_POS = [CLIENT_X + 1.8, -0.35, 1.15]
const SIG_BARRIER_POS = [SERVER_X - 1.9, -0.25, 1.1]
const KEY_BARRIER_POS = [0, 0.75, 0]

export function makeChannelCurve() {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(CLIENT_X + 1.1, 0.2, 0),
    new THREE.Vector3(-2.0, 0.75, 0.3),
    new THREE.Vector3(0, 0.95, 0),
    new THREE.Vector3(2.0, 0.75, -0.3),
    new THREE.Vector3(SERVER_X - 1.1, 0.2, 0),
  ])
}

// Authentication lane: server -> client, lower and in front of the channel.
export function makeAuthCurve() {
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(SERVER_X - 1.1, -0.2, 1.1),
    new THREE.Vector3(2.4, -0.5, 1.5),
    new THREE.Vector3(0, -0.6, 1.7),
    new THREE.Vector3(-1.6, -0.5, 1.5),
    new THREE.Vector3(GATE_POS[0], GATE_POS[1], GATE_POS[2]),
  ])
}

const LIGHT_COLORS = {
  idle: COLORS.idle,
  unknown: '#64748b',
  checking: COLORS.warn,
  ok: COLORS.ok,
  fail: COLORS.fail,
}

// ─── Key establishment strands ────────────────────────────────────────────────
const BEADS = 64
const STITCH_STEP = 3
const STITCH_COUNT = Math.floor((BEADS + 1) / STITCH_STEP)

const SLOTS = [
  { id: 'cyan', color: COLORS.cyan, phase: 0, dir: 1 },
  { id: 'violet', color: COLORS.violetLight, phase: Math.PI, dir: 1 },
  { id: 'cyanR', color: COLORS.cyan, phase: Math.PI / 2, dir: -1 },
  { id: 'violetR', color: COLORS.violetLight, phase: (3 * Math.PI) / 2, dir: -1 },
]

export function KeyStrands({ curve, frameRef }) {
  const { points, frames } = useMemo(
    () => ({
      points: Array.from({ length: BEADS + 1 }, (_, i) => curve.getPoint(i / BEADS)),
      frames: curve.computeFrenetFrames(BEADS, false),
    }),
    [curve]
  )

  const meshes = useRef([])
  const stitches = useRef()
  const dummy = useMemo(() => new THREE.Object3D(), [])

  const buffers = useMemo(
    () => ({
      cyan: new Float32Array((BEADS + 1) * 3),
      violet: new Float32Array((BEADS + 1) * 3),
      shownCyan: new Uint8Array(BEADS + 1),
      shownViolet: new Uint8Array(BEADS + 1),
      stitch: new Float32Array(STITCH_COUNT * 6),
    }),
    []
  )

  useFrame(({ clock }) => {
    const f = frameRef.current
    const t = clock.elapsedTime
    const fuse = f.fuse
    const baseRadius = 0.26 - 0.2 * fuse

    SLOTS.forEach((slot, s) => {
      const mesh = meshes.current[s]
      if (!mesh) return

      const growth = f.strands[slot.id] || 0
      const posArray = s === 0 ? buffers.cyan : s === 1 ? buffers.violet : null
      const shownArray = s === 0 ? buffers.shownCyan : s === 1 ? buffers.shownViolet : null

      for (let i = 0; i <= BEADS; i += 1) {
        const u = i / BEADS
        const shown =
          growth > 0 && (slot.dir > 0 ? u <= growth : u >= 1 - growth)

        if (!shown) {
          dummy.position.set(0, -50, 0)
          dummy.scale.setScalar(0)
          if (shownArray) shownArray[i] = 0
        } else {
          const taper = Math.pow(
            Math.sin(Math.PI * Math.min(Math.max(u, 0.001), 0.999)),
            0.7
          )
          const r = baseRadius * taper
          // Step 32B: slow, continuous strand rotation.
          const a = u * Math.PI * 6 + t * 0.7 * slot.dir + slot.phase
          const c = Math.cos(a) * r
          const sn = Math.sin(a) * r
          const p = points[i]
          const n = frames.normals[i]
          const b = frames.binormals[i]
          const x = p.x + n.x * c + b.x * sn
          const y = p.y + n.y * c + b.y * sn
          const z = p.z + n.z * c + b.z * sn

          dummy.position.set(x, y, z)
          const pulse = 0.75 + 0.45 * (0.5 + 0.5 * Math.sin(u * 20 - t * 1.8 * slot.dir))
          dummy.scale.setScalar(pulse * (1 + fuse * 0.2))

          if (posArray) {
            posArray[i * 3] = x
            posArray[i * 3 + 1] = y
            posArray[i * 3 + 2] = z
            shownArray[i] = 1
          }
        }

        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
      }
      mesh.instanceMatrix.needsUpdate = true
    })

    // Stitches between the two forward strands during hybrid fusion.
    const line = stitches.current
    if (line) {
      const bell = Math.sin(Math.PI * Math.min(Math.max(fuse, 0), 1))
      const visible = bell > 0.02
      for (let k = 0; k < STITCH_COUNT; k += 1) {
        const i = k * STITCH_STEP
        const o = k * 6
        if (visible && buffers.shownCyan[i] && buffers.shownViolet[i]) {
          buffers.stitch[o] = buffers.cyan[i * 3]
          buffers.stitch[o + 1] = buffers.cyan[i * 3 + 1]
          buffers.stitch[o + 2] = buffers.cyan[i * 3 + 2]
          buffers.stitch[o + 3] = buffers.violet[i * 3]
          buffers.stitch[o + 4] = buffers.violet[i * 3 + 1]
          buffers.stitch[o + 5] = buffers.violet[i * 3 + 2]
        } else {
          buffers.stitch.fill(0, o, o + 6)
        }
      }
      line.geometry.attributes.position.needsUpdate = true
      line.material.opacity = 0.9 * bell
      line.visible = visible
    }
  })

  return (
    <group>
      {SLOTS.map((slot, s) => (
        <instancedMesh
          key={slot.id}
          ref={(m) => { meshes.current[s] = m }}
          args={[null, null, BEADS + 1]}
          frustumCulled={false}
        >
          <sphereGeometry args={[0.055, 8, 8]} />
          <meshBasicMaterial color={slot.color} toneMapped={false} />
        </instancedMesh>
      ))}

      <lineSegments ref={stitches} frustumCulled={false} visible={false}>
        <bufferGeometry>
          <bufferAttribute
            attach="attributes-position"
            array={buffers.stitch}
            count={STITCH_COUNT * 2}
            itemSize={3}
          />
        </bufferGeometry>
        <lineBasicMaterial color="#e9d5ff" transparent opacity={0} toneMapped={false} />
      </lineSegments>
    </group>
  )
}

// ─── Authentication lane, token and validation gate ───────────────────────────
// Step 32B: each authentication family has its own token identity.
//   RSA      certificate plate with a wax-style seal and modulus bars (classical)
//   ECDSA    octahedron inside an elliptic-curve ring (classical)
//   ML-DSA   icosahedron inside a lattice shell (post-quantum)
function AuthToken({ kind, color }) {
  const body = (geometry) => (
    <mesh>
      {geometry}
      <meshStandardMaterial
        color={COLORS.navyLight}
        emissive={color}
        emissiveIntensity={0.9}
        metalness={0.3}
        roughness={0.35}
      />
      <Edges color={color} />
    </mesh>
  )

  if (kind === 'rsa') {
    return (
      <group>
        {body(<boxGeometry args={[0.4, 0.28, 0.06]} />)}
        <mesh position={[0.1, -0.05, 0.04]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.065, 0.065, 0.03, 20]} />
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
        {[0.07, 0.02, -0.03].map((y) => (
          <mesh key={y} position={[-0.07, y, 0.035]}>
            <boxGeometry args={[0.18, 0.016, 0.005]} />
            <meshBasicMaterial color={COLORS.plain} transparent opacity={0.7} toneMapped={false} />
          </mesh>
        ))}
      </group>
    )
  }

  if (kind === 'ecdsa_p256') {
    return (
      <group>
        {body(<octahedronGeometry args={[0.2, 0]} />)}
        <mesh scale={[1.45, 0.8, 1]}>
          <torusGeometry args={[0.24, 0.012, 6, 48]} />
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
      </group>
    )
  }

  return (
    <group>
      {body(<icosahedronGeometry args={[0.19, 0]} />)}
      <mesh>
        <icosahedronGeometry args={[0.3, 1]} />
        <meshBasicMaterial color={color} wireframe transparent opacity={0.45} toneMapped={false} />
      </mesh>
    </group>
  )
}

function GateLight({ y, label, lightRef, showLabel }) {
  return (
    <group position={[0, y, 0]}>
      <mesh ref={lightRef}>
        <sphereGeometry args={[0.075, 12, 12]} />
        <meshBasicMaterial color={COLORS.idle} toneMapped={false} />
      </mesh>
      {showLabel && (
        <Html
          position={[0.62, 0, 0]}
          center
          distanceFactor={10}
          zIndexRange={[10, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <div
            aria-hidden="true"
            className="px-2 py-0.5 rounded border border-gray-400/60 bg-navy/90 text-[11px] font-semibold tracking-wider text-gray-100 whitespace-nowrap"
            style={{ textShadow: '0 1px 2px rgba(0,0,0,0.9)' }}
          >
            {label}
          </div>
        </Html>
      )}
    </group>
  )
}

export function AuthLane({ curve, frameRef, showGateLabels }) {
  const laneGroup = useRef()
  const laneMat = useRef()
  const token = useRef()
  const tokenKinds = useRef({})
  const halo = useRef()
  const gate = useRef()
  const gateRing = useRef()
  const lights = useRef({})

  useFrame(({ clock }) => {
    const f = frameRef.current
    const a = f.auth
    const t = clock.elapsedTime

    if (laneGroup.current) laneGroup.current.visible = a.lane > 0.01
    if (laneMat.current) {
      laneMat.current.opacity = 0.35 * a.lane
      laneMat.current.color.set(AUTH_COLORS[a.kind] || COLORS.carrier)
    }

    const showToken = Boolean(a.kind) && a.lane > 0.05
    if (token.current) {
      token.current.visible = showToken
      if (showToken) {
        token.current.position.copy(curve.getPointAt(Math.min(Math.max(a.token, 0), 1)))
        token.current.rotation.y = t * 0.55
        token.current.rotation.x = Math.sin(t * 0.4) * 0.25
        Object.entries(tokenKinds.current).forEach(([kind, obj]) => {
          if (obj) obj.visible = kind === a.kind
        })
        if (halo.current) {
          halo.current.scale.setScalar(1 + 0.1 * Math.sin(t * 1.3))
          halo.current.material.color.set(AUTH_COLORS[a.kind] || COLORS.carrier)
        }
      }
    }

    if (gate.current) {
      gate.current.visible = a.gateActive > 0.02
      gate.current.scale.setScalar(0.4 + 0.6 * a.gateActive)
    }
    if (gateRing.current) {
      gateRing.current.rotation.z = t * 0.35
      const worst = Object.values(a.gate).includes('fail')
        ? COLORS.fail
        : Object.values(a.gate).every((v) => v === 'ok')
          ? COLORS.ok
          : COLORS.warn
      gateRing.current.material.color.set(worst)
    }
    ;['chain', 'hostname', 'signature'].forEach((key) => {
      const mesh = lights.current[key]
      if (mesh) mesh.material.color.set(LIGHT_COLORS[a.gate[key]] || COLORS.idle)
    })
  })

  return (
    <group>
      {/* Lane */}
      <group ref={laneGroup} visible={false}>
        <mesh>
          <tubeGeometry args={[curve, 64, 0.018, 6, false]} />
          <meshBasicMaterial
            ref={laneMat}
            color={COLORS.carrier}
            transparent
            opacity={0}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Token: one shape per profile, only the active one is visible */}
      <group ref={token} visible={false}>
        {Object.entries(AUTH_COLORS).map(([kind, color]) => (
          <group key={kind} ref={(g) => { tokenKinds.current[kind] = g }} visible={false}>
            <AuthToken kind={kind} color={color} />
          </group>
        ))}
        <mesh ref={halo}>
          <sphereGeometry args={[0.34, 16, 16]} />
          <meshBasicMaterial
            color={COLORS.carrier}
            transparent
            opacity={0.12}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      </group>

      {/* Client-side validation gate */}
      <group ref={gate} position={GATE_POS} visible={false}>
        <mesh ref={gateRing} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.42, 0.025, 8, 48]} />
          <meshBasicMaterial color={COLORS.warn} toneMapped={false} />
        </mesh>
        <group position={[0, 0, -0.0]}>
          <GateLight y={0.42} label="CHAIN" showLabel={showGateLabels}
            lightRef={(m) => { lights.current.chain = m }} />
          <GateLight y={0.0} label="NAME" showLabel={showGateLabels}
            lightRef={(m) => { lights.current.hostname = m }} />
          <GateLight y={-0.42} label="SIGNATURE" showLabel={showGateLabels}
            lightRef={(m) => { lights.current.signature = m }} />
        </group>
      </group>
    </group>
  )
}

// ─── Encrypted application data ───────────────────────────────────────────────
const PACKETS = 6

export function DataPackets({ curve, frameRef }) {
  const boxes = useRef()
  const shackles = useRef()
  const shells = useRef()
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const lockedColor = useMemo(() => new THREE.Color(), [])
  const plainColor = useMemo(() => new THREE.Color(COLORS.plain), [])
  const tmp = useMemo(() => new THREE.Color(), [])

  useFrame(() => {
    const f = frameRef.current
    const bx = boxes.current
    const sh = shackles.current
    const sl = shells.current
    if (!bx || !sh || !sl) return

    lockedColor.set(f.securedColor === 'blend' ? COLORS.blend : COLORS.cyan)

    for (let i = 0; i < PACKETS; i += 1) {
      if (!f.data.active) {
        dummy.position.set(0, -50, 0)
        dummy.scale.setScalar(0)
        dummy.updateMatrix()
        bx.setMatrixAt(i, dummy.matrix)
        sh.setMatrixAt(i, dummy.matrix)
        sl.setMatrixAt(i, dummy.matrix)
        continue
      }

      const forward = i % 2 === 0
      const u = (f.data.t * 2.2 + i / PACKETS) % 1
      const pos = curve.getPointAt(forward ? u : 1 - u)
      const unlock = Math.min(Math.max((u - 0.86) / 0.14, 0), 1)
      const appear = Math.min(f.data.t * 6, 1)
      const zOffset = forward ? 0.14 : -0.14

      dummy.position.set(pos.x, pos.y, pos.z + zOffset)
      dummy.rotation.set(0, 0, 0)
      dummy.scale.setScalar(0.85 * appear * (1 - unlock * 0.2))
      dummy.updateMatrix()
      bx.setMatrixAt(i, dummy.matrix)

      // Shackle (the locked state) disappears when the packet is decrypted.
      dummy.position.set(pos.x, pos.y + 0.13, pos.z + zOffset)
      dummy.scale.setScalar(0.85 * appear * (1 - unlock))
      dummy.updateMatrix()
      sh.setMatrixAt(i, dummy.matrix)

      // Cipher shell.
      dummy.position.set(pos.x, pos.y, pos.z + zOffset)
      dummy.scale.setScalar(1.25 * appear * (1 - unlock))
      dummy.updateMatrix()
      sl.setMatrixAt(i, dummy.matrix)

      tmp.copy(lockedColor).lerp(plainColor, unlock)
      bx.setColorAt(i, tmp)
    }

    bx.instanceMatrix.needsUpdate = true
    sh.instanceMatrix.needsUpdate = true
    sl.instanceMatrix.needsUpdate = true
    if (bx.instanceColor) bx.instanceColor.needsUpdate = true
  })

  return (
    <group>
      <instancedMesh ref={boxes} args={[null, null, PACKETS]} frustumCulled={false}>
        <boxGeometry args={[0.16, 0.16, 0.16]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={shackles} args={[null, null, PACKETS]} frustumCulled={false}>
        <torusGeometry args={[0.06, 0.017, 6, 12, Math.PI]} />
        <meshBasicMaterial color={COLORS.plain} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={shells} args={[null, null, PACKETS]} frustumCulled={false}>
        <boxGeometry args={[0.16, 0.16, 0.16]} />
        <meshBasicMaterial
          color={COLORS.violetLight}
          wireframe
          transparent
          opacity={0.7}
          toneMapped={false}
        />
      </instancedMesh>
    </group>
  )
}

// ─── Rejection barrier ────────────────────────────────────────────────────────
export function BarrierFx({ frameRef }) {
  const group = useRef()
  const disc = useRef()
  const wall = useRef()

  useFrame(({ clock }) => {
    const f = frameRef.current
    const b = f.barrier
    const g = group.current
    if (!g) return

    g.visible = Boolean(b.kind) && b.strength > 0.02
    if (!g.visible) return

    const pos =
      b.kind === 'key' ? KEY_BARRIER_POS
        : b.kind === 'signature' ? SIG_BARRIER_POS
          : GATE_POS
    g.position.set(pos[0], b.kind === 'identity' ? pos[1] + 0.05 : pos[1], pos[2])

    // Step 32B: steady barrier with a slow breath (no rapid pulsing).
    const t = clock.elapsedTime
    g.scale.setScalar((0.6 + 0.4 * b.strength) * (1 + 0.025 * Math.sin(t * 1.2)))
    if (disc.current) disc.current.material.opacity = 0.2 * b.strength
    if (wall.current) wall.current.material.opacity = 0.12 * b.strength
  })

  return (
    <group ref={group} visible={false}>
      {/* Translucent rejection wall across the path */}
      <mesh ref={wall} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[1.9, 1.9]} />
        <meshBasicMaterial
          color={COLORS.fail}
          transparent
          opacity={0}
          side={THREE.DoubleSide}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <group rotation={[0, Math.PI / 2, 0]}>
        <mesh>
          <torusGeometry args={[0.62, 0.035, 8, 48]} />
          <meshBasicMaterial color={COLORS.fail} toneMapped={false} />
        </mesh>
        <mesh ref={disc}>
          <circleGeometry args={[0.6, 32]} />
          <meshBasicMaterial
            color={COLORS.fail}
            transparent
            opacity={0}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
        {[Math.PI / 4, -Math.PI / 4].map((rot) => (
          <mesh key={rot} rotation={[0, 0, rot]}>
            <boxGeometry args={[0.95, 0.07, 0.02]} />
            <meshBasicMaterial color={COLORS.fail} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

// ─── In-scene stage caption (decorative duplicate of the DOM caption) ─────────
const KIND_LABELS = {
  intro: 'CONNECTION',
  key: 'KEY ESTABLISHMENT',
  auth: 'AUTHENTICATION',
  validation: 'VALIDATION',
  data: 'APPLICATION DATA',
  reject: 'REJECTED',
  warning: 'WARNING',
  summary: 'OUTCOME',
}

const KIND_TONE = {
  key: 'border-cyan-qv/70 text-cyan-qv',
  auth: 'border-amber-400/70 text-amber-300',
  validation: 'border-amber-400/70 text-amber-300',
  data: 'border-violet/70 text-violet-light',
  reject: 'border-red-400/70 text-red-300',
  warning: 'border-amber-400/70 text-amber-300',
  intro: 'border-gray-400/60 text-gray-200',
  summary: 'border-gray-400/60 text-gray-200',
}

export function HoloCaption({ stage }) {
  if (!stage) return null
  return (
    <Html
      center
      position={[0, 3.1, 0]}
      distanceFactor={10}
      zIndexRange={[10, 0]}
      style={{ pointerEvents: 'none' }}
    >
      {/* Keyed by stage so each new caption fades in (see .qv-fade-in). */}
      <div
        key={stage.id}
        aria-hidden="true"
        className={`qv-fade-in px-3.5 py-2 rounded border bg-navy/90 text-center w-[300px] ${KIND_TONE[stage.kind] || KIND_TONE.intro}`}
        style={{
          boxShadow: '0 0 20px rgba(0,212,255,0.18)',
          textShadow: '0 1px 2px rgba(0,0,0,0.9)',
        }}
      >
        <div className="text-[11px] tracking-[0.2em] opacity-90">
          {KIND_LABELS[stage.kind] || 'STAGE'}
        </div>
        <div className="text-sm font-semibold leading-snug text-white">{stage.title}</div>
      </div>
    </Html>
  )
}
