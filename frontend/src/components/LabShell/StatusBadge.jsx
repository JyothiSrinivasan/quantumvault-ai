/** Shared outcome badge (Step 32B). Kinds and tones: labTheme.OUTCOMES. */

import React from 'react'
import { AlertTriangle, CheckCircle2, CircleDashed, ShieldCheck, XCircle } from 'lucide-react'

import { outcomeMeta } from './labTheme.js'

const ICONS = { verified: CheckCircle2, defended: ShieldCheck, rejected: XCircle, failed: XCircle, warning: AlertTriangle, pending: CircleDashed }

export default function StatusBadge({ kind, children }) {
  const meta = outcomeMeta(kind)
  const Icon = ICONS[kind] || CircleDashed
  return (
    <span className={`qvx-status qvx-tone-${meta.tone}`}>
      <Icon size={13} aria-hidden="true" /> {children || meta.label}
    </span>
  )
}
