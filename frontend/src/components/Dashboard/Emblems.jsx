/**
 * Original SVG emblems for the ten laboratory modules (Step 32).
 * Parts with class qvd-e-spin / qvd-e-dash / qvd-e-pulse / qvd-e-lift
 * animate while the card is hovered or focused (see dashboard.css).
 * Decorative: always aria-hidden.
 */

import React from 'react'

const COLORS = { cyan: '#00D9FF', violet: '#A855F7', green: '#22C55E', amber: '#F59E0B' }

function Frame({ accent, hue, children }) {
  const c = hue || COLORS[accent] || COLORS.cyan
  return (
    <svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true" className="qvd-emblem"
      fill="none" stroke={c} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1" y="1" width="46" height="46" rx="12" stroke={c} strokeOpacity="0.25" fill={c} fillOpacity="0.06" />
      {children}
    </svg>
  )
}

const EMBLEMS = {
  // Key inside a lattice ring.
  crypto: () => (
    <>
      <circle cx="24" cy="24" r="14" strokeOpacity="0.35" strokeDasharray="2 3" className="qvd-e-spin" />
      <circle cx="19" cy="24" r="5" />
      <path d="M24 24h11M31 24v4M34 24v3" />
    </>
  ),
  // Bars with a measured pulse line.
  benchmarks: () => (
    <>
      <path d="M12 35V27M19 35V21M26 35V24M33 35V15" strokeWidth="3" strokeOpacity="0.55" className="qvd-e-lift" />
      <path d="M10 20l7-4 6 5 7-8 8 3" className="qvd-e-dash" />
    </>
  ),
  // Two endpoints joined by a shielded channel.
  tls: () => (
    <>
      <rect x="8" y="18" width="8" height="12" rx="2" />
      <rect x="32" y="18" width="8" height="12" rx="2" />
      <path d="M16 24h16" strokeDasharray="2 3" className="qvd-e-dash" />
      <path d="M24 16l5 2v4c0 4-2.5 6-5 7-2.5-1-5-3-5-7v-4z" fill="#090D1B" />
    </>
  ),
  // Neural nodes converging on one output.
  ai: () => (
    <>
      <path d="M13 15l11 9M13 24h11M13 33l11-9M24 24l11 0" strokeOpacity="0.5" />
      <circle cx="13" cy="15" r="2.5" /><circle cx="13" cy="24" r="2.5" /><circle cx="13" cy="33" r="2.5" />
      <circle cx="24" cy="24" r="3.5" className="qvd-e-pulse" />
      <circle cx="35" cy="24" r="2.5" />
    </>
  ),
  // Ghost silhouette with a tattered hem.
  ghost: () => (
    <>
      <path d="M15 34V21a9 9 0 0118 0v13l-3-2.5-3 2.5-3-2.5-3 2.5-3-2.5z" className="qvd-e-lift" />
      <circle cx="21" cy="22" r="1.3" fill="currentColor" />
      <circle cx="27" cy="22" r="1.3" fill="currentColor" />
    </>
  ),
  // Topology graph.
  network: () => (
    <>
      <path d="M12 16l12 8 12-8M24 24v11M12 16v14l12 5 12-5V16" strokeOpacity="0.5" className="qvd-e-dash" />
      <circle cx="12" cy="16" r="2.5" /><circle cx="36" cy="16" r="2.5" />
      <circle cx="24" cy="24" r="3" /><circle cx="24" cy="35" r="2.5" />
    </>
  ),
  // Flask with a test bubble.
  experiments: () => (
    <>
      <path d="M20 11h8M21 11v9l-8 13a2 2 0 002 3h18a2 2 0 002-3l-8-13v-9" />
      <path d="M16 29h16" strokeOpacity="0.45" />
      <circle cx="22" cy="32" r="1.5" className="qvd-e-pulse" />
      <circle cx="27" cy="30" r="1" className="qvd-e-pulse" />
    </>
  ),
  // Radar sweep.
  monitor: () => (
    <>
      <circle cx="24" cy="24" r="13" strokeOpacity="0.4" />
      <circle cx="24" cy="24" r="7" strokeOpacity="0.4" />
      {/* Pivot at the radar centre (the path's bottom-left corner, 24,24). */}
      <path d="M24 24L33 15" className="qvd-e-spin" style={{ transformOrigin: '0% 100%' }} />
      <circle cx="30" cy="27" r="1.6" fill="currentColor" className="qvd-e-pulse" />
    </>
  ),
  // Path through stages ending at a check.
  migration: () => (
    <>
      <path d="M10 32c6 0 6-14 12-14s6 10 12 10" strokeDasharray="3 3" className="qvd-e-dash" />
      <circle cx="10" cy="32" r="2.5" />
      <circle cx="22" cy="18" r="2.5" />
      <path d="M33 25l3 3 5-6" />
    </>
  ),
  // Document with a hash seal.
  reports: () => (
    <>
      <path d="M15 10h13l6 6v22H15z" />
      <path d="M28 10v6h6M19 20h10M19 25h8" strokeOpacity="0.6" />
      <circle cx="30" cy="33" r="5" fill="#090D1B" className="qvd-e-pulse" />
      <path d="M28 33l1.5 1.5L32 32" />
    </>
  ),
}

export default function Emblem({ kind, accent, hue }) {
  const Body = EMBLEMS[kind] || EMBLEMS.crypto
  return (
    <span className="qvd-emblem-wrap" style={{ color: hue || COLORS[accent] || COLORS.cyan }}>
      <Frame accent={accent} hue={hue}><Body /></Frame>
    </span>
  )
}

export const EMBLEM_KINDS = Object.keys(EMBLEMS)
