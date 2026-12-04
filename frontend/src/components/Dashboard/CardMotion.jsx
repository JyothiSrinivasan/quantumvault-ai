/**
 * Laboratory card motion layers (Step 32).
 *
 * One lightweight, continuously animated SVG foreground per module, drawn
 * over the module's artwork in the module's own identity colour
 * (currentColor = MODULE_HUES). The motifs continue the original procedural
 * card scenes (rings, measurement trace, handshake, neural pulses, spectral
 * motes, packets, containment, radar, sequential gates, hash chain) as
 * transparent overlays that frame the painted subject instead of redrawing it.
 *
 * CSS only (classes qvd-m-*); no canvas, no WebGL. Animations run without
 * hovering, pause when the card section is offscreen or the tab is hidden
 * (.qvd-motion-on), and stop entirely with reduced motion.
 * Decorative: aria-hidden; no text is drawn.
 */

import React from 'react'

const S = { fill: 'none', stroke: 'currentColor' }

const LAYERS = {
  // Cyan encryption rings counter-rotating around the key, with orbiting key particles.
  'crypto-lab': () => (
    <>
      <g className="qvd-m-spin" style={{ '--qvd-dur': '28s' }}>
        <circle cx="200" cy="112" r="104" {...S} strokeWidth="1.2" strokeDasharray="2 7" opacity="0.55" />
      </g>
      <g className="qvd-m-spin is-reverse" style={{ '--qvd-dur': '20s' }}>
        <circle cx="200" cy="112" r="86" {...S} strokeWidth="1" strokeDasharray="14 10" opacity="0.4" />
        {[0, 60, 120, 180, 240, 300].map((a) => (
          <rect key={a} x="196" y="22" width="8" height="8" transform={`rotate(${a} 200 112) rotate(45 200 26)`} fill="currentColor" opacity="0.8" />
        ))}
      </g>
    </>
  ),
  // Electric-blue measurement wave with a scanning cursor.
  benchmarks: () => (
    <>
      <path className="qvd-m-flow" d="M0 208 C 25 190 50 226 75 208 S 125 190 150 208 S 200 226 225 208 S 275 190 300 208 S 350 226 375 208 S 425 190 450 208"
        {...S} strokeWidth="1.6" opacity="0.75" />
      <g className="qvd-m-scan-x"><line x1="0" y1="150" x2="0" y2="236" stroke="currentColor" strokeWidth="1.2" opacity="0.8" /></g>
      {[30, 52, 74].map((x, i) => (
        <rect key={x} className="qvd-m-bar" style={{ animationDelay: `${i * 0.6}s` }} x={x} y="196" width="10" height="34" fill="currentColor" opacity="0.5" />
      ))}
    </>
  ),
  // Teal handshake: pulses meet at the certificate gate and confirm.
  'tls-lab': () => (
    <>
      <line x1="40" y1="122" x2="360" y2="122" stroke="currentColor" strokeWidth="1" strokeDasharray="3 6" opacity="0.4" />
      <circle className="qvd-m-hand-l" cx="40" cy="122" r="4" fill="currentColor" />
      <circle className="qvd-m-hand-r" cx="360" cy="122" r="4" fill="currentColor" />
      <circle className="qvd-m-confirm" cx="200" cy="122" r="22" {...S} strokeWidth="1.6" />
    </>
  ),
  // Violet neural network pulses around the frame.
  agents: () => {
    const n = [[34, 40], [120, 22], [280, 22], [366, 40], [366, 200], [280, 228], [120, 228], [34, 200]]
    return (
      <>
        {n.map(([x, y], i) => {
          const [x2, y2] = n[(i + 1) % n.length]
          return <line key={`l${i}`} className="qvd-m-flow" style={{ animationDelay: `${i * 0.4}s` }} x1={x} y1={y} x2={x2} y2={y2}
            stroke="currentColor" strokeWidth="1" strokeDasharray="4 8" opacity="0.55" />
        })}
        {n.map(([x, y], i) => (
          <circle key={`n${i}`} className="qvd-m-pulse" style={{ animationDelay: `${i * 0.35}s` }} cx={x} cy={y} r="3.5" fill="currentColor" />
        ))}
      </>
    )
  },
  // Purple-magenta spectral motes rising off the figure; slow wisps.
  hndl: () => (
    <>
      {Array.from({ length: 12 }, (_, i) => (
        <circle key={i} className="qvd-m-rise" style={{ animationDelay: `${(i * 0.53).toFixed(2)}s`, '--qvd-dx': `${(i % 3) * 8 - 6}px` }}
          cx={210 + ((i * 37) % 120)} cy={230 - ((i * 19) % 30)} r={1.2 + (i % 3) * 0.7} fill="currentColor" />
      ))}
      <path className="qvd-m-flow is-slow" d="M150 240 C 190 200 170 160 220 130 S 300 90 330 40" {...S} strokeWidth="1.4" strokeDasharray="10 16" opacity="0.5" />
    </>
  ),
  // Indigo packets travelling between network nodes.
  network: () => {
    const links = [[[40, 60], [150, 30]], [[150, 30], [260, 40]], [[260, 40], [360, 80]], [[40, 200], [170, 226]], [[170, 226], [360, 190]]]
    return (
      <>
        {links.map(([[x1, y1], [x2, y2]], i) => (
          <g key={i}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor" strokeWidth="1" opacity="0.4" />
            <circle cx={x1} cy={y1} r="3" fill="currentColor" opacity="0.8" />
            <circle className="qvd-m-packet" style={{ '--qvd-dx': `${x2 - x1}px`, '--qvd-dy': `${y2 - y1}px`, animationDelay: `${i * 0.7}s` }}
              cx={x1} cy={y1} r="2.6" fill="#fff" />
          </g>
        ))}
      </>
    )
  },
  // Orange containment field: pulsing ring, scanning line, corner brackets.
  'security-lab': () => (
    <>
      <circle className="qvd-m-contain" cx="200" cy="118" r="70" {...S} strokeWidth="1.4" />
      <g className="qvd-m-scan-y"><line x1="110" y1="0" x2="290" y2="0" stroke="currentColor" strokeWidth="1.2" opacity="0.8" /></g>
      {[[24, 24, 1, 1], [376, 24, -1, 1], [24, 226, 1, -1], [376, 226, -1, -1]].map(([x, y, sx, sy]) => (
        <path key={`${x}${y}`} d={`M${x} ${y + sy * 18} V${y} H${x + sx * 18}`} {...S} strokeWidth="2" opacity="0.7" />
      ))}
    </>
  ),
  // Emerald radar sweep and checkpoint blips.
  monitor: () => (
    <g transform="translate(330 70)">
      <circle r="46" {...S} strokeWidth="1" opacity="0.45" />
      <circle r="28" {...S} strokeWidth="1" opacity="0.35" />
      <g className="qvd-m-sweep">
        <path d="M0 0 L46 0 A46 46 0 0 0 32.5 -32.5 Z" fill="currentColor" opacity="0.3" />
        <line x1="0" y1="0" x2="46" y2="0" stroke="currentColor" strokeWidth="1.4" />
      </g>
      {[[18, -20], [-26, 12], [8, 30]].map(([x, y], i) => (
        <circle key={i} className="qvd-m-pulse" style={{ animationDelay: `${i * 0.9}s` }} cx={x} cy={y} r="2.6" fill="currentColor" />
      ))}
    </g>
  ),
  // Amber gates lighting in sequence (Discover → Report).
  migration: () => (
    <>
      {Array.from({ length: 6 }, (_, i) => (
        <path key={i} className="qvd-m-gate" style={{ animationDelay: `${i * 0.5}s` }}
          d={`M${48 + i * 60} 236 V214 A16 16 0 0 1 ${80 + i * 60} 214 V236`} {...S} strokeWidth="2.2" />
      ))}
      <line x1="40" y1="242" x2="360" y2="242" stroke="currentColor" strokeWidth="1" opacity="0.35" />
    </>
  ),
  // Golden evidence scan and a hash chain sealing link by link.
  reports: () => (
    <>
      <g className="qvd-m-scan-y is-slow"><rect x="0" y="-2" width="400" height="3" fill="currentColor" opacity="0.55" /></g>
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={i} className="qvd-m-gate" style={{ animationDelay: `${i * 0.4}s` }} x={30 + i * 34} y="226" width="26" height="11" rx="5.5" {...S} strokeWidth="1.6" />
      ))}
      {[[330, 40], [352, 70], [312, 86]].map(([x, y], i) => (
        <path key={i} className="qvd-m-pulse" style={{ animationDelay: `${i * 0.8}s` }} d={`M${x} ${y - 5} L${x + 1.5} ${y - 1.5} L${x + 5} ${y} L${x + 1.5} ${y + 1.5} L${x} ${y + 5} L${x - 1.5} ${y + 1.5} L${x - 5} ${y} L${x - 1.5} ${y - 1.5} Z`} fill="currentColor" />
      ))}
    </>
  ),
}

export const CARD_MOTION_IDS = Object.keys(LAYERS)

export default function CardMotion({ moduleId }) {
  const Layer = LAYERS[moduleId]
  if (!Layer) return null
  return (
    <svg viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice" className="qvd-cardfx" aria-hidden="true" focusable="false">
      <Layer />
    </svg>
  )
}
