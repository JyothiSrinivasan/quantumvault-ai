/**
 * Reports & Evidence Centre hero with an original animated illustration:
 * a report document being scanned, evidence nodes linking into a hash seal.
 * Decorative only (aria-hidden); motion is disabled under reduced motion.
 */

import React from 'react'
import { FileCheck2, Fingerprint, ShieldCheck } from 'lucide-react'

function Illustration() {
  return (
    <svg viewBox="0 0 320 220" className="w-full max-w-[360px] h-auto" aria-hidden="true">
      <defs>
        <linearGradient id="qvr-doc" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1b2140" />
          <stop offset="1" stopColor="#0f1428" />
        </linearGradient>
        <linearGradient id="qvr-beam" x1="0" x2="1">
          <stop offset="0" stopColor="#00D4FF" stopOpacity="0" />
          <stop offset="0.5" stopColor="#00D4FF" stopOpacity="0.9" />
          <stop offset="1" stopColor="#00D4FF" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="qvr-sealglow">
          <stop offset="0" stopColor="#34d399" stopOpacity="0.55" />
          <stop offset="1" stopColor="#34d399" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Evidence nodes and links */}
      {[[34, 40, '#00D4FF'], [26, 112, '#9B4FDE'], [40, 182, '#00D4FF'], [288, 54, '#9B4FDE'], [296, 168, '#00D4FF']]
        .map(([x, y, c], i) => (
          <g key={i}>
            <path d={`M ${x} ${y} C ${x < 160 ? x + 60 : x - 60} ${y}, 160 ${110}, 160 110`}
              fill="none" stroke={c} strokeOpacity="0.55" strokeWidth="1.5" className="qvr-flow" />
            <circle cx={x} cy={y} r="7" fill="#0A0E1A" stroke={c} strokeWidth="2" />
            <circle cx={x} cy={y} r="2.5" fill={c} className="qvr-glow" />
          </g>
        ))}

      {/* Report document */}
      <g transform="translate(104 32)">
        <rect width="112" height="148" rx="10" fill="url(#qvr-doc)" stroke="#9B4FDE" strokeWidth="1.5" />
        <rect x="14" y="16" width="52" height="7" rx="3" fill="#00D4FF" opacity="0.85" />
        {[34, 46, 58, 70, 82, 94, 106].map((y, i) => (
          <rect key={y} x="14" y={y} width={i % 3 === 2 ? 58 : 84} height="4" rx="2" fill="#94a3b8" opacity="0.35" />
        ))}
        <rect x="14" y="118" width="40" height="18" rx="4" fill="none" stroke="#34d399" strokeWidth="1.5" opacity="0.8" />
        <g className="qvr-scanline">
          <rect x="4" y="12" width="104" height="2" fill="url(#qvr-beam)" />
        </g>
      </g>

      {/* Hash seal */}
      <g transform="translate(196 142)">
        <circle r="30" fill="url(#qvr-sealglow)" />
        <g className="qvr-orbit">
          <circle r="24" fill="none" stroke="#00D4FF" strokeOpacity="0.5" strokeDasharray="3 5" />
        </g>
        <g className="qvr-seal">
          <circle r="17" fill="#0A0E1A" stroke="#34d399" strokeWidth="2" />
          <path d="M -7 0 L -2 5 L 8 -6" fill="none" stroke="#34d399" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </g>
        <text y="44" textAnchor="middle" fill="#94a3b8" fontSize="9" fontFamily="monospace">SHA-256</text>
      </g>
    </svg>
  )
}

export default function ReportsHero({ stats }) {
  return (
    <section className="qvr-hero p-5 sm:p-8 mb-6">
      <div className="qvr-grid" />
      <div className="relative grid md:grid-cols-[minmax(0,1fr)_auto] gap-6 items-center">
        <div>
          <p className="text-[11px] tracking-[0.32em] text-violet-light font-semibold">QUANTUMVAULT AI · EVIDENCE COMMAND CENTRE</p>
          <h1 className="text-3xl sm:text-5xl font-extrabold mt-2 leading-tight">
            <span className="qvr-gradient-text">Reports &amp; Evidence</span>
            <span className="text-white"> Centre</span>
          </h1>
          <p className="text-gray-300 text-sm sm:text-base mt-3 max-w-2xl leading-relaxed">
            Compile deterministic, audit-referenced security reports from recorded laboratory
            evidence. Every finding carries its provenance; every report carries a SHA-256
            integrity hash verified by the backend before export.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Stat icon={<FileCheck2 size={14} />} label="Reports in library" value={stats.reports} />
            <Stat icon={<ShieldCheck size={14} />} label="Selected report" value={stats.selected || 'none'} />
            <Stat icon={<Fingerprint size={14} />} label="Integrity" value={stats.integrity} />
          </div>
        </div>
        <div className="justify-self-center"><Illustration /></div>
      </div>
    </section>
  )
}

function Stat({ icon, label, value }) {
  return (
    <div className="px-3 py-2 rounded-xl border border-navy-mid bg-navy/70 text-xs">
      <span className="flex items-center gap-1.5 text-gray-400">{icon}{label}</span>
      <span className="block text-white font-semibold mt-0.5 max-w-[16rem] truncate">{value}</span>
    </div>
  )
}
