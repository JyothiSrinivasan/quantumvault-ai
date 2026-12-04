/**
 * QuantumVault AI — Network Visualizer side panels.
 *
 * Presentational components only (no Three.js). They keep two things clearly
 * apart:
 *   - "Verified backend evidence": values returned by the real TLS experiment.
 *   - "Conceptual playback": an illustration built from that evidence.
 */

import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Video,
  XCircle,
} from 'lucide-react'

import {
  AUTH_PROFILES,
  EXPERIMENTS,
  KEY_NOT_VERIFIED,
  KEY_NOT_VERIFIED_REJECTED,
} from './vizModel.js'
import { SPEEDS } from './playback.js'

const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-qv'

// ─── Shared bits ──────────────────────────────────────────────────────────────
export function Panel({ title, badge, children }) {
  return (
    <section className="bg-navy-light border border-navy-mid rounded-xl p-4 min-w-0">
      <div className="flex items-start justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold text-white">{title}</h2>
        {badge}
      </div>
      {children}
    </section>
  )
}

function Chip({ tone = 'gray', children }) {
  const tones = {
    gray: 'border-gray-500/50 text-gray-200',
    cyan: 'border-cyan-qv/50 text-cyan-qv',
    violet: 'border-violet/60 text-violet-light',
    amber: 'border-amber-500/60 text-amber-300',
    green: 'border-emerald-500/60 text-emerald-300',
    red: 'border-red-500/60 text-red-300',
  }
  return (
    <span
      className={`inline-block px-2 py-0.5 rounded border text-[10px] font-semibold tracking-wide whitespace-nowrap ${tones[tone]}`}
    >
      {children}
    </span>
  )
}

const TEXT_TONES = {
  neutral: 'text-gray-100',
  ok: 'text-emerald-300',
  bad: 'text-red-300',
  warn: 'text-amber-300',
  muted: 'text-gray-400',
}

function Row({ label, value, tone = 'neutral', sub }) {
  return (
    <div className="py-1.5 border-b border-navy-mid last:border-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-gray-300 shrink-0">{label}</span>
        <span
          className={`text-xs font-mono text-right break-words min-w-0 ${TEXT_TONES[tone]}`}
        >
          {value}
        </span>
      </div>
      {sub && <p className="text-[11px] text-gray-400 mt-1 leading-snug">{sub}</p>}
    </div>
  )
}

// ─── Experiment selection ─────────────────────────────────────────────────────
export function ExperimentPanel({
  catalog,
  selection,
  onChange,
  onRun,
  running,
  staleNote,
}) {
  const ready = catalog.status === 'ready'
  const experiment = EXPERIMENTS[selection.experiment]
  const profile = catalog.profiles.find((p) => p.id === selection.authentication)

  return (
    <Panel title="Run a real TLS experiment">
      <p className="text-xs text-gray-300 mb-3">
        Runs a live local OpenSSL experiment through the backend. Only the
        allowlisted experiments below can be requested.
      </p>

      {catalog.status === 'loading' && (
        <p className="text-xs text-gray-300 flex items-center gap-2" role="status">
          <Loader2 size={14} className="animate-spin text-violet" />
          Loading the experiment catalogue…
        </p>
      )}

      {catalog.status === 'error' && (
        <p className="text-xs text-red-300 flex items-start gap-2" role="alert">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          {catalog.error}
        </p>
      )}

      {ready && (
        <div className="space-y-3">
          <div>
            <label htmlFor="nv-experiment" className="block text-xs text-gray-200 mb-1">
              Experiment
            </label>
            <select
              id="nv-experiment"
              value={selection.experiment}
              disabled={running}
              onChange={(e) => onChange({ ...selection, experiment: e.target.value })}
              className={`w-full bg-navy-mid border border-navy-mid rounded-lg px-2 py-1.5 text-xs text-gray-100 disabled:opacity-50 ${FOCUS}`}
            >
              {catalog.experiments.map((id) => (
                <option key={id} value={id}>{EXPERIMENTS[id].title}</option>
              ))}
            </select>
            {experiment && (
              <p className="text-[11px] text-gray-400 mt-1">{experiment.summary}</p>
            )}
          </div>

          <div>
            <label htmlFor="nv-auth" className="block text-xs text-gray-200 mb-1">
              Authentication profile
            </label>
            <select
              id="nv-auth"
              value={selection.authentication}
              disabled={running}
              onChange={(e) => onChange({ ...selection, authentication: e.target.value })}
              className={`w-full bg-navy-mid border border-navy-mid rounded-lg px-2 py-1.5 text-xs text-gray-100 disabled:opacity-50 ${FOCUS}`}
            >
              {catalog.profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.type === 'POST_QUANTUM' ? 'post-quantum' : 'classical'})
                </option>
              ))}
            </select>
            {profile && (
              <p className="text-[11px] text-gray-400 mt-1">
                Configured signature algorithm: {profile.signature || 'not reported'}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onRun}
            disabled={running}
            className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-violet hover:bg-violet-light text-white text-sm font-semibold transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${FOCUS}`}
          >
            {running ? (
              <><Loader2 size={15} className="animate-spin" /> Running experiment…</>
            ) : (
              <><Play size={15} /> Run experiment</>
            )}
          </button>

          {staleNote && (
            <p className="text-[11px] text-amber-300 leading-snug" role="status">
              {staleNote}
            </p>
          )}
        </div>
      )}
    </Panel>
  )
}

// ─── Verified evidence ────────────────────────────────────────────────────────
const KEY_LABELS = {
  HYBRID: ['Hybrid · X25519 + ML-KEM-768', 'ok'],
  CLASSICAL: ['Classical · X25519 (not post-quantum)', 'neutral'],
  NOT_ESTABLISHED: [KEY_NOT_VERIFIED_REJECTED, 'bad'],
  UNVERIFIED: [KEY_NOT_VERIFIED, 'warn'],
}

const VERDICT_LABELS = {
  VERIFIED_CONNECTION: ['Connected and verified', 'ok'],
  EXPECTED_REJECTION: ['Rejected as expected · security test passed', 'ok'],
  UNEXPECTED_REJECTION: ['Rejected unexpectedly · test failed', 'bad'],
  UNEXPECTED_ACCEPTANCE: ['Accepted unexpectedly · test failed', 'bad'],
  INCOMPLETE_EVIDENCE: ['Evidence incomplete', 'warn'],
}

function AuditStatus({ audit, onVerify }) {
  if (!audit || audit.status === 'idle') return null
  const tone =
    audit.status === 'verified' ? 'text-emerald-300'
      : audit.status === 'failed' ? 'text-red-300' : 'text-gray-300'
  return (
    <div className="py-1.5" role="status" aria-live="polite">
      <div className={`flex items-start gap-2 text-[11px] ${tone}`}>
        {audit.status === 'checking' && <Loader2 size={13} className="animate-spin mt-0.5 shrink-0" />}
        {audit.status === 'verified' && <ShieldCheck size={13} className="mt-0.5 shrink-0" />}
        {audit.status === 'failed' && <XCircle size={13} className="mt-0.5 shrink-0" />}
        <span>
          {audit.status === 'checking' && 'Checking the audit record…'}
          {audit.status === 'verified' && 'Audit record found: id, event type and outcome match this result.'}
          {audit.status === 'failed' && `Audit record could not be confirmed. ${(audit.reasons || []).join(' ')}`}
        </span>
      </div>
      {audit.status !== 'checking' && onVerify && (
        <button
          type="button"
          onClick={onVerify}
          className={`mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-navy-mid bg-navy-mid text-[11px] text-gray-100 hover:border-violet/60 ${FOCUS}`}
        >
          <RefreshCw size={12} /> Verify again
        </button>
      )}
    </div>
  )
}

export function EvidencePanel({ run, view, audit, onVerifyAudit }) {
  const badge = <Chip tone="cyan">Backend evidence</Chip>

  if (run.status === 'running') {
    return (
      <Panel title="Verified evidence" badge={badge}>
        <p className="text-xs text-gray-200 flex items-center gap-2" role="status">
          <Loader2 size={14} className="animate-spin text-violet" />
          Running the real experiment. Previous evidence has been cleared.
        </p>
      </Panel>
    )
  }

  if (run.status === 'error' || run.status === 'invalid') {
    return (
      <Panel title="Verified evidence" badge={badge}>
        <p className="text-xs text-red-300 flex items-start gap-2" role="alert">
          <XCircle size={14} className="mt-0.5 shrink-0" />
          {run.error}
        </p>
        {run.details?.length > 0 && (
          <ul className="mt-2 list-disc pl-5 text-[11px] text-gray-300 space-y-0.5">
            {run.details.map((d) => <li key={d}>{d}</li>)}
          </ul>
        )}
        <p className="text-[11px] text-gray-400 mt-2">
          No evidence is shown and nothing is animated for this run.
        </p>
      </Panel>
    )
  }

  if (!view) {
    return (
      <Panel title="Verified evidence" badge={badge}>
        <p className="text-xs text-gray-300 mb-2">
          No experiment has been run. This panel shows backend results only;
          until then every field stays empty.
        </p>
        {[
          'TLS protocol', 'Negotiated group', 'Key establishment',
          'Authentication (configured)', 'Authentication (verified)',
          'Certificate verified', 'Connection outcome', 'Cipher suite',
          'HTTP status', 'Audit reference',
        ].map((label) => (
          <Row key={label} label={label} value="Not loaded" tone="muted" />
        ))}
      </Panel>
    )
  }

  const [keyText, keyTone] = KEY_LABELS[view.keyEstablishment] || KEY_LABELS.UNVERIFIED
  const [verdictText, verdictTone] = VERDICT_LABELS[view.verdict]
  const auth = view.authentication
  const authType = auth.configuredType === 'POST_QUANTUM' ? 'post-quantum' : 'classical'
  const profileTitle = EXPERIMENTS[view.experiment]?.title

  return (
    <Panel title="Verified evidence" badge={badge}>
      <p className="text-[11px] text-gray-400 mb-2">
        From the real backend run of “{profileTitle}” with {AUTH_PROFILES[view.profileId]?.label}.
      </p>

      <Row label="TLS protocol" value={view.protocol ?? 'Not reported'} tone={view.protocol ? 'neutral' : 'muted'} />
      <Row label="Negotiated group" value={view.negotiatedGroup ?? 'Not reported'} tone={view.negotiatedGroup ? 'neutral' : 'muted'} />
      <Row label="Key establishment" value={keyText} tone={keyTone} />
      <Row label="Authentication (configured)" value={`${auth.label} · ${authType}`} />
      <Row
        label="Authentication (verified)"
        value={auth.verified ? `Verified · ${auth.label}` : 'Not verified'}
        tone={auth.verified ? 'ok' : 'bad'}
        sub={auth.reason}
      />
      <Row
        label="Certificate verified"
        value={view.certificateVerified ? 'Yes' : 'No'}
        tone={view.certificateVerified ? 'ok' : 'bad'}
      />
      <Row
        label="Connection outcome"
        value={view.outcome}
        tone={view.outcome === 'CONNECTED' ? 'ok' : 'warn'}
        sub={`${verdictText}. Expected: ${view.expectedOutcome}.`}
      />
      <Row label="Cipher suite" value={view.cipherSuite ?? 'Not reported'} tone={view.cipherSuite ? 'neutral' : 'muted'} />
      <Row label="HTTP status" value={view.httpStatus ?? 'Not reported'} tone={view.httpStatus === 200 ? 'ok' : 'muted'} />
      <Row label="Audit reference" value={view.auditRef} />
      <AuditStatus audit={audit} onVerify={onVerifyAudit} />

      <div
        className={`mt-3 p-2.5 rounded-lg border text-[11px] leading-snug flex items-start gap-2 ${
          verdictTone === 'ok'
            ? 'border-emerald-700/50 bg-emerald-900/20 text-emerald-100'
            : verdictTone === 'bad'
              ? 'border-red-700/50 bg-red-900/20 text-red-100'
              : 'border-amber-700/50 bg-amber-900/20 text-amber-100'
        }`}
      >
        {verdictTone === 'ok'
          ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
          : <ShieldAlert size={14} className="mt-0.5 shrink-0" />}
        <span>
          <strong className="font-semibold">Interpretation (derived in the browser from the fields above): </strong>
          {view.posture}
        </span>
      </div>
    </Panel>
  )
}

// ─── Playback ─────────────────────────────────────────────────────────────────
function StageProgress({ timeline, state, progressRef, onGoto }) {
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    if (!state.playing) {
      setProgress(progressRef.current)
      return undefined
    }
    const id = setInterval(() => setProgress(progressRef.current), 100)
    return () => clearInterval(id)
  }, [state.playing, state.stageIndex, state.epoch, progressRef])

  return (
    <div className="flex gap-1" role="group" aria-label="Playback stages">
      {timeline.map((stage, i) => {
        const fill = i < state.stageIndex ? 100
          : i === state.stageIndex ? Math.round(progress * 100) : 0
        return (
          <button
            key={stage.id}
            type="button"
            onClick={() => onGoto(i)}
            aria-label={`Go to stage ${i + 1}: ${stage.title}`}
            aria-current={i === state.stageIndex ? 'step' : undefined}
            title={stage.title}
            className={`relative h-3 flex-1 rounded-full overflow-hidden bg-navy-mid border ${FOCUS} ${
              i === state.stageIndex ? 'border-violet-light' : 'border-transparent'
            }`}
          >
            <span
              className="absolute inset-y-0 left-0 bg-violet-light"
              style={{ width: `${fill}%` }}
            />
          </button>
        )
      })}
    </div>
  )
}

function IconButton({ onClick, disabled, label, children, active }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${FOCUS} ${
        active
          ? 'bg-violet/40 border-violet text-white'
          : 'bg-navy-mid border-navy-mid text-gray-100 hover:border-violet/60'
      }`}
    >
      {children}
    </button>
  )
}

const KIND_CHIPS = {
  intro: ['gray', 'Connection'],
  key: ['cyan', 'Key establishment'],
  auth: ['amber', 'Authentication'],
  validation: ['amber', 'Validation'],
  data: ['violet', 'Application data'],
  reject: ['red', 'Rejected'],
  warning: ['amber', 'Warning'],
  summary: ['gray', 'Outcome'],
}

export function PlaybackPanel({
  timeline,
  state,
  progressRef,
  actions,
  reducedMotion,
  cinematic,
  onCinematic,
}) {
  const has = timeline.length > 0
  const stage = timeline[state.stageIndex]
  const [chipTone, chipLabel] = stage ? KIND_CHIPS[stage.kind] || KIND_CHIPS.intro : KIND_CHIPS.intro

  const playLabel = state.playing
    ? 'Pause'
    : state.finished
      ? 'Play again'
      : state.stageIndex > 0
        ? 'Resume'
        : 'Play'

  return (
    <Panel
      title="Conceptual playback"
      badge={<Chip tone="violet">Illustration · not a packet capture</Chip>}
    >
      <p className="text-[11px] text-gray-300 mb-3">
        This animation illustrates the cryptographic concepts using the
        verified result of the last run. Replaying it never reruns the TLS
        experiment, and it does not show exact TLS messages or any key
        material.
      </p>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <IconButton
          label="Replay from the first stage"
          disabled={!has}
          onClick={() => (reducedMotion ? actions.goto(0) : actions.replay())}
        >
          <RotateCcw size={14} /> Replay
        </IconButton>
        <IconButton label="Previous stage" disabled={!has} onClick={actions.prev}>
          <SkipBack size={14} /> Back
        </IconButton>
        <IconButton
          label={reducedMotion ? 'Playback is manual in reduced-motion mode' : playLabel}
          disabled={!has || reducedMotion}
          onClick={state.playing ? actions.pause : actions.play}
        >
          {state.playing ? <Pause size={14} /> : <Play size={14} />} {playLabel}
        </IconButton>
        <IconButton label="Next stage" disabled={!has} onClick={actions.next}>
          Next <SkipForward size={14} />
        </IconButton>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span className="text-xs text-gray-300">Speed</span>
        {SPEEDS.map((s) => (
          <IconButton
            key={s}
            label={`Playback speed ${s} times`}
            active={state.speed === s}
            disabled={!has}
            onClick={() => actions.setSpeed(s)}
          >
            {s}×
          </IconButton>
        ))}
        <span className="mx-1 h-5 w-px bg-navy-mid" aria-hidden="true" />
        <IconButton
          label="Toggle cinematic camera"
          active={cinematic}
          disabled={reducedMotion}
          onClick={onCinematic}
        >
          <Video size={14} /> Cinematic camera
        </IconButton>
      </div>

      {reducedMotion && (
        <p className="text-[11px] text-gray-300 mb-3">
          Reduced motion is on, so playback is manual. Use Back and Next to
          step; each stage shows its final state.
        </p>
      )}

      {has ? (
        <>
          <StageProgress
            timeline={timeline}
            state={state}
            progressRef={progressRef}
            onGoto={actions.goto}
          />
          <div className="mt-3" aria-live="polite" aria-atomic="true">
            <div className="flex items-center gap-2 mb-1">
              <Chip tone={chipTone}>{chipLabel}</Chip>
              <span className="text-[11px] text-gray-400">
                Stage {state.stageIndex + 1} of {timeline.length}
                {state.finished ? ' · finished' : ''}
              </span>
            </div>
            <p className="text-sm font-semibold text-white">{stage.title}</p>
            <p className="text-xs text-gray-200 leading-relaxed mt-1">
              {stage.explanation}
            </p>
          </div>
        </>
      ) : (
        <p className="text-xs text-gray-300">
          Run an experiment to generate a playback. Without evidence there is
          nothing to illustrate.
        </p>
      )}
    </Panel>
  )
}

// ─── Visual key ───────────────────────────────────────────────────────────────
function Swatch({ color, shape = 'circle' }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block w-3 h-3 shrink-0 ${shape === 'circle' ? 'rounded-full' : shape === 'diamond' ? 'rotate-45' : 'rounded-sm'}`}
      style={{ background: color }}
    />
  )
}

export function VisualKey() {
  const items = [
    ['#00D4FF', 'circle', 'Cyan strand: X25519 key exchange (classical)'],
    ['#9B4FDE', 'circle', 'Violet strand: ML-KEM-768 key exchange (post-quantum)'],
    ['#6f7bff', 'circle', 'Braided, stitched strands: hybrid fusion'],
    ['#fbbf24', 'square', 'Amber card: RSA-2048 authentication (classical)'],
    ['#fb923c', 'diamond', 'Orange diamond: ECDSA P-256 authentication (classical)'],
    ['#e879f9', 'diamond', 'Magenta crystal: ML-DSA-65 authentication (post-quantum)'],
    ['#f1f5f9', 'square', 'Locked cube: encrypted data. Open cube: decrypted'],
    ['#f87171', 'circle', 'Red ring: the connection was rejected here'],
    ['#8ab4c4', 'circle', 'Grey pulses: idle decoration, not traffic'],
  ]
  return (
    <Panel title="Visual key">
      <ul className="space-y-1.5 text-[11px] text-gray-200">
        {items.map(([color, shape, text]) => (
          <li key={text} className="flex items-start gap-2">
            <span className="mt-0.5"><Swatch color={color} shape={shape} /></span>
            {text}
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-gray-400 mt-3">
        Key establishment, authentication and application data use separate
        lanes because they are separate cryptographic functions.
      </p>
    </Panel>
  )
}

// ─── Result banner (top-level outcome) ────────────────────────────────────────
export function ResultBanner({ run, view }) {
  let tone = 'border-navy-mid bg-navy-light text-gray-200'
  let text = 'Ready. Choose an experiment and run it to generate verified evidence.'
  let icon = null

  if (run.status === 'running') {
    tone = 'border-violet/60 bg-violet/10 text-violet-light'
    text = 'Running the real TLS experiment…'
    icon = <Loader2 size={16} className="animate-spin shrink-0" />
  } else if (run.status === 'error' || run.status === 'invalid') {
    tone = 'border-red-700/60 bg-red-900/20 text-red-200'
    text = 'No verified evidence: the experiment did not produce a valid result.'
    icon = <XCircle size={16} className="shrink-0" />
  } else if (view) {
    const label = EXPERIMENTS[view.experiment]?.title
    const auth = view.authentication.label
    if (view.verdict === 'VERIFIED_CONNECTION') {
      tone = 'border-emerald-700/60 bg-emerald-900/20 text-emerald-100'
      text = `Verified connection · ${label} · ${auth}. ${view.posture}`
      icon = <CheckCircle2 size={16} className="shrink-0" />
    } else if (view.verdict === 'EXPECTED_REJECTION') {
      tone = 'border-amber-700/60 bg-amber-900/20 text-amber-100'
      text = `Rejected as expected · ${label} · ${auth} · ${view.outcome}. ${KEY_NOT_VERIFIED_REJECTED}`
      icon = <ShieldCheck size={16} className="shrink-0" />
    } else {
      tone = 'border-red-700/60 bg-red-900/20 text-red-100'
      text = `Security test failed or evidence incomplete · ${label} · ${auth} · ${view.outcome}.`
      icon = <ShieldAlert size={16} className="shrink-0" />
    }
  }

  return (
    <div
      className={`p-3 rounded-lg border text-xs sm:text-sm flex items-start gap-2 leading-snug ${tone}`}
      role="status"
      aria-live="polite"
    >
      {icon}
      <span>{text}</span>
    </div>
  )
}

// ─── Component breakdown ──────────────────────────────────────────────────────
const COMPONENT_META = {
  x25519: { color: '#00D4FF', empty: 'X25519 key exchange (classical)' },
  mlkem: { color: '#9B4FDE', empty: 'ML-KEM-768 key exchange (post-quantum)' },
  authentication: { color: '#fbbf24', empty: 'Certificate authentication' },
  data: { color: '#f1f5f9', empty: 'Encrypted application data (AES-GCM)' },
}

const COMPONENT_STATUS = {
  NEGOTIATED: ['Negotiated', 'ok'],
  VERIFIED: ['Verified', 'ok'],
  PROTECTED: ['Protected', 'ok'],
  NOT_VERIFIED: ['Not verified', 'bad'],
  NOT_USED: ['Not used', 'muted'],
  NOT_SHOWN: ['Not shown', 'muted'],
}

const AUTH_COLOR = { rsa: '#fbbf24', ecdsa_p256: '#fb923c', mldsa65: '#e879f9' }

export function ComponentsPanel({ view }) {
  return (
    <Panel
      title="Cryptographic components"
      badge={<Chip tone="cyan">Derived from evidence</Chip>}
    >
      <p className="text-[11px] text-gray-300 mb-2">
        Four separate functions. The backend reports the key-exchange group
        as one value, so the X25519 and ML-KEM-768 parts are never claimed to
        be verified separately.
      </p>
      <ul className="space-y-2">
        {Object.entries(COMPONENT_META).map(([id, meta]) => {
          const c = view?.components?.[id]
          const color = id === 'authentication' && view
            ? AUTH_COLOR[view.profileId] : meta.color
          const [statusText, tone] = c ? COMPONENT_STATUS[c.status] : ['Not loaded', 'muted']
          return (
            <li key={id} className="flex items-start gap-2">
              <span
                aria-hidden="true"
                className="mt-1 inline-block w-2.5 h-2.5 rounded-full shrink-0"
                style={{ background: color }}
              />
              <div className="min-w-0">
                <p className="text-xs text-gray-100">
                  {c ? c.label : meta.empty}
                  <span className={`ml-2 font-mono text-[11px] ${TEXT_TONES[tone]}`}>
                    {statusText}
                  </span>
                </p>
                {c && <p className="text-[11px] text-gray-400 leading-snug mt-0.5">{c.detail}</p>}
              </div>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

// ─── Persisted migration session ──────────────────────────────────────────────
const MIGRATION_CHIPS = {
  VERIFIED: ['green', 'Verified migration'],
  FAILED_RECOVERED: ['amber', 'Failed · recovery verified'],
  APPROVED_UNVERIFIED: ['amber', 'Approved · not verified'],
  REJECTED: ['red', 'Rejected by human decision'],
  NOT_APPROVED: ['gray', 'Not approved'],
  MANUAL_REVIEW: ['amber', 'Manual review required'],
  INCONSISTENT: ['red', 'Inconsistent evidence'],
}

export function MigrationPanel({
  autoSessionId,
  manualId,
  onManualId,
  onLoad,
  state,
  audit,
  onVerifyAudit,
}) {
  const view = state.view
  const [chipTone, chipLabel] = view ? MIGRATION_CHIPS[view.status] : ['gray', '']

  return (
    <Panel
      title="Migration session"
      badge={<Chip tone="cyan">Persisted workflow state</Chip>}
    >
      <p className="text-[11px] text-gray-300 mb-2">
        Read-only. This panel loads stored workflow records and never starts,
        approves or verifies a migration. Use the{' '}
        <Link to="/migration" className="text-cyan-qv underline">Migration page</Link>{' '}
        for that.
      </p>

      {autoSessionId && (
        <p className="text-[11px] text-gray-300 mb-2">
          Session detected in this browser tab:{' '}
          <span className="font-mono text-cyan-qv break-all">{autoSessionId}</span>
        </p>
      )}

      <label htmlFor="nv-session" className="block text-xs text-gray-200 mb-1">
        Session ID
      </label>
      <div className="flex gap-2">
        <input
          id="nv-session"
          type="text"
          value={manualId}
          onChange={(e) => onManualId(e.target.value)}
          placeholder="Paste a session ID"
          spellCheck={false}
          autoComplete="off"
          className={`min-w-0 flex-1 bg-navy-mid border border-navy-mid rounded-lg px-2 py-1.5 text-xs font-mono text-gray-100 placeholder:text-gray-500 ${FOCUS}`}
        />
        <button
          type="button"
          onClick={onLoad}
          disabled={state.status === 'loading'}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet hover:bg-violet-light text-white text-xs font-semibold disabled:opacity-60 ${FOCUS}`}
        >
          {state.status === 'loading'
            ? <Loader2 size={13} className="animate-spin" />
            : <RefreshCw size={13} />}
          Load
        </button>
      </div>

      {state.status === 'error' && (
        <p className="mt-3 text-xs text-red-300 flex items-start gap-2" role="alert">
          <XCircle size={14} className="mt-0.5 shrink-0" /> {state.error}
        </p>
      )}

      {state.status === 'idle' && !autoSessionId && (
        <p className="mt-3 text-xs text-gray-300">
          No session loaded. Enter a session ID, or start one on the Migration page.
        </p>
      )}

      {view && (
        <div className="mt-3">
          <div className="flex items-center gap-2 mb-1">
            <Chip tone={chipTone}>{chipLabel}</Chip>
          </div>
          <p className="text-[11px] text-gray-200 leading-snug mb-2">{view.statusText}</p>

          <Row label="Session" value={view.sessionId} />
          <Row label="Workflow phase" value={view.phase} />
          <Row
            label="Human approval"
            value={view.approval.status === 'NONE' ? 'None recorded' : view.approval.status}
            tone={view.approval.status === 'APPROVED' ? 'ok' : view.approval.status === 'REJECTED' ? 'bad' : 'muted'}
            sub={view.approval.timestamp ? `Recorded ${view.approval.timestamp}` : undefined}
          />
          <Row label="Persisted server group" value={view.configuration.serverGroup} />
          <Row label="Persisted client group" value={view.configuration.clientGroup} />
          <Row label="Configured authentication" value={view.configuration.authentication} />

          {view.verification ? (
            <>
              <Row label="Group before migration" value={view.verification.before} />
              <Row label="Group attempted" value={view.verification.attempted ?? 'Not reported'} />
              <Row
                label="Group negotiated in verification"
                value={view.verification.negotiatedGroup ?? 'Not reported'}
              />
              <Row
                label="Verification outcome"
                value={view.verification.outcome}
                tone={view.verification.outcome === 'SUCCESS' ? 'ok' : 'bad'}
                sub={view.verification.failureReason || undefined}
              />
              <Row label="Rollback status" value={view.verification.rollbackStatus ?? 'Not reported'} />
              <Row
                label="Authentication"
                value={view.verification.authenticationRemainsClassical
                  ? 'Remains classical' : 'Not reported as classical'}
                tone="warn"
              />
              <Row label="Verification audit ref" value={view.auditRef} />
              <AuditStatus audit={audit} onVerify={onVerifyAudit} />
            </>
          ) : (
            <Row label="Verification result" value="No report available" tone="muted" />
          )}
        </div>
      )}
    </Panel>
  )
}
