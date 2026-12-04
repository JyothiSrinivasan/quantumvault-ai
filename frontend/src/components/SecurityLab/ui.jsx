/**
 * Shared presentational components for the Step 30B laboratories.
 * No Three.js. Provenance badges make the REAL / HYPOTHETICAL distinction
 * explicit everywhere.
 */

import React from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Ghost,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SkipBack,
  SkipForward,
  XCircle,
} from 'lucide-react'

import { SPEEDS } from '../NetworkVisualizer/playback.js'

export const FOCUS =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-qv'

export function Card({ title, icon, badge, children, className = '' }) {
  return (
    <section className={`qvl-card p-4 sm:p-5 min-w-0 ${className}`}>
      {(title || badge) && (
        <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
          <h2 className="text-sm sm:text-base font-semibold text-white flex items-center gap-2">
            {icon}
            {title}
          </h2>
          {badge}
        </div>
      )}
      {children}
    </section>
  )
}

const CHIP_TONES = {
  gray: 'border-gray-500/50 text-gray-200 bg-gray-500/5',
  cyan: 'border-cyan-qv/50 text-cyan-qv bg-cyan-qv/5',
  violet: 'border-violet/60 text-violet-light bg-violet/10',
  amber: 'border-amber-500/60 text-amber-300 bg-amber-500/5',
  green: 'border-emerald-500/60 text-emerald-300 bg-emerald-500/5',
  red: 'border-red-500/60 text-red-300 bg-red-500/5',
}

export const TONE_TO_CHIP = { ok: 'green', bad: 'red', warn: 'amber', muted: 'gray', violet: 'violet', cyan: 'cyan', amber: 'amber', red: 'red', gray: 'gray' }

export function Chip({ tone = 'gray', children, title }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold tracking-wide whitespace-nowrap ${CHIP_TONES[TONE_TO_CHIP[tone] || tone] || CHIP_TONES.gray}`}
    >
      {children}
    </span>
  )
}

/** Provenance badge: REAL experiment vs HYPOTHETICAL simulation. */
export function Provenance({ kind }) {
  if (kind === 'real') {
    return (
      <Chip tone="cyan" title="Values come from a real backend cryptographic operation.">
        <FlaskConical size={11} /> REAL EXPERIMENT
      </Chip>
    )
  }
  if (kind === 'evidence') {
    return (
      <Chip tone="green" title="Loaded by the backend from an audit record of a real experiment.">
        <ShieldCheck size={11} /> RECORDED EVIDENCE
      </Chip>
    )
  }
  if (kind === 'assessed') {
    return (
      <Chip tone="violet" title="Classified and audited by the backend from recorded evidence plus hypothetical parameters. Not evidence of an attack.">
        BACKEND-ASSESSED · HYPOTHETICAL
      </Chip>
    )
  }
  if (kind === 'rule') {
    return (
      <Chip tone="gray" title="Computed by deterministic rules for comparison; not from your experiment.">
        RULE COMPARISON
      </Chip>
    )
  }
  if (kind === 'preview') {
    return (
      <Chip tone="amber" title="Computed in the browser from the published rules; not yet assessed by the backend.">
        PREVIEW · NOT ASSESSED
      </Chip>
    )
  }
  return (
    <Chip tone="violet" title="Hypothetical future scenario. Nothing is captured or decrypted.">
      <Ghost size={11} /> HYPOTHETICAL SIMULATION
    </Chip>
  )
}

export function Button({ onClick, disabled, children, variant = 'secondary', label, active, type = 'button' }) {
  const styles = {
    primary: 'bg-violet hover:bg-violet-light text-white border-violet shadow-[0_0_24px_-6px_rgba(155,79,222,0.8)]',
    secondary: active
      ? 'bg-violet/40 border-violet text-white'
      : 'bg-navy-mid border-navy-mid text-gray-100 hover:border-violet/60',
    cyan: 'bg-cyan-qv/10 border-cyan-qv/50 text-cyan-qv hover:bg-cyan-qv/20',
  }
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={variant === 'secondary' && active !== undefined ? active : undefined}
      className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${FOCUS} ${styles[variant]}`}
    >
      {children}
    </button>
  )
}

export function RunButton({ onClick, running, disabled, children }) {
  return (
    <Button variant="primary" onClick={onClick} disabled={running || disabled}>
      {running ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}
      {running ? 'Running real experiment…' : children}
    </Button>
  )
}

export function ErrorNote({ title, details }) {
  return (
    <div role="alert" className="p-3 rounded-lg border border-red-700/60 bg-red-900/20 text-xs text-red-100">
      <p className="font-semibold flex items-center gap-2"><XCircle size={14} /> {title}</p>
      {details?.length > 0 && (
        <ul className="mt-1 list-disc list-inside text-red-200/90 space-y-0.5">
          {details.slice(0, 6).map((d) => <li key={d}>{d}</li>)}
        </ul>
      )}
    </div>
  )
}

const FACT_TONE = {
  ok: 'text-emerald-300', bad: 'text-red-300', warn: 'text-amber-300',
  muted: 'text-gray-400', neutral: 'text-gray-100', violet: 'text-violet-light', cyan: 'text-cyan-qv',
}

export function Fact({ k, v, tone = 'neutral', mono }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 border-b border-navy-mid">
      <span className="text-gray-400 shrink-0">{k}</span>
      <span className={`text-right break-all ${mono ? 'font-mono text-[11px]' : ''} ${FACT_TONE[tone] || FACT_TONE.neutral}`}>{v}</span>
    </div>
  )
}

export function CheckRow({ label, ok, detail }) {
  return (
    <div className="flex items-start gap-2 py-1.5 border-b border-navy-mid last:border-0">
      {ok
        ? <CheckCircle2 size={15} className="text-emerald-400 shrink-0 mt-0.5" aria-label="passed" />
        : <AlertTriangle size={15} className="text-red-400 shrink-0 mt-0.5" aria-label="failed" />}
      <div className="min-w-0">
        <p className="text-xs text-gray-100">{label}</p>
        {detail && <p className="text-[11px] text-gray-400 leading-snug">{detail}</p>}
      </div>
    </div>
  )
}

export function AuditBadge({ audit, onVerify, logId }) {
  const map = {
    idle: ['gray', 'Not checked'],
    checking: ['amber', 'Checking audit record…'],
    verified: ['green', 'Audit record found'],
    failed: ['red', 'Audit check failed'],
  }
  const [tone, text] = map[audit.status] || map.idle
  return (
    <div className="text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Chip tone={tone}>{text}</Chip>
        <Button onClick={onVerify} disabled={!logId || audit.status === 'checking'} label="Verify the audit record again">
          <RefreshCw size={12} /> Verify again
        </Button>
      </div>
      {logId && <p className="mt-1.5 font-mono text-[11px] text-gray-400 break-all">{logId}</p>}
      {audit.status === 'failed' && audit.reasons?.length > 0 && (
        <p className="mt-1 text-[11px] text-red-300">{audit.reasons.join(' ')}</p>
      )}
    </div>
  )
}

/**
 * Compact playback controls bound to the Network Visualizer playback
 * reducer. Playback never calls the backend.
 */
export function StepControls({ count, state, actions, reducedMotion, titles = [] }) {
  const has = count > 0
  const playLabel = state.playing ? 'Pause' : state.finished ? 'Play again' : state.stageIndex > 0 ? 'Resume' : 'Play'
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button label="Replay from the first step" disabled={!has}
          onClick={() => (reducedMotion ? actions.goto(0) : actions.replay())}>
          <RotateCcw size={13} /> Replay
        </Button>
        <Button label="Previous step" disabled={!has} onClick={actions.prev}>
          <SkipBack size={13} /> Back
        </Button>
        <Button
          label={reducedMotion ? 'Playback is manual in reduced-motion mode' : playLabel}
          disabled={!has || reducedMotion}
          onClick={state.playing ? actions.pause : actions.play}
        >
          {state.playing ? <Pause size={13} /> : <Play size={13} />} {playLabel}
        </Button>
        <Button label="Next step" disabled={!has} onClick={actions.next}>
          Next <SkipForward size={13} />
        </Button>
        <span className="mx-1 h-5 w-px bg-navy-mid" aria-hidden="true" />
        {SPEEDS.map((s) => (
          <Button key={s} label={`Playback speed ${s} times`} active={state.speed === s}
            disabled={!has} onClick={() => actions.setSpeed(s)}>
            {s}×
          </Button>
        ))}
      </div>
      {has && (
        <div className="flex gap-1" role="group" aria-label="Steps">
          {Array.from({ length: count }, (_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => actions.goto(i)}
              aria-label={`Go to step ${i + 1}${titles[i] ? `: ${titles[i]}` : ''}`}
              aria-current={i === state.stageIndex ? 'step' : undefined}
              className={`h-2 flex-1 rounded-full transition-colors ${FOCUS} ${
                i < state.stageIndex || (i === state.stageIndex && state.finished)
                  ? 'bg-violet-light'
                  : i === state.stageIndex ? 'bg-cyan-qv' : 'bg-navy-mid hover:bg-violet/40'
              }`}
            />
          ))}
        </div>
      )}
      {reducedMotion && (
        <p className="text-[11px] text-gray-400">Reduced motion is on: step manually; each step shows its final state.</p>
      )}
    </div>
  )
}
