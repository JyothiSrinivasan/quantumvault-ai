/**
 * Report display sections. Every value shown is read from the canonical
 * report (via reportModel); nothing here recomputes an outcome.
 */

import React from 'react'
import {
  AlertTriangle, ArrowRight, Bot, CheckCircle2, ClipboardList, FileText, KeyRound, ListChecks,
  ShieldAlert, ShieldCheck, XCircle,
} from 'lucide-react'

import {
  MIGRATION_STAGE_TEXT, SEVERITY_TONE, agentCards, criteriaView, humanise, migrationVisual,
  provenanceMeta, summaryTiles,
} from './reportModel.js'
import { Card, Chip, Fact } from '../SecurityLab/ui.jsx'

export function ProvenanceChip({ provenance }) {
  const p = provenanceMeta(provenance)
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-semibold tracking-wide whitespace-nowrap qvr-text-${p.tone} ${p.dashed ? 'border-dashed' : ''}`}
      style={{ borderColor: 'currentColor' }} title={p.label}>
      {p.label}
    </span>
  )
}

// ─── Executive summary ────────────────────────────────────────────────────────

export function ExecutiveSummary({ view, integrity }) {
  const tiles = summaryTiles(view, integrity)
  return (
    <Card title="Executive security summary" icon={<ShieldCheck size={18} className="text-emerald-400" />}
      badge={<Chip tone="gray">{view.generationMethod ? humanise(view.generationMethod) : 'Generation method not recorded'}</Chip>}>
      {view.headline && (
        <p className={`text-sm sm:text-base leading-relaxed mb-4 qvr-text-${view.status.tone}`}>{view.headline}</p>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3" aria-live="polite">
        {tiles.map((t) => (
          <div key={t.id} className={`qvr-tile p-3 qvr-tone-${t.tone}`}>
            <p className="text-[11px] uppercase tracking-wider text-gray-400">{t.label}</p>
            <p className={`text-sm font-semibold mt-1 qvr-text-${t.tone}`}>{t.value}</p>
          </div>
        ))}
      </div>
      {view.keyPoints.length > 0 && (
        <ul className="mt-4 space-y-2">
          {view.keyPoints.map((p, i) => (
            <li key={i} className="text-xs text-gray-200 leading-relaxed pl-3 border-l-2 border-violet/50">
              {p.statement}
              {p.evidence.length > 0 && (
                <span className="block text-[10px] text-gray-500 font-mono break-all mt-0.5">evidence: {p.evidence.join(', ')}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

// ─── Migration visual ─────────────────────────────────────────────────────────

const STAGE_TONE = { VERIFIED: 'ok', ROLLED_BACK: 'warn', UNVERIFIED: 'bad', NOT_EXECUTED: 'neutral', NO_MIGRATION: 'neutral' }

function ConfigNode({ x, title, group, label, tone, dim }) {
  const colour = { ok: '#34d399', warn: '#fbbf24', bad: '#f87171', cyan: '#00D4FF', violet: '#9B4FDE', neutral: '#64748b' }[tone]
  return (
    <g transform={`translate(${x} 40)`} opacity={dim ? 0.5 : 1}>
      <rect width="180" height="92" rx="14" fill="#0f1428" stroke={colour} strokeWidth="1.8" />
      <text x="90" y="22" textAnchor="middle" fill="#94a3b8" fontSize="10" letterSpacing="2">{title}</text>
      <text x="90" y="48" textAnchor="middle" fill={colour} fontSize="14" fontWeight="700" fontFamily="monospace">{group || '—'}</text>
      <text x="90" y="70" textAnchor="middle" fill="#cbd5e1" fontSize="10">{label}</text>
    </g>
  )
}

export function MigrationVisual({ view }) {
  const m = migrationVisual(view)
  const tone = STAGE_TONE[m.stage]
  const beforeTone = m.before.group === 'X25519' ? 'cyan' : 'neutral'
  const afterTone = m.stage === 'VERIFIED' ? 'ok' : m.stage === 'ROLLED_BACK' ? 'warn' : m.stage === 'UNVERIFIED' ? 'bad' : 'neutral'
  return (
    <Card title="Classical-to-hybrid migration" icon={<KeyRound size={18} className="text-violet-light" />}
      badge={<Chip tone={tone}>{humanise(m.stage)}</Chip>}>
      <p className="text-xs text-gray-300 mb-3">{MIGRATION_STAGE_TEXT[m.stage]}</p>
      <div className="rounded-xl border border-navy-mid bg-navy/70 overflow-hidden">
        <svg viewBox="0 0 620 170" className="w-full h-auto" role="img"
          aria-label={`Before: ${m.before.label}. Attempted: ${m.attempted.label}. Negotiated in verification: ${m.negotiatedLabel}. Current: ${m.current.label}.`}>
          <ConfigNode x={20} title="BEFORE" group={m.before.group} label={m.before.label} tone={beforeTone} />
          <ConfigNode x={420} title={m.stage === 'ROLLED_BACK' ? 'CURRENT (RESTORED)' : 'CURRENT'} group={m.current.group}
            label={m.current.label} tone={afterTone} dim={m.stage === 'NO_MIGRATION'} />
          <g transform="translate(200 86)">
            <line x1="0" y1="0" x2="220" y2="0" stroke="#1E2438" strokeWidth="3" />
            {m.animate ? (
              <line x1="0" y1="0" x2="220" y2="0" stroke="#34d399" strokeWidth="3" className="qvr-morph" />
            ) : (
              <line x1="0" y1="0" x2="220" y2="0" stroke={afterTone === 'bad' ? '#f87171' : '#475569'} strokeWidth="2" strokeDasharray="6 6" />
            )}
            <text x="110" y="-14" textAnchor="middle" fill="#cbd5e1" fontSize="10">attempted: {m.attempted.group || 'not recorded'}</text>
            <text x="110" y="24" textAnchor="middle" fill={m.animate ? '#6ee7b7' : '#94a3b8'} fontSize="10" fontFamily="monospace">
              negotiated: {m.negotiatedGroup || 'none recorded'}
            </text>
          </g>
        </svg>
      </div>
      <div className="mt-4 grid sm:grid-cols-2 gap-3">
        <div className="qvr-tile p-3">
          <p className="text-[11px] uppercase tracking-wider text-gray-400">Key establishment (verification)</p>
          <p className="text-sm font-semibold text-white mt-1">{m.negotiatedLabel}</p>
        </div>
        <div className={`qvr-tile p-3 ${m.authentication.kind === 'CLASSICAL' ? 'qvr-tone-warn' : ''}`}>
          <p className="text-[11px] uppercase tracking-wider text-gray-400">Authentication</p>
          <p className="text-sm font-semibold text-white mt-1">{m.authentication.label}</p>
          <p className="text-[11px] font-mono text-gray-400 break-all">{m.signature || '—'}</p>
        </div>
      </div>
      <p className="text-[11px] text-gray-400 mt-3">
        Hybrid key establishment protects session keys against harvest-now-decrypt-later under current
        assumptions about ML-KEM-768. It does not make certificate authentication post-quantum
        {m.authenticationRemainsClassical ? '; the recorded recommendation states that authentication remains classical.' : '.'}
      </p>
    </Card>
  )
}

// ─── Verification checklist ───────────────────────────────────────────────────

export function VerificationChecklist({ view }) {
  const c = criteriaView(view)
  return (
    <Card title="Migration verification checklist" icon={<ListChecks size={18} className="text-cyan-qv" />}
      badge={c.available && c.total > 0 ? <Chip tone={c.passed === c.total ? 'ok' : 'bad'}>{c.passed}/{c.total} criteria met</Chip> : null}>
      {c.note && <p className="text-xs text-gray-300 mb-2">{c.note}</p>}
      {c.items.length > 0 && (
        <ol className="space-y-1.5">
          {c.items.map((item, i) => (
            <li key={item.criterion} className="qvr-in flex items-start gap-2.5 p-2 rounded-lg border border-navy-mid bg-navy/50"
              style={{ animationDelay: `${i * 40}ms` }}>
              {item.met
                ? <CheckCircle2 size={16} className="text-emerald-400 shrink-0 mt-0.5" aria-label="met" />
                : <XCircle size={16} className="text-red-400 shrink-0 mt-0.5" aria-label="not met" />}
              <div className="min-w-0">
                <p className="text-xs text-gray-100">{item.label}</p>
                <p className="text-[10px] font-mono text-gray-500">{item.criterion}{item.detail ? ` · ${item.detail}` : ''}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {view.outcomeAssessment && (
        <div className="mt-3 text-xs">
          <Fact k="Stored workflow report present" v={view.outcomeAssessment.workflow_report_present ? 'yes' : 'no'} />
          <Fact k="Consistent with workflow report"
            v={view.outcomeAssessment.consistent_with_workflow_report === null ? 'not applicable' : view.outcomeAssessment.consistent_with_workflow_report ? 'yes' : 'no'}
            tone={view.outcomeAssessment.consistent_with_workflow_report === false ? 'bad' : 'neutral'} />
        </div>
      )}
    </Card>
  )
}

// ─── AI agents ────────────────────────────────────────────────────────────────

export function AgentPanel({ report }) {
  const cards = agentCards(report)
  return (
    <Card title="AI investigation" icon={<Bot size={18} className="text-violet-light" />}
      badge={<Chip tone="gray">Recorded results · no live activity</Chip>}>
      <div className="grid sm:grid-cols-2 gap-3">
        {cards.map((a) => (
          <div key={a.id} className={`qvr-tile p-3 ${a.recorded ? '' : 'opacity-70'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-white">{a.name}</p>
              {a.recorded ? <ProvenanceChip provenance={a.provenance} /> : <Chip tone="gray">Not recorded</Chip>}
            </div>
            {a.recorded ? (
              <div className="mt-2 text-xs">
                <Fact k="Status" v={a.status || '—'} tone={a.status === 'SUCCESS' ? 'ok' : 'warn'} />
                <Fact k="Mode" v={a.mode || '—'} />
                {a.model && <Fact k="Model" v={a.model} mono />}
                <Fact k="Attempts" v={a.attempts ?? '—'} />
                <Fact k="Retries performed" v={a.retries} tone={a.retries ? 'warn' : 'neutral'} />
                <Fact k="Execution id" v={a.executionId || '—'} mono />
                <Fact k="Audit record" v={a.auditId || '—'} mono />
                {a.findings && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-cyan-qv text-[11px]">Recorded findings</summary>
                    <dl className="mt-1">
                      {Object.entries(a.findings).map(([k, v]) => <Fact key={k} k={k} v={String(v)} mono />)}
                    </dl>
                  </details>
                )}
              </div>
            ) : <p className="text-xs text-gray-400 mt-2">{a.note}</p>}
          </div>
        ))}
      </div>
      <p className="text-[11px] text-gray-500 mt-3">
        Retries are attempts minus one. Per-event guardrail decisions are not part of the report; they are
        shown in the AI Security Monitor and the HNDL Threat Analyst panel.
      </p>
    </Card>
  )
}

// ─── Risks and recommendations ────────────────────────────────────────────────

export function RisksPanel({ view }) {
  return (
    <Card title="Residual risks and recommendations" icon={<ShieldAlert size={18} className="text-amber-300" />}>
      {view.risks.length === 0 && <p className="text-xs text-gray-300">No residual risks were derived from the recorded evidence.</p>}
      <ul className="space-y-2">
        {view.risks.map((r) => {
          const rec = view.recommendations.find((x) => x.for_risk === r.risk_id)
          return (
            <li key={r.risk_id} className={`qvr-tile p-3 qvr-tone-${SEVERITY_TONE[r.severity] || 'neutral'}`}>
              <div className="flex flex-wrap items-center gap-2">
                <Chip tone={SEVERITY_TONE[r.severity] || 'gray'}>{r.severity}</Chip>
                <span className="text-xs font-mono text-gray-300">{r.risk_id}</span>
              </div>
              <p className="text-xs text-gray-100 mt-1.5 leading-relaxed">{r.description}</p>
              {rec && <p className="text-xs text-cyan-qv mt-1.5 flex gap-1.5"><ArrowRight size={12} className="mt-0.5 shrink-0" />{rec.recommendation}</p>}
              {Array.isArray(r.evidence) && r.evidence.length > 0 && (
                <p className="text-[10px] text-gray-500 font-mono break-all mt-1">evidence: {r.evidence.join(', ')}</p>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

// ─── Readable report body ─────────────────────────────────────────────────────

export function ReadableReport({ view }) {
  return (
    <Card title="Report contents" icon={<FileText size={18} className="text-cyan-qv" />}>
      <div className="text-xs">
        <Fact k="Report id" v={view.reportId} mono />
        <Fact k="Schema" v={view.schemaVersion} tone={view.schemaKnown ? 'neutral' : 'warn'} />
        <Fact k="Generated" v={view.generatedAt || '—'} />
        <Fact k="Scope" v={view.scope.type || '—'} />
        <Fact k="Workflow session" v={view.scope.sessionId || 'none'} mono />
        <Fact k="Investigation" v={view.scope.investigationId || 'none'} mono />
        <Fact k="Supplemental records" v={view.scope.supplementalIds.length} />
        {view.scope.auditTruncated && <Fact k="Session audit list" v="truncated (over 1000 records)" tone="warn" />}
      </div>
      {view.legacy && (
        <p className="mt-3 text-[11px] text-amber-300 flex gap-1.5">
          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
          Older or partial report format{view.missingSections.length ? `: missing ${view.missingSections.join(', ')}` : ''}.
          Missing sections are shown as not included, never inferred.
        </p>
      )}
      <details className="mt-4">
        <summary className="cursor-pointer text-sm text-cyan-qv flex items-center gap-1.5"><ClipboardList size={14} /> Methodology and limitations</summary>
        <ul className="mt-2 space-y-1.5 list-disc list-inside text-xs text-gray-300">
          {view.methodology.map((m) => <li key={m}>{m}</li>)}
        </ul>
      </details>
      {view.integrityChecks.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-cyan-qv">Workflow integrity checks ({view.integrityChecks.filter((c) => c.passed).length}/{view.integrityChecks.length})</summary>
          <ul className="mt-2 space-y-1">
            {view.integrityChecks.map((c) => (
              <li key={c.check} className="flex items-center gap-2 text-xs">
                {c.passed ? <CheckCircle2 size={13} className="text-emerald-400" /> : <XCircle size={13} className="text-red-400" />}
                <span className="font-mono text-gray-300">{c.check}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  )
}
