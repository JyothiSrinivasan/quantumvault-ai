/**
 * AES-GCM nonce reuse laboratory.
 *
 * Driven by POST /crypto/nonce-reuse-demo (real AES-256-GCM, throwaway key,
 * fixed synthetic messages). The browser independently recomputes the XOR
 * relation and the recovery from the returned ciphertexts and plaintexts.
 * No key, keystream or authentication subkey is ever returned or shown.
 */

import React, { useCallback, useMemo, useReducer, useState } from 'react'
import { BookOpenCheck, Fingerprint, KeyRound, ShieldAlert, ShieldCheck } from 'lucide-react'

import { securityLabApi } from '../../api/securityLabApi'
import { usePlayback } from '../NetworkVisualizer/usePlayback.js'
import { NONCE_STAGES, nonceColumns, validateNonce } from './securityModel.js'
import { useAuditVerify, useFrameProgress, useMounted } from './hooks.js'
import { useAutoPause } from '../LabShell/Stage.jsx'
import {
  AuditBadge, Button, Card, CheckRow, Chip, ErrorNote, Provenance, RunButton, StepControls,
} from './ui.jsx'

const STAGE_SECONDS = 4.2

const PAIRS = [
  { id: 'payments', label: 'Synthetic payments' },
  { id: 'telemetry', label: 'Synthetic sensor telemetry' },
]

function reducer(state, action) {
  switch (action.type) {
    case 'START': return { status: 'running', raw: null, browser: null, error: null, details: [] }
    case 'OK': return { status: 'ready', raw: action.raw, browser: action.browser, error: null, details: [] }
    case 'FAIL': return { status: 'error', raw: null, browser: null, error: action.error, details: action.details || [] }
    default: return state
  }
}

function KeystreamMachine({ nonce, fresh }) {
  const reused = !fresh
  return (
    <svg viewBox="0 0 760 170" className="w-full h-auto" role="img"
      aria-label="The same key and the same nonce feed two AES-GCM encryptions, producing the same keystream for both messages.">
      <defs>
        <linearGradient id="qvl-ks" x1="0" x2="1">
          <stop offset="0" stopColor="#00D4FF" stopOpacity="0.9" />
          <stop offset="0.5" stopColor="#9B4FDE" stopOpacity="0.9" />
          <stop offset="1" stopColor="#00D4FF" stopOpacity="0.9" />
        </linearGradient>
        <linearGradient id="qvl-ks2" x1="0" x2="1">
          <stop offset="0" stopColor="#34d399" stopOpacity="0.85" />
          <stop offset="0.35" stopColor="#0ea5e9" stopOpacity="0.85" />
          <stop offset="0.7" stopColor="#a3e635" stopOpacity="0.85" />
          <stop offset="1" stopColor="#14b8a6" stopOpacity="0.85" />
        </linearGradient>
      </defs>
      {/* Key (never shown) */}
      <g>
        <rect x="20" y="58" width="120" height="52" rx="10" fill="#141828" stroke="#9B4FDE" strokeWidth="1.5" />
        <text x="80" y="80" textAnchor="middle" fill="#c4b5fd" fontSize="12" fontWeight="700">AES-256 KEY</text>
        <text x="80" y="97" textAnchor="middle" fill="#94a3b8" fontSize="9.5">throwaway · never shown</text>
      </g>
      {/* Nonce */}
      <g>
        <rect x="20" y="122" width="120" height="38" rx="10" fill="#141828"
          stroke={reused ? '#f87171' : '#e879f9'} strokeWidth="1.8" />
        <text x="80" y="138" textAnchor="middle" fill={reused ? '#fca5a5' : '#f0abfc'} fontSize="11" fontWeight="700">NONCE {reused ? '× 2' : ''}</text>
        <text x="80" y="152" textAnchor="middle" fill="#cbd5e1" fontSize="8.5" fontFamily="monospace">{nonce.slice(0, 16)}</text>
      </g>
      {/* Wires */}
      <path d="M 140 84 C 200 84 200 40 250 40" stroke="#1E2438" strokeWidth="2" fill="none" />
      <path d="M 140 84 C 200 84 200 128 250 128" stroke="#1E2438" strokeWidth="2" fill="none" />
      <path d="M 140 141 C 200 141 200 52 250 52" stroke={reused ? '#f87171' : '#1E2438'} strokeWidth="2" fill="none" className={reused ? 'qvl-flow' : ''} />
      <path d="M 140 141 C 200 141 200 140 250 140" stroke={reused ? '#f87171' : '#1E2438'} strokeWidth="2" fill="none" className={reused ? 'qvl-flow' : ''} />
      {/* Two generators */}
      {[46, 134].map((y, i) => (
        <g key={y}>
          <rect x="250" y={y - 26} width="150" height="52" rx="10" fill="#0A0E1A" stroke="#00D4FF" strokeWidth="1.5" />
          <text x="325" y={y - 4} textAnchor="middle" fill="#67e8f9" fontSize="11" fontWeight="700">AES-CTR keystream</text>
          <text x="325" y={y + 12} textAnchor="middle" fill="#94a3b8" fontSize="9.5">message {i === 0 ? 'A' : 'B'}</text>
          <rect x="420" y={y - 8} width="230" height="16" rx="4"
            fill={fresh && i === 1 ? 'url(#qvl-ks2)' : 'url(#qvl-ks)'} opacity="0.85" />
          <text x="660" y={y + 4} fill="#e2e8f0" fontSize="10">keystream {i === 0 ? 'A' : 'B'}</text>
        </g>
      ))}
      <g className="qvl-reveal" key={fresh ? 'fresh' : 'reused'}>
        <rect x="420" y="76" width="230" height="22" rx="6" fill="#0A0E1A"
          stroke={fresh ? '#34d399' : '#f87171'} strokeWidth="1.5" />
        <text x="535" y="91" textAnchor="middle" fill={fresh ? '#6ee7b7' : '#fca5a5'} fontSize="11" fontWeight="800">
          {fresh ? 'FRESH NONCE ⇒ DIFFERENT KEYSTREAM' : 'SAME NONCE ⇒ SAME KEYSTREAM'}
        </text>
      </g>
    </svg>
  )
}

function ByteRow({ label, cells, field, reveal, tone, mono = true, title }) {
  return (
    <div className="flex items-stretch gap-2" title={title}>
      <div className="w-28 shrink-0 text-[10px] text-gray-300 font-semibold flex items-center">{label}</div>
      <div className="flex gap-[3px]">
        {cells.map((c, i) => {
          const shown = i < reveal
          return (
            <span key={c.i}
              className={`w-6 h-6 shrink-0 rounded flex items-center justify-center text-[10px] border transition-all duration-200 ${mono ? 'font-mono' : ''} ${
                shown ? tone : 'border-navy-mid text-transparent bg-navy'}`}>
              {shown ? c[field] : '·'}
            </span>
          )
        })}
      </div>
    </div>
  )
}

export default function NonceLab({ reducedMotion, active = true }) {
  const [pair, setPair] = useState('payments')
  const [run, dispatch] = useReducer(reducer, { status: 'idle', raw: null, browser: null, error: null, details: [] })
  const mounted = useMounted()

  const timeline = useMemo(
    () => (run.raw ? NONCE_STAGES.map((s) => ({ ...s, duration: STAGE_SECONDS })) : []),
    [run.raw]
  )
  const playback = usePlayback(timeline, { reducedMotion })
  const progress = useFrameProgress(playback.progressRef, playback.state.playing && active, reducedMotion)
  useAutoPause(active, playback.state, playback.actions)
  const stage = playback.state.stageIndex
  const p = playback.state.finished ? 1 : progress

  const execute = useCallback(async () => {
    dispatch({ type: 'START' })
    try {
      const raw = await securityLabApi.runNonceReuse(pair)
      if (!mounted.current) return
      const check = validateNonce(raw)
      if (!check.ok) { dispatch({ type: 'FAIL', error: 'The backend response failed validation.', details: check.errors }); return }
      dispatch({ type: 'OK', raw, browser: check.browser })
    } catch (err) {
      if (mounted.current) dispatch({ type: 'FAIL', error: err?.message || 'The nonce reuse experiment could not be run.' })
    }
  }, [pair, mounted])

  const cols = useMemo(() => (run.raw ? nonceColumns(run.raw) : []), [run.raw])
  const n = cols.length
  const revealFor = (s) => (stage > s ? n : stage === s ? Math.ceil(n * Math.min(p / 0.85, 1)) : 0)

  const auditExpected = useMemo(
    () => (run.raw ? { logId: run.raw.audit_log_id, eventType: 'CRYPTO_SECURITY_EXPERIMENT', outcome: run.raw.status } : null),
    [run.raw]
  )
  const [audit, verifyAudit] = useAuditVerify(auditExpected)

  return (
    <div className="grid xl:grid-cols-[minmax(0,1fr)_360px] gap-5">
      <div className="space-y-4 min-w-0">
        <Card title="AES-GCM nonce reuse laboratory" icon={<KeyRound size={18} className="text-violet-light" />}
          badge={<Provenance kind="real" />}>
          <p className="text-xs text-gray-300 mb-3 leading-relaxed">
            The backend deliberately encrypts two synthetic messages with the same throwaway
            key and the same nonce, an educational violation of AES-GCM's core rule. The
            browser then re-checks every relation from the returned public values.
          </p>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            {PAIRS.map((x) => (
              <Button key={x.id} active={pair === x.id} disabled={run.status === 'running'}
                onClick={() => setPair(x.id)} label={`Message pair: ${x.label}`}>
                {x.label}
              </Button>
            ))}
            <span className="mx-1 h-5 w-px bg-navy-mid" aria-hidden="true" />
            <RunButton onClick={execute} running={run.status === 'running'}>Run nonce reuse experiment</RunButton>
          </div>

          {run.status === 'error' && <ErrorNote title={run.error} details={run.details} />}

          {run.raw ? (
            <>
              <div className="rounded-xl border border-navy-mid bg-navy qvl-grid-bg overflow-hidden">
                <KeystreamMachine nonce={run.raw.nonce_base64} fresh={stage === 4} />
              </div>

              <div className="mt-4 overflow-x-auto pb-2">
                <div className="min-w-max space-y-1.5">
                  <ByteRow label="Plaintext A" cells={cols} field="a" reveal={n} mono={false}
                    tone="border-violet/50 text-violet-light bg-violet/10" />
                  <ByteRow label="Plaintext B" cells={cols} field="b" reveal={n} mono={false}
                    tone="border-violet/50 text-violet-light bg-violet/10" />
                  <ByteRow label="Ciphertext A" cells={cols} field="ctA" reveal={n}
                    tone="border-cyan-qv/40 text-cyan-qv bg-cyan-qv/5" />
                  <ByteRow label="Ciphertext B" cells={cols} field="ctB" reveal={n}
                    tone="border-cyan-qv/40 text-cyan-qv bg-cyan-qv/5" />
                  <ByteRow label="C_A ⊕ C_B" cells={cols} field="xor" reveal={revealFor(1)}
                    tone="border-amber-500/50 text-amber-200 bg-amber-500/10"
                    title="Equal to plaintext A XOR plaintext B: the keystream cancels." />
                  <ByteRow label="Recovered B" cells={cols} field="recovered" reveal={revealFor(2)} mono={false}
                    tone="border-red-500/60 text-red-200 bg-red-500/10" />
                </div>
              </div>

              <div className="mt-4">
                <StepControls count={timeline.length} state={playback.state} actions={playback.actions}
                  reducedMotion={reducedMotion} titles={NONCE_STAGES.map((s) => s.title)} />
              </div>

              <div className="mt-4 p-3 rounded-lg border border-navy-mid bg-navy/60 qvl-reveal" key={stage} aria-live="polite">
                <p className="text-[11px] text-gray-400">Step {stage + 1} of {NONCE_STAGES.length}</p>
                <p className="text-sm font-semibold text-white">{NONCE_STAGES[stage].title}</p>
                <p className="text-xs text-gray-200 leading-relaxed mt-1">{NONCE_STAGES[stage].text}</p>
                {stage === 2 && (
                  <p className="mt-2 text-xs font-mono text-red-200 break-all">
                    “{run.raw.recovered_plaintext_b}”
                  </p>
                )}
                {stage === 3 && (
                  <div className="mt-3 grid sm:grid-cols-2 gap-2">
                    <LedgerCard title="Observing ledger" ok={run.raw.ledger_detected_reuse}
                      good="Second use of the same (key, nonce) flagged" bad="Reuse not flagged" tone="amber" />
                    <LedgerCard title="Enforcing ledger" ok={run.raw.enforcing_ledger_blocked_reuse}
                      good="Second encryption refused" bad="Encryption was not blocked" tone="green" />
                  </div>
                )}
                {stage === 4 && (
                  <div className="mt-3">
                    <LedgerCard title="Fresh random nonce" ok={run.raw.fresh_nonce_breaks_relation}
                      good="Keystreams differ; the XOR no longer equals the plaintext XOR" bad="Relation still holds" tone="green" />
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-navy-mid bg-navy p-8 text-center text-xs text-gray-400">
              Choose a synthetic message pair and run the experiment.
            </div>
          )}
        </Card>
      </div>

      <div className="space-y-4 min-w-0">
        {run.raw && run.browser && (
          <>
            <Card title="Checked by the backend" icon={<ShieldAlert size={16} className="text-amber-300" />}>
              <CheckRow ok={run.raw.xor_relation_verified} label="C_A ⊕ C_B = P_A ⊕ P_B" />
              <CheckRow ok={run.raw.known_plaintext_recovery_verified} label="Message B recovered from known message A" />
              <CheckRow ok={run.raw.ledger_detected_reuse} label="Nonce ledger detected the reuse" />
              <CheckRow ok={run.raw.enforcing_ledger_blocked_reuse} label="Enforcing ledger blocked the reuse" />
              <CheckRow ok={run.raw.fresh_nonce_breaks_relation} label="A fresh nonce breaks the relation" />
            </Card>
            <Card title="Re-verified in your browser" icon={<BookOpenCheck size={16} className="text-cyan-qv" />}>
              <CheckRow ok={run.browser.xorMatchesCiphertexts} label="Returned XOR matches the returned ciphertexts"
                detail="Recomputed from the two Base64 ciphertexts, tags removed." />
              <CheckRow ok={run.browser.xorMatchesPlaintexts} label="Returned XOR matches the synthetic plaintexts" />
              <CheckRow ok={run.browser.relationHolds} label="Keystream cancelled: the two XORs are equal" />
              <CheckRow ok={run.browser.recoveredMatchesB} label="Recovery reproduces message B" />
            </Card>
            <Card title="What this does not show" icon={<Fingerprint size={16} className="text-violet-light" />}>
              <p className="text-xs text-gray-200 leading-relaxed">{run.raw.authenticity_note}</p>
              <p className="text-[11px] text-gray-400 mt-2">{run.raw.limitations}</p>
            </Card>
            <Card title="Audit evidence">
              <AuditBadge audit={audit} onVerify={verifyAudit} logId={run.raw.audit_log_id} />
            </Card>
          </>
        )}
        {!run.raw && (
          <Card title="Why nonces must be unique" icon={<ShieldCheck size={16} className="text-cyan-qv" />}>
            <p className="text-xs text-gray-300 leading-relaxed">
              AES-GCM turns the key and nonce into a keystream. Two messages under the same
              key and nonce share that keystream, so an observer can XOR the ciphertexts and
              remove it, without ever learning the key.
            </p>
          </Card>
        )}
      </div>
    </div>
  )
}

function LedgerCard({ title, ok, good, bad, tone }) {
  return (
    <div className={`p-2.5 rounded-lg border ${ok ? (tone === 'amber' ? 'border-amber-500/60' : 'border-emerald-500/60') : 'border-red-500/60'} bg-navy qvl-stamp`}>
      <p className="text-[11px] text-gray-400">{title}</p>
      <p className={`text-xs font-semibold ${ok ? (tone === 'amber' ? 'text-amber-200' : 'text-emerald-300') : 'text-red-300'}`}>
        {ok ? good : bad}
      </p>
      <Chip tone={ok ? tone : 'red'}>{ok ? (tone === 'amber' ? 'REUSE DETECTED' : 'VERIFIED') : 'FAILED'}</Chip>
    </div>
  )
}
