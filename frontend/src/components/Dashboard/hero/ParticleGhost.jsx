/**
 * Quantum Ghost (Step 32 hero): a hypothetical future adversary standing in
 * the haze to the right of the vault. Atmospheric only; it performs no
 * action in the scene.
 *
 * Layers, back to front:
 *   - aura: a soft violet glow giving the figure atmospheric presence;
 *   - veil: a translucent hooded shroud (fresnel rim, brighter hood);
 *   - face: a dark void inside the hood;
 *   - particles: body, cloak streamers and dissolving trails (GPU);
 *   - eyes: two glowing violet sensors.
 *
 * Motion (ghostMotion.js) loops exactly every 14 s: slow float, side-to-side
 * sway, breathing and luminosity. The figure emerges once over 2.5 s after
 * the scene first renders and never drops below 80% luminosity afterwards.
 */

import React, { useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

import { GHOST_FRAG, GHOST_VERT, VEIL_FRAG, VEIL_VERT } from './shaders.js'
import { HOOD, ghostParticles, veilProfile } from './ghostShape.js'
import { ghostEnvelope } from './ghostMotion.js'
import { makeGlowTexture } from './textures.js'
import { color, shader, useDisposable } from './util.js'

export default function ParticleGhost({ count, position, scale }) {
  const group = useRef()
  const eyes = useRef()
  const aura = useRef()
  const start = useRef(null)
  const gl = useThree((s) => s.gl)

  const [pointsGeo, veilGeo] = useDisposable(() => {
    const p = ghostParticles(count, 7)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(p.base.slice(), 3))
    g.setAttribute('aBase', new THREE.BufferAttribute(p.base, 3))
    g.setAttribute('aSeed', new THREE.BufferAttribute(p.seed, 1))
    g.setAttribute('aKind', new THREE.BufferAttribute(p.kind, 1))
    g.setAttribute('aRate', new THREE.BufferAttribute(p.rate, 1))
    g.setDrawRange(0, p.count)
    const veil = new THREE.LatheGeometry(veilProfile().map(([r, y]) => new THREE.Vector2(r, y)), 64)
    veil.scale(1, 1, 0.8) // the robe is flattened front-to-back like the particles
    return [g, veil]
  }, [count])

  const [pointsMat, veilMat, glow] = useDisposable(() => [
    shader({
      vertexShader: GHOST_VERT,
      fragmentShader: GHOST_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uPhase: { value: 0 },
        // Divided by depth in the shader: roughly 4–6 px at the ghost's distance.
        uSize: { value: 7.0 },
        uPixelRatio: { value: 1 },
        uOpacity: { value: 1.0 },
        uLum: { value: 1 },
        uEmerge: { value: 0 },
        uLow: { value: color('#7c4ae8') },
        uHigh: { value: color('#efe8ff') },
      },
    }),
    shader({
      vertexShader: VEIL_VERT,
      fragmentShader: VEIL_FRAG,
      uniforms: {
        uPhase: { value: 0 },
        uOpacity: { value: 0.8 },
        uLum: { value: 1 },
        uEmerge: { value: 0 },
        uRim: { value: color('#d6c6ff') },
        uBody: { value: color('#4a2596') },
      },
      side: THREE.DoubleSide,
    }),
    makeGlowTexture(),
  ], [])

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (start.current === null) start.current = t
    const env = ghostEnvelope(t, start.current)
    for (const m of [pointsMat, veilMat]) {
      m.uniforms.uPhase.value = env.phase
      m.uniforms.uLum.value = env.luminosity
      m.uniforms.uEmerge.value = env.emerge
    }
    pointsMat.uniforms.uTime.value = t
    pointsMat.uniforms.uPixelRatio.value = gl.getPixelRatio()
    const g = group.current
    if (g) {
      g.position.set(position[0] + env.swayX * scale, position[1] + env.floatY * scale, position[2])
      g.rotation.y = env.yaw
      g.scale.set(scale * env.breathe, scale, scale * env.breathe)
    }
    if (eyes.current) {
      const o = env.eyes * env.emerge
      eyes.current.children.forEach((m) => { m.material.opacity = o })
    }
    if (aura.current) aura.current.material.opacity = 0.2 * env.luminosity * env.emerge
  })

  const eyeY = HOOD.cy - 0.04
  return (
    <group ref={group} position={position} scale={scale}>
      <sprite ref={aura} position={[0, 0.1, -0.4]} scale={[3.4, 4.2, 1]}>
        <spriteMaterial map={glow} color="#7c3aed" transparent opacity={0} depthWrite={false}
          blending={THREE.AdditiveBlending} toneMapped={false} />
      </sprite>
      <mesh geometry={veilGeo} material={veilMat} />
      <mesh position={[0, HOOD.cy - 0.02, 0.26]}>
        <circleGeometry args={[0.2, 32]} />
        <meshBasicMaterial color="#05030c" transparent opacity={0.85} depthWrite={false} />
      </mesh>
      <points geometry={pointsGeo} material={pointsMat} frustumCulled={false} />
      <group ref={eyes}>
        {[-0.085, 0.085].map((x) => (
          <sprite key={x} position={[x, eyeY, 0.3]} scale={[0.2, 0.2, 1]}>
            <spriteMaterial map={glow} color="#c77dff" transparent opacity={0} depthWrite={false}
              blending={THREE.AdditiveBlending} toneMapped={false} />
          </sprite>
        ))}
      </group>
    </group>
  )
}
