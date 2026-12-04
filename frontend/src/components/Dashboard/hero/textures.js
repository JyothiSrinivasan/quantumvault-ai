/**
 * Procedural Canvas2D textures for the vault hero (Step 32). Generated once
 * in the browser (no image files), deterministic (seeded), and disposed by
 * the component that owns them.
 *
 * The dial marks are abstract lattice glyphs (3×3 dot blocks), not text or
 * equations, so nothing in the scene reads as a scientific claim.
 */

import * as THREE from 'three'

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

function canvas(size) {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  return [c, c.getContext('2d')]
}

/**
 * Dial face for a RingGeometry (planar UVs: the canvas circle of radius
 * size/2 equals the ring's outer radius). White marks on transparent.
 */
export function makeDialTexture(size = 1024, innerFrac = 0.7) {
  const [c, g] = canvas(size)
  const R = size / 2
  const rand = rng(32)
  g.translate(R, R)
  g.strokeStyle = 'rgba(255,255,255,0.55)'
  g.lineWidth = 2
  for (const f of [0.985, 0.93, innerFrac + 0.03]) {
    g.beginPath(); g.arc(0, 0, R * f, 0, Math.PI * 2); g.stroke()
  }
  // Graduation ticks.
  for (let i = 0; i < 180; i += 1) {
    const a = (i / 180) * Math.PI * 2
    const long = i % 15 === 0
    const r0 = R * (long ? 0.86 : 0.9)
    g.strokeStyle = `rgba(255,255,255,${long ? 0.85 : 0.4})`
    g.lineWidth = long ? 3 : 1.5
    g.beginPath()
    g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0)
    g.lineTo(Math.cos(a) * R * 0.93, Math.sin(a) * R * 0.93)
    g.stroke()
  }
  // Lattice glyph blocks between the ticks and the inner edge.
  const rGlyph = R * (innerFrac + 0.1)
  for (let k = 0; k < 24; k += 1) {
    const a = (k / 24) * Math.PI * 2 + 0.06
    g.save()
    g.rotate(a)
    g.translate(rGlyph, 0)
    for (let y = -1; y <= 1; y += 1) {
      for (let x = -1; x <= 1; x += 1) {
        const on = rand() > 0.42
        g.fillStyle = on ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.18)'
        g.beginPath(); g.arc(x * 9, y * 9, on ? 3.2 : 2, 0, Math.PI * 2); g.fill()
      }
    }
    g.restore()
  }
  // Two highlighted arc segments.
  g.strokeStyle = 'rgba(255,255,255,0.9)'
  g.lineWidth = 6
  for (const [s, e] of [[0.2, 0.75], [3.4, 3.9]]) {
    g.beginPath(); g.arc(0, 0, R * 0.955, s, e); g.stroke()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/**
 * Radially brushed metal, used as a roughness map on the door. Extrude caps
 * use world-space UVs, so callers set repeat = 1 / (2R) and offset 0.5.
 */
export function makeBrushedTexture(size = 512) {
  const [c, g] = canvas(size)
  const R = size / 2
  const rand = rng(7)
  g.fillStyle = 'rgb(120,120,120)'
  g.fillRect(0, 0, size, size)
  g.translate(R, R)
  for (let i = 0; i < 900; i += 1) {
    const r = rand() * R * 1.42
    const v = 90 + Math.floor(rand() * 90)
    g.strokeStyle = `rgba(${v},${v},${v},${0.12 + rand() * 0.2})`
    g.lineWidth = 0.6 + rand() * 1.4
    const a0 = rand() * Math.PI * 2
    g.beginPath(); g.arc(0, 0, r, a0, a0 + 0.4 + rand() * 2.4); g.stroke()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  return tex
}

/** Soft radial glow for additive sprites (core halo, ghost eyes). */
export function makeGlowTexture(size = 128) {
  const [c, g] = canvas(size)
  const r = size / 2
  const grad = g.createRadialGradient(r, r, 0, r, r, r)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.18, 'rgba(255,255,255,0.65)')
  grad.addColorStop(0.45, 'rgba(255,255,255,0.18)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Vertical panel seams with sparse indicator lights, for the chamber ribs. */
export function makeRibTexture(width = 64, height = 512) {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const g = c.getContext('2d')
  const rand = rng(91)
  g.fillStyle = '#000'
  g.fillRect(0, 0, width, height)
  for (let y = 24; y < height; y += 48 + Math.floor(rand() * 40)) {
    g.fillStyle = 'rgba(255,255,255,0.12)'
    g.fillRect(4, y, width - 8, 1)
    if (rand() > 0.55) {
      g.fillStyle = 'rgba(255,255,255,0.85)'
      g.fillRect(width / 2 - 3, y + 8, 6, 2)
    }
  }
  g.fillStyle = 'rgba(255,255,255,0.5)'
  g.fillRect(width / 2 - 1, 0, 2, height)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}
