/**
 * QuantumVault AI — Harvest-Now-Decrypt-Later simulation (Step 30B).
 *
 * Kept deliberately apart on this page:
 *   - RECORDED EVIDENCE: a real local TLS experiment. The backend later
 *     reloads it from its audit record; the browser cannot supply evidence.
 *   - HYPOTHETICAL SIMULATION: the recording adversary (Quantum Ghost), the
 *     assumed quantum horizon, and the outcome. Nothing is captured and no
 *     decryption of any kind is performed or depicted.
 *   - PREVIEW: while sliders move, the browser shows the published rules
 *     locally, labelled "preview · not assessed", until the backend
 *     assessment is requested.
 */

import React, { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle, ArrowLeft, Clock, FlaskConical, Gauge, Ghost, Info, Loader2, Pause, Play,
  RotateCcw, Scale, ShieldCheck, Video,
} from 'lucide-react'

import '../components/SecurityLab/lab.css'
import { tlsApi } from '../api/tlsApi'
import { hndlApi } from '../api/securityLabApi'
import { ensureGuestSession } from '../api/index'
import {
  AUTH_PROFILES, EXPERIMENTS, deriveEvidence, validateTlsResult,
} from '../components/NetworkVisualizer/vizModel.js'
import {
  EXPOSURE, HORIZON_RANGE, LIVE_MODEL_UNAVAILABLE_NOTE, MIGRATION_RANGE, MOSCA, URGENCY, defaultAnalyst,
  assessRules, confidentialityComparison, ghostState, moscaText, phaseProvenance, previewMarkers, scenario,
  validateHndl, validateProfiles, yearRate,
} from '../components/QuantumGhost/hndlModel.js'
import HndlTimeline from '../components/QuantumGhost/HndlTimeline.jsx'
import LabShell from '../components/LabShell/LabShell.jsx'
import Stage from '../components/LabShell/Stage.jsx'
import ExposureChamber from '../components/HndlLab/ExposureChamber.jsx'
import ThreatAnalystPanel from '../components/QuantumGhost/ThreatAnalystPanel.jsx'
import { useAuditVerify, useMounted, usePrefersReducedMotion } from '../components/SecurityLab/hooks.js'
import {
  AuditBadge, Button, Card, Chip, ErrorNote, FOCUS, Fact, Provenance, RunButton,
} from '../components/SecurityLab/ui.jsx'

const HndlScene = lazy(() => import('../components/QuantumGhost/HndlScene.jsx'))

const SCENARIOS = [
  { id: 'classical-rsa', experiment: 'classical', authentication: 'rsa', label: 'Classical TLS · RSA' },
  { id: 'hybrid-mldsa', experiment: 'hybrid', authentication: 'mldsa65', label: 'Hybrid · ML-DSA-65' },
  { id: 'hybrid-rsa', experiment: 'hybrid', authentication: 'rsa', label: 'Hybrid · RSA' },
  { id: 'rejected', experiment: 'untrusted_ca', authentication: 'ecdsa_p256', label: 'Rejected · untrusted CA' },
]

const IDLE_GHOST = {
  phase: 'idle', caption: 'Run a real TLS experiment to begin. The scene stays idle until there is recorded evidence.',
  harvesting: false, trafficFlowing: false, rejected: false, hybrid: false, storedFraction: 0,
  confidential: false, atRisk: false, shielded: false, horizonReached: false, intensity: 0.45,
}

const SPEEDS = [0.5, 1, 2]

// Used only if the profile catalogue (which carries the backend disclaimer)
// has not loaded; same wording as backend hndl_engine.DISCLAIMER.
const FALLBACK_DISCLAIMER =
  'Educational simulation of a hypothetical future scenario. No quantum computer capable of breaking X25519 is known to exist. No traffic was captured and no decryption was attempted.'

function detectWebGL() {
  try {
    const c = document.createElement('canvas')
    const gl = c.getContext('webgl2') || c.getContext('webgl')
    if (!gl) return false
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}

class SceneBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null } }
  static getDerivedStateFromError(error) { return { error } }
  render() {
    if (this.state.error) {
      return (
        <SceneFallback title="The 3D scene could not be displayed"
          detail="The timeline, assessment and evidence below still work."
          action="Retry 3D view" onAction={() => { this.setState({ error: null }); this.props.onRetry?.() }} />
      )
    }
    return this.props.children
  }
}

function SceneFallback({ title, detail, action, onAction }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center p-5 bg-navy">
      <AlertTriangle size={26} className="text-amber-400" />
      <p className="text-white font-semibold">{title}</p>
      <p className="text-gray-300 text-sm max-w-md">{detail}</p>
      {action && <Button variant="primary" onClick={onAction}>{action}</Button>}
    </div>
  )
}

/** Year cursor with playback. Never calls the backend. */
function useYearPlayback(endYear, reducedMotion, resetKey) {
  const [year, setYear] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const yearRef = useRef(0)
  yearRef.current = year

  useEffect(() => {
    setYear(0)
    setPlaying(!reducedMotion && resetKey !== null)
  }, [resetKey, reducedMotion])

  useEffect(() => {
    if (!playing || reducedMotion) return undefined
    let id = 0
    let last = performance.now()
    const tick = (now) => {
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      const next = yearRef.current + yearRate(yearRef.current) * speed * dt
      if (next >= endYear) { setYear(endYear); setPlaying(false); return }
      setYear(next)
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [playing, speed, endYear, reducedMotion])

  useEffect(() => { if (year > endYear) setYear(endYear) }, [endYear, year])

  return {
    year, playing, speed,
    setYear: (y) => { setPlaying(false); setYear(y) },
    play: () => { if (yearRef.current >= endYear) setYear(0); setPlaying(true) },
    pause: () => setPlaying(false),
    restart: () => { setYear(0); setPlaying(!reducedMotion) },
    setSpeed,
  }
}

// One visual language for provenance across caption, legend and timeline:
// solid green = recorded evidence, dashed violet = hypothetical harvesting,
// dashed amber = hypothetical future outcome.
const CAPTION_BORDER = {
  EVIDENCE: 'border-emerald-500/70',
  HARVEST: 'border-violet/70 border-dashed',
  FUTURE: 'border-amber-500/70 border-dashed',
}

const PROVENANCE_TAGS = {
  EVIDENCE: { text: 'Recorded TLS evidence', cls: 'border-emerald-500/70 text-emerald-300' },
  HARVEST: { text: 'Hypothetical harvesting', cls: 'border-violet/70 border-dashed text-violet-light' },
  FUTURE: { text: 'Hypothetical future outcome', cls: 'border-amber-500/70 border-dashed text-amber-300' },
}

function ProvenanceTag({ kind }) {
  const t = PROVENANCE_TAGS[kind]
  return (
    <span className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-semibold tracking-wide ${t.cls}`}>
      {t.text}
    </span>
  )
}

function ProvenanceLegend({ rejected }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-gray-300" aria-label="Scene legend">
      <span className="flex items-center gap-1.5"><ProvenanceTag kind="EVIDENCE" />
        {rejected ? 'client, server, rejected connection' : 'client, server, encrypted session'}</span>
      <span className="flex items-center gap-1.5"><ProvenanceTag kind="HARVEST" />
        {rejected ? 'nothing to harvest' : 'Quantum Ghost, siphon, harvested shards'}</span>
      <span className="flex items-center gap-1.5"><ProvenanceTag kind="FUTURE" />
        shard state at the assumed horizon</span>
    </div>
  )
}

function ScopeCard({ title, icon, chip, children, provenance }) {
  return (
    <div className="p-3 rounded-xl border border-navy-mid bg-navy/60 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
        <p className="text-xs font-semibold text-white flex items-center gap-1.5">{icon}{title}</p>
        {chip}
      </div>
      <div className="text-xs text-gray-300 leading-relaxed">{children}</div>
      {provenance && <div className="mt-2">{provenance}</div>}
    </div>
  )
}

export default function HndlPage() {
  const reducedMotion = usePrefersReducedMotion()
  const mounted = useMounted()

  // Profiles (backend catalogue)
  const [profiles, setProfiles] = useState({ status: 'loading', list: [], error: null })
  useEffect(() => {
    let cancelled = false
    hndlApi.getProfiles()
      .then((raw) => {
        if (cancelled) return
        const v = validateProfiles(raw)
        setProfiles(v.ok
          ? { status: 'ready', list: v.profiles, error: null, disclaimer: raw.disclaimer }
          : { status: 'error', list: [], error: v.errors.join(' ') })
      })
      .catch((err) => { if (!cancelled) setProfiles({ status: 'error', list: [], error: err?.message || 'Profiles unavailable.' }) })
    return () => { cancelled = true }
  }, [])

  // Step 1: real TLS evidence
  const [scenarioId, setScenarioId] = useState('classical-rsa')
  const [tls, setTls] = useState({ status: 'idle', raw: null, view: null, error: null, details: [] })
  const [assessment, setAssessment] = useState({ status: 'idle', raw: null, requested: null, error: null, details: [] })
  const runTls = useCallback(async () => {
    const sc = SCENARIOS.find((x) => x.id === scenarioId)
    const requested = { experiment: sc.experiment, authentication: sc.authentication }
    setTls({ status: 'running', raw: null, view: null, error: null, details: [] })
    setAssessment({ status: 'idle', raw: null, requested: null, error: null, details: [] })
    try {
      const raw = await tlsApi.runExperiment(requested.experiment, requested.authentication)
      if (!mounted.current) return
      const check = validateTlsResult(raw, requested)
      if (!check.ok) { setTls({ status: 'error', raw: null, view: null, error: 'The TLS response failed validation.', details: check.errors }); return }
      setTls({ status: 'ready', raw, view: deriveEvidence(raw), error: null, details: [] })
    } catch (err) {
      if (mounted.current) setTls({ status: 'error', raw: null, view: null, error: err?.message || 'The TLS experiment could not be run.', details: [] })
    }
  }, [scenarioId, mounted])

  // Step 2: hypothetical parameters
  const [profileId, setProfileId] = useState('health_records')
  const [horizon, setHorizon] = useState(15)
  const [migration, setMigration] = useState(3)
  const [analyst, setAnalyst] = useState('llm')

  // Step 37: when this deployment disables live inference, new assessments
  // default to rules only and the live-LLM option is unavailable. Recorded
  // assessments keep their own provenance.
  const [liveModelEnabled, setLiveModelEnabled] = useState(null)
  useEffect(() => {
    let active = true
    ensureGuestSession().then((session) => {
      if (!active || !session) return
      const enabled = session.live_model_enabled !== false
      setLiveModelEnabled(enabled)
      if (!enabled) setAnalyst(defaultAnalyst(false))
    })
    return () => { active = false }
  }, [])

  const profile = profiles.list.find((p) => p.id === profileId) || null
  const previewKey = tls.view
    ? (tls.view.verdict === 'VERIFIED_CONNECTION' ? tls.view.keyEstablishment : 'NOT_VERIFIED')
    : null

  const assess = useCallback(async () => {
    if (!tls.raw) return
    const requested = { tlsAuditLogId: tls.raw.audit_log_id, profileId, horizon, migration, analyst }
    setAssessment({ status: 'running', raw: null, requested, error: null, details: [] })
    try {
      const raw = await hndlApi.assess(requested)
      if (!mounted.current) return
      const check = validateHndl(raw, requested)
      if (!check.ok) { setAssessment({ status: 'error', raw: null, requested, error: 'The assessment failed validation.', details: check.errors }); return }
      setAssessment({ status: 'ready', raw, requested, error: null, details: [] })
    } catch (err) {
      if (mounted.current) setAssessment({ status: 'error', raw: null, requested, error: err?.message || 'The assessment could not be run.', details: [] })
    }
  }, [tls.raw, profileId, horizon, migration, analyst, mounted])

  const assessed = assessment.status === 'ready' ? assessment.raw : null
  const current = assessed && assessment.requested.profileId === profileId &&
    assessment.requested.horizon === horizon && assessment.requested.migration === migration
  const showAssessed = Boolean(assessed && current)

  // Scenario shown: assessed values when current, otherwise a labelled preview.
  const s = useMemo(() => {
    if (showAssessed) {
      const p = assessed.parameters
      return scenario(assessed.tls_evidence.key_establishment, p.data_profile, p.quantum_horizon_years, p.migration_years)
    }
    if (previewKey && profile) return scenario(previewKey, profile, horizon, migration)
    return null
  }, [showAssessed, assessed, previewKey, profile, horizon, migration])

  const classification = useMemo(
    () => (showAssessed
      ? assessed.classification
      : s && profile ? assessRules(s.keyEstablishment, profile, horizon, migration) : null),
    [showAssessed, assessed, s, profile, horizon, migration]
  )
  const markers = useMemo(
    () => (showAssessed ? assessed.timeline : s ? previewMarkers(s) : []),
    [showAssessed, assessed, s]
  )
  const mosca = useMemo(() => (s ? moscaText(s) : null), [s])

  // Restart the story only for new evidence or a new assessment; moving a
  // slider keeps the current year (clamped to the new end of the timeline).
  const playKey = s ? `${tls.raw?.audit_log_id}|${assessed?.audit_log_id ?? 'preview'}` : null
  const yp = useYearPlayback(s?.endYear || 20, reducedMotion, playKey)

  // The scene's visible state changes only at this resolution, so the 3D
  // tree is not re-rendered on every animation frame of the year cursor.
  const sceneYear = yp.year < 1 ? Math.round(yp.year * 20) / 20 : Math.round(yp.year * 4) / 4
  const ghost = useMemo(
    () => (s ? ghostState(s, classification, sceneYear) : IDLE_GHOST),
    [s, classification, sceneYear]
  )

  // 3D environment
  const [webgl, setWebgl] = useState('checking')
  const [contextLost, setContextLost] = useState(false)
  const [sceneKey, setSceneKey] = useState(0)
  const [cinematic, setCinematic] = useState(true)
  useEffect(() => { setWebgl(detectWebGL() ? 'ok' : 'unavailable') }, [])
  const onContextLost = useCallback(() => setContextLost(true), [])
  const reloadScene = () => { setContextLost(false); setSceneKey((k) => k + 1) }

  // Audit checks
  const hndlAuditExpected = useMemo(
    () => (assessed ? { logId: assessed.audit_log_id, eventType: 'HNDL_SIMULATION', outcome: 'SUCCESS' } : null),
    [assessed]
  )
  const tlsAuditExpected = useMemo(
    () => (tls.view ? { logId: tls.view.auditRef, eventType: 'TLS_SECURITY_EXPERIMENT', outcome: tls.view.testPassed ? 'SUCCESS' : 'FAILURE' } : null),
    [tls.view]
  )
  const [hndlAudit, verifyHndlAudit] = useAuditVerify(hndlAuditExpected)
  const [tlsAudit, verifyTlsAudit] = useAuditVerify(tlsAuditExpected)

  const exposure = classification ? EXPOSURE[classification.harvest_exposure] : null

  return (
    <LabShell moduleId="hndl"
      intro="Harvest now, decrypt later: would traffic recorded today still need to be secret when a cryptographically relevant quantum computer might exist? Start from a real TLS session, then explore the hypothetical future."
      chips={<><span className="qvx-chip">Recorded TLS evidence</span><span className="qvx-chip">Hypothetical simulation · no decryption</span></>}>
      <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 qvx-legacy text-white">

        <div className="mb-5 p-3 rounded-xl border border-violet/50 bg-violet/10 flex items-start gap-3" role="note">
          <Ghost size={18} className="text-violet-light shrink-0 mt-0.5" />
          <p className="text-xs text-gray-100 leading-relaxed">
            <strong className="font-semibold">Simulation notice:</strong>{' '}
            {profiles.disclaimer || FALLBACK_DISCLAIMER}{' '}
            Only the TLS session classification is recorded evidence. The horizon is an assumption you choose, not a prediction.
          </p>
        </div>

        <div className="grid lg:grid-cols-2 gap-4 mb-5">
          {/* Step 1 */}
          <Card title="1 · Real TLS evidence" icon={<FlaskConical size={16} className="text-cyan-qv" />} badge={<Provenance kind="real" />}>
            <div className="flex flex-wrap gap-2 mb-3">
              {SCENARIOS.map((sc) => (
                <Button key={sc.id} active={scenarioId === sc.id} disabled={tls.status === 'running'}
                  onClick={() => setScenarioId(sc.id)} label={`TLS scenario: ${sc.label}`}>{sc.label}</Button>
              ))}
            </div>
            <RunButton onClick={runTls} running={tls.status === 'running'}>Run TLS experiment</RunButton>
            {tls.status === 'error' && <div className="mt-3"><ErrorNote title={tls.error} details={tls.details} /></div>}
            {tls.view && (
              <div className="mt-3 text-xs qvl-reveal">
                <Fact k="Experiment" v={`${EXPERIMENTS[tls.view.experiment]?.title} · ${AUTH_PROFILES[tls.view.profileId]?.label}`} />
                <Fact k="Outcome" v={tls.raw.actual_outcome} tone={tls.raw.actual_outcome === 'CONNECTED' ? 'ok' : 'warn'} />
                <Fact k="Negotiated group" v={tls.raw.evidence?.negotiated_group || 'none (no session)'} mono />
                <Fact k="Signature" v={tls.raw.evidence?.signature_algorithm || 'none'} mono />
                <Fact k="Session established" v={tls.view.verdict === 'VERIFIED_CONNECTION' ? 'yes' : 'no'}
                  tone={tls.view.verdict === 'VERIFIED_CONNECTION' ? 'ok' : 'warn'} />
                <div className="mt-2"><AuditBadge audit={tlsAudit} onVerify={verifyTlsAudit} logId={tls.view.auditRef} /></div>
              </div>
            )}
          </Card>

          {/* Step 2 */}
          <Card title="2 · Hypothetical parameters" icon={<Gauge size={16} className="text-violet-light" />} badge={<Provenance kind="hypothetical" />}>
            {profiles.status === 'loading' && <p className="text-xs text-gray-300 flex items-center gap-2"><Loader2 size={13} className="animate-spin" /> Loading data profiles…</p>}
            {profiles.status === 'error' && <ErrorNote title="Data profiles unavailable" details={[profiles.error]} />}
            {profiles.status === 'ready' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3" role="radiogroup" aria-label="Synthetic data profile">
                  {profiles.list.map((p) => (
                    <button key={p.id} type="button" role="radio" aria-checked={profileId === p.id}
                      onClick={() => setProfileId(p.id)}
                      className={`text-left p-2.5 rounded-lg border transition-colors ${FOCUS} ${
                        profileId === p.id ? 'border-violet bg-violet/15' : 'border-navy-mid bg-navy/60 hover:border-violet/50'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">{p.label}</span>
                        <Chip tone={p.sensitivity === 'CRITICAL' ? 'red' : p.sensitivity === 'HIGH' ? 'amber' : 'gray'}>{p.sensitivity}</Chip>
                      </div>
                      <p className="text-[11px] text-gray-400 mt-0.5">Confidential for {p.confidentiality_years} years · {p.example}</p>
                    </button>
                  ))}
                </div>
                <Slider label="Migration duration (y)" value={migration} min={MIGRATION_RANGE.min} max={MIGRATION_RANGE.max} onChange={setMigration} />
                <Slider label="Hypothetical quantum horizon (z)" value={horizon} min={HORIZON_RANGE.min} max={HORIZON_RANGE.max} onChange={setHorizon}
                  note="Years until a cryptographically relevant quantum computer might exist. An assumption, not a prediction." />
                <div className="flex flex-wrap items-center gap-2 mt-3">
                  <span className="text-xs text-gray-300">Threat Analyst</span>
                  <Button active={analyst === 'llm'} onClick={() => setAnalyst('llm')} disabled={liveModelEnabled === false}
                    label={liveModelEnabled === false ? 'Live local LLM unavailable: live inference is disabled on this deployment' : 'Use the live local LLM, validated against the rules'}>Live local LLM</Button>
                  <Button active={analyst === 'rules'} onClick={() => setAnalyst('rules')} label="Use the deterministic rules only">Rules only</Button>
                </div>
                {liveModelEnabled === false && (
                  <p className="text-[11px] text-gray-400 mt-1">{LIVE_MODEL_UNAVAILABLE_NOTE}</p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Button variant="primary" onClick={assess} disabled={!tls.raw || assessment.status === 'running'}>
                    {assessment.status === 'running' ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
                    {assessment.status === 'running'
                      ? (analyst === 'llm' ? 'Threat Analyst running on the local LLM…' : 'Assessing…')
                      : 'Run threat assessment'}
                  </Button>
                  {!tls.raw && <span className="text-[11px] text-gray-400">Run a TLS experiment first.</span>}
                  {assessed && !current && <span className="text-[11px] text-amber-300">Parameters changed: showing a preview. Assess again to record it.</span>}
                </div>
                {assessment.status === 'error' && <div className="mt-3"><ErrorNote title={assessment.error} details={assessment.details} /></div>}
              </>
            )}
          </Card>
        </div>

        {/* Scene + timeline */}
        <Stage title="Quantum Ghost · cinematic simulation" kind="HYPOTHETICAL" fullscreen
          actions={<span className="flex flex-wrap gap-1.5">
            <Provenance kind="hypothetical" />
            {s && <Provenance kind={showAssessed ? 'assessed' : 'preview'} />}
          </span>}>
          <div className="qvh-scene relative h-[46vh] min-h-[300px] max-h-[600px] rounded-xl border border-navy-mid bg-navy overflow-hidden"
            role="group" aria-label="3D illustration of the hypothetical harvest-now-decrypt-later scenario. Decorative; the caption below describes each phase.">
            {webgl === 'unavailable' && (
              <SceneFallback title="WebGL is not available" detail="The 3D view cannot be shown. The timeline, assessment and evidence below still work." />
            )}
            {webgl === 'ok' && contextLost && (
              <SceneFallback title="The graphics context was lost" detail="The browser stopped the 3D renderer." action="Reload 3D view" onAction={reloadScene} />
            )}
            {webgl === 'ok' && !contextLost && (
              <SceneBoundary key={sceneKey} onRetry={reloadScene}>
                <Suspense fallback={<div className="absolute inset-0 flex items-center justify-center text-sm text-gray-300"><Loader2 className="animate-spin mr-2" size={18} /> Loading 3D engine…</div>}>
                  <HndlScene ghost={ghost} reducedMotion={reducedMotion} cinematic={cinematic} onContextLost={onContextLost} />
                </Suspense>
              </SceneBoundary>
            )}
            <div className="absolute left-2 right-2 bottom-2 sm:left-3 sm:right-auto sm:max-w-xl pointer-events-none">
              <div className={`p-2.5 rounded-lg border bg-navy/90 text-xs text-gray-100 leading-relaxed qvl-reveal ${CAPTION_BORDER[phaseProvenance(ghost.phase)] || 'border-gray-600'}`}
                key={ghost.phase} aria-live="polite">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="text-violet-light font-semibold">{s ? `Year ${Math.round(yp.year)}` : 'Idle'}</span>
                  {phaseProvenance(ghost.phase) && <ProvenanceTag kind={phaseProvenance(ghost.phase)} />}
                </div>
                {ghost.caption}
              </div>
            </div>
          </div>
          <ProvenanceLegend rejected={ghost.rejected} />

          {s && (
            <>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button onClick={yp.restart} label="Restart the timeline from today"><RotateCcw size={13} /> Restart</Button>
                <Button onClick={yp.playing ? yp.pause : yp.play} disabled={reducedMotion}
                  label={reducedMotion ? 'Playback is manual in reduced-motion mode' : yp.playing ? 'Pause' : 'Play'}>
                  {yp.playing ? <Pause size={13} /> : <Play size={13} />} {yp.playing ? 'Pause' : 'Play'}
                </Button>
                {SPEEDS.map((v) => (
                  <Button key={v} active={yp.speed === v} onClick={() => yp.setSpeed(v)} label={`Timeline speed ${v} times`}>{v}×</Button>
                ))}
                <span className="mx-1 h-5 w-px bg-navy-mid" aria-hidden="true" />
                <Button active={cinematic && !reducedMotion} disabled={reducedMotion} onClick={() => setCinematic((c) => !c)} label="Toggle cinematic camera">
                  <Video size={13} /> Cinematic camera
                </Button>
                <span className="text-[11px] text-gray-400">Drag to rotate · wheel or pinch to zoom</span>
              </div>
              <div className="mt-3 rounded-xl border border-navy-mid bg-navy/70 p-2">
                <HndlTimeline s={s} markers={markers} year={yp.year} onYear={yp.setYear} exposure={classification?.harvest_exposure} />
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Jump to a timeline point">
                {markers.map((m) => (
                  <button key={m.id} type="button" onClick={() => yp.setYear(m.year)}
                    className={`px-2 py-1 rounded-md border text-[11px] ${FOCUS} ${
                      m.kind === 'HYPOTHETICAL' ? 'border-violet/60 border-dashed text-violet-light'
                        : m.kind === 'EVIDENCE' ? 'border-emerald-500/60 text-emerald-300'
                          : m.kind === 'NOT_APPLICABLE' ? 'border-gray-600 text-gray-400 line-through decoration-gray-500'
                            : 'border-navy-mid text-gray-300'}`}>
                    {m.label} · {m.year === 0 ? 'today' : `+${m.year}`}
                  </button>
                ))}
              </div>
              {reducedMotion && <p className="mt-2 text-[11px] text-gray-400">Reduced motion is on: drag the timeline or use the arrow keys; the scene stays still.</p>}
            </>
          )}
        </Stage>

        {s && profile && (
          <Card className="mb-5" title="Exposure chamber · data lifetime vs hypothetical horizon" icon={<Clock size={16} className="text-fuchsia-300" />}
            badge={<Provenance kind="hypothetical" />}>
            <ExposureChamber x={profile.confidentiality_years} y={migration} z={horizon}
              sessionEstablished={s.sessionEstablished} keyEstablishment={s.keyEstablishment}
              exposure={classification?.harvest_exposure ?? null} />
          </Card>
        )}

        {/* Results */}
        {s && classification && (
          <div className="grid lg:grid-cols-[minmax(0,1fr)_380px] gap-5">
            <div className="space-y-4 min-w-0">
              <Card title={showAssessed ? 'Assessment' : 'Preview (not assessed)'} icon={<Scale size={16} className="text-cyan-qv" />}
                badge={<Provenance kind={showAssessed ? 'assessed' : 'preview'} />}>
                <div className="grid sm:grid-cols-2 gap-3">
                  <ScopeCard
                    title={s.sessionEstablished ? 'Traffic harvested today (hypothetical)' : 'Today’s recorded connection attempt'}
                    icon={<Clock size={13} className="text-cyan-qv" />}
                    chip={<Chip tone={exposure.tone}>{exposure.label}</Chip>}>
                    {exposure.text}{' '}
                    {s.sessionEstablished && (
                      <span className="block mt-1 font-mono text-gray-200">{confidentialityComparison(s).text}</span>
                    )}
                    {!s.sessionEstablished && (
                      <span className="block mt-1">Recorded evidence: the connection was rejected, so no encrypted application session existed.</span>
                    )}
                  </ScopeCard>
                  <ScopeCard title="Organisational migration risk" icon={<Info size={13} className="text-amber-300" />}
                    chip={<Chip tone={MOSCA[classification.mosca_condition].tone}>Mosca: {MOSCA[classification.mosca_condition].label}</Chip>}>
                    <span className="font-mono text-gray-100 text-sm">{mosca.expression}</span>{' '}
                    (x + y vs z). {mosca.sentence}{' '}
                    {s.keyEstablishment === 'HYBRID' && 'This connection is already hybrid; this applies to systems that are still classical.'}
                    {!s.sessionEstablished && 'Computed from the parameters only; the rejected connection itself has nothing to assess.'}
                  </ScopeCard>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Chip tone={URGENCY[classification.migration_urgency].tone}>Urgency for this connection: {URGENCY[classification.migration_urgency].label}</Chip>
                  <Chip tone="gray">Sensitivity: {classification.sensitivity}</Chip>
                </div>
                {showAssessed && (
                  <ul className="mt-4 space-y-1.5">
                    {assessed.commentary.map((line) => (
                      <li key={line} className="text-xs text-gray-200 leading-relaxed pl-3 border-l-2 border-violet/50">{line}</li>
                    ))}
                  </ul>
                )}
                {!showAssessed && (
                  <p className="mt-3 text-[11px] text-amber-200">
                    Preview computed in your browser from the published rules. Run the threat assessment to
                    have the backend reload the evidence, classify it, involve the Threat Analyst and record an audit event.
                  </p>
                )}
              </Card>

              <Card title="Classical vs hybrid key establishment" icon={<ShieldCheck size={16} className="text-violet-light" />}>
                <p className="text-[11px] text-gray-400 mb-2">
                  {showAssessed ? assessed.comparison_note : 'Rule comparison for the same parameters. Only the row matching your experiment reflects recorded evidence.'}
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-gray-400">
                        <th className="py-1.5 pr-3 font-medium">Key establishment</th>
                        <th className="py-1.5 pr-3 font-medium">Harvest exposure</th>
                        <th className="py-1.5 pr-3 font-medium">Urgency</th>
                        <th className="py-1.5 font-medium">Source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(showAssessed
                        ? assessed.comparison
                        : ['CLASSICAL', 'HYBRID'].map((k) => ({ key_establishment: k, from_your_experiment: k === s.keyEstablishment, ...assessRules(k, profile, horizon, migration) }))
                      ).map((row) => (
                        <tr key={row.key_establishment} className={`border-t border-navy-mid ${row.from_your_experiment ? 'bg-emerald-500/5' : ''}`}>
                          <td className="py-2 pr-3 text-gray-100">{row.key_establishment === 'HYBRID' ? 'Hybrid X25519MLKEM768' : 'Classical X25519'}</td>
                          <td className="py-2 pr-3"><Chip tone={EXPOSURE[row.harvest_exposure].tone}>{EXPOSURE[row.harvest_exposure].label}</Chip></td>
                          <td className="py-2 pr-3"><Chip tone={URGENCY[row.migration_urgency].tone}>{URGENCY[row.migration_urgency].label}</Chip></td>
                          <td className="py-2">{row.from_your_experiment
                            ? <Provenance kind={showAssessed ? 'evidence' : 'preview'} />
                            : <Provenance kind="rule" />}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!s.sessionEstablished && (
                  <p className="mt-2 text-[11px] text-gray-400">Neither row is your experiment: the connection was rejected, so no session exists to compare.</p>
                )}
                <p className="mt-2 text-[11px] text-gray-400">
                  Hybrid key establishment reduces HNDL exposure under current assumptions about ML-KEM-768.
                  It does not guarantee absolute security.
                </p>
              </Card>
            </div>

            <div className="space-y-4 min-w-0">
              {showAssessed ? (
                <>
                  <ThreatAnalystPanel analyst={assessed.threat_analyst} classification={assessed.classification} />
                  <Card title="Audit evidence">
                    <p className="text-[11px] text-gray-400 mb-1">HNDL simulation record</p>
                    <AuditBadge audit={hndlAudit} onVerify={verifyHndlAudit} logId={assessed.audit_log_id} />
                    <p className="text-[11px] text-gray-400 mt-3 mb-1">Source TLS experiment (loaded by the backend)</p>
                    <p className="font-mono text-[11px] text-gray-300 break-all">{assessed.tls_evidence.audit_log_id}</p>
                  </Card>
                </>
              ) : (
                <Card title="AI Threat Intelligence Analyst">
                  <p className="text-xs text-gray-300">
                    Run the threat assessment to see the analyst's execution mode, model, attempts and
                    guardrail decisions.
                  </p>
                </Card>
              )}
            </div>
          </div>
        )}

        <p className="mt-10 text-center text-xs text-gray-500">
          QuantumVault AI · HNDL educational simulation · Hypothetical scenario · No decryption performed
        </p>
      </div>
    </LabShell>
  )
}

function Slider({ label, value, min, max, onChange, note }) {
  const id = `slider-${label.replace(/\W+/g, '-')}`
  return (
    <div className="mb-2">
      <label htmlFor={id} className="flex items-center justify-between text-xs text-gray-300">
        <span>{label}</span>
        <span className="font-mono text-white">{value} years</span>
      </label>
      <input id={id} type="range" min={min} max={max} step="1" value={value}
        onChange={(e) => onChange(Number(e.target.value))} className="qvl-range w-full" />
      {note && <p className="text-[11px] text-gray-500">{note}</p>}
    </div>
  )
}
