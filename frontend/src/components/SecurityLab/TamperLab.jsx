/**
 * Interactive AES-GCM tampering laboratory.
 *
 * The user picks any byte of the sealed message (associated data, nonce,
 * ciphertext or tag). POST /crypto/tamper-demo flips one bit of that byte
 * in a real AES-256-GCM message and attempts decryption. The animation is
 * driven by the validated result; no plaintext is ever returned.
 */

import React, { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import { History, Lock, ScanLine, ShieldX } from 'lucide-react'

import { securityLabApi } from '../../api/securityLabApi'
import { usePlayback } from '../NetworkVisualizer/usePlayback.js'
import {
  TAMPER_ORDER, TAMPER_TARGETS, tamperCells, tamperRelease, validateRegionSizes, validateTamper,
} from './securityModel.js'
import { useAuditVerify, useMounted } from './hooks.js'
import { useAutoPause } from '../LabShell/Stage.jsx'
import {
  AuditBadge, Button, Card, CheckRow, Chip, ErrorNote, Fact, Provenance, RunButton, StepControls,
} from './ui.jsx'

const STAGES = [
  { id: 'flip', title: 'One bit flipped in transit', duration: 3 },
  { id: 'recompute', title: 'Receiver recomputes the authentication tag', duration: 4 },
  { id: 'refuse', title: 'Decryption refused', duration: 3.2 },
  { id: 'control', title: 'Control: the untampered message decrypts', duration: 3 },
]

function reducer(state, action) {
  switch (action.type) {
    case 'START': return { ...state, status: 'running', error: null, details: [] }
    case 'OK': return {
      status: 'ready', raw: action.raw, error: null, details: [],
      history: [action.raw, ...state.history].slice(0, 8),
    }
    case 'FAIL': return { ...state, status: 'error', raw: null, error: action.error, details: action.details || [] }
    default: return state
  }
}

/**
 * The sealed message in wire order (AAD | nonce | ciphertext | tag). Each
 * region is its own labelled block; blocks and their cells wrap, so all four
 * regions, including the 16-byte tag, stay visible on narrow screens
 * without horizontal scrolling.
 */
function SealedStrip({ sizes, selected, tampered, onPick, disabled }) {
  const cells = useMemo(() => tamperCells(sizes, selected), [sizes, selected])
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-3" role="group"
      aria-label="Sealed message bytes in wire order. Select a byte to modify.">
      {TAMPER_ORDER.map((r, ri) => {
        const meta = TAMPER_TARGETS[r]
        const active = selected?.target === r
        return (
          <div key={r} className="min-w-0 max-w-full">
            <div className="flex items-center gap-1.5 mb-1 text-[11px] font-semibold" style={{ color: meta.color }}>
              <span className="w-2 h-2 rounded-full" style={{ background: meta.color }} aria-hidden="true" />
              {ri + 1}. {meta.label}
              <span className="text-gray-400 font-normal">· {sizes[r]} B{active ? ` · byte ${selected.byteIndex}` : ''}</span>
            </div>
            <div
              className="flex flex-wrap gap-[3px] p-1.5 rounded-lg border"
              style={{
                borderColor: active ? meta.color : 'rgba(148,163,184,0.25)',
                background: active ? `${meta.color}14` : 'rgba(10,14,26,0.6)',
                maxWidth: `${Math.min(sizes[r], 20) * 17 + 14}px`,
              }}
            >
              {cells.filter((c) => c.region === r).map((c) => {
                const hit = tampered && c.selected
                return (
                  <button
                    key={c.index}
                    type="button"
                    disabled={disabled}
                    onClick={() => onPick(r, c.index)}
                    aria-label={`${meta.label} byte ${c.index} of ${sizes[r]}`}
                    aria-pressed={c.selected}
                    title={`${meta.label} byte ${c.index}`}
                    className={`w-[14px] h-6 rounded-[3px] border transition-all ${hit ? 'qvl-flash' : ''} focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-qv`}
                    style={{
                      background: c.selected ? (hit ? '#f87171' : '#ffffff') : meta.color,
                      borderColor: c.selected ? '#ffffff' : 'rgba(10,14,26,0.6)',
                      opacity: c.selected ? 1 : 0.62,
                      boxShadow: c.selected ? `0 0 12px ${hit ? '#f87171' : meta.color}` : 'none',
                    }}
                  />
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// Containment release gate: the plaintext stays sealed unless the tag verifies.
function ReleaseGate({ release }) {
  const c = release.state === 'withheld' ? '#f87171' : release.state === 'failed' ? '#fbbf24' : '#64748b'
  return (
    <g transform="translate(380 236)">
      <path d="M 310 -98 C 310 -40 250 -20 150 -20" stroke="#334155" strokeWidth="2" fill="none" />
      <rect x="-190" y="-34" width="340" height="56" rx="12" fill="#0A0E1A" stroke={c} strokeWidth="1.8" />
      <rect x="-176" y="-22" width="30" height="32" rx="5" fill="none" stroke={c} strokeWidth="1.6" />
      <path d="M -168 -22 v-7 a7 7 0 0 1 14 0 v7" fill="none" stroke={c} strokeWidth="1.6" />
      <text x="-130" y="-8" fill="#e2e8f0" fontSize="12" fontWeight="700">Plaintext release gate</text>
      <text x="-130" y="10" fill={c} fontSize="11" fontWeight="600">{release.label}</text>
    </g>
  )
}

function TagPipeline({ target, stage, release }) {
  const hot = (r) => (stage >= 1 && target === r ? '#f87171' : TAMPER_TARGETS[r].color)
  const mismatch = stage >= 1
  return (
    <svg viewBox="0 0 760 270" className="w-full h-auto" role="img"
      aria-label={`The receiver recomputes the GCM tag from the associated data, ciphertext and nonce, and compares it with the received tag. The ${TAMPER_TARGETS[target].label} was modified, so the tags differ.`}>
      {[
        { r: 'aad', x: 20, y: 30, t: 'Associated data' },
        { r: 'ciphertext', x: 20, y: 90, t: 'Ciphertext' },
        { r: 'nonce', x: 20, y: 150, t: 'Nonce' },
      ].map((b) => (
        <g key={b.r}>
          <rect x={b.x} y={b.y} width="150" height="40" rx="9" fill="#141828" stroke={hot(b.r)} strokeWidth={target === b.r && stage >= 1 ? 2.5 : 1.5} />
          <text x={b.x + 75} y={b.y + 25} textAnchor="middle" fill={hot(b.r)} fontSize="12" fontWeight="700">{b.t}</text>
        </g>
      ))}
      <path d="M 170 50 C 230 50 230 90 270 90" stroke="#334155" strokeWidth="2" fill="none" className={stage >= 1 ? 'qvl-flow' : ''} />
      <path d="M 170 110 L 270 110" stroke="#334155" strokeWidth="2" fill="none" className={stage >= 1 ? 'qvl-flow' : ''} />
      <rect x="270" y="75" width="120" height="50" rx="10" fill="#0A0E1A" stroke="#00D4FF" strokeWidth="1.5" />
      <text x="330" y="97" textAnchor="middle" fill="#67e8f9" fontSize="12" fontWeight="700">GHASH</text>
      <text x="330" y="113" textAnchor="middle" fill="#94a3b8" fontSize="9">subkey never shown</text>
      <path d="M 170 170 C 330 170 420 170 440 125" stroke="#334155" strokeWidth="2" fill="none" className={stage >= 1 ? 'qvl-flow' : ''} />
      <path d="M 390 100 L 430 100" stroke="#334155" strokeWidth="2" fill="none" />
      <circle cx="450" cy="100" r="18" fill="#0A0E1A" stroke="#9B4FDE" strokeWidth="1.5" />
      <text x="450" y="105" textAnchor="middle" fill="#c4b5fd" fontSize="14" fontWeight="700">⊕</text>
      <text x="450" y="146" textAnchor="middle" fill="#94a3b8" fontSize="9">tag mask from nonce</text>
      <path d="M 468 100 L 520 100" stroke="#334155" strokeWidth="2" fill="none" />
      <rect x="520" y="70" width="110" height="34" rx="8" fill="#141828" stroke={mismatch ? '#f87171' : '#34d399'} strokeWidth="1.5" />
      <text x="575" y="92" textAnchor="middle" fill={mismatch ? '#fca5a5' : '#6ee7b7'} fontSize="11" fontWeight="700">computed tag</text>
      <rect x="520" y="120" width="110" height="34" rx="8" fill="#141828" stroke={hot('tag')} strokeWidth={target === 'tag' && stage >= 1 ? 2.5 : 1.5} />
      <text x="575" y="142" textAnchor="middle" fill={hot('tag')} fontSize="11" fontWeight="700">received tag</text>
      <g transform="translate(690 112)">
        <circle r="26" fill="#0A0E1A" stroke={mismatch ? '#f87171' : '#334155'} strokeWidth="2" />
        {mismatch && <circle r="26" fill="none" stroke="#f87171" strokeWidth="2" className="qvl-ring" />}
        <text y="7" textAnchor="middle" fill={mismatch ? '#fca5a5' : '#94a3b8'} fontSize="20" fontWeight="800">{mismatch ? '≠' : '?'}</text>
      </g>
      <ReleaseGate release={release} />
    </svg>
  )
}

export default function TamperLab({ reducedMotion, active = true }) {
  const [catalog, setCatalog] = useState({ status: 'loading', sizes: null, error: null })
  const [selection, setSelection] = useState({ target: 'ciphertext', byteIndex: 0 })
  const [run, dispatch] = useReducer(reducer, { status: 'idle', raw: null, error: null, details: [], history: [] })
  const mounted = useMounted()

  useEffect(() => {
    let cancelled = false
    securityLabApi.getCatalog()
      .then((data) => {
        if (cancelled) return
        const sizes = data?.tamper_region_sizes_bytes
        if (!validateRegionSizes(sizes)) {
          setCatalog({ status: 'error', sizes: null, error: 'The experiment catalogue is not recognised.' })
          return
        }
        setCatalog({ status: 'ready', sizes, error: null })
      })
      .catch((err) => {
        if (!cancelled) setCatalog({ status: 'error', sizes: null, error: err?.message || 'The experiment catalogue could not be loaded.' })
      })
    return () => { cancelled = true }
  }, [])

  const timeline = useMemo(() => (run.raw ? STAGES : []), [run.raw])
  // Stage-level animation only (CSS transitions), so no per-frame re-render.
  const playback = usePlayback(timeline, { reducedMotion })
  useAutoPause(active, playback.state, playback.actions)
  const stage = playback.state.stageIndex

  const pick = (target, byteIndex) => setSelection({ target, byteIndex })
  const sizes = catalog.sizes
  const maxIndex = sizes ? sizes[selection.target] - 1 : 0

  const execute = useCallback(async () => {
    const requested = { ...selection }
    dispatch({ type: 'START' })
    try {
      const raw = await securityLabApi.runTamper(requested.target, requested.byteIndex)
      if (!mounted.current) return
      const check = validateTamper(raw, requested)
      if (!check.ok) { dispatch({ type: 'FAIL', error: 'The backend response failed validation.', details: check.errors }); return }
      dispatch({ type: 'OK', raw })
    } catch (err) {
      if (mounted.current) dispatch({ type: 'FAIL', error: err?.message || 'The tampering experiment could not be run.' })
    }
  }, [selection, mounted])

  const auditExpected = useMemo(
    () => (run.raw ? { logId: run.raw.audit_log_id, eventType: 'CRYPTO_SECURITY_EXPERIMENT', outcome: run.raw.status } : null),
    [run.raw]
  )
  const [audit, verifyAudit] = useAuditVerify(auditExpected)

  const shown = run.raw
  const stale = shown && (shown.target !== selection.target || shown.byte_index !== selection.byteIndex)

  return (
    <div className="grid xl:grid-cols-[minmax(0,1fr)_360px] gap-5">
      <div className="space-y-4 min-w-0">
        <Card title="Ciphertext, tag, nonce and AAD tampering" icon={<ScanLine size={18} className="text-cyan-qv" />}
          badge={<Provenance kind="real" />}>
          <p className="text-xs text-gray-300 mb-3 leading-relaxed">
            Select any byte of the sealed synthetic message. The backend seals the message with
            a fresh AES-256-GCM key, flips the lowest bit of that byte and tries to decrypt.
            The result below is what the real decryption returned.
          </p>

          {catalog.status === 'error' && <ErrorNote title={catalog.error} />}

          {sizes && (
            <>
              <div className="flex flex-wrap items-center gap-2 mb-3">
                {TAMPER_ORDER.map((r) => (
                  <Button key={r} active={selection.target === r} disabled={run.status === 'running'}
                    onClick={() => pick(r, Math.min(selection.byteIndex, sizes[r] - 1))}
                    label={`Modify the ${TAMPER_TARGETS[r].label}`}>
                    <span className="w-2 h-2 rounded-full" style={{ background: TAMPER_TARGETS[r].color }} aria-hidden="true" />
                    {TAMPER_TARGETS[r].label}
                  </Button>
                ))}
              </div>

              <label className="flex flex-wrap items-center gap-3 text-xs text-gray-300 mb-3">
                Byte index
                <input type="range" min="0" max={maxIndex} value={selection.byteIndex}
                  disabled={run.status === 'running'}
                  onChange={(e) => pick(selection.target, Number(e.target.value))}
                  className="qvl-range w-48" aria-valuetext={`byte ${selection.byteIndex} of ${maxIndex + 1}`} />
                <span className="font-mono text-gray-100">{selection.byteIndex} / {maxIndex}</span>
              </label>

              <div className="p-3 rounded-xl border border-navy-mid bg-navy qvl-grid-bg">
                <SealedStrip sizes={sizes} selected={selection} disabled={run.status === 'running'}
                  tampered={Boolean(shown && !stale && stage >= 0)} onPick={pick} />
              </div>

              <div className="flex flex-wrap items-center gap-3 mt-4">
                <RunButton onClick={execute} running={run.status === 'running'}>Flip one bit and decrypt</RunButton>
                {stale && <span className="text-[11px] text-amber-300">The result below is for a different byte. Run again to update it.</span>}
              </div>
            </>
          )}

          {run.status === 'error' && <div className="mt-3"><ErrorNote title={run.error} details={run.details} /></div>}

          {shown && (
            <div className="mt-5">
              <div className="rounded-xl border border-navy-mid bg-navy qvl-grid-bg overflow-hidden">
                <TagPipeline target={shown.target} stage={stage} release={tamperRelease(shown, playback.state.finished ? 3 : stage)} />
              </div>
              <div className="mt-3">
                <StepControls count={STAGES.length} state={playback.state} actions={playback.actions}
                  reducedMotion={reducedMotion} titles={STAGES.map((s) => s.title)} />
              </div>
              <div className="mt-3 p-3 rounded-lg border border-navy-mid bg-navy/60 qvl-reveal" key={stage} aria-live="polite">
                <p className="text-[11px] text-gray-400">Step {stage + 1} of {STAGES.length}</p>
                <p className="text-sm font-semibold text-white">{STAGES[stage].title}</p>
                {stage === 0 && (
                  <p className="text-xs text-gray-200 mt-1">
                    {TAMPER_TARGETS[shown.target].label} byte {shown.byte_index}:{' '}
                    <span className="font-mono text-cyan-qv">0x{shown.original_byte_hex}</span> →{' '}
                    <span className="font-mono text-red-300">0x{shown.tampered_byte_hex}</span> (lowest bit flipped).
                  </p>
                )}
                {stage === 1 && <p className="text-xs text-gray-200 mt-1 leading-relaxed">{TAMPER_TARGETS[shown.target].explain}</p>}
                {stage === 2 && (
                  <div className="mt-2 flex items-center gap-3 qvl-stamp">
                    <ShieldX size={34} className={shown.tampering_detected ? 'text-red-400' : 'text-amber-300'} />
                    <div>
                      <p className={`text-sm font-bold ${shown.tampering_detected ? 'text-red-300' : 'text-amber-300'}`}>
                        {shown.tampering_detected ? shown.error : 'Tampering was NOT detected'}
                      </p>
                      <p className="text-xs text-gray-300">No plaintext was released: plaintext_returned = {String(shown.plaintext_returned)}.</p>
                    </div>
                  </div>
                )}
                {stage === 3 && (
                  <p className="text-xs text-gray-200 mt-1 flex items-center gap-2">
                    <Lock size={14} className="text-emerald-400" />
                    The same sealed message, unmodified, decrypted correctly:{' '}
                    <strong className={shown.untampered_decryption_verified ? 'text-emerald-300' : 'text-red-300'}>
                      {shown.untampered_decryption_verified ? 'verified' : 'failed'}
                    </strong>.
                  </p>
                )}
              </div>
            </div>
          )}
        </Card>
      </div>

      <div className="space-y-4 min-w-0">
        {shown && (
          <>
            <Card title="Real result">
              <Fact k="Target" v={TAMPER_TARGETS[shown.target].label} />
              <Fact k="Byte index" v={`${shown.byte_index} of ${shown.region_size_bytes}`} />
              <Fact k="Original → tampered" v={`0x${shown.original_byte_hex} → 0x${shown.tampered_byte_hex}`} mono />
              <Fact k="Tampering detected" v={String(shown.tampering_detected)} tone={shown.tampering_detected ? 'ok' : 'bad'} />
              <Fact k="Plaintext returned" v={String(shown.plaintext_returned)} tone="ok" />
              <div className="mt-2">
                <CheckRow ok={shown.untampered_decryption_verified} label="Untampered message decrypted (control)" />
                <CheckRow ok={shown.tampering_detected} label="Modified message rejected with InvalidTag" />
              </div>
              <p className="text-[11px] text-gray-400 mt-2">Synthetic message: “{shown.message}”</p>
            </Card>
            <Card title="Audit evidence">
              <AuditBadge audit={audit} onVerify={verifyAudit} logId={shown.audit_log_id} />
            </Card>
          </>
        )}
        <Card title="This session's runs" icon={<History size={16} className="text-violet-light" />}>
          {run.history.length ? (
            <ul className="space-y-1">
              {run.history.map((h) => (
                <li key={h.audit_log_id} className="flex items-center justify-between text-xs py-1 border-b border-navy-mid last:border-0">
                  <span className="text-gray-200">{TAMPER_TARGETS[h.target].short} · byte {h.byte_index}</span>
                  <Chip tone={h.tampering_detected ? 'green' : 'red'}>{h.tampering_detected ? 'detected' : 'missed'}</Chip>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-gray-400">No runs yet. Try every region: all four should be detected.</p>}
        </Card>
      </div>
    </div>
  )
}
