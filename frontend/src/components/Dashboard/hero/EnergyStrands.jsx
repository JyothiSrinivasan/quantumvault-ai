/**
 * Classical (cyan) and post-quantum (violet) energy conduits run across the
 * floor from opposite sides, climb onto the door and spiral into the core.
 * From the core a braided cyan + violet helix rises: the hybrid result.
 * Pulses travel in the tube shader; particles ride each path on the GPU.
 */

import React, { useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

import { BASIC_VERT, PATH_PARTICLE_VERT, SOFT_POINT_FRAG, STRAND_FRAG } from './shaders.js'
import { PALETTE as C, color, shader, useDisposable } from './util.js'

const DOOR = new THREE.Vector3(0, 2.3, -1.2)
const FACE_Z = -0.84

function inbound(side) {
  const pts = [
    new THREE.Vector3(side * 6.2, 0.3, -4.2),
    new THREE.Vector3(side * 4.6, 0.32, -1.6),
    new THREE.Vector3(side * 3.15, 0.34, -0.4),
    new THREE.Vector3(side * 2.2, 1.0, -0.7),
    new THREE.Vector3(side * 1.7, 2.0, FACE_Z),
  ]
  // Spiral on the door face into the core.
  const turns = 1.25
  for (let i = 0; i <= 24; i += 1) {
    const t = i / 24
    const a = (side > 0 ? 0 : Math.PI) + side * t * turns * Math.PI * 2
    const r = 1.55 * (1 - t) + 0.22 * t
    pts.push(new THREE.Vector3(DOOR.x + Math.cos(a) * r, DOOR.y + Math.sin(a) * r * 0.98, FACE_Z + t * 0.05))
  }
  return new THREE.CatmullRomCurve3(pts)
}

function braid(phase) {
  const pts = []
  for (let i = 0; i <= 48; i += 1) {
    const t = i / 48
    const a = t * Math.PI * 8 + phase
    const r = 0.14 + t * 0.06
    pts.push(new THREE.Vector3(Math.cos(a) * r, DOOR.y + 0.45 + t * 4.7, FACE_Z + 0.1 + Math.sin(a) * r))
  }
  return new THREE.CatmullRomCurve3(pts)
}

function PathParticles({ curve, hex, count, speed }) {
  const gl = useThree((s) => s.gl)
  const geo = useDisposable(() => {
    const g = new THREE.BufferGeometry()
    const off = new Float32Array(count)
    const jit = new Float32Array(count)
    for (let i = 0; i < count; i += 1) { off[i] = i / count; jit[i] = Math.random() }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
    g.setAttribute('aOffset', new THREE.BufferAttribute(off, 1))
    g.setAttribute('aJitter', new THREE.BufferAttribute(jit, 1))
    return g
  }, [count])
  const mat = useDisposable(() => shader({
    vertexShader: PATH_PARTICLE_VERT,
    fragmentShader: SOFT_POINT_FRAG,
    uniforms: {
      uPath: { value: curve.getSpacedPoints(63) },
      uTime: { value: 0 },
      uSpeed: { value: speed },
      // Divided by depth in the shader: about 3–5 px at the conduits' distance.
      uSize: { value: 6.0 },
      uPixelRatio: { value: 1 },
      uColor: { value: color(hex) },
      uOpacity: { value: 0.9 },
    },
  }), [curve, hex, speed])
  useFrame(({ clock }) => {
    mat.uniforms.uTime.value = clock.elapsedTime
    mat.uniforms.uPixelRatio.value = gl.getPixelRatio()
  })
  return <points geometry={geo} material={mat} frustumCulled={false} />
}

export default function EnergyStrands({ segments, particles }) {
  const curves = useMemo(() => ({
    cyan: inbound(-1),
    violet: inbound(1),
    braidA: braid(0),
    braidB: braid(Math.PI),
  }), [])

  const geos = useDisposable(() => [
    new THREE.TubeGeometry(curves.cyan, segments, 0.065, 12, false),
    new THREE.TubeGeometry(curves.violet, segments, 0.065, 12, false),
    new THREE.TubeGeometry(curves.braidA, segments, 0.034, 8, false),
    new THREE.TubeGeometry(curves.braidB, segments, 0.034, 8, false),
    // Soft outer sleeves give the conduits volume without a bloom pass.
    new THREE.TubeGeometry(curves.cyan, segments, 0.2, 12, false),
    new THREE.TubeGeometry(curves.violet, segments, 0.2, 12, false),
  ], [curves, segments])

  const mats = useDisposable(() => [
    [C.cyan, 0.9, 1], [C.violet, 0.9, 1], [C.cyan, 1.3, 1], [C.violet, 1.3, 1],
    [C.cyan, 0.9, 0.4], [C.violet, 0.9, 0.4],
  ].map(([hex, speed, intensity]) => shader({
    vertexShader: BASIC_VERT,
    fragmentShader: STRAND_FRAG,
    uniforms: { uTime: { value: 0 }, uSpeed: { value: speed }, uColor: { value: color(hex) }, uIntensity: { value: intensity } },
  })), [])

  useFrame(({ clock }) => { for (const m of mats) m.uniforms.uTime.value = clock.elapsedTime })

  const per = Math.max(20, Math.round(particles / 4))
  return (
    <group>
      {geos.map((g, i) => <mesh key={i} geometry={g} material={mats[i]} />)}
      <PathParticles curve={curves.cyan} hex={C.cyan} count={per} speed={0.05} />
      <PathParticles curve={curves.violet} hex={C.violet} count={per} speed={0.05} />
      <PathParticles curve={curves.braidA} hex="#bfe9ff" count={Math.round(per / 2)} speed={0.08} />
      <PathParticles curve={curves.braidB} hex="#dcc6ff" count={Math.round(per / 2)} speed={0.08} />
    </group>
  )
}
