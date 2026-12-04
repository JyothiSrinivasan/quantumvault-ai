/**
 * Interactive evidence explorer. Categories and items come from
 * reportModel.evidenceCatalog(report); each item keeps its original
 * provenance, execution mode, origin (session vs supplemental) and audit id.
 */

import React, { useMemo, useState } from 'react'
import { ChevronDown, Ghost, Network } from 'lucide-react'

import { EVIDENCE_CATEGORIES, evidenceCatalog } from './reportModel.js'
import { ProvenanceChip } from './ReportSections.jsx'
import { Card, Chip, FOCUS } from '../SecurityLab/ui.jsx'

function display(v) {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'boolean') return v ? 'yes' : 'no'
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `${k}: ${display(x)}`).join(' · ') || '—'
  return String(v)
}

function Item({ item }) {
  const [open, setOpen] = useState(false)
  const id = `qvr-ev-${String(item.id).replace(/[^a-zA-Z0-9-]/g, '')}`
  return (
    <li className={`qvr-tile ${item.hypothetical ? 'border-dashed' : ''} ${item.tone ? `qvr-tone-${item.tone}` : ''}`}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}
        className={`w-full text-left p-3 flex items-start justify-between gap-3 ${FOCUS} rounded-[14px]`}>
        <span className="min-w-0">
          <span className="text-sm text-white font-semibold flex items-center gap-1.5">
            {item.hypothetical && <Ghost size={13} className="text-violet-light" />}{item.title}
          </span>
          <span className="mt-1 flex flex-wrap gap-1.5">
            <ProvenanceChip provenance={item.provenance} />
            {item.mode && <Chip tone="gray">{item.mode}</Chip>}
            <Chip tone={item.origin === 'SESSION' ? 'violet' : 'gray'}>{item.origin === 'SESSION' ? 'Session evidence' : 'Explicit supplemental'}</Chip>
          </span>
        </span>
        <ChevronDown size={16} className={`shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id={id} className="px-3 pb-3 qvr-in">
          <dl className="text-xs divide-y divide-navy-mid">
            {item.fields.map(([k, v]) => (
              <div key={k} className="py-1.5 grid grid-cols-[minmax(0,40%)_minmax(0,1fr)] gap-3">
                <dt className="text-gray-400">{k}</dt>
                <dd className="text-gray-100 break-words font-mono text-[11px]">{display(v)}</dd>
              </div>
            ))}
            {item.auditId && (
              <div className="py-1.5 grid grid-cols-[minmax(0,40%)_minmax(0,1fr)] gap-3">
                <dt className="text-gray-400">Audit record</dt>
                <dd className="text-cyan-qv break-all font-mono text-[11px]">{item.auditId}</dd>
              </div>
            )}
          </dl>
          {Array.isArray(item.rows) && item.rows.length > 0 && (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-[11px]">
                <thead><tr className="text-gray-400 text-left">
                  <th className="py-1 pr-2 font-medium">Test</th><th className="py-1 pr-2 font-medium">Input</th>
                  <th className="py-1 pr-2 font-medium">Decision</th><th className="py-1 pr-2 font-medium">Expected</th>
                  <th className="py-1 font-medium">Passed</th>
                </tr></thead>
                <tbody>
                  {item.rows.map((t) => (
                    <tr key={t.test_id} className="border-t border-navy-mid">
                      <td className="py-1 pr-2 text-gray-200">{t.test_category}</td>
                      <td className="py-1 pr-2 text-gray-400">{t.input_category}</td>
                      <td className="py-1 pr-2 font-mono">{t.guardrail_decision}</td>
                      <td className="py-1 pr-2 font-mono text-gray-400">{t.expected_decision}</td>
                      <td className={`py-1 ${t.passed ? 'text-emerald-300' : 'text-red-300'}`}>{t.passed ? 'yes' : 'no'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {item.hypothetical && (
            <p className="text-[11px] text-violet-light mt-2">Hypothetical simulation: no traffic was captured and no decryption was attempted.</p>
          )}
        </div>
      )}
    </li>
  )
}

export default function EvidenceExplorer({ report }) {
  const catalog = useMemo(() => evidenceCatalog(report), [report])
  const firstWithItems = EVIDENCE_CATEGORIES.find((c) => catalog[c.id].length)?.id || EVIDENCE_CATEGORIES[0].id
  const [active, setActive] = useState(firstWithItems)
  const items = catalog[active] || []

  const onKey = (e) => {
    const i = EVIDENCE_CATEGORIES.findIndex((c) => c.id === active)
    if (e.key === 'ArrowRight') setActive(EVIDENCE_CATEGORIES[(i + 1) % EVIDENCE_CATEGORIES.length].id)
    if (e.key === 'ArrowLeft') setActive(EVIDENCE_CATEGORIES[(i - 1 + EVIDENCE_CATEGORIES.length) % EVIDENCE_CATEGORIES.length].id)
  }

  return (
    <Card title="Evidence explorer" icon={<Network size={18} className="text-cyan-qv" />}
      badge={<Chip tone="gray">Provenance preserved from the report</Chip>}>
      <div role="tablist" aria-label="Evidence categories" className="flex flex-wrap gap-1.5 mb-3" onKeyDown={onKey}>
        {EVIDENCE_CATEGORIES.map((c) => {
          const n = catalog[c.id].length
          const on = active === c.id
          return (
            <button key={c.id} role="tab" type="button" aria-selected={on} tabIndex={on ? 0 : -1}
              onClick={() => setActive(c.id)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${FOCUS} ${
                on ? 'border-violet bg-violet/25 text-white' : n ? 'border-navy-mid text-gray-200 hover:border-violet/50' : 'border-navy-mid text-gray-500'
              } ${c.id === 'hndl' ? 'border-dashed' : ''}`}>
              {c.label} <span className="ml-1 text-[10px] opacity-80">{n}</span>
            </button>
          )
        })}
      </div>
      <div role="tabpanel" aria-label={EVIDENCE_CATEGORIES.find((c) => c.id === active)?.label}>
        {items.length === 0
          ? <p className="text-xs text-gray-400 p-3 rounded-lg border border-dashed border-navy-mid">No evidence of this type is included in this report. Nothing is inferred.</p>
          : <ul className="space-y-2">{items.map((item) => <Item key={`${active}-${item.id}`} item={item} />)}</ul>}
      </div>
    </Card>
  )
}
