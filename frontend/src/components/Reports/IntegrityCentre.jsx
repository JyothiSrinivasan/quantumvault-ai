/**
 * Report integrity centre. Results come only from GET /reports/{id}/verify;
 * the browser never recomputes or asserts integrity itself.
 */

import React, { useState } from 'react'
import { CheckCircle2, Copy, Fingerprint, Loader2, RefreshCw, XCircle } from 'lucide-react'

import { integrityState } from './reportModel.js'
import { Button, Card, Chip, Fact } from '../SecurityLab/ui.jsx'

function HashRow({ label, value, match }) {
  const [copied, setCopied] = useState(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied('Copied')
    } catch {
      setCopied('Copy unavailable: select the text manually')
    }
    setTimeout(() => setCopied(null), 2200)
  }
  return (
    <div className="qvr-tile p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] uppercase tracking-wider text-gray-400">{label}</p>
        <div className="flex items-center gap-2">
          {match !== undefined && (match
            ? <Chip tone="ok">match</Chip>
            : <Chip tone="red">mismatch</Chip>)}
          <Button onClick={copy} disabled={!value} label={`Copy ${label}`}><Copy size={12} /> Copy</Button>
        </div>
      </div>
      <p className="qvr-hash text-xs text-gray-100 mt-1.5">{value || '—'}</p>
      <span className="sr-only" aria-live="polite">{copied || ''}</span>
      {copied && <p className="text-[10px] text-cyan-qv mt-1" aria-hidden="true">{copied}</p>}
    </div>
  )
}

export default function IntegrityCentre({ reportId, contentHash, integrity, onVerify, auditReferences }) {
  const s = integrityState(integrity, auditReferences)
  const r = integrity?.status === 'done' ? integrity.result : null
  return (
    <Card title="Report integrity centre" icon={<Fingerprint size={18} className="text-emerald-400" />}
      badge={<Chip tone={s.tone}>{s.label}</Chip>}>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <Button variant="primary" onClick={onVerify} disabled={!reportId || integrity?.status === 'checking'}>
          {integrity?.status === 'checking' ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          Verify report
        </Button>
        {integrity?.checkedAt && <span className="text-[11px] text-gray-400">Last checked {integrity.checkedAt}</span>}
      </div>

      {s.state === 'ERROR' && <p className="text-xs text-red-300 mb-3" role="alert">{s.detail}</p>}

      <div className="grid gap-3">
        <HashRow label="Stored SHA-256" value={r?.stored_hash || contentHash} />
        <HashRow label="Recomputed SHA-256" value={r?.recomputed_hash || ''}
          match={r ? r.stored_hash === r.recomputed_hash : undefined} />
      </div>

      {r && (
        <div className="mt-4 text-xs" aria-live="polite">
          <Fact k="Content intact" v={r.content_intact ? 'yes' : 'no'} tone={r.content_intact ? 'ok' : 'bad'} />
          <Fact k="Generation audit record" v={r.generation_audit_verified ? 'verified' : 'not verified'}
            tone={r.generation_audit_verified ? 'ok' : 'bad'} />
          <Fact k="Audit references checked" v={r.audit_references_checked ?? '—'} />
          <Fact k="Unresolved references" v={(r.unresolved_audit_references || []).length}
            tone={(r.unresolved_audit_references || []).length ? 'bad' : 'ok'} />
        </div>
      )}

      {r && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-cyan-qv">
            Audit references ({s.resolved?.length ?? 0} resolved, {s.unresolved?.length ?? 0} unresolved)
          </summary>
          <ul className="mt-2 max-h-64 overflow-y-auto space-y-1 pr-1">
            {auditReferences.map((a) => {
              const bad = s.unresolved?.includes(a.log_id)
              return (
                <li key={a.log_id} className="flex items-start gap-2 text-[11px]">
                  {bad ? <XCircle size={13} className="text-red-400 shrink-0 mt-0.5" aria-label="unresolved" />
                    : <CheckCircle2 size={13} className="text-emerald-400 shrink-0 mt-0.5" aria-label="resolved" />}
                  <span className="min-w-0">
                    <span className="font-mono text-gray-200 break-all">{a.log_id}</span>
                    <span className="block text-gray-500">{a.event_type} · {a.outcome} · {a.origin}</span>
                  </span>
                </li>
              )
            })}
          </ul>
        </details>
      )}

      <p className="text-[11px] text-gray-400 mt-4 leading-relaxed">
        SHA-256 verification detects modification of the stored report and confirms its audit references
        still resolve. It is not a digital signature: it does not authenticate who produced the report, and
        the laboratory database is not tamper-proof storage. Exports are refused by the backend when the
        stored content no longer matches its hash.
      </p>
    </Card>
  )
}
