/**
 * The vault door: machined frame with radial bolts and locking pistons, a
 * rotating engraved dial, a counter-rotating inner ring with spokes, and a
 * glass core around the swirling hybrid heart.
 */

import React, { useLayoutEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

import { FRESNEL_VERT, HEART_FRAG } from './shaders.js'
import { makeBrushedTexture, makeDialTexture, makeGlowTexture } from './textures.js'
import { PALETTE as C, color, extrudeRing, shader, useDisposable } from './util.js'

const FRAME_R = 2.25
const BOLTS = 24
const PISTONS = 8
const TEETH = 60
const SPOKES = 6

function placeRadial(mesh, count, radius, z, { scale, rotateZ = true, skip } = {}) {
  if (!mesh) return
  const d = new THREE.Object3D()
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2
    d.position.set(Math.cos(a) * radius, Math.sin(a) * radius, z)
    d.rotation.set(0, 0, rotateZ ? a : 0)
    if (scale) d.scale.set(...scale(i))
    else d.scale.set(1, 1, 1)
    if (skip?.(i)) d.scale.set(0, 0, 0)
    d.updateMatrix()
    mesh.setMatrixAt(i, d.matrix)
  }
  mesh.instanceMatrix.needsUpdate = true
}

export default function VaultDoor({ position, transmission }) {
  const dial = useRef()
  const inner = useRef()
  const heart = useRef()
  const crystal = useRef()
  const ribbons = useRef()
  const light = useRef()
  const bolts = useRef()
  const pins = useRef()
  const pistons = useRef()
  const insets = useRef()
  const teeth = useRef()
  const spokes = useRef()

  const [frameGeo, dialGeo, innerGeo, dialFaceGeo, boltGeo] = useDisposable(() => [
    extrudeRing(FRAME_R, 1.86, 0.36, 0.05),
    extrudeRing(1.8, 1.24, 0.22, 0.03),
    extrudeRing(1.14, 0.72, 0.3, 0.03),
    new THREE.RingGeometry(1.25, 1.79, 128, 1),
    // Bolt heads face the camera (cylinder axis along z).
    new THREE.CylinderGeometry(0.075, 0.085, 0.16, 18).rotateX(Math.PI / 2),
  ], [])

  const [brushed, dialTex, glowTex] = useDisposable(() => {
    const b = makeBrushedTexture()
    b.repeat.set(1 / (2 * FRAME_R), 1 / (2 * FRAME_R))
    b.offset.set(0.5, 0.5)
    return [b, makeDialTexture(1024, 1.25 / 1.79), makeGlowTexture()]
  }, [])
  const halo = useRef()

  const heartMat = useDisposable(() => shader({
    vertexShader: FRESNEL_VERT,
    fragmentShader: HEART_FRAG,
    uniforms: { uTime: { value: 0 }, uA: { value: color(C.cyan) }, uB: { value: color(C.violet) } },
    additive: false,
  }), [])

  useLayoutEffect(() => {
    // Every third bolt position is taken by a clamp.
    placeRadial(bolts.current, BOLTS, 2.05, 0.2, { skip: (i) => i % 3 === 0 })
    placeRadial(pins.current, BOLTS, 2.05, 0.29, { skip: (i) => i % 3 !== 1 })
    placeRadial(pistons.current, PISTONS, FRAME_R + 0.12, 0.05, {})
    placeRadial(insets.current, PISTONS, FRAME_R + 0.12, 0.27, {})
    placeRadial(teeth.current, TEETH, 1.83, 0, { scale: (i) => [1, i % 5 === 0 ? 1.8 : 1, 1] })
    placeRadial(spokes.current, SPOKES, 0.66, 0.02)
  }, [])

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (dial.current) dial.current.rotation.z = t * 0.06 + Math.sin(t * 0.21) * 0.25
    if (inner.current) inner.current.rotation.z = -t * 0.11
    if (heart.current) heart.current.rotation.set(t * 0.21, t * 0.33, 0)
    if (crystal.current) crystal.current.rotation.set(0.3, t * 0.5, 0.2)
    if (ribbons.current) ribbons.current.rotation.set(Math.sin(t * 0.3) * 0.3, t * 0.9, Math.cos(t * 0.25) * 0.2)
    heartMat.uniforms.uTime.value = t
    const beat = Math.sin(t * 1.3)
    if (light.current) light.current.intensity = 18 + beat * 3
    if (halo.current) {
      halo.current.material.opacity = 0.62 + beat * 0.08
      const s = 2.7 + beat * 0.12
      halo.current.scale.set(s, s, 1)
    }
  })

  return (
    <group position={position}>
      {/* Back plate so the door reads as solid. */}
      <mesh position={[0, 0, -0.22]}>
        <circleGeometry args={[FRAME_R, 96]} />
        <meshStandardMaterial color="#070a16" metalness={0.8} roughness={0.6} />
      </mesh>

      {/* Frame */}
      <mesh geometry={frameGeo}>
        <meshPhysicalMaterial color="#6f7a9c" metalness={1} roughness={0.32} roughnessMap={brushed}
          clearcoat={0.5} clearcoatRoughness={0.3} envMapIntensity={2.1} />
      </mesh>
      <mesh position={[0, 0, 0.24]}>
        <torusGeometry args={[FRAME_R + 0.015, 0.012, 8, 160]} />
        <meshBasicMaterial color={C.cyan} transparent opacity={0.55} toneMapped={false} />
      </mesh>
      <instancedMesh ref={bolts} args={[undefined, undefined, BOLTS]} geometry={boltGeo}>
        <meshStandardMaterial color={C.steelLight} metalness={1} roughness={0.28} />
      </instancedMesh>
      <instancedMesh ref={pins} args={[undefined, undefined, BOLTS]}>
        <sphereGeometry args={[0.03, 10, 10]} />
        <meshBasicMaterial color={C.cyan} toneMapped={false} />
      </instancedMesh>
      {/* Locking clamps with recessed cyan light insets */}
      <instancedMesh ref={pistons} args={[undefined, undefined, PISTONS]}>
        <boxGeometry args={[0.62, 0.34, 0.42]} />
        <meshStandardMaterial color="#8590b3" metalness={1} roughness={0.28} envMapIntensity={2.0} />
      </instancedMesh>
      <instancedMesh ref={insets} args={[undefined, undefined, PISTONS]}>
        <boxGeometry args={[0.34, 0.08, 0.02]} />
        <meshBasicMaterial color={C.cyan} toneMapped={false} />
      </instancedMesh>

      {/* Rotating engraved dial */}
      <group ref={dial} position={[0, 0, 0.02]}>
        <mesh geometry={dialGeo}>
          <meshPhysicalMaterial color="#3d4770" metalness={1} roughness={0.28} clearcoat={0.5} envMapIntensity={1.9} />
        </mesh>
        <mesh geometry={dialFaceGeo} position={[0, 0, 0.17]}>
          <meshBasicMaterial map={dialTex} color="#9adfff" transparent opacity={0.75} depthWrite={false} toneMapped={false} />
        </mesh>
        <instancedMesh ref={teeth} args={[undefined, undefined, TEETH]}>
          <boxGeometry args={[0.05, 0.09, 0.2]} />
          <meshStandardMaterial color="#39426b" metalness={1} roughness={0.3} />
        </instancedMesh>
      </group>

      {/* Counter-rotating inner ring */}
      <group ref={inner} position={[0, 0, 0.06]}>
        <mesh geometry={innerGeo}>
          <meshPhysicalMaterial color="#5a648c" metalness={1} roughness={0.24} clearcoat={0.6} envMapIntensity={2.0} />
        </mesh>
        <mesh position={[0, 0, 0.19]}>
          <torusGeometry args={[0.93, 0.008, 6, 128]} />
          <meshBasicMaterial color={C.violet} transparent opacity={0.6} toneMapped={false} />
        </mesh>
        <instancedMesh ref={spokes} args={[undefined, undefined, SPOKES]}>
          <boxGeometry args={[0.18, 0.06, 0.12]} />
          <meshStandardMaterial color={C.steelLight} metalness={1} roughness={0.3} />
        </instancedMesh>
      </group>

      {/* Glass core and hybrid heart */}
      <mesh position={[0, 0, 0.12]}>
        <sphereGeometry args={[0.56, 64, 64]} />
        {transmission ? (
          <meshPhysicalMaterial transmission={1} thickness={0.5} roughness={0.05} ior={1.4}
            color="#efe8ff" attenuationColor="#9a82ff" attenuationDistance={3} envMapIntensity={1.6} />
        ) : (
          <meshPhysicalMaterial color="#3a2f78" metalness={0.1} roughness={0.06} transparent opacity={0.28}
            clearcoat={1} envMapIntensity={1.6} />
        )}
      </mesh>
      {/* Faceted crystal inside a translucent swirling energy shell */}
      <mesh ref={crystal} position={[0, 0, 0.12]}>
        <octahedronGeometry args={[0.26, 0]} />
        <meshPhysicalMaterial color="#f3eeff" emissive="#b7a2ff" emissiveIntensity={1.6} metalness={0}
          roughness={0.08} clearcoat={1} flatShading envMapIntensity={2} />
      </mesh>
      <mesh ref={heart} position={[0, 0, 0.12]} material={heartMat}>
        <icosahedronGeometry args={[0.4, 4]} />
      </mesh>
      {/* Intertwined cyan (classical) and violet (post-quantum) ribbons orbiting the core */}
      <group ref={ribbons} position={[0, 0, 0.12]}>
        <mesh rotation={[1.15, 0.35, 0]}>
          <torusGeometry args={[0.47, 0.014, 8, 96]} />
          <meshBasicMaterial color={C.cyan} transparent opacity={0.9} toneMapped={false} />
        </mesh>
        <mesh rotation={[-1.15, -0.35, 0.6]}>
          <torusGeometry args={[0.47, 0.014, 8, 96]} />
          <meshBasicMaterial color={C.violet} transparent opacity={0.9} toneMapped={false} />
        </mesh>
      </group>
      {/* Halo in front of the glass so the core reads as the scene's light source. */}
      <sprite ref={halo} position={[0, 0, 0.75]} scale={[2.7, 2.7, 1]}>
        <spriteMaterial map={glowTex} color="#a9b4ff" transparent opacity={0.62} depthWrite={false}
          blending={THREE.AdditiveBlending} toneMapped={false} />
      </sprite>
      <pointLight ref={light} position={[0, 0, 0.9]} color={C.hybrid} intensity={18} distance={9} decay={2} />
    </group>
  )
}
