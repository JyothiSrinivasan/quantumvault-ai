/**
 * Report generation controls.
 *
 * - Workflow session: the session held by the Migration page, sessions seen
 *   in the report library, or a typed UUID validated against
 *   GET /workflow/sessions/{id}. (No session-list endpoint exists.)
 * - Supplemental evidence: standalone experiment records from
 *   GET /audit/events?event_type=… . Session-bound records are hidden
 *   because the backend refuses them.
 * - Duplicate submissions are prevented by the page (in-flight guard).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, FilePlus2, Layers, Loader2, Search, X } from 'lucide-react'

import { reportsApi } from '../../api/reportsApi'
import { workflowApi } from '../../api/workflowApi'
import {
  MAX_SUPPLEMENTAL, SUPPLEMENTAL_TYPES, isUuid, provenanceMeta, selectableEvidence,
  validateGenerationRequest,
} from './reportModel.js'
import { Button, Card, Chip, ErrorNote, FOCUS } from '../SecurityLab/ui.jsx'

export default function GeneratePanel({ storeSessionId, knownSessionIds, generating, generationError, onGenerate }) {
  const [sessionId, setSessionId] = useState(storeSessionId || '')
  const [session, setSession] = useState({ status: 'idle', data: null, error: null })
  const [activeType, setActiveType] = useState(SUPPLEMENTAL_TYPES[0].type)
  const [evidence, setEvidence] = useState({})
  const [selected, setSelected] = useState([])
  const sessionSeq = useRef(0)
  const evidenceSeq = useRef({})

  useEffect(() => { if (storeSessionId && !sessionId) setSessionId(storeSessionId) }, [storeSessionId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Validate the session id against the backend (latest request wins).
  const checkSession = useCallback(async (id) => {
    const mine = ++sessionSeq.current
    const sid = String(id || '').trim()
    if (!sid) { setSession({ status: 'idle', data: null, error: null }); return }
    if (!isUuid(sid)) { setSession({ status: 'error', data: null, error: 'Enter a valid session UUID.' }); return }
    setSession({ status: 'checking', data: null, error: null })
    try {
      const data = await workflowApi.getSession(sid)
      if (mine !== sessionSeq.current) return
      if (data?.session_id !== sid) throw new Error('The session response does not match the request.')
      setSession({ status: 'ok', data, error: null })
    } catch (err) {
      if (mine !== sessionSeq.current) return
      setSession({ status: 'error', data: null,
        error: err?.status === 404 ? 'No workflow session exists with that ID.' : err?.message || 'The session could not be loaded.' })
    }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => checkSession(sessionId), 350)
    return () => clearTimeout(t)
  }, [sessionId, checkSession])

  // Load supplemental evidence for the active type on first view.
  useEffect(() => {
    if (evidence[activeType]) return
    const mine = (evidenceSeq.current[activeType] || 0) + 1
    evidenceSeq.current[activeType] = mine
    setEvidence((e) => ({ ...e, [activeType]: { status: 'loading', items: [], hidden: 0 } }))
    reportsApi.listEvidence(activeType, 40)
      .then((data) => {
        if (evidenceSeq.current[activeType] !== mine) return
        const all = Array.isArray(data?.events) ? data.events : []
        const items = selectableEvidence(all, activeType)
        setEvidence((e) => ({ ...e, [activeType]: { status: 'ready', items, hidden: all.length - items.length } }))
      })
      .catch((err) => {
        if (evidenceSeq.current[activeType] !== mine) return
        setEvidence((e) => ({ ...e, [activeType]: { status: 'error', items: [], hidden: 0, error: err?.message || 'Evidence could not be loaded.' } }))
      })
  }, [activeType, evidence])

  const typeOf = useMemo(() => {
    const map = {}
    for (const [type, s] of Object.entries(evidence)) for (const i of s.items || []) map[i.log_id] = type
    return map
  }, [evidence])

  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= MAX_SUPPLEMENTAL ? s : [...s, id]))

  const effectiveSession = session.status === 'ok' ? session.data.session_id : ''
  const check = validateGenerationRequest({ sessionId: effectiveSession, supplementalIds: selected })
  const typedButInvalid = sessionId.trim() && session.status !== 'ok'
  const canGenerate = check.ok && !generating && !typedButInvalid

  const selectedTypes = [...new Set(selected.map((id) => typeOf[id]).filter(Boolean))]
  const current = evidence[activeType] || { status: 'loading', items: [] }
  const suggestions = knownSessionIds.filter((id) => id !== sessionId).slice(0, 6)

  return (
    <Card title="Generate an evidence-backed report" icon={<FilePlus2 size={18} className="text-cyan-qv" />}
      badge={<Chip tone="cyan">Deterministic · no LLM writes report text</Chip>}>
      <div className="grid lg:grid-cols-2 gap-5">
        <div>
          <label htmlFor="qvr-session" className="text-xs font-semibold text-gray-200">Workflow session (optional)</label>
          <div className="mt-1.5 flex gap-2">
            <input id="qvr-session" value={sessionId} onChange={(e) => setSessionId(e.target.value)}
              placeholder="Session UUID, or leave empty for an evidence-only report"
              spellCheck="false" autoComplete="off"
              className={`flex-1 min-w-0 px-3 py-2 rounded-lg bg-navy border border-navy-mid text-sm font-mono text-gray-100 placeholder:text-gray-500 ${FOCUS}`} />
            {sessionId && (
              <Button onClick={() => setSessionId('')} label="Clear session"><X size={13} /></Button>
            )}
          </div>
          <div className="mt-2 min-h-[1.5rem] text-xs" aria-live="polite">
            {session.status === 'checking' && <span className="text-gray-300 inline-flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Checking session…</span>}
            {session.status === 'ok' && (
              <span className="text-emerald-300 inline-flex items-center gap-1.5 flex-wrap">
                <Check size={13} /> Session found · phase {session.data.current_phase} · {session.data.configuration?.server_group}
                {session.data.approvals?.length ? ` · decision ${session.data.approvals[0].decision}` : ' · no decision'}
              </span>
            )}
            {session.status === 'error' && <span className="text-red-300">{session.error}</span>}
          </div>
          {suggestions.length > 0 && (
            <div className="mt-2">
              <p className="text-[11px] text-gray-400 mb-1">Known sessions (current Migration session and report library)</p>
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((id) => (
                  <button key={id} type="button" onClick={() => setSessionId(id)}
                    className={`px-2 py-1 rounded-md border border-navy-mid bg-navy/60 text-[11px] font-mono text-gray-200 hover:border-violet/60 ${FOCUS}`}>
                    {id === storeSessionId ? '● ' : ''}{id.slice(0, 8)}…
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-5 p-3 rounded-xl border border-navy-mid bg-navy/60" aria-live="polite">
            <p className="text-xs font-semibold text-gray-200 flex items-center gap-1.5"><Layers size={13} /> Report scope</p>
            <p className="text-xs text-gray-300 mt-1">
              {check.scope === 'SESSION'
                ? <>Session report for <span className="font-mono text-cyan-qv">{effectiveSession.slice(0, 8)}…</span>{selected.length ? ` + ${selected.length} explicitly selected supplemental record(s)` : ''}.</>
                : selected.length ? `Evidence-only report from ${selected.length} selected record(s). No migration workflow.` : 'Nothing selected yet.'}
            </p>
            {selectedTypes.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {selectedTypes.map((t) => {
                  const meta = SUPPLEMENTAL_TYPES.find((x) => x.type === t)
                  const p = provenanceMeta(meta.provenance)
                  return <Chip key={t} tone={p.tone}>{meta.label} · {p.label}</Chip>
                })}
              </div>
            )}
            <p className="text-[11px] text-gray-500 mt-2">
              Supplemental records keep their own provenance and never change the session's migration status.
            </p>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-gray-200">Supplemental evidence ({selected.length}/{MAX_SUPPLEMENTAL})</p>
            {selected.length > 0 && <Button onClick={() => setSelected([])} label="Clear selected evidence">Clear</Button>}
          </div>
          <div role="tablist" aria-label="Evidence type" className="mt-2 flex flex-wrap gap-1.5">
            {SUPPLEMENTAL_TYPES.map((t) => (
              <button key={t.type} role="tab" type="button" aria-selected={activeType === t.type}
                onClick={() => setActiveType(t.type)}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold ${FOCUS} ${
                  activeType === t.type ? 'border-violet bg-violet/25 text-white' : 'border-navy-mid text-gray-300 hover:border-violet/50'
                } ${t.provenance === 'HYPOTHETICAL_SIMULATION' ? 'border-dashed' : ''}`}>
                {t.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" className="mt-2 max-h-64 overflow-y-auto pr-1 rounded-lg border border-navy-mid bg-navy/50">
            {current.status === 'loading' && <p className="p-3 text-xs text-gray-300 flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> Loading records…</p>}
            {current.status === 'error' && <div className="p-2"><ErrorNote title={current.error} /></div>}
            {current.status === 'ready' && current.items.length === 0 && (
              <p className="p-3 text-xs text-gray-400 flex items-center gap-2"><Search size={12} /> No standalone records of this type. Run the experiment in its laboratory first.</p>
            )}
            {current.status === 'ready' && current.items.map((e) => {
              const on = selected.includes(e.log_id)
              return (
                <label key={e.log_id} className={`flex items-start gap-2 px-3 py-2 border-b border-navy-mid last:border-0 cursor-pointer text-xs ${on ? 'bg-violet/10' : 'hover:bg-navy-light'}`}>
                  <input type="checkbox" checked={on} onChange={() => toggle(e.log_id)}
                    disabled={!on && selected.length >= MAX_SUPPLEMENTAL} className="mt-0.5 accent-violet-light" />
                  <span className="min-w-0">
                    <span className="font-mono text-gray-100 break-all">{e.log_id}</span>
                    <span className="block text-[11px] text-gray-400">{e.timestamp} · outcome {e.outcome}</span>
                  </span>
                </label>
              )
            })}
          </div>
          {current.status === 'ready' && current.hidden > 0 && (
            <p className="text-[11px] text-gray-500 mt-1">{current.hidden} session-bound record(s) hidden: they belong to a workflow session report.</p>
          )}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={!canGenerate} onClick={() => onGenerate(check.body)}>
          {generating ? <Loader2 size={15} className="animate-spin" /> : <FilePlus2 size={15} />}
          {generating ? 'Compiling report…' : 'Generate report'}
        </Button>
        {!check.ok && !generating && <span className="text-[11px] text-gray-400">{check.errors[0]}</span>}
        {typedButInvalid && session.status !== 'checking' && <span className="text-[11px] text-amber-300">Resolve the session ID first.</span>}
      </div>
      {generationError && <div className="mt-3"><ErrorNote title={generationError} /></div>}
    </Card>
  )
}
