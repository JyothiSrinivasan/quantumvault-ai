/**
 * QuantumVault AI — Network Visualizer page (Step 30).
 *
 * Page shell for the interactive 3D visualization. The 3D scene lives in
 * components/NetworkVisualizer/Scene.jsx and is loaded lazily, so this page
 * renders immediately and Three.js is fetched only when /network is opened.
 *
 * Three things are deliberately kept apart on this page:
 *   - VERIFIED EVIDENCE: the validated response of a real backend TLS
 *     experiment. Everything displayed and animated is derived from that
 *     response (run.raw), never from the dropdown selection.
 *   - CONCEPTUAL PLAYBACK: an illustration built from that evidence. Playback
 *     controls never call the backend; only "Run experiment" does.
 *   - PERSISTED MIGRATION STATE: read-only workflow records. This page never
 *     starts, approves or verifies a migration.
 */

import React, {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react'
import {
  AlertTriangle,
  Activity,
  Ghost,
  Info,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'

import { auditApi } from '../api/auditApi'
import { tlsApi } from '../api/tlsApi'
import { workflowApi } from '../api/workflowApi'
import { useWorkflowStore } from '../store/useWorkflowStore'
import {
  buildTimeline,
  checkAuditEvent,
  deriveEvidence,
  deriveMigrationView,
  filterCatalog,
  initialRun,
  isUuid,
  runReducer,
  validateMigrationReport,
  validateMigrationSession,
  validateTlsResult,
  EXPERIMENTS,
  AUTH_PROFILES,
} from '../components/NetworkVisualizer/vizModel.js'
import { usePlayback } from '../components/NetworkVisualizer/usePlayback.js'
import { networkGhost } from '../components/QuantumGhost/hndlModel.js'
import LabShell from '../components/LabShell/LabShell.jsx'
import Stage, { useAutoPause } from '../components/LabShell/Stage.jsx'
import {
  ComponentsPanel,
  EvidencePanel,
  ExperimentPanel,
  MigrationPanel,
  Panel,
  PlaybackPanel,
  ResultBanner,
  VisualKey,
} from '../components/NetworkVisualizer/Panels.jsx'

const Scene = lazy(() => import('../components/NetworkVisualizer/Scene'))

const PRESETS = [
  { id: 'overview',  label: 'Overview' },
  { id: 'client',    label: 'Client' },
  { id: 'server',    label: 'Server' },
  { id: 'handshake', label: 'Key strands' },
  { id: 'authLane',  label: 'Auth lane' },
  { id: 'data',      label: 'Data path' },
  { id: 'top',       label: 'Top view' },
]

// Pauses the conceptual playback while the stage is offscreen or the tab is
// hidden, and resumes it only if it was playing (shared LabShell rule).
function PlaybackAutoPause({ active, state, actions }) {
  useAutoPause(active, state, actions)
  return null
}

const EXPERIMENT_TIMEOUT_MS = 30000
const IDLE_AUDIT = { status: 'idle', reasons: [] }

// ─── Environment helpers ──────────────────────────────────────────────────────
function detectWebGL() {
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
    if (!gl) return false
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (e) => setReduced(e.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  return reduced
}

function withTimeout(promise, ms) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(
        'The experiment timed out. The laboratory may be busy or unavailable.'
      )),
      ms
    )
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/**
 * Verify an audit reference through the existing read-only audit API.
 * `expected` is null (nothing to verify) or { logId, eventType, outcome,
 * sessionId? }. Checks start automatically when the expectation changes;
 * results of a superseded check are ignored.
 */
function useAuditCheck(expected) {
  const [state, setState] = useState(IDLE_AUDIT)
  const seq = useRef(0)
  const key = expected ? JSON.stringify(expected) : ''

  const verify = useCallback(async () => {
    if (!expected) return
    const mine = ++seq.current

    if (!isUuid(expected.logId)) {
      setState({ status: 'failed', reasons: ['The audit reference is not a valid id.'] })
      return
    }

    setState({ status: 'checking', reasons: [] })
    try {
      const event = await auditApi.getEvent(expected.logId)
      if (mine !== seq.current) return
      const result = checkAuditEvent(event, expected)
      setState({ status: result.ok ? 'verified' : 'failed', reasons: result.reasons })
    } catch (err) {
      if (mine !== seq.current) return
      setState({
        status: 'failed',
        reasons: [err?.message || 'The audit API request failed.'],
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => {
    if (!expected) {
      seq.current += 1
      setState(IDLE_AUDIT)
      return undefined
    }
    verify()
    return () => { seq.current += 1 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, verify])

  return [state, verify]
}

// ─── Error boundary: lazy-chunk failures and scene render errors ──────────────
class SceneBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      const message = String(this.state.error?.message || '')
      const chunkFailure =
        /dynamically imported|Loading chunk|Failed to fetch/i.test(message)

      return (
        <SceneProblem
          title="The 3D scene could not be displayed"
          detail={
            chunkFailure
              ? 'The 3D module failed to load. Check that the frontend server is running, then reload the page.'
              : 'An error occurred while rendering the 3D scene. Experiment evidence below is still available.'
          }
          actionLabel={chunkFailure ? 'Reload page' : 'Retry 3D view'}
          onAction={() => {
            if (chunkFailure) {
              window.location.reload()
            } else {
              this.setState({ error: null })
              this.props.onRetry?.()
            }
          }}
        />
      )
    }
    return this.props.children
  }
}

// ─── Fallback panels ──────────────────────────────────────────────────────────
function StaticTopology() {
  return (
    <svg
      viewBox="0 0 600 200"
      className="w-full max-w-xl mx-auto"
      role="img"
      aria-label="Static diagram: a client connected to a server by a network channel"
    >
      <rect x="40" y="60" width="130" height="80" rx="10"
        fill="#141828" stroke="#9B4FDE" strokeWidth="1.5" />
      <text x="105" y="105" textAnchor="middle" fill="#c4b5fd" fontSize="14" fontWeight="600">CLIENT</text>
      <rect x="430" y="60" width="130" height="80" rx="10"
        fill="#141828" stroke="#00D4FF" strokeWidth="1.5" />
      <text x="495" y="105" textAnchor="middle" fill="#67e8f9" fontSize="14" fontWeight="600">SERVER</text>
      <line x1="170" y1="100" x2="430" y2="100"
        stroke="#8ab4c4" strokeWidth="2" strokeDasharray="6 6" />
      <text x="300" y="90" textAnchor="middle" fill="#cbd5e1" fontSize="12">
        network channel (conceptual)
      </text>
    </svg>
  )
}

function SceneProblem({ title, detail, actionLabel, onAction }) {
  return (
    <div className="absolute inset-0 overflow-auto bg-navy p-5 flex flex-col items-center justify-center text-center gap-4">
      <AlertTriangle size={28} className="text-amber-400" />
      <div>
        <p className="text-white font-semibold">{title}</p>
        <p className="text-gray-300 text-sm mt-1 max-w-md">{detail}</p>
      </div>
      <StaticTopology />
      <p className="text-gray-300 text-xs max-w-md">
        Static fallback diagram. It shows the same conceptual topology and
        contains no experiment evidence. You can still run experiments and
        step through the stage explanations without the 3D view.
      </p>
      {actionLabel && (
        <button
          onClick={onAction}
          className="px-4 py-2 rounded-lg bg-violet hover:bg-violet-light text-white text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-qv"
        >
          {actionLabel}
        </button>
      )}
    </div>
  )
}

function SceneLoading() {
  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-navy"
      role="status"
    >
      <Loader2 size={30} className="text-violet animate-spin" />
      <p className="text-gray-300 text-sm">Loading 3D engine…</p>
    </div>
  )
}

function ToolButton({ onClick, disabled, active, children, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      className={[
        'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors',
        'disabled:opacity-40 disabled:cursor-not-allowed',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-qv',
        active
          ? 'bg-violet/40 border-violet text-white'
          : 'bg-navy-mid border-navy-mid text-gray-200 hover:border-violet/60',
      ].join(' ')}
    >
      {children}
    </button>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function NetworkVisualizerPage() {
  const reducedMotion = usePrefersReducedMotion()
  const storeSessionId = useWorkflowStore((s) => s.sessionId)

  // 3D environment state
  const [webgl, setWebgl] = useState('checking') // checking | ok | unavailable
  const [contextLost, setContextLost] = useState(false)
  const [sceneKey, setSceneKey] = useState(0)
  const [command, setCommand] = useState({ seq: 0 })
  const [activePreset, setActivePreset] = useState('overview')
  const [paused, setPaused] = useState(false)
  const [cinematic, setCinematic] = useState(true)
  const [showStats, setShowStats] = useState(false)
  const [stats, setStats] = useState(null)
  // Optional hypothetical Quantum Ghost layer; off by default.
  const [ghostOn, setGhostOn] = useState(false)

  // Experiment state
  const [catalog, setCatalog] = useState({
    status: 'loading', experiments: [], profiles: [], error: null,
  })
  const [selection, setSelection] = useState({
    experiment: 'hybrid', authentication: 'rsa',
  })
  const [run, dispatchRun] = useReducer(runReducer, initialRun)
  const runSeq = useRef(0)
  const mounted = useRef(true)

  // Persisted migration state (read-only)
  const [manualId, setManualId] = useState('')
  const [migration, setMigration] = useState({ status: 'idle', view: null, error: null })
  const migrationSeq = useRef(0)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    setWebgl(detectWebGL() ? 'ok' : 'unavailable')
  }, [])

  // Load the backend experiment catalogue; only allowlisted entries are kept.
  useEffect(() => {
    let cancelled = false

    tlsApi.getExperiments()
      .then((data) => {
        if (cancelled) return
        const filtered = filterCatalog(data)
        if (!filtered.ok) {
          setCatalog({
            status: 'error',
            experiments: [],
            profiles: [],
            error: `The experiment catalogue is unavailable or not recognised. ${filtered.errors.join(' ')}`,
          })
          return
        }
        setCatalog({
          status: 'ready',
          experiments: filtered.experiments,
          profiles: filtered.profiles,
          error: null,
        })
        setSelection((prev) => ({
          experiment: filtered.experiments.includes(prev.experiment)
            ? prev.experiment : filtered.experiments[0],
          authentication: filtered.profiles.some((p) => p.id === prev.authentication)
            ? prev.authentication : filtered.profiles[0].id,
        }))
      })
      .catch((err) => {
        if (cancelled) return
        setCatalog({
          status: 'error',
          experiments: [],
          profiles: [],
          error: err.message || 'The experiment catalogue could not be loaded. Is the backend running on port 8000?',
        })
      })

    return () => { cancelled = true }
  }, [])

  // Evidence and timeline are derived ONLY from the validated response of the
  // last run (run.raw). The dropdown selection is never consulted here.
  const view = useMemo(
    () => (run.status === 'ready' ? deriveEvidence(run.raw) : null),
    [run.status, run.raw]
  )
  const timeline = useMemo(() => buildTimeline(view), [view])

  const playback = usePlayback(timeline, { reducedMotion })

  // Playback actions. Playing implies motion is on; none of these call the
  // backend.
  const actions = useMemo(
    () => ({
      ...playback.actions,
      play: () => { setPaused(false); playback.actions.play() },
      replay: () => { setPaused(false); playback.actions.replay() },
    }),
    [playback.actions]
  )

  const send = useCallback(
    (cmd) => setCommand((prev) => ({ ...cmd, seq: prev.seq + 1 })),
    []
  )

  // Cinematic camera: move to each stage's suggested view.
  const stageIndex = playback.state.stageIndex

  // Hypothetical Quantum Ghost: it "harvests copies" only while the verified
  // connection's encrypted application data stage plays. For a rejected or
  // unverified result there is no application data, so it never harvests.
  const verdict = view?.verdict ?? null
  const stageId = timeline[stageIndex]?.id ?? null
  const ghost = useMemo(
    () => networkGhost({ enabled: ghostOn, verdict, stageId }),
    [ghostOn, verdict, stageId]
  )
  useEffect(() => {
    if (!cinematic || reducedMotion || timeline.length === 0) return
    const stage = timeline[stageIndex]
    if (!stage) return
    setActivePreset(null)
    send({ kind: 'preset', name: stage.camera, rate: 2.2 })
  }, [cinematic, reducedMotion, timeline, stageIndex, send])

  const runExperiment = useCallback(async () => {
    if (run.status === 'running') return

    const requested = { ...selection }
    const seq = ++runSeq.current
    // START clears any previous evidence immediately so it can never look
    // current, and tags this run so a late reply from an older run is ignored.
    dispatchRun({ type: 'START', seq, requested })

    try {
      const raw = await withTimeout(
        tlsApi.runExperiment(requested.experiment, requested.authentication),
        EXPERIMENT_TIMEOUT_MS
      )
      if (!mounted.current) return

      const check = validateTlsResult(raw, requested)
      if (!check.ok) {
        dispatchRun({
          type: 'INVALID',
          seq,
          error: 'The backend response failed validation.',
          details: check.errors,
        })
        return
      }
      dispatchRun({ type: 'SUCCESS', seq, raw })
    } catch (err) {
      if (!mounted.current) return
      dispatchRun({
        type: 'FAILURE',
        seq,
        error: err?.message || 'The TLS experiment could not be run.',
      })
    }
  }, [run.status, selection])

  // Audit reference of the displayed experiment.
  const tlsAuditExpected = useMemo(
    () => (view
      ? {
          logId: view.auditRef,
          eventType: 'TLS_SECURITY_EXPERIMENT',
          outcome: view.testPassed ? 'SUCCESS' : 'FAILURE',
        }
      : null),
    [view]
  )
  const [tlsAudit, verifyTlsAudit] = useAuditCheck(tlsAuditExpected)

  // ── Persisted migration session ────────────────────────────────────────────
  const loadMigration = useCallback(async (rawId) => {
    const id = String(rawId || '').trim()

    if (!isUuid(id)) {
      migrationSeq.current += 1
      setMigration({
        status: 'error',
        view: null,
        error: 'Enter a valid session ID (a UUID).',
      })
      return
    }

    const seq = ++migrationSeq.current
    setMigration({ status: 'loading', view: null, error: null })

    try {
      const session = await workflowApi.getSession(id)
      const sessionCheck = validateMigrationSession(session, id)
      if (!sessionCheck.ok) {
        throw new Error(`The session response failed validation. ${sessionCheck.errors.join(' ')}`)
      }

      // The report exists only after verification; 409 means "not yet".
      let report = null
      try {
        const response = await workflowApi.getReport(id)
        const reportCheck = validateMigrationReport(response?.report, id)
        if (!reportCheck.ok) {
          throw new Error(`The stored report failed validation. ${reportCheck.errors.join(' ')}`)
        }
        report = response.report
      } catch (err) {
        if (err?.status !== 409) throw err
      }

      if (seq !== migrationSeq.current || !mounted.current) return
      setMigration({ status: 'ready', view: deriveMigrationView(session, report), error: null })
    } catch (err) {
      if (seq !== migrationSeq.current || !mounted.current) return
      setMigration({
        status: 'error',
        view: null,
        error: err?.status === 404
          ? 'No workflow session exists with that ID.'
          : err?.message || 'The workflow session could not be loaded.',
      })
    }
  }, [])

  // Pick up the session the Migration page created in this browser tab.
  useEffect(() => {
    if (storeSessionId) {
      setManualId(storeSessionId)
      loadMigration(storeSessionId)
    }
  }, [storeSessionId, loadMigration])

  const migrationAuditExpected = useMemo(() => {
    const v = migration.view
    if (!v?.auditRef || !v.verification) return null
    return {
      logId: v.auditRef,
      eventType: 'MIGRATION_VERIFICATION',
      outcome: v.verification.outcome,
      sessionId: v.sessionId,
    }
  }, [migration.view])
  const [migrationAudit, verifyMigrationAudit] = useAuditCheck(migrationAuditExpected)

  // ── Camera and toolbar handlers ────────────────────────────────────────────
  const choosePreset = (id) => {
    setActivePreset(id)
    send({ kind: 'preset', name: id })
  }

  const zoom = (factor) => {
    setActivePreset(null)
    send({ kind: 'zoom', factor })
  }

  const toggleMotion = () => {
    if (!paused) playback.actions.pause()
    setPaused((p) => !p)
  }

  const handleStats = useCallback((s) => setStats(s), [])
  const handleContextLost = useCallback(() => setContextLost(true), [])

  const reloadScene = () => {
    setContextLost(false)
    setStats(null)
    setSceneKey((k) => k + 1)
  }

  const sceneReady = webgl === 'ok' && !contextLost
  const motionLabel = reducedMotion
    ? 'Reduced motion is on'
    : paused
      ? 'Resume motion'
      : 'Pause motion'

  const staleNote =
    view && (selection.experiment !== view.experiment || selection.authentication !== view.profileId)
      ? `The results and playback show "${EXPERIMENTS[view.experiment]?.title}" with ${AUTH_PROFILES[view.profileId]?.label}, not the current selection. Run the experiment to update them.`
      : null

  const statusMessage =
    run.status === 'running'
      ? 'Running the TLS experiment.'
      : run.status === 'ready' && view
        ? `Experiment finished. Outcome ${view.outcome}.`
        : run.status === 'error' || run.status === 'invalid'
          ? 'The experiment did not produce verified evidence.'
          : ''

  return (
    <LabShell
      moduleId="network"
      intro="A secure communication chamber: run a real local TLS experiment, then explore a conceptual 3D playback built only from the verified result."
      chips={<>
        <span className="qvx-chip">Real TLS evidence</span>
        <span className="qvx-chip">Conceptual playback · not a packet capture</span>
      </>}
    >
    <div className="qvx-legacy text-white overflow-x-hidden">
      <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8">

        <div className="mb-5">
          <p className="text-gray-300 text-sm mt-1 max-w-3xl">
            Run a real local TLS experiment, then watch a conceptual 3D
            illustration of what the verified result means. Key establishment,
            certificate authentication and AES-GCM encrypted data each have
            their own lane. Rotate with the mouse or touch, zoom with the
            wheel or pinch.
          </p>
        </div>

        <div
          className="mb-4 p-3 rounded-lg border border-amber-700/50 bg-amber-900/20 flex items-start gap-3"
          role="note"
        >
          <Info size={16} className="text-amber-400 mt-0.5 shrink-0" />
          <p className="text-xs text-amber-100 leading-relaxed">
            <strong className="font-semibold">Conceptual visualization.</strong>{' '}
            Animations illustrate the cryptographic concepts. They are not
            packet captures, not exact TLS messages, and never show keys.
            Verified results appear only in the evidence panel and come from the
            backend.
          </p>
        </div>

        <div className="mb-4">
          <ResultBanner run={run} view={view} />
        </div>

        <p className="sr-only" role="status" aria-live="polite">{statusMessage}</p>

        <div className="grid lg:grid-cols-[minmax(0,1fr)_360px] gap-5">

          {/* Left column: scene, camera tools, playback */}
          <div className="min-w-0">
          <Stage
            title="Secure communication chamber"
            kind="CONCEPTUAL"
            fullscreen
            note="Configured algorithms and verified negotiated values are listed separately in the evidence panel. Encrypted application data appears only for a verified connection."
          >
          {({ active }) => (
          <div className="min-w-0 space-y-4">
            <PlaybackAutoPause active={active} state={playback.state} actions={playback.actions} />
            <div>
              <div
                className="qvn-scene relative h-[52vh] min-h-[320px] max-h-[680px] rounded-xl border border-navy-mid bg-navy overflow-hidden"
                role="group"
                aria-label="Interactive 3D conceptual visualization: a client node on the left and a server node on the right, connected by a network channel. Decorative illustration; verified results are in the evidence panel."
              >
                {webgl === 'checking' && <SceneLoading />}

                {webgl === 'unavailable' && (
                  <SceneProblem
                    title="WebGL is not available"
                    detail="This browser or device cannot create a WebGL context, so the 3D view cannot be shown. Try another browser or enable hardware acceleration."
                  />
                )}

                {webgl === 'ok' && contextLost && (
                  <SceneProblem
                    title="The graphics context was lost"
                    detail="The browser stopped the 3D renderer, which can happen when the GPU is reset or busy."
                    actionLabel="Reload 3D view"
                    onAction={reloadScene}
                  />
                )}

                {sceneReady && (
                  <SceneBoundary key={sceneKey} onRetry={reloadScene}>
                    <Suspense fallback={<SceneLoading />}>
                      <Scene
                        command={command}
                        reducedMotion={reducedMotion}
                        paused={paused}
                        onStats={showStats ? handleStats : undefined}
                        onContextLost={handleContextLost}
                        timeline={timeline}
                        view={view}
                        stageIndex={stageIndex}
                        progressRef={playback.progressRef}
                        ghost={ghost}
                        suspended={!active}
                      />
                    </Suspense>
                  </SceneBoundary>
                )}

                {sceneReady && (
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded border border-violet/60 bg-navy/90 text-[11px] font-semibold text-violet-light pointer-events-none">
                    {view ? 'Conceptual playback' : 'Conceptual topology · no evidence'}
                  </span>
                )}

                {sceneReady && ghostOn && (
                  <span className="absolute top-2 right-2 max-w-[60%] px-2 py-1 rounded border border-violet/60 bg-navy/90 text-[11px] text-gray-100 pointer-events-none" role="note">
                    <strong className="text-violet-light">Quantum Ghost · hypothetical.</strong>{' '}
                    {ghost?.rejected
                      ? 'Recorded evidence: the connection was rejected, so no encrypted application session existed and there is nothing to harvest.'
                      : ghost?.harvesting
                        ? 'Illustrates an adversary harvesting copies of the encrypted application data. Nothing is captured.'
                        : 'Harvests only while the verified session’s encrypted application data flows. Nothing is captured.'}
                  </span>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs text-gray-300 mr-1">Camera</span>
                {PRESETS.map((p) => (
                  <ToolButton
                    key={p.id}
                    onClick={() => choosePreset(p.id)}
                    active={activePreset === p.id}
                    disabled={!sceneReady}
                    label={`Camera preset: ${p.label}`}
                  >
                    {p.label}
                  </ToolButton>
                ))}

                <span className="mx-1 h-5 w-px bg-navy-mid" aria-hidden="true" />

                <ToolButton onClick={() => zoom(0.75)} disabled={!sceneReady} label="Zoom in">
                  <ZoomIn size={14} /> Zoom in
                </ToolButton>
                <ToolButton onClick={() => zoom(1.35)} disabled={!sceneReady} label="Zoom out">
                  <ZoomOut size={14} /> Zoom out
                </ToolButton>
                <ToolButton onClick={() => choosePreset('overview')} disabled={!sceneReady} label="Reset camera">
                  <RotateCcw size={14} /> Reset
                </ToolButton>

                <span className="mx-1 h-5 w-px bg-navy-mid" aria-hidden="true" />

                <ToolButton
                  onClick={toggleMotion}
                  disabled={reducedMotion || !sceneReady}
                  label={motionLabel}
                >
                  {paused || reducedMotion ? <Play size={14} /> : <Pause size={14} />}
                  {motionLabel}
                </ToolButton>

                <ToolButton
                  onClick={() => setGhostOn((g) => !g)}
                  active={ghostOn}
                  disabled={!sceneReady}
                  label="Toggle the hypothetical Quantum Ghost"
                >
                  <Ghost size={14} /> Quantum Ghost
                </ToolButton>

                <ToolButton
                  onClick={() => { setShowStats((s) => !s); setStats(null) }}
                  active={showStats}
                  disabled={!sceneReady}
                  label="Toggle measured rendering statistics"
                >
                  <Activity size={14} /> Frame rate
                </ToolButton>
              </div>
            </div>

            <PlaybackPanel
              timeline={timeline}
              state={playback.state}
              progressRef={playback.progressRef}
              actions={actions}
              reducedMotion={reducedMotion}
              cinematic={cinematic && !reducedMotion}
              onCinematic={() => setCinematic((c) => !c)}
            />
          </div>
          )}
          </Stage>
          </div>

          {/* Right column: experiment, evidence, components, migration */}
          <div className="min-w-0 space-y-4">
            <ExperimentPanel
              catalog={catalog}
              selection={selection}
              onChange={setSelection}
              onRun={runExperiment}
              running={run.status === 'running'}
              staleNote={staleNote}
            />

            <EvidencePanel
              run={run}
              view={view}
              audit={tlsAudit}
              onVerifyAudit={verifyTlsAudit}
            />

            <ComponentsPanel view={view} />

            <MigrationPanel
              autoSessionId={storeSessionId}
              manualId={manualId}
              onManualId={setManualId}
              onLoad={() => loadMigration(manualId)}
              state={migration}
              audit={migrationAudit}
              onVerifyAudit={verifyMigrationAudit}
            />

            <VisualKey />

            {showStats && (
              <Panel title="Measured rendering statistics">
                {stats ? (
                  <dl className="text-xs text-gray-200 space-y-1">
                    <div className="flex justify-between">
                      <dt>Frames per second</dt><dd className="font-mono">{stats.fps}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Draw calls (last frame)</dt><dd className="font-mono">{stats.drawCalls}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Triangles (last frame)</dt><dd className="font-mono">{stats.triangles}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Pixel ratio</dt><dd className="font-mono">{stats.pixelRatio}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>GPU geometries</dt><dd className="font-mono">{stats.geometries}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>GPU textures</dt><dd className="font-mono">{stats.textures}</dd>
                    </div>
                  </dl>
                ) : (
                  <p className="text-xs text-gray-300">
                    {paused || reducedMotion
                      ? 'Frame rate is only measured while the scene is animating.'
                      : 'Measuring…'}
                  </p>
                )}
                <p className="text-[11px] text-gray-400 mt-2">
                  Measured live in this browser during this session. It is not
                  a benchmark and depends on your device and window size.
                  The geometry and texture counts should stay constant across
                  experiments; growth would indicate a resource leak.
                </p>
              </Panel>
            )}
          </div>
        </div>

        <p className="mt-8 text-center text-xs text-gray-400">
          QuantumVault AI · Network Visualizer · Local laboratory only ·
          Educational demonstration
        </p>
      </div>
    </div>
    </LabShell>
  )
}
