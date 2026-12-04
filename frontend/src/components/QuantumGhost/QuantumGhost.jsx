/**
 * QuantumVault AI — Quantum Ghost (Step 30B).
 *
 * An original, fully procedural "hypothetical future quantum adversary":
 *   - GhostFigure: a lathe-generated translucent shroud with GPU noise
 *     displacement, a tattered animated hem, fresnel rim light and scan
 *     bands; a dark hood void with two glowing sensor eyes; a GPU-animated
 *     particle halo (positions computed in the vertex shader, no per-frame
 *     CPU work).
 *   - HarvestStream: tendrils and a particle siphon that carry COPIES of
 *     encrypted traffic from the channel to the archive. Shown only when
 *     the caller says a real session exists and the story is in its
 *     harvesting phase. A rejected connection never shows harvesting.
 *   - CipherArchive: stored ciphertext shards whose look follows the
 *     validated classification (confidential, expired, hypothetically at
 *     risk, or wrapped in an ML-KEM-768 lattice layer).
 *
 * This is an educational illustration of a HYPOTHETICAL scenario. Nothing is
 * captured, and no decryption is depicted or performed.
 */

import React, { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

import { ArbitratedLabel } from './LabelArbiter.jsx'

export const GHOST_COLORS = {
  violet: new THREE.Color('#9B4FDE'),
  violetDeep: new THREE.Color('#5b21b6'),
  cyan: new THREE.Color('#00D4FF'),
  amber: new THREE.Color('#fbbf24'),
  red: new THREE.Color('#f87171'),
  grey: new THREE.Color('#64748b'),
  navy: '#0A0E1A',
}

// ─── GLSL ─────────────────────────────────────────────────────────────────────
const NOISE = /* glsl */ `
  float qvHash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float qvNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(qvHash(i), qvHash(i + vec3(1,0,0)), f.x),
          mix(qvHash(i + vec3(0,1,0)), qvHash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(qvHash(i + vec3(0,0,1)), qvHash(i + vec3(1,0,1)), f.x),
          mix(qvHash(i + vec3(0,1,1)), qvHash(i + vec3(1,1,1)), f.x), f.y),
      f.z);
  }
`

const SHROUD_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying float vY;
  ${NOISE}
  void main() {
    vec3 p = position;
    float bottom = smoothstep(0.5, -1.0, p.y);
    float n = qvNoise(p * 2.2 + vec3(0.0, uTime * 0.6, uTime * 0.25));
    p += normal * (n - 0.5) * (0.05 + 0.24 * bottom);
    float ang = atan(p.z, p.x);
    p.y += sin(ang * 7.0 + uTime * 2.2) * 0.08 * bottom;
    p.x += sin(uTime * 0.9 + p.y * 2.0) * 0.035 * bottom;
    vec4 world = modelMatrix * vec4(p, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - world.xyz);
    vY = position.y;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const SHROUD_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uAlert;
  uniform vec3 uTop;
  uniform vec3 uBottom;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying float vY;
  void main() {
    float fres = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewDir))), 2.0);
    float grad = smoothstep(-1.0, 1.3, vY);
    vec3 col = mix(uBottom, uTop, grad);
    col = mix(col, vec3(1.0, 0.55, 0.35), uAlert * 0.55);
    float scan = 0.5 + 0.5 * sin(vY * 26.0 - uTime * 3.0);
    float hem = smoothstep(-1.05, -0.55, vY);
    float a = (0.08 + 0.78 * fres + 0.07 * scan) * uIntensity * hem;
    gl_FragColor = vec4(col * (0.55 + fres * 1.5), a);
  }
`

const HALO_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSize;
  uniform float uIntensity;
  attribute float aRadius;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aHeight;
  attribute float aMix;
  varying float vMix;
  varying float vAlpha;
  void main() {
    // Spectral trails (Step 32B): particles rise slowly off the cloak and
    // dissolve, instead of orbiting the figure in a ring.
    float life = fract(aPhase * 0.159 + uTime * abs(aSpeed) * 0.12);
    float a = aPhase + uTime * aSpeed * 0.12;
    float r = aRadius * (0.38 + life * 0.42);
    vec3 p = vec3(cos(a) * r, aHeight - 0.5 + life * 1.7, sin(a) * r * 0.75);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uSize * (300.0 / -mv.z) * (0.7 + 0.5 * (1.0 - life));
    gl_Position = projectionMatrix * mv;
    vMix = aMix;
    vAlpha = uIntensity * (0.3 + 0.6 * fract(aPhase * 7.13)) * sin(life * 3.14159);
  }
`

const POINT_FRAG = /* glsl */ `
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying float vMix;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float s = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(mix(uColorA, uColorB, vMix), s * s * vAlpha);
  }
`

const SIPHON_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uActive;
  uniform float uSize;
  uniform vec3 uTarget;
  attribute vec3 aStart;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aMix;
  varying float vMix;
  varying float vAlpha;
  void main() {
    float t = fract(aPhase + uTime * aSpeed);
    vec3 ctrl = mix(aStart, uTarget, 0.45) + vec3(0.0, 1.1, 0.4);
    vec3 p = mix(mix(aStart, ctrl, t), mix(ctrl, uTarget, t), t);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uSize * (300.0 / -mv.z) * (0.6 + 0.4 * sin(t * 3.14159));
    gl_Position = projectionMatrix * mv;
    vMix = aMix;
    vAlpha = uActive * sin(t * 3.14159);
  }
`

const TENDRIL_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const TENDRIL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uActive;
  uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float band = smoothstep(0.78, 1.0, fract(vUv.x * 3.0 + uTime * 1.1));
    float edge = 1.0 - abs(vUv.y - 0.5) * 2.0;
    float a = (0.06 + band * 0.75) * uActive * edge;
    gl_FragColor = vec4(uColor * (1.0 + band), a);
  }
`

// ─── Ghost figure ─────────────────────────────────────────────────────────────
// Slow, continuous motion (Step 32B owner direction).
export const GHOST_TIME_SCALE = 0.45
export const GHOST_FLOAT_SECONDS = 16
export const GHOST_TURN_SECONDS = 20
export const GHOST_EYE_SECONDS = 8
function makeShroudGeometry() {
  // Hooded silhouette (Step 32B): a pointed hood peak, the hood falling to
  // narrow shoulders, then a long cloak widening into the ragged hem —
  // modelled on the hero artwork instead of the earlier rounded dome.
  const profile = [
    [0.0, 1.46], [0.1, 1.42], [0.22, 1.32], [0.34, 1.16], [0.42, 0.98], [0.44, 0.82],
    [0.4, 0.7], [0.46, 0.6], [0.56, 0.42], [0.6, 0.16], [0.64, -0.12], [0.72, -0.42],
    [0.82, -0.72], [0.94, -0.98], [1.02, -1.12],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  return new THREE.LatheGeometry(profile, 64)
}

const HALO_COUNT = 520

function makeHaloGeometry() {
  const g = new THREE.BufferGeometry()
  const radius = new Float32Array(HALO_COUNT)
  const phase = new Float32Array(HALO_COUNT)
  const speed = new Float32Array(HALO_COUNT)
  const height = new Float32Array(HALO_COUNT)
  const mix = new Float32Array(HALO_COUNT)
  // Deterministic pseudo-random layout (stable between mounts).
  let s = 7
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646 }
  for (let i = 0; i < HALO_COUNT; i += 1) {
    radius[i] = 0.9 + rnd() * 0.75
    phase[i] = rnd() * Math.PI * 2
    speed[i] = (0.18 + rnd() * 0.35) * (rnd() > 0.5 ? 1 : -1)
    height[i] = -0.6 + rnd() * 2.0
    mix[i] = rnd()
  }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(HALO_COUNT * 3), 3))
  g.setAttribute('aRadius', new THREE.BufferAttribute(radius, 1))
  g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))
  g.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1))
  g.setAttribute('aHeight', new THREE.BufferAttribute(height, 1))
  g.setAttribute('aMix', new THREE.BufferAttribute(mix, 1))
  return g
}

/**
 * @param intensity 0..1 presence of the hypothetical adversary
 * @param alert     0..1 warm tint (hypothetical horizon reached on exposed data)
 * @param dormant   true when there is nothing to record (rejected session)
 */
export function GhostFigure({ position = [0, 2.9, -1.4], intensity = 0.8, alert = 0, dormant = false,
  reducedMotion = false, label = true, labelText }) {
  const group = useRef()
  const eyes = useRef([])

  const shroudGeo = useMemo(makeShroudGeometry, [])
  const haloGeo = useMemo(makeHaloGeometry, [])
  useEffect(() => () => { shroudGeo.dispose(); haloGeo.dispose() }, [shroudGeo, haloGeo])

  const shroudUniforms = useMemo(() => ({
    uTime: { value: 0 },
    uIntensity: { value: intensity },
    uAlert: { value: alert },
    // Spectral lavender rim over deep violet, matching the hero artwork.
    uTop: { value: GHOST_COLORS.violet.clone().lerp(new THREE.Color('#ffffff'), 0.3) },
    uBottom: { value: GHOST_COLORS.violetDeep.clone() },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [])
  const haloUniforms = useMemo(() => ({
    uTime: { value: 0 },
    uSize: { value: 0.09 },
    uIntensity: { value: intensity },
    uColorA: { value: GHOST_COLORS.violet.clone() },
    uColorB: { value: GHOST_COLORS.cyan.clone() },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [])

  useFrame(({ clock }, delta) => {
    // Shader time is frozen under reduced motion so nothing moves.
    const t = reducedMotion ? 2.0 : clock.elapsedTime
    const target = dormant ? 0.35 : intensity
    const k = reducedMotion ? 1 : 1 - Math.exp(-3 * delta)
    const su = shroudUniforms
    // Slow, atmospheric motion (Step 32B): cloak noise and hem ripple run at
    // under half their former rate; float 16 s, turn 20 s, eyes breathe 8 s.
    su.uTime.value = t * GHOST_TIME_SCALE
    su.uIntensity.value += (target - su.uIntensity.value) * k
    su.uAlert.value += (alert - su.uAlert.value) * k
    const hu = haloUniforms
    hu.uTime.value = t
    hu.uIntensity.value += (target - hu.uIntensity.value) * k
    if (group.current) {
      group.current.position.y = position[1] + Math.sin((Math.PI * 2 * t) / GHOST_FLOAT_SECONDS) * 0.1
      group.current.rotation.y = Math.sin((Math.PI * 2 * t) / GHOST_TURN_SECONDS) * 0.18
    }
    eyes.current.forEach((m) => {
      if (m) m.material.opacity = (dormant ? 0.4 : 0.8) + Math.sin((Math.PI * 2 * t) / GHOST_EYE_SECONDS) * 0.15
    })
  })

  return (
    <group ref={group} position={position}>
      {/* Hood opening: a deep, face-shaped recess rather than a round void */}
      <mesh position={[0, 0.92, 0.18]} scale={[0.7, 0.95, 0.5]}>
        <sphereGeometry args={[0.36, 24, 24]} />
        <meshBasicMaterial color={GHOST_COLORS.navy} transparent opacity={0.94} depthWrite={false} />
      </mesh>
      {/* Narrow glowing violet eyes, as in the hero artwork (red only when the hypothetical horizon is reached) */}
      {[-0.1, 0.1].map((x, i) => (
        <mesh key={x} ref={(m) => { eyes.current[i] = m }} position={[x, 0.95, 0.38]} scale={[1.3, 0.38, 0.5]}>
          <sphereGeometry args={[0.045, 12, 12]} />
          <meshBasicMaterial color={alert > 0.5 ? '#fca5a5' : '#d9b8ff'} transparent toneMapped={false} />
        </mesh>
      ))}
      <mesh geometry={shroudGeo}>
        <shaderMaterial
          vertexShader={SHROUD_VERT}
          fragmentShader={SHROUD_FRAG}
          uniforms={shroudUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <points geometry={haloGeo} frustumCulled={false}>
        <shaderMaterial
          vertexShader={HALO_VERT}
          fragmentShader={POINT_FRAG}
          uniforms={haloUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
      {label && (
        <ArbitratedLabel id="ghost" priority={2} position={[0, 1.75, 0]}>
          <div aria-hidden="true"
            className="px-3 py-1 rounded border border-dashed border-violet/70 bg-navy/90 text-center whitespace-nowrap"
            style={{ boxShadow: '0 0 18px rgba(155,79,222,0.35)', textShadow: '0 1px 2px rgba(0,0,0,0.9)' }}>
            <div className="text-xs font-bold tracking-widest text-violet-light">QUANTUM GHOST</div>
            <div className="text-[10px] text-gray-100">{labelText || 'Hypothetical future adversary · simulation'}</div>
          </div>
        </ArbitratedLabel>
      )}
    </group>
  )
}

// ─── Harvest stream (tendrils + siphon particles) ─────────────────────────────
const SIPHON_COUNT = 260

export function HarvestStream({ channelCurve, target, hemPoint, active, reducedMotion }) {
  const tendrils = useRef([])
  const level = useRef(0)

  const siphonGeo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const start = new Float32Array(SIPHON_COUNT * 3)
    const phase = new Float32Array(SIPHON_COUNT)
    const speed = new Float32Array(SIPHON_COUNT)
    const mix = new Float32Array(SIPHON_COUNT)
    let s = 11
    const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646 }
    const v = new THREE.Vector3()
    for (let i = 0; i < SIPHON_COUNT; i += 1) {
      channelCurve.getPointAt(0.25 + rnd() * 0.5, v)
      start.set([v.x, v.y, v.z], i * 3)
      phase[i] = rnd()
      speed[i] = 0.25 + rnd() * 0.3
      mix[i] = rnd()
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SIPHON_COUNT * 3), 3))
    g.setAttribute('aStart', new THREE.BufferAttribute(start, 3))
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))
    g.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1))
    g.setAttribute('aMix', new THREE.BufferAttribute(mix, 1))
    return g
  }, [channelCurve])

  const tendrilGeos = useMemo(() => [0.32, 0.5, 0.68].map((u, i) => {
    const end = channelCurve.getPointAt(u)
    const start = new THREE.Vector3(hemPoint[0] + (i - 1) * 0.45, hemPoint[1], hemPoint[2])
    const mid = start.clone().lerp(end, 0.5).add(new THREE.Vector3((i - 1) * 0.35, 0.25, 0.3))
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3([start, mid, end]), 40, 0.025, 6, false)
  }), [channelCurve, hemPoint])

  useEffect(() => () => {
    siphonGeo.dispose()
    tendrilGeos.forEach((g) => g.dispose())
  }, [siphonGeo, tendrilGeos])

  const siphonUniforms = useMemo(() => ({
    uTime: { value: 0 },
    uActive: { value: 0 },
    uSize: { value: 0.07 },
    uTarget: { value: new THREE.Vector3(...target) },
    uColorA: { value: GHOST_COLORS.cyan.clone() },
    uColorB: { value: GHOST_COLORS.violet.clone() },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [])
  useEffect(() => { siphonUniforms.uTarget.value.set(...target) }, [target, siphonUniforms])

  const tendrilUniforms = useMemo(
    () => [0, 1, 2].map(() => ({ uTime: { value: 0 }, uActive: { value: 0 }, uColor: { value: GHOST_COLORS.violet.clone() } })),
    []
  )

  useFrame(({ clock }, delta) => {
    const t = reducedMotion ? 2.0 : clock.elapsedTime
    const goal = active ? 1 : 0
    level.current += (goal - level.current) * (reducedMotion ? 1 : 1 - Math.exp(-4 * delta))
    siphonUniforms.uTime.value = t
    siphonUniforms.uActive.value = level.current
    tendrilUniforms.forEach((u) => { u.uTime.value = t; u.uActive.value = level.current })
    tendrils.current.forEach((m) => { if (m) m.visible = level.current > 0.01 })
  })

  return (
    <group>
      {tendrilGeos.map((g, i) => (
        <mesh key={i} geometry={g} ref={(m) => { tendrils.current[i] = m }} visible={false}>
          <shaderMaterial vertexShader={TENDRIL_VERT} fragmentShader={TENDRIL_FRAG}
            uniforms={tendrilUniforms[i]} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      ))}
      <points geometry={siphonGeo} frustumCulled={false}>
        <shaderMaterial vertexShader={SIPHON_VERT} fragmentShader={POINT_FRAG}
          uniforms={siphonUniforms} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
    </group>
  )
}

// ─── Cipher archive (stored ciphertext shards) ────────────────────────────────
const SHARDS = 40

// "Recorded" is reserved for real TLS evidence; the adversary's copies are
// "harvested" and always hypothetical.
export const ARCHIVE_LOOK = {
  empty: { color: GHOST_COLORS.grey, emissive: 0.1, text: 'archive empty · nothing harvested' },
  confidential: { color: GHOST_COLORS.cyan, emissive: 0.9, text: 'harvested ciphertext · still confidential' },
  expired: { color: GHOST_COLORS.grey, emissive: 0.25, text: 'confidentiality period over · no longer secret' },
  atRisk: { color: GHOST_COLORS.amber, emissive: 1.4, text: 'future outcome: possibly breakable · no decryption performed' },
  shielded: { color: GHOST_COLORS.violet, emissive: 1.0, text: 'also protected by ML-KEM-768 · under current assumptions' },
}

export function CipherArchive({ position = [2.4, 2.4, -1.6], fraction = 0, look = 'empty', reducedMotion }) {
  const mesh = useRef()
  const shield = useRef()
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const layout = useMemo(() => {
    let s = 23
    const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646 }
    return Array.from({ length: SHARDS }, () => {
      const v = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(0.18 + rnd() * 0.42)
      return { p: v, r: rnd() * Math.PI, s: 0.6 + rnd() * 0.8, w: 0.4 + rnd() }
    })
  }, [])
  const style = ARCHIVE_LOOK[look] || ARCHIVE_LOOK.empty
  const target = useMemo(() => new THREE.Color(), [])

  useFrame(({ clock }) => {
    const t = reducedMotion ? 2.0 : clock.elapsedTime
    const m = mesh.current
    if (m) {
      const shown = Math.round(fraction * SHARDS)
      layout.forEach((d, i) => {
        dummy.position.copy(d.p)
        if (look === 'atRisk' && !reducedMotion) dummy.position.multiplyScalar(1 + Math.sin(t * 9 + i) * 0.04)
        dummy.rotation.set(d.r + t * d.w, d.r * 0.5 + t * d.w * 0.7, 0)
        dummy.scale.setScalar(i < shown ? d.s : 0)
        dummy.updateMatrix()
        m.setMatrixAt(i, dummy.matrix)
      })
      m.instanceMatrix.needsUpdate = true
      target.copy(style.color)
      m.material.emissive.copy(target)
      m.material.emissiveIntensity = style.emissive * (look === 'atRisk' ? 0.75 + 0.45 * Math.sin(t * 5) : 1)
      m.rotation.y = t * 0.2
    }
    if (shield.current) {
      shield.current.visible = look === 'shielded'
      const k = 1 + Math.sin(t * 2.2) * 0.035
      shield.current.scale.setScalar(k)
      shield.current.rotation.y = -t * 0.15
      shield.current.rotation.x = t * 0.07
    }
  })

  return (
    <group position={position}>
      <instancedMesh ref={mesh} args={[null, null, SHARDS]} frustumCulled={false}>
        <octahedronGeometry args={[0.085, 0]} />
        <meshStandardMaterial color="#0f172a" emissive={style.color} emissiveIntensity={style.emissive}
          metalness={0.3} roughness={0.35} toneMapped={false} />
      </instancedMesh>
      <group ref={shield} visible={false}>
        <mesh>
          <icosahedronGeometry args={[0.85, 1]} />
          <meshBasicMaterial color="#9B4FDE" wireframe transparent opacity={0.75} toneMapped={false} />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.83, 24, 24]} />
          <meshBasicMaterial color="#7B2FBE" transparent opacity={0.08} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      </group>
      <ArbitratedLabel id="archive" priority={4} position={[0, -1.05, 0]}>
        <div aria-hidden="true"
          className="px-2.5 py-1 rounded border border-dashed border-violet/60 bg-navy/90 text-[10px] text-gray-100 whitespace-nowrap"
          style={{ textShadow: '0 1px 2px rgba(0,0,0,0.9)' }}>
          <span className="text-violet-light font-semibold">Hypothetical · </span>{style.text}
        </div>
      </ArbitratedLabel>
    </group>
  )
}
