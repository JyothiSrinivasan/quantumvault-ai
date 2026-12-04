/**
 * QuantumVault AI — HNDL exposure chamber (Step 32B). Hypothetical.
 *
 * One time axis with the data lifetime (x), the migration window (y), the
 * last classical traffic's lifetime (y → y + x) and the assumed quantum
 * horizon (z), plus the hypothetical archive of harvested ciphertext
 * capsules (exposureModel). Slow, continuous glow only; nothing flashes.
 */

import React, { useMemo } from 'react'

import { ARCHIVE_TEXT, exposureView } from './exposureModel.js'

const CYAN = '#00D9FF'
const VIOLET = '#A855F7'
const MAGENTA = '#D946EF'
const AMBER = '#F59E0B'

function Bar({ y, from, to, color, label, dashed }) {
  return (
    <g>
      <rect x={`${from}%`} y={y} width={`${Math.max(0.5, to - from)}%`} height="14" rx="7" fill={color} fillOpacity={dashed ? 0.12 : 0.28}
        stroke={color} strokeDasharray={dashed ? '5 4' : undefined} />
      <text x={`${from}%`} y={y - 5} fontSize="11" fill="#cbd5e1">{label}</text>
    </g>
  )
}

export default function ExposureChamber({ x, y, z, sessionEstablished, keyEstablishment, exposure }) {
  const v = useMemo(() => exposureView({ x, y, z, sessionEstablished, keyEstablishment, exposure }),
    [x, y, z, sessionEstablished, keyEstablishment, exposure])
  if (!v.valid) return <p className="text-xs text-gray-400">Choose a data profile and parameters to draw the exposure chamber.</p>

  return (
    <div className="qvh-exposure">
      <svg className="qvx-svg" viewBox="0 0 800 210" role="img"
        aria-label={`Hypothetical timeline: data confidential for ${x} years, migration ${y} years, assumed quantum horizon in ${z} years.${v.outlives ? ' Today’s traffic would outlive the horizon.' : ''}${v.mosca ? ' Mosca condition at risk.' : ''}`}>
        <svg x="20" y="0" width="760" height="210" overflow="visible">
          {/* Risk region after the horizon */}
          <rect x={`${v.bars.riskFrom}%`} y="18" width={`${100 - v.bars.riskFrom}%`} height="150" fill={MAGENTA} fillOpacity="0.06" />
          <Bar y={40} from={0} to={v.bars.confidentiality.to} color={CYAN} label={`x · data confidential ${x} y (from today)`} />
          <Bar y={82} from={0} to={v.bars.migration.to} color={AMBER} label={`y · migration ${y} y (still classical)`} />
          <Bar y={124} from={v.bars.lastClassical.from} to={v.bars.lastClassical.to} color={CYAN} dashed label="x after the last classical traffic (y + x)" />
          {/* Hypothetical horizon */}
          <line x1={`${v.bars.horizon}%`} y1="14" x2={`${v.bars.horizon}%`} y2="172" stroke={VIOLET} strokeWidth="2" strokeDasharray="6 5" className="qvh-horizon" />
          <text x={`${v.bars.horizon}%`} y="190" textAnchor="middle" fontSize="11" fill="#d8b4fe">z · hypothetical horizon {z} y</text>
          <text x="0" y="190" fontSize="11" fill="#94a3b8">today</text>
        </svg>
      </svg>

      <div className="qvh-verdicts">
        <span className={`qvx-status ${v.outlives && v.archive === 'sealed' ? 'qvx-tone-bad' : 'qvx-tone-neutral'}`}>
          x {v.outlives ? '>' : '≤'} z · {v.outlives ? 'today’s traffic would outlive the horizon' : 'confidentiality ends by the horizon'}
        </span>
        <span className={`qvx-status ${v.mosca ? 'qvx-tone-warn' : 'qvx-tone-ok'}`}>
          Mosca x + y {v.mosca ? '>' : '≤'} z · {v.mosca ? 'migration risk' : 'not at risk'}
        </span>
      </div>

      <div className={`qvh-archive is-${v.archive}`} aria-label="Hypothetical archive of harvested ciphertext">
        {v.archive === 'none' ? (
          <p className="qvh-archive-empty">No capsules: nothing was harvested.</p>
        ) : (
          <ul>
            {v.capsules.map((c) => (
              <li key={c.i} className={`qvh-capsule is-${c.state}`} style={{ animationDelay: `${c.i * 0.9}s` }}
                title={`Harvested at +${c.harvestedAt.toFixed(1)} y; confidential until +${c.expires.toFixed(1)} y`}>
                <span className="qvh-capsule-core" />
                <span className="qvh-capsule-label">+{c.harvestedAt.toFixed(1)} y</span>
              </li>
            ))}
          </ul>
        )}
        <p className="qvh-archive-note">{ARCHIVE_TEXT[v.archive]}</p>
      </div>
    </div>
  )
}
