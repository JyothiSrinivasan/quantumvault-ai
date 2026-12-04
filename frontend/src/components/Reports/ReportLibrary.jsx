/**
 * Report library: GET /reports, searchable. Selecting a report loads it via
 * GET /reports/{id}, which the backend integrity-checks before returning.
 */

import React, { useMemo, useState } from 'react'
import { Library, Loader2, RefreshCw, Search } from 'lucide-react'

import { CURRENT_SCHEMA, filterReports, statusMeta } from './reportModel.js'
import { Button, Card, Chip, ErrorNote, FOCUS } from '../SecurityLab/ui.jsx'

export default function ReportLibrary({ library, selectedId, onSelect, onRefresh }) {
  const [query, setQuery] = useState('')
  const rows = useMemo(() => filterReports(library.items, query), [library.items, query])

  return (
    <Card title="Report library" icon={<Library size={18} className="text-violet-light" />}
      badge={<Chip tone="gray">{library.items.length} stored</Chip>}>
      <div className="flex gap-2 mb-3">
        <label className="relative flex-1 min-w-0">
          <span className="sr-only">Search reports</span>
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search id, session, status, hash"
            className={`w-full pl-8 pr-3 py-2 rounded-lg bg-navy border border-navy-mid text-xs text-gray-100 placeholder:text-gray-500 ${FOCUS}`} />
        </label>
        <Button onClick={onRefresh} disabled={library.status === 'loading'} label="Refresh the report library">
          {library.status === 'loading' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
        </Button>
      </div>
      {library.status === 'error' && <ErrorNote title={library.error} />}
      {library.status === 'ready' && rows.length === 0 && (
        <p className="text-xs text-gray-400">{library.items.length ? 'No report matches the search.' : 'No reports yet. Generate the first one above.'}</p>
      )}
      <ul className="space-y-1.5 max-h-[28rem] overflow-y-auto pr-1" aria-label="Stored reports">
        {rows.map((r) => {
          const meta = statusMeta(r.overall_status)
          const on = r.report_id === selectedId
          return (
            <li key={r.report_id}>
              <button type="button" onClick={() => onSelect(r.report_id)} aria-current={on ? 'true' : undefined}
                className={`w-full text-left p-2.5 rounded-xl border transition-colors ${FOCUS} ${
                  on ? 'border-cyan-qv/70 bg-cyan-qv/5' : 'border-navy-mid bg-navy/40 hover:border-violet/50'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Chip tone={meta.tone}>{meta.short}</Chip>
                  <span className="text-[10px] text-gray-500">{r.generated_at}</span>
                </div>
                <p className="font-mono text-[11px] text-gray-100 break-all mt-1">{r.report_id}</p>
                <p className="text-[10px] text-gray-400 mt-0.5">
                  {r.scope} · {r.session_id ? `session ${String(r.session_id).slice(0, 8)}…` : 'no session'}
                  {r.schema_version !== CURRENT_SCHEMA ? ` · schema ${r.schema_version}` : ''}
                </p>
              </button>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
