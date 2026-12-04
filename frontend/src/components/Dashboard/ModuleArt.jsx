/**
 * Module key art (Step 32).
 *
 * Layer 1: installed raster key art (asset slot "module-<id>"), or a
 *          procedural scene unique to the module: lit backdrop, film grain,
 *          perspective floor and a detailed motif.
 * Layer 2: animated foreground elements (classes qvd-a-*), which move on
 *          hover / focus and stay still with reduced motion.
 *
 * Decorative: the card text carries the meaning, so everything is
 * aria-hidden. No text, numbers or equations are drawn.
 */

import React from 'react'

import ArtImage from './ArtImage.jsx'
import CardMotion from './CardMotion.jsx'

const HUES = {
  cyan: { key: '#00D9FF', deep: '#04324a', mid: '#0b5f7a' },
  violet: { key: '#A855F7', deep: '#2a0f4d', mid: '#5b2a9a' },
  green: { key: '#22C55E', deep: '#06301d', mid: '#12603a' },
  amber: { key: '#F59E0B', deep: '#3a2306', mid: '#7a4a0c' },
}

function Backdrop({ id, hue, light = [70, 30] }) {
  const h = HUES[hue]
  return (
    <>
      <defs>
        <radialGradient id={`${id}-key`} cx={`${light[0]}%`} cy={`${light[1]}%`} r="75%">
          <stop offset="0%" stopColor={h.mid} stopOpacity="0.95" />
          <stop offset="55%" stopColor={h.deep} stopOpacity="0.9" />
          <stop offset="100%" stopColor="#060914" />
        </radialGradient>
        <linearGradient id={`${id}-floor`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={h.key} stopOpacity="0" />
          <stop offset="100%" stopColor={h.key} stopOpacity="0.18" />
        </linearGradient>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0%" stopColor={h.key} stopOpacity="0.6" />
          <stop offset="100%" stopColor={h.key} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="400" height="250" fill={`url(#${id}-key)`} />
      {/* Perspective floor towards a vanishing point at (200, 150) */}
      <g stroke={h.key} strokeOpacity="0.12" strokeWidth="0.8">
        {[-260, -170, -90, -30, 30, 90, 170, 260].map((dx) => <line key={dx} x1={200} y1={150} x2={200 + dx * 1.6} y2={250} />)}
        {[160, 172, 188, 210, 240].map((y) => <line key={y} x1={0} y1={y} x2={400} y2={y} />)}
      </g>
      <rect y="150" width="400" height="100" fill={`url(#${id}-floor)`} />
    </>
  )
}

// Film grain is a static CSS overlay (.qvd-art::after) so animated motifs
// never force an SVG filter to re-run.
function Overlay() {
  return <rect width="400" height="250" fill="url(#qvd-art-vignette)" />
}

// ─── Motifs ──────────────────────────────────────────────────────────────────

const M = {
  'crypto-lab': (id, c) => (
    <g>
      {[0, 1, 2, 3].map((r) => Array.from({ length: 11 }, (_, i) => (
        <circle key={`${r}-${i}`} className={(i + r) % 3 === 0 ? 'qvd-a-twinkle' : undefined}
          style={{ animationDelay: `${(i * 0.17 + r * 0.3).toFixed(2)}s` }}
          cx={60 + i * 28 + r * 6} cy={190 - r * 14} r={2.2 - r * 0.35} fill={c.key} fillOpacity={0.55 - r * 0.1} />
      )))}
      <ellipse cx="200" cy="182" rx="110" ry="18" fill={`url(#${id}-glow)`} />
      <g className="qvd-a-float">
        <circle cx="150" cy="118" r="34" fill="none" stroke="#d7f7ff" strokeWidth="7" strokeOpacity="0.9" />
        <circle cx="150" cy="118" r="34" fill="none" stroke={c.key} strokeWidth="2" />
        <polygon points="150,98 167,108 167,128 150,138 133,128 133,108" fill="none" stroke={c.key} strokeWidth="2" />
        <rect x="183" y="113" width="120" height="11" rx="3" fill="#bfefff" fillOpacity="0.85" />
        {[0, 1, 2, 3].map((i) => <rect key={i} x={238 + i * 16} y="124" width="9" height={10 + (i % 2) * 7} fill="#bfefff" fillOpacity="0.85" />)}
      </g>
    </g>
  ),
  benchmarks: (id, c) => (
    <g>
      <rect x="40" y="40" width="320" height="110" rx="10" fill="#020812" fillOpacity="0.55" stroke={c.key} strokeOpacity="0.3" />
      <polyline className="qvd-a-trace" points="50,110 80,108 100,80 115,124 135,92 160,104 190,70 215,118 240,96 270,100 300,74 330,106 350,98"
        fill="none" stroke={c.key} strokeWidth="2" />
      {[100, 200, 300].map((x, i) => (
        <g key={x} transform={`translate(${x} 196)`}>
          <circle r="30" fill="#04121e" stroke={c.key} strokeOpacity="0.6" />
          {Array.from({ length: 9 }, (_, k) => {
            const a = Math.PI * (0.85 + (k / 8) * 1.3)
            return <line key={k} x1={Math.cos(a) * 22} y1={Math.sin(a) * 22} x2={Math.cos(a) * 27} y2={Math.sin(a) * 27} stroke={c.key} strokeOpacity="0.7" />
          })}
          <line className="qvd-a-needle" style={{ animationDelay: `${i * 0.4}s` }} x1="0" y1="0" x2="0" y2="-22" stroke="#e6fbff" strokeWidth="2" strokeLinecap="round" />
          <circle r="3" fill="#e6fbff" />
        </g>
      ))}
    </g>
  ),
  'tls-lab': (id, c) => (
    <g>
      {[60, 300].map((x) => (
        <g key={x}>
          <rect x={x} y="60" width="40" height="125" rx="4" fill="#06121f" stroke={c.key} strokeOpacity="0.5" />
          {Array.from({ length: 8 }, (_, i) => <rect key={i} x={x + 8} y={72 + i * 13} width="24" height="3" fill={c.key} fillOpacity={i % 3 ? 0.35 : 0.8} />)}
        </g>
      ))}
      <line x1="100" y1="122" x2="300" y2="122" stroke={c.key} strokeWidth="6" strokeOpacity="0.18" />
      <line x1="100" y1="122" x2="300" y2="122" stroke={c.key} strokeWidth="1.5" />
      <g transform="translate(200 122)">
        <circle r="30" fill="#041420" stroke={c.key} strokeWidth="2" />
        <path d="M0 -17 L13 -11 V2 C13 11 6 16 0 19 C-6 16 -13 11 -13 2 V-11 Z" fill="none" stroke="#d9f8ff" strokeWidth="2" />
        <path d="M-6 1 L-1 6 L7 -4" fill="none" stroke="#d9f8ff" strokeWidth="2" />
      </g>
      {[0, 1, 2].map((i) => (
        <circle key={i} className="qvd-a-travel" style={{ animationDelay: `${i * 0.7}s` }} cx="100" cy="122" r="3.5" fill="#e8fcff" />
      ))}
    </g>
  ),
  agents: (id, c) => {
    const pods = [[95, 80], [305, 80], [95, 175], [305, 175]]
    return (
      <g>
        <ellipse cx="200" cy="135" rx="62" ry="22" fill="#12062a" stroke={c.key} strokeOpacity="0.6" />
        <ellipse cx="200" cy="130" rx="56" ry="18" fill={`url(#${id}-glow)`} />
        {pods.map(([x, y], i) => (
          <g key={i}>
            <line className="qvd-a-beam" style={{ animationDelay: `${i * 0.35}s` }} x1={x} y1={y} x2="200" y2="130" stroke={c.key} strokeWidth="1.5" strokeOpacity="0.7" />
            <polygon points={`${x},${y - 22} ${x + 19},${y - 11} ${x + 19},${y + 11} ${x},${y + 22} ${x - 19},${y + 11} ${x - 19},${y - 11}`}
              fill="#14072b" stroke={c.key} strokeWidth="1.5" />
            <circle cx={x} cy={y} r="6" fill="#e9dcff" fillOpacity="0.85" />
          </g>
        ))}
        <circle className="qvd-a-pulse" cx="200" cy="130" r="7" fill="#f2e9ff" />
      </g>
    )
  },
  hndl: (id, c) => (
    <g>
      <path d="M120 70 C120 40 175 40 175 70 L182 190 L168 178 L156 192 L144 178 L132 192 L120 178 L110 190 Z"
        fill="url(#qvd-ghost-fill)" stroke="#d8c8ff" strokeOpacity="0.35" />
      <ellipse cx="148" cy="78" rx="15" ry="11" fill="#06030f" />
      <circle cx="142" cy="78" r="2" fill="#efe6ff" /><circle cx="154" cy="78" r="2" fill="#efe6ff" />
      {Array.from({ length: 14 }, (_, i) => (
        <circle key={i} className="qvd-a-rise" style={{ animationDelay: `${(i * 0.29).toFixed(2)}s` }}
          cx={118 + (i * 37) % 64} cy={185 - (i * 23) % 40} r={1.2 + (i % 3) * 0.6} fill="#cbb6ff" fillOpacity="0.7" />
      ))}
      {[0, 1, 2].map((i) => (
        <rect key={i} x={262} y={108 + i * 26} width="70" height="20" rx="10" fill="#140a2c" stroke={c.key} strokeOpacity="0.7" />
      ))}
      <path d="M182 120 C215 112 235 120 262 118" fill="none" stroke={c.key} strokeOpacity="0.5" strokeDasharray="3 5" className="qvd-a-dash" />
    </g>
  ),
  network: (id, c) => {
    const nodes = [[200, 60], [140, 85], [260, 85], [110, 130], [200, 120], [290, 130], [150, 165], [250, 165]]
    const links = [[0, 1], [0, 2], [1, 3], [1, 4], [2, 4], [2, 5], [3, 6], [4, 6], [4, 7], [5, 7], [6, 7]]
    return (
      <g>
        <ellipse cx="200" cy="205" rx="95" ry="14" fill="#04140c" stroke={c.key} strokeOpacity="0.5" />
        <g className="qvd-a-spin-slow">
          <ellipse cx="200" cy="115" rx="120" ry="30" fill="none" stroke={c.key} strokeOpacity="0.25" strokeDasharray="2 6" />
        </g>
        {links.map(([a, b]) => <line key={`${a}-${b}`} x1={nodes[a][0]} y1={nodes[a][1]} x2={nodes[b][0]} y2={nodes[b][1]} stroke={c.key} strokeOpacity="0.55" />)}
        {nodes.map(([x, y], i) => (
          <circle key={i} className={i % 2 ? 'qvd-a-twinkle' : undefined} style={{ animationDelay: `${i * 0.2}s` }}
            cx={x} cy={y} r={i === 4 ? 7 : 4.5} fill="#dcffe9" stroke={c.key} strokeWidth="1.5" />
        ))}
      </g>
    )
  },
  'security-lab': (id, c) => (
    <g>
      <ellipse cx="200" cy="62" rx="70" ry="12" fill="#03140b" stroke={c.key} strokeOpacity="0.6" />
      <rect x="130" y="62" width="140" height="125" fill={c.key} fillOpacity="0.05" stroke={c.key} strokeOpacity="0.35" />
      <ellipse cx="200" cy="187" rx="70" ry="12" fill="#03140b" stroke={c.key} strokeOpacity="0.6" />
      {Array.from({ length: 36 }, (_, i) => {
        const x = 148 + (i % 6) * 18
        const y = 82 + Math.floor(i / 6) * 16
        const flipped = i === 15
        return <rect key={i} className={flipped ? 'qvd-a-flash' : undefined} x={x} y={y} width="10" height="10" rx="2"
          fill={flipped ? '#F59E0B' : '#c9ffd9'} fillOpacity={flipped ? 0.95 : (i * 7) % 3 === 0 ? 0.7 : 0.22} />
      })}
      <line x1="120" y1="62" x2="120" y2="187" stroke={c.key} strokeOpacity="0.25" />
      <line x1="280" y1="62" x2="280" y2="187" stroke={c.key} strokeOpacity="0.25" />
    </g>
  ),
  monitor: (id, c) => (
    <g transform="translate(200 125)">
      {[90, 66, 42, 18].map((r) => <circle key={r} r={r} fill="none" stroke={c.key} strokeOpacity={0.15 + (90 - r) / 400} />)}
      <line x1="-95" y1="0" x2="95" y2="0" stroke={c.key} strokeOpacity="0.15" />
      <line x1="0" y1="-95" x2="0" y2="95" stroke={c.key} strokeOpacity="0.15" />
      <g className="qvd-a-spin">
        <path d="M0 0 L90 0 A90 90 0 0 0 63.6 -63.6 Z" fill={c.key} fillOpacity="0.18" />
        <line x1="0" y1="0" x2="90" y2="0" stroke="#d8ffe6" strokeWidth="1.5" />
      </g>
      {[[40, -30], [-55, 20], [20, 58], [-25, -62]].map(([x, y], i) => (
        <g key={i}>
          <circle className="qvd-a-pulse" style={{ animationDelay: `${i * 0.5}s` }} cx={x} cy={y} r="4" fill={i === 1 ? '#F59E0B' : '#c9ffd9'} />
          <circle cx={x} cy={y} r="9" fill="none" stroke={c.key} strokeOpacity="0.4" />
        </g>
      ))}
    </g>
  ),
  migration: (id, c) => (
    <g>
      {Array.from({ length: 6 }, (_, i) => {
        const s = 1 - i * 0.14
        const w = 150 * s
        const h = 150 * s
        const y = 200 - h
        const col = i < 2 ? '#00D9FF' : i < 4 ? '#7C8CFF' : '#A855F7'
        return (
          <path key={i} d={`M${200 - w / 2} 200 V${y + w / 2} A${w / 2} ${w / 2} 0 0 1 ${200 + w / 2} ${y + w / 2} V200`}
            fill="none" stroke={col} strokeWidth={3 * s + 0.5} strokeOpacity={0.85 - i * 0.08} />
        )
      })}
      <path d="M200 250 L200 160" stroke={c.key} strokeOpacity="0.35" strokeWidth="2" strokeDasharray="4 6" className="qvd-a-dash" />
      <circle className="qvd-a-advance" cx="200" cy="240" r="5" fill="#fff3d6" />
    </g>
  ),
  reports: (id, c) => (
    <g>
      <path d="M250 30 L215 120 L330 120 Z" fill={c.key} opacity="0.12" />
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(${130 + i * 10} ${80 + i * 14}) rotate(${-6 + i * 4})`}>
          <rect width="120" height="80" rx="4" fill={i === 2 ? '#1b1206' : '#140d05'} stroke={c.key} strokeOpacity={0.35 + i * 0.2} />
          {i === 2 && [14, 26, 38, 50].map((y) => <rect key={y} x="12" y={y} width={y === 50 ? 50 : 90} height="4" rx="2" fill="#ffe7b8" fillOpacity="0.35" />)}
        </g>
      ))}
      <g>
        {Array.from({ length: 6 }, (_, i) => (
          <rect key={i} className="qvd-a-chain" style={{ animationDelay: `${i * 0.18}s` }} x={110 + i * 30} y="196" width="24" height="12" rx="6"
            fill="none" stroke={c.key} strokeWidth="2" />
        ))}
      </g>
      <circle className="qvd-a-pulse" cx="275" cy="168" r="13" fill="#2a1a05" stroke="#ffd58a" strokeWidth="2" />
      <path d="M269 168 L273 172 L281 163" fill="none" stroke="#ffd58a" strokeWidth="2" />
    </g>
  ),
}

const LIGHT = {
  'crypto-lab': [30, 20], benchmarks: [50, 15], 'tls-lab': [50, 40], agents: [50, 45], hndl: [35, 30],
  network: [50, 35], 'security-lab': [50, 50], monitor: [50, 50], migration: [50, 60], reports: [65, 15],
}

export function ProceduralArt({ moduleId, accent }) {
  const id = `qvd-art-${moduleId}`
  const motif = M[moduleId]
  return (
    <svg viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice" className="qvd-art-svg" aria-hidden="true" focusable="false">
      <Backdrop id={id} hue={accent} light={LIGHT[moduleId]} />
      {motif ? motif(id, HUES[accent]) : null}
      <Overlay />
    </svg>
  )
}

/** Shared gradients referenced by every procedural scene (render once per page). */
export function ArtDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="qvd-art-vignette" cx="50%" cy="45%" r="75%">
          <stop offset="60%" stopColor="#000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000" stopOpacity="0.55" />
        </radialGradient>
        <linearGradient id="qvd-ghost-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#c4b5fd" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#4c1d95" stopOpacity="0.05" />
        </linearGradient>
      </defs>
    </svg>
  )
}

export const ART_MOTIFS = Object.keys(M)

export default function ModuleArt({ manifest, moduleId, accent }) {
  return (
    <div className="qvd-art" aria-hidden="true">
      <ArtImage manifest={manifest} id={`module-${moduleId}`} sizes="(min-width: 1200px) 400px, (min-width: 640px) 50vw, 100vw"
        className="qvd-art-fill" fallback={<ProceduralArt moduleId={moduleId} accent={accent} />} />
      {/* Continuous motion layer in the module's identity colour (CardMotion.jsx). */}
      <CardMotion moduleId={moduleId} />
      {/* Hover / focus extras: a light sweep and rising motes. */}
      <span className={`qvd-art-sheen qvd-sheen-${accent}`} />
      <span className={`qvd-art-motes qvd-sheen-${accent}`} />
    </div>
  )
}
