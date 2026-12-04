/**
 * Static SVG rendition of the quantum vault (Step 32). Used when WebGL is
 * unavailable, motion is reduced, data saving is on, the device is low
 * power, while the 3D scene loads, or after a WebGL context loss.
 * Conceptual visualization only.
 */

import React from 'react'

const CYAN = '#00D9FF'
const VIOLET = '#A855F7'
const HYBRID = '#7C8CFF'

function lattice() {
  const lines = []
  for (let i = 0; i <= 10; i += 1) {
    const p = 40 + i * 52
    lines.push(<line key={`v${i}`} x1={p} y1={20} x2={p} y2={540} />)
    lines.push(<line key={`h${i}`} x1={40} y1={20 + i * 52} x2={560} y2={20 + i * 52} />)
  }
  return lines
}

function spiral(side) {
  // Inbound strand from x = 300 ± 300 to the core at (300, 280).
  const pts = []
  for (let i = 0; i <= 60; i += 1) {
    const t = i / 60
    const x = 300 + side * 290 * (1 - t)
    const r = 46 * (1 - t) + 2
    const y = 280 + Math.sin(t * Math.PI * 5 + (side > 0 ? Math.PI : 0)) * r - side * 40 * (1 - t)
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`)
  }
  return pts.join(' ')
}

function braid(direction, phase) {
  const pts = []
  for (let i = 0; i <= 40; i += 1) {
    const t = i / 40
    const y = 280 + direction * (62 + t * 160)
    const x = 300 + Math.sin(t * Math.PI * 6 + phase) * (12 + t * 8)
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`)
  }
  return pts.join(' ')
}

function hexagon(cx, cy, r, rot = 0) {
  return Array.from({ length: 6 }, (_, i) => {
    const a = rot + (i / 6) * Math.PI * 2
    return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`
  }).join(' ')
}

export default function HeroPoster() {
  return (
    <svg viewBox="0 0 600 560" className="qvd-poster" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <defs>
        <radialGradient id="qvd-core-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#E9D5FF" stopOpacity="0.9" />
          <stop offset="35%" stopColor={VIOLET} stopOpacity="0.35" />
          <stop offset="100%" stopColor="#090D1B" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="qvd-ghost" cx="50%" cy="35%" r="60%">
          <stop offset="0%" stopColor="#c4b5fd" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#3b1d6e" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="600" height="560" fill="#090D1B" />
      <g stroke={VIOLET} strokeOpacity="0.08" strokeWidth="1">{lattice()}</g>

      {/* Faint Quantum Ghost silhouette */}
      <path d="M455 70 q30 -36 60 0 q10 40 12 120 l-12 -14 l-12 16 l-12 -16 l-12 16 l-12 -16 l-12 14 q2 -80 0 -120 z"
        fill="url(#qvd-ghost)" stroke="#c4b5fd" strokeOpacity="0.12" />

      {/* Orbital rings */}
      <g fill="none" strokeWidth="1.2">
        <ellipse cx="300" cy="280" rx="200" ry="70" stroke={CYAN} strokeOpacity="0.4" transform="rotate(-18 300 280)" />
        <ellipse cx="300" cy="280" rx="225" ry="95" stroke={VIOLET} strokeOpacity="0.38" transform="rotate(24 300 280)" />
        <ellipse cx="300" cy="280" rx="250" ry="60" stroke={HYBRID} strokeOpacity="0.3" transform="rotate(4 300 280)" />
      </g>

      {/* Classical (cyan) and post-quantum (violet) strands converging */}
      <g fill="none" strokeWidth="2.2" strokeLinecap="round">
        <polyline points={spiral(-1)} stroke={CYAN} strokeOpacity="0.85" />
        <polyline points={spiral(1)} stroke={VIOLET} strokeOpacity="0.85" />
        <polyline points={braid(-1, 0)} stroke={CYAN} strokeOpacity="0.7" />
        <polyline points={braid(-1, Math.PI)} stroke={VIOLET} strokeOpacity="0.7" />
        <polyline points={braid(1, 0)} stroke={CYAN} strokeOpacity="0.7" />
        <polyline points={braid(1, Math.PI)} stroke={VIOLET} strokeOpacity="0.7" />
      </g>

      {/* Layered vault core */}
      <circle cx="300" cy="280" r="120" fill="url(#qvd-core-glow)" />
      <circle cx="300" cy="280" r="72" fill="none" stroke={HYBRID} strokeOpacity="0.7" strokeDasharray="3 9" strokeWidth="5" />
      <polygon points={hexagon(300, 280, 56, Math.PI / 6)} fill="none" stroke={CYAN} strokeOpacity="0.6" />
      <polygon points={hexagon(300, 280, 40)} fill="none" stroke={VIOLET} strokeOpacity="0.75" />
      <polygon points={hexagon(300, 280, 22, Math.PI / 6)} fill="#E9D5FF" fillOpacity="0.85" />
    </svg>
  )
}
