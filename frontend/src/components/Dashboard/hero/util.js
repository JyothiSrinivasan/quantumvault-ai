import { useEffect, useMemo } from 'react'
import * as THREE from 'three'

export const PALETTE = {
  navy: '#090D1B',
  cyan: '#00D9FF',
  violet: '#A855F7',
  hybrid: '#7C8CFF',
  steel: '#1a2140',
  steelLight: '#8a93b8',
}

/** Memoised GPU resources that are disposed when they change or unmount. */
export function useDisposable(factory, deps) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const value = useMemo(factory, deps)
  useEffect(() => () => {
    const list = Array.isArray(value) ? value : [value]
    for (const item of list) item?.dispose?.()
  }, [value])
  return value
}

/**
 * GLSL ES 3.0 leaves smoothstep(e0, e1, x) undefined when e0 >= e1, and the
 * hero shaders use falling edges (e.g. the ghost's hem falloff). Most
 * desktop drivers evaluate the formula anyway, but some mobile GPUs do not,
 * which can make particles vanish. Every hero shader therefore gets an
 * explicit smoothstep that is defined for both edge orders.
 */
export const SAFE_SMOOTHSTEP = /* glsl */ `
float qvSmoothstep(float e0, float e1, float x) {
  float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
#define smoothstep qvSmoothstep
`

export function shader({ vertexShader, fragmentShader, uniforms, additive = true, side = THREE.FrontSide }) {
  return new THREE.ShaderMaterial({
    vertexShader: SAFE_SMOOTHSTEP + vertexShader,
    fragmentShader: SAFE_SMOOTHSTEP + fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    side,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  })
}

export const color = (hex) => new THREE.Color(hex)

/** Ring cross-section shape (outer R, inner r) for ExtrudeGeometry. */
export function ringShape(R, r, segments = 128) {
  const s = new THREE.Shape()
  s.absarc(0, 0, R, 0, Math.PI * 2, false)
  const hole = new THREE.Path()
  hole.absarc(0, 0, r, 0, Math.PI * 2, true)
  s.holes.push(hole)
  s.userData = { segments }
  return s
}

export function extrudeRing(R, r, depth, bevel = 0.04, curveSegments = 128) {
  const g = new THREE.ExtrudeGeometry(ringShape(R, r), {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments,
  })
  g.translate(0, 0, -depth / 2)
  return g
}
