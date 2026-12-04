/**
 * Interactive present-to-future HNDL timeline (task 6.2).
 *
 * Bars and markers come from the scenario parameters and, once assessed,
 * the backend timeline. Clicking or using the arrow keys moves the year
 * cursor. Hypothetical elements are drawn dashed and labelled as such.
 */

import React, { useRef } from 'react'

const W = 760
const H = 230
const L = 54
const R = 24
const AXIS_Y = 192

const KIND_STYLE = {
  EVIDENCE: { color: '#34d399', dash: null, tag: 'evidence' },
  HYPOTHETICAL: { color: '#c084fc', dash: '5 4', tag: 'hypothetical' },
  PARAMETER: { color: '#94a3b8', dash: null, tag: 'parameter' },
  NOT_APPLICABLE: { color: '#64748b', dash: '2 4', tag: 'not applicable' },
}

export default function HndlTimeline({ s, markers, year, onYear, exposure }) {
  const ref = useRef(null)
  const span = Math.max(s.endYear, 1)
  const X = (y) => L + (Math.min(Math.max(y, 0), span) / span) * (W - L - R)

  const pick = (clientX) => {
    const svg = ref.current
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    const vx = ((clientX - rect.left) / rect.width) * W
    const y = ((vx - L) / (W - L - R)) * span
    onYear(Math.round(Math.min(Math.max(y, 0), span) * 10) / 10)
  }

  const onKey = (e) => {
    if (e.key === 'ArrowRight') { onYear(Math.min(span, Math.round(year) + 1)); e.preventDefault() }
    if (e.key === 'ArrowLeft') { onYear(Math.max(0, Math.round(year) - 1)); e.preventDefault() }
    if (e.key === 'Home') { onYear(0); e.preventDefault() }
    if (e.key === 'End') { onYear(span); e.preventDefault() }
  }

  const ticks = []
  const step = span > 40 ? 10 : span > 20 ? 5 : 2
  for (let y = 0; y <= span; y += step) ticks.push(y)

  const exposedBand = s.sessionEstablished && exposure === 'EXPOSED_BEFORE_EXPIRY'
  const moscaHolds = s.x + s.y > s.z

  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-auto cursor-crosshair select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-qv rounded-lg"
      role="slider"
      tabIndex={0}
      aria-label="Timeline year"
      aria-valuemin={0}
      aria-valuemax={span}
      aria-valuenow={Math.round(year * 10) / 10}
      aria-valuetext={`Year ${Math.round(year)} from today`}
      onKeyDown={onKey}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); pick(e.clientX) }}
      onPointerMove={(e) => { if (e.buttons === 1) pick(e.clientX) }}
    >
      {/* Rows */}
      <text x="8" y="40" fill="#94a3b8" fontSize="10">Data</text>
      <text x="8" y="80" fill="#94a3b8" fontSize="10">Migration</text>
      <text x="8" y="120" fill="#94a3b8" fontSize="10">Mosca</text>

      {/* Confidentiality period of data recorded today */}
      <rect x={X(0)} y="28" width={Math.max(X(s.x) - X(0), 2)} height="18" rx="4"
        fill={s.sessionEstablished ? '#00D4FF' : '#475569'} opacity="0.28" />
      <text x={X(0) + 6} y="41" fill="#e2e8f0" fontSize="10">
        {s.sessionEstablished
          ? `Harvested today (hypothetical) · confidential ${s.x} y`
          : 'Connection rejected · no application data exchanged'}
      </text>
      {exposedBand && (
        <rect x={X(s.z)} y="28" width={Math.max(X(s.x) - X(s.z), 2)} height="18" rx="4"
          fill="#fbbf24" opacity="0.45" className="qvl-pulse" />
      )}

      {/* Migration window and the confidentiality of the last classical traffic */}
      <rect x={X(0)} y="68" width={Math.max(X(s.y) - X(0), 2)} height="18" rx="4" fill="#9B4FDE" opacity="0.35" />
      <text x={X(0) + 6} y="81" fill="#e2e8f0" fontSize="10">Migration {s.y} y</text>
      <rect x={X(s.y)} y="108" width={Math.max(X(s.x + s.y) - X(s.y), 2)} height="18" rx="4"
        fill={moscaHolds ? '#fbbf24' : '#34d399'} opacity="0.3" />
      <text x={Math.min(X(s.y) + 6, W - 260)} y="121" fill="#e2e8f0" fontSize="10">
        Last classical traffic confidential until year {s.x + s.y}
      </text>

      {/* Hypothetical horizon */}
      <line x1={X(s.z)} x2={X(s.z)} y1="14" y2={AXIS_Y} stroke="#c084fc" strokeWidth="2" strokeDasharray="6 5" />
      <text x={X(s.z)} y="12" textAnchor="middle" fill="#d8b4fe" fontSize="10" fontWeight="700">
        Hypothetical CRQC · year {s.z}
      </text>

      {/* Axis */}
      <line x1={L} x2={W - R} y1={AXIS_Y} y2={AXIS_Y} stroke="#334155" strokeWidth="1.5" />
      {ticks.map((t) => (
        <g key={t}>
          <line x1={X(t)} x2={X(t)} y1={AXIS_Y} y2={AXIS_Y + 5} stroke="#475569" />
          <text x={X(t)} y={AXIS_Y + 17} textAnchor="middle" fill="#94a3b8" fontSize="9.5">{t === 0 ? 'today' : `+${t}`}</text>
        </g>
      ))}

      {/* Markers */}
      {markers.map((m, i) => {
        const st = KIND_STYLE[m.kind] || KIND_STYLE.PARAMETER
        const x = X(m.year)
        const lift = 140 + (i % 3) * 14
        return (
          <g key={m.id}>
            <line x1={x} x2={x} y1={lift + 4} y2={AXIS_Y} stroke={st.color} strokeDasharray={st.dash || undefined} />
            <circle cx={x} cy={AXIS_Y} r="5" fill="#0A0E1A" stroke={st.color} strokeWidth="2" />
            <title>{`${m.label} (${st.tag}, year ${m.year})`}</title>
          </g>
        )
      })}

      {/* Cursor */}
      <line x1={X(year)} x2={X(year)} y1="20" y2={AXIS_Y} stroke="#00D4FF" strokeWidth="2" />
      <circle cx={X(year)} cy={AXIS_Y} r="7" fill="#00D4FF" />
      <text x={Math.min(Math.max(X(year), L + 20), W - R - 20)} y={AXIS_Y + 32} textAnchor="middle" fill="#67e8f9" fontSize="10" fontWeight="700">
        year {Math.round(year * 10) / 10}
      </text>
    </svg>
  )
}
