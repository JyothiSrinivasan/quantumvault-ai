/**
 * The vault chamber: reflective floor with an animated inlay, a stepped dais,
 * an arc of machined ribs with recessed light strips, a ceiling ring, light
 * shafts, drifting mist and a far lattice field.
 */

import React, { useLayoutEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { MeshReflectorMaterial } from '@react-three/drei'
import * as THREE from 'three'

import { BASIC_VERT, FLOOR_FRAG, FRESNEL_VERT, GLOW_FRAG, MIST_FRAG, SHAFT_FRAG } from './shaders.js'
import { makeRibTexture } from './textures.js'
import { PALETTE as C, color, shader, useDisposable } from './util.js'

const CENTER_Z = -1.2
const RIBS = 13
const RIB_R = 7.6
const RIB_SPAN = (150 * Math.PI) / 180

function ribTransform(i, d, inset = 0) {
  const a = -RIB_SPAN / 2 + (i / (RIBS - 1)) * RIB_SPAN
  const r = RIB_R - inset
  d.position.set(Math.sin(a) * r, 3.7, CENTER_Z - Math.cos(a) * r)
  d.rotation.set(0, -a, 0)
}

function Ribs() {
  const ribs = useRef()
  const strips = useRef()
  const tex = useDisposable(() => makeRibTexture(), [])

  useLayoutEffect(() => {
    const d = new THREE.Object3D()
    const c = new THREE.Color()
    for (let i = 0; i < RIBS; i += 1) {
      ribTransform(i, d)
      d.scale.set(1, 1, 1)
      d.updateMatrix()
      ribs.current.setMatrixAt(i, d.matrix)
      ribTransform(i, d, 0.33)
      d.updateMatrix()
      strips.current.setMatrixAt(i, d.matrix)
      // Classical (cyan) on the left, post-quantum (violet) on the right.
      c.set(i < RIBS / 2 - 0.5 ? C.cyan : i > RIBS / 2 - 0.5 ? C.violet : C.hybrid).multiplyScalar(0.55)
      strips.current.setColorAt(i, c)
    }
    ribs.current.instanceMatrix.needsUpdate = true
    strips.current.instanceMatrix.needsUpdate = true
    if (strips.current.instanceColor) strips.current.instanceColor.needsUpdate = true
  }, [])

  return (
    <group>
      <instancedMesh ref={ribs} args={[undefined, undefined, RIBS]}>
        <boxGeometry args={[0.42, 7.4, 0.6]} />
        <meshStandardMaterial color="#121831" metalness={0.9} roughness={0.45} envMapIntensity={0.8} />
      </instancedMesh>
      <instancedMesh ref={strips} args={[undefined, undefined, RIBS]}>
        <planeGeometry args={[0.14, 6.6]} />
        <meshBasicMaterial map={tex} transparent opacity={0.9} toneMapped={false} />
      </instancedMesh>
      {/* Ceiling ring following the rib arc */}
      <mesh position={[0, 7.45, CENTER_Z]} rotation={[Math.PI / 2, 0, -(Math.PI / 2 + RIB_SPAN / 2)]}>
        <torusGeometry args={[RIB_R, 0.16, 12, 96, RIB_SPAN]} />
        <meshStandardMaterial color="#151b36" metalness={0.9} roughness={0.4} />
      </mesh>
    </group>
  )
}

function Floor({ reflector }) {
  const inlay = useDisposable(() => shader({
    vertexShader: BASIC_VERT,
    fragmentShader: FLOOR_FRAG,
    uniforms: { uTime: { value: 0 }, uA: { value: color(C.cyan) }, uB: { value: color(C.violet) } },
  }), [])
  useFrame(({ clock }) => { inlay.uniforms.uTime.value = clock.elapsedTime })

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, CENTER_Z]}>
        <circleGeometry args={[16, 96]} />
        {reflector ? (
          <MeshReflectorMaterial blur={[360, 110]} resolution={512} mixBlur={1} mixStrength={2.2}
            roughness={0.85} depthScale={1.1} minDepthThreshold={0.4} maxDepthThreshold={1.3}
            color="#080c1c" metalness={0.65} mirror={0.45} />
        ) : (
          <meshStandardMaterial color="#0a0f22" metalness={0.75} roughness={0.32} envMapIntensity={0.9} />
        )}
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, CENTER_Z]} material={inlay}>
        <planeGeometry args={[14, 14]} />
      </mesh>
      {/* Stepped dais under the door */}
      <mesh position={[0, 0.06, CENTER_Z]}>
        <cylinderGeometry args={[3.0, 3.1, 0.12, 96]} />
        <meshStandardMaterial color="#10162d" metalness={0.9} roughness={0.35} />
      </mesh>
      <mesh position={[0, 0.17, CENTER_Z]}>
        <cylinderGeometry args={[2.45, 2.5, 0.1, 96]} />
        <meshStandardMaterial color="#141b37" metalness={0.9} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.225, CENTER_Z]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.47, 0.01, 6, 160]} />
        <meshBasicMaterial color={C.hybrid} transparent opacity={0.6} toneMapped={false} />
      </mesh>
    </group>
  )
}

export function Shafts({ strength = 1 }) {
  const mats = useDisposable(() => [C.hybrid, C.cyan, C.violet].map((hex, i) => shader({
    vertexShader: FRESNEL_VERT,
    fragmentShader: SHAFT_FRAG,
    uniforms: { uTime: { value: i * 3 }, uColor: { value: color(hex) }, uOpacity: { value: (i === 0 ? 0.1 : 0.08) * strength } },
    side: THREE.DoubleSide,
  })), [strength])
  useFrame(({ clock }) => { for (const m of mats) m.uniforms.uTime.value = clock.elapsedTime })
  return (
    <group>
      <mesh position={[0, 4.6, CENTER_Z + 0.2]} material={mats[0]}>
        <cylinderGeometry args={[0.6, 3.2, 6.0, 48, 1, true]} />
      </mesh>
      <mesh position={[-3.2, 4.4, CENTER_Z - 1.5]} rotation={[0, 0, -0.18]} material={mats[1]}>
        <cylinderGeometry args={[0.25, 1.4, 6.0, 32, 1, true]} />
      </mesh>
      <mesh position={[3.2, 4.4, CENTER_Z - 1.5]} rotation={[0, 0, 0.18]} material={mats[2]}>
        <cylinderGeometry args={[0.25, 1.4, 6.0, 32, 1, true]} />
      </mesh>
    </group>
  )
}

const MIST_LAYERS = [
  { z: 1.8, y: 0.6, w: 18, h: 2.2, hex: '#5b5fd6', o: 0.22 },
  { z: -2.6, y: 0.9, w: 20, h: 3.0, hex: '#0aa6c2', o: 0.16 },
  { z: -6.5, y: 2.2, w: 26, h: 6.0, hex: '#6b3fc2', o: 0.18 },
]

// `floorOnly` keeps the two low floor layers (below about y 2.4), so the
// mist grounds the door without veiling the ghost or the painted hall.
export function Mist({ strength = 1, floorOnly = false }) {
  const layers = floorOnly ? MIST_LAYERS.slice(0, 2) : MIST_LAYERS
  const mats = useDisposable(() => layers.map((l, i) => shader({
    vertexShader: BASIC_VERT,
    fragmentShader: MIST_FRAG,
    uniforms: { uTime: { value: i * 11 }, uColor: { value: color(l.hex) }, uOpacity: { value: l.o * strength } },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [strength, floorOnly])
  useFrame(({ clock }) => { mats.forEach((m, i) => { m.uniforms.uTime.value = clock.elapsedTime + i * 11 }) })
  return layers.map((l, i) => (
    <mesh key={l.z} position={[0, l.y, l.z]} material={mats[i]}>
      <planeGeometry args={[l.w, l.h]} />
    </mesh>
  ))
}

/** Distant lattice points: the structure behind lattice cryptography, abstracted. */
function FarLattice() {
  const group = useRef()
  const geo = useDisposable(() => {
    const pts = []
    for (let z = 0; z < 3; z += 1) {
      for (let y = 0; y < 10; y += 1) {
        for (let x = 0; x < 22; x += 1) {
          pts.push((x - 10.5) * 1.3 + (y % 2) * 0.65, y * 1.1 + 0.5, -12 - z * 2.2)
        }
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return g
  }, [])
  useFrame(({ clock }) => {
    if (group.current) group.current.position.x = Math.sin(clock.elapsedTime * 0.05) * 0.4
  })
  return (
    <group ref={group}>
      <points geometry={geo}>
        <pointsMaterial color="#8fa6ff" size={0.05} transparent opacity={0.35} depthWrite={false} sizeAttenuation />
      </points>
    </group>
  )
}

/** Composite mode: light from the core pooling on the painted floor. */
export function GroundGlow() {
  const mat = useDisposable(() => shader({
    vertexShader: BASIC_VERT,
    fragmentShader: GLOW_FRAG,
    uniforms: { uTime: { value: 0 }, uA: { value: color(C.cyan) }, uB: { value: color(C.violet) } },
  }), [])
  useFrame(({ clock }) => { mat.uniforms.uTime.value = clock.elapsedTime })
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, CENTER_Z + 1.6]} material={mat}>
      <planeGeometry args={[6.5, 5]} />
    </mesh>
  )
}

export default function Chamber({ reflector }) {
  return (
    <group>
      <Floor reflector={reflector} />
      <Ribs />
      <Shafts />
      <Mist />
      <FarLattice />
    </group>
  )
}
