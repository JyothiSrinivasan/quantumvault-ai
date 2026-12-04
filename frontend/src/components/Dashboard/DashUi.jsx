/** Small presentational pieces shared by the dashboard sections (Step 32). */

import React from 'react'
import { AlertTriangle, Inbox, Loader2 } from 'lucide-react'

import { SECTION } from './dashboardModel.js'

export function Tone({ tone = 'neutral', children }) {
  return <span className={`qvd-pill qvd-pill-${tone}`}>{children}</span>
}

/**
 * Renders the non-valid states. Returns null for VALID so callers can
 * render their content: `{stateBlock(...) ?? <Content />}`.
 */
export function StateBlock({ state, errors = [], emptyText = 'Nothing recorded yet.', compact = false }) {
  if (state === SECTION.VALID) return null
  if (state === SECTION.LOADING) {
    return (
      <p className={`qvd-state ${compact ? 'is-compact' : ''}`} role="status">
        <Loader2 size={14} className="qvd-spin" aria-hidden="true" /> Loading…
      </p>
    )
  }
  if (state === SECTION.EMPTY) {
    return <p className={`qvd-state ${compact ? 'is-compact' : ''}`}><Inbox size={14} aria-hidden="true" /> {emptyText}</p>
  }
  const list = errors.filter(Boolean)
  return (
    <div className={`qvd-state qvd-state-bad ${compact ? 'is-compact' : ''}`} role="alert">
      <p><AlertTriangle size={14} aria-hidden="true" /> Unavailable</p>
      {list.map((e) => <p key={e.endpoint || e.message} className="qvd-state-detail">{e.message}</p>)}
      {list.length === 0 && <p className="qvd-state-detail">The response could not be validated.</p>}
    </div>
  )
}

export function Source({ children }) {
  return <p className="qvd-source">{children}</p>
}
