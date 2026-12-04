/**
 * QuantumVault AI — the Frankenstein experience (Step 33A engine).
 *
 * Route /experience, lazy-loaded. Audio was already started by the
 * homepage's "Begin the experience" click (shared CinematicAudioProvider);
 * this page only selects the chapter soundscape. Opened directly by URL,
 * audio needs one gesture: the page shows "Resume cinematic audio" and also
 * retries on the next pointer or key press.
 *
 * Steps 33B–33C: all six chapters are narrated and interactive, on one
 * workflow session. Backend operations run only from explicit buttons:
 *   Chapters 1–3  onDiscover, onRecordTls, onAssess, onInvestigate
 *                 (allowedActions)
 *   Chapters 4–6  onPrepare, onApprove, onReject, onExecute,
 *                 onRecordOutcome, onGenerateReport (finalActions)
 * all behind one in-flight lock; the guards decide from revalidated backend
 * state whether an action is still needed, and the backend enforces every
 * phase rule again. Read-only GETs (session, evidence, profiles, report
 * library, report, integrity) never change anything. Narration, playback,
 * replay, skip, chapter changes and refresh never call an operation.
 * Restart and exit never touch backend evidence, approvals, audit records
 * or sessions.
 */

import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ExternalLink, LogOut, RotateCcw } from 'lucide-react'

import '../components/Dashboard/dashboard.css'
import '../components/LabShell/labshell.css'
import '../experience/experience.css'
import Stage from '../components/LabShell/Stage.jsx'
import StatusBadge from '../components/LabShell/StatusBadge.jsx'
import { usePlayback } from '../components/NetworkVisualizer/usePlayback.js'
import { usePrefersReducedMotion } from '../components/SecurityLab/hooks.js'
import { workflowApi } from '../api/workflowApi'
import { tlsApi } from '../api/tlsApi'
import { hndlApi } from '../api/securityLabApi'
import { cryptoApi } from '../api/cryptoApi'
import { ensureGuestSession } from '../api/index'
import { prepareAndInvestigate, readinessView } from '../experience/benchmarkPrep.js'
import { useWorkflowStore } from '../store/useWorkflowStore'
import { deriveEvidence, validateTlsResult } from '../components/NetworkVisualizer/vizModel.js'
import { assessRules, defaultAnalyst, scenario, validateHndl, validateProfiles } from '../components/QuantumGhost/hndlModel.js'
import { createInFlightLock } from '../components/Reports/reportModel.js'
import { allowedActions, discoveryView, investigationView } from '../experience/chapterActions.js'
import { Chapter1Panel, Chapter2Panel, Chapter3Panel } from '../experience/ChapterPanels.jsx'
import { Chapter4Panel, Chapter5Panel, Chapter6Panel } from '../experience/FinalChapterPanels.jsx'
import {
  canApprove, decisionOf, finalActions, finalVariant, isUuid, latestSessionReport, outcomeVariant, recommendationView,
  rejectionReasonValid, scriptFor, stageOverlay, supplementalCandidates, transformationView, validateVerificationResult, workflowOutcome,
} from '../experience/finalChapterModel.js'
import { chamberModel } from '../components/MigrationLab/gatewayModel.js'
import { archiveView, sealState } from '../components/ReportsLab/archiveModel.js'
import { createLatestGuard, normalizeReport, validateEnvelope, validateGenerationRequest, validateVerification } from '../components/Reports/reportModel.js'
import { reportsApi } from '../api/reportsApi'
import '../components/SecurityLab/lab.css'
import '../components/Reports/reports.css'
import { useCinematicAudio } from '../experience/audio/CinematicAudioProvider.jsx'
import CinematicShell from '../experience/CinematicShell.jsx'
import { CHAPTERS, INSTITUTION } from '../experience/chapters.js'
import { chapterTimeline, initialNarrative, narrativeProgress, narrativeReducer, provenanceLabel } from '../experience/narrativeModel.js'
import { browserStorage, clearProgress, loadProgress, saveProgress } from '../experience/progressStore.js'
import { cueEvidence, experienceEvidence } from '../experience/evidenceAdapters.js'
import { CUES, cueAllowed } from '../experience/audio/audioProfiles.js'
import { TIMING, shouldHoldScene } from '../experience/audio/audioPolicy.js'
import { createSceneHold } from '../experience/sceneHold.js'
import { checkpointMet, storyStep } from '../experience/storyFlow.js'
import { usePageHidden } from '../components/Dashboard/useReveal.js'

const DEMO_CUES = ['transition', 'security_checkpoint', 'tls_verified', 'tls_rejected', 'approval_recorded', 'migration_verified', 'rollback_verified', 'integrity_verified']
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NO_SCENES = [] // stable: usePlayback resets whenever its timeline identity changes
const FLOW_SETTLE_MS = 400 // story-flow steps wait for the playback state to settle after a chapter change


export default function ExperiencePage() {
  const audio = useCinematicAudio()
  const navigate = useNavigate()
  const reducedMotion = usePrefersReducedMotion()
  const storage = useMemo(() => browserStorage(), [])
  const saved = useMemo(() => loadProgress(storage), [storage])
  const [narrative, dispatch] = useReducer(narrativeReducer, initialNarrative)
  const [offerResume, setOfferResume] = useState(Boolean(saved && (saved.chapter > 0 || Object.keys(saved.visited).length)))
  const [confirmRestart, setConfirmRestart] = useState(false)
  const [lastCaption, setLastCaption] = useState(null)

  const chapter = CHAPTERS[narrative.chapter]
  const timeline = chapterTimeline(narrative.chapter)
  const playback = usePlayback(offerResume ? NO_SCENES : timeline, { reducedMotion })
  const scene = chapter.scenes[Math.min(playback.state.stageIndex, chapter.scenes.length - 1)]

  // ── Audio: enter with this chapter's soundscape; crossfade on chapter change; stop on exit.
  useEffect(() => {
    audio?.enter(chapter.audioProfile)
    return () => audio?.leave()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const firstChapter = useRef(true)
  useEffect(() => {
    if (firstChapter.current) { firstChapter.current = false; return }
    // Cancel the previous chapter's narration first: its background hold is released,
    // so the transition cue and the new soundscape play between narration segments.
    audio?.narrator?.stop()
    setLine(null)
    setWaitingFor(null) // a new chapter visit: its checkpoint line may be spoken once again
    waitSpoken.current.clear()
    audio?.startProfile(chapter.audioProfile)
    const r = audio?.playCue('transition')
    setLastCaption(r?.caption ? `${r.caption} ${chapter.title}` : null)
  }, [narrative.chapter]) // eslint-disable-line react-hooks/exhaustive-deps

  // Blocked or not yet unlocked (direct URL): retry on the next user interaction.
  useEffect(() => {
    if (!audio || (audio.status !== 'blocked' && audio.status !== 'idle')) return undefined
    const once = () => audio.retry()
    window.addEventListener('pointerdown', once, { once: true })
    window.addEventListener('keydown', once, { once: true })
    return () => { window.removeEventListener('pointerdown', once); window.removeEventListener('keydown', once) }
  }, [audio, audio?.status])

  // ── Playback actions: pausing the story suspends the soundscape (no duplicates on resume).
  // Replay, step and play are presentation only; they never call the backend.
  const idx = playback.state.stageIndex

  // Scene hold: the scene clock never cuts off narration. Near the end of a scene whose
  // script is still running, playback is held; it continues after the script ends.
  const [holding, setHolding] = useState(false)
  // Narration and the story clock follow the PAGE, not the stage's viewport visibility:
  // scrolling to the evidence panels never pauses the story (only the visuals pause).
  // A hidden tab suspends audio in the provider; a continuation due then waits for return.
  const pageHidden = usePageHidden()
  const pageHiddenRef = useRef(pageHidden)
  useEffect(() => { pageHiddenRef.current = pageHidden }, [pageHidden])
  const resumeOnVisible = useRef(false)
  // Read by handlers at call time (goChapter is defined further below).
  const narrativeChapterRef = useRef(narrative.chapter)
  narrativeChapterRef.current = narrative.chapter
  const goChapterRef = useRef(() => {})
  const sceneHold = useRef(null)
  if (sceneHold.current === null) {
    sceneHold.current = createSceneHold({
      onChange: setHolding,
      onContinue: () => playback.actions.play(), // actions are stable
      onDefer: () => { resumeOnVisible.current = true }, // hidden tab: continue when the page is visible again
      isActive: () => !pageHiddenRef.current,
      isUserPaused: () => userPaused.current,
    })
  }
  const clearHold = useCallback(() => sceneHold.current.clear(), [])
  useEffect(() => () => sceneHold.current.dispose(), [])

  const actions = useMemo(() => {
    const unpause = () => { userPaused.current = false; clearHold() }
    // Moving to another scene cancels the current script at once (pending fades and lines
    // included), so the old scene never speaks over the new one. Choosing the current
    // scene replays its lines.
    // Manual navigation keeps the story playing (the shared reducer stops playback on a
    // manual step); with reduced motion, stepping stays manual as before.
    const move = (target, fn, replaySame = false, autoplay = true) => {
      unpause()
      const n = audio?.narrator
      if (target === idx) { if (replaySame) n?.replay() } else n?.stop()
      fn()
      if (autoplay && !reducedMotion) playback.actions.play()
      audio?.resume()
    }
    const lastScene = chapter.scenes.length - 1
    return {
      ...playback.actions,
      pause: () => { userPaused.current = true; clearHold(); playback.actions.pause(); audio?.pause() },
      play: () => { unpause(); playback.actions.play(); audio?.resume() },
      replay: () => { unpause(); audio?.narrator?.stop(); playback.actions.replay(); audio?.resume() },
      // Next on the last scene continues with the next chapter. On the final chapter it only
      // ends the story (no autoplay, so the reducer's "play again" never replays it).
      next: () => {
        if (idx < lastScene) { move(idx + 1, playback.actions.next); return }
        if (narrativeChapterRef.current < CHAPTERS.length - 1) { goChapterRef.current(narrativeChapterRef.current + 1); return }
        move(idx, playback.actions.next, false, false)
      },
      prev: () => move(Math.max(idx - 1, 0), playback.actions.prev),
      goto: (i) => move(i, () => playback.actions.goto(i), true),
    }
  }, [playback.actions, audio, idx, chapter.scenes.length, clearHold, reducedMotion])

  // The story is never paused because the stage scrolled offscreen. In a hidden tab the
  // browser stops the animation-frame clock and the provider suspends audio; a scene
  // continuation that fell due while hidden runs when the page is visible again.
  useEffect(() => {
    if (pageHidden || !resumeOnVisible.current) return
    resumeOnVisible.current = false
    if (!userPaused.current) playback.actions.play()
  }, [pageHidden]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!offerResume) dispatch({ type: 'SCENE_SEEN', scene: playback.state.stageIndex }) }, [playback.state.stageIndex, narrative.chapter, offerResume])

  // ── Narration: each scene (and each replay) starts its script once; a new
  // script cancels the previous one, so lines never overlap. Captions follow
  // the line being spoken. A paused story is not narrated until resumed.
  const [line, setLine] = useState(null)
  const narrator = audio?.narrator
  const userPaused = useRef(false)
  const lastNarrated = useRef(null)
  const lastNarratedChapter = useRef(null)
  // Restart counter: restarting while already on Chapter 1, scene 1 must still narrate again.
  const [restarts, setRestarts] = useState(0)
  // Outcome scenes (Chapters 5 and 6) narrate the script of the recorded outcome; a newly
  // recorded outcome re-narrates that scene once. Updated from evidence further below.
  const [narrationVariant, setNarrationVariant] = useState('incomplete')

  // After the held scene's script has ended, the controller lets the background return
  // (TIMING.afterNarrationMs), then continues the story. Without a hold it does nothing.
  const onScriptEnd = () => sceneHold.current.scriptEnded()

  useEffect(() => {
    if (!narrator || !playback.state.playing) return undefined
    const id = setInterval(() => {
      const narrationActive = narrator.active && narrator.status !== 'paused'
      if (shouldHoldScene({ playing: true, progress: playback.progressRef.current, narrationActive })) {
        sceneHold.current.hold()
        playback.actions.pause()
      }
    }, 50)
    return () => clearInterval(id)
  }, [narrator, playback.state.playing, playback.state.stageIndex, playback.state.epoch]) // eslint-disable-line react-hooks/exhaustive-deps
  // The start is deferred: a chapter's opening lets its soundscape play alone first
  // (TIMING.chapterIntroMs); later scenes wait briefly, which also skips the interim
  // render of a chapter change (old scene index before the timeline resets). Changing
  // the chapter, scene or epoch, or leaving, clears the pending start.
  useEffect(() => {
    if (!narrator || offerResume) return undefined
    if (playback.state.finished) return undefined // end of the chapter: let the last line finish
    if (userPaused.current) return undefined
    const variant = scene?.narrationVariants ? narrationVariant : '-'
    const key = `${restarts}:${narrative.chapter}:${playback.state.stageIndex}:${playback.state.epoch}:${variant}`
    if (lastNarrated.current === key) return undefined
    const opening = lastNarratedChapter.current !== narrative.chapter
    const t = setTimeout(() => {
      lastNarrated.current = key
      lastNarratedChapter.current = narrative.chapter
      setLine(null)
      narrator.play(scriptFor(scene, narrationVariant), { onLine: (l) => setLine(l), onEnd: onScriptEnd })
      // Paused during the delay (Resume continues this line), or the tab was hidden meanwhile
      // (the provider resumes narration when the page is visible again).
      if (userPaused.current || pageHiddenRef.current) narrator.pause()
    }, opening ? TIMING.chapterIntroMs : TIMING.sceneStartMs)
    return () => clearTimeout(t)
  }, [narrator, offerResume, restarts, narrative.chapter, playback.state.stageIndex, playback.state.epoch, playback.state.finished, narrationVariant]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Progress persistence (presentation state + validated session id only).
  const storeSessionId = useWorkflowStore((s) => s.sessionId)
  const hydrateSession = useWorkflowStore((s) => s.hydrateSession)
  const setStoreEvidence = useWorkflowStore((s) => s.setEvidence)
  const [linkedId, setLinkedId] = useState(null)
  const sessionId = linkedId || storeSessionId || saved?.sessionId || null
  const [discoveryAuditId, setDiscoveryAuditId] = useState(saved?.discoveryAuditId ?? null)
  const [tlsRecord, setTlsRecord] = useState(saved?.tlsAuditId ? { auditId: saved.tlsAuditId, raw: null, view: null } : null)
  const [hndlAuditId, setHndlAuditId] = useState(saved?.hndlAuditId ?? null)
  const [reportId, setReportId] = useState(saved?.reportId ?? null)
  useEffect(() => {
    if (offerResume) return
    saveProgress(storage, {
      chapter: narrative.chapter, visited: narrative.visited,
      sessionId: UUID_RE.test(sessionId || '') ? sessionId : null,
      discoveryAuditId, tlsAuditId: tlsRecord?.auditId ?? null, hndlAuditId, reportId,
    })
  }, [storage, narrative.chapter, narrative.visited, sessionId, offerResume, discoveryAuditId, tlsRecord, hndlAuditId, reportId])

  // ── Read-only revalidation of the linked migration session (stale-response safe).
  const [reval, setReval] = useState({ status: 'none' })
  const seq = useRef(0)
  const revalidate = useCallback(async () => {
    if (!sessionId || !UUID_RE.test(sessionId)) { setReval({ status: 'none' }); return }
    const mine = ++seq.current
    setReval({ status: 'loading' })
    try {
      const [session, records] = await Promise.all([workflowApi.getSession(sessionId), workflowApi.getEvidence(sessionId)])
      if (mine !== seq.current) return
      setReval({ status: 'ok', session, records: records?.evidence || [] })
    } catch (err) {
      if (mine !== seq.current) return
      setReval({ status: err?.status === 404 ? 'missing' : 'unavailable' })
    }
  }, [sessionId])
  useEffect(() => { revalidate(); return () => { seq.current += 1 } }, [revalidate])

  // ── Explicit chapter actions (Step 33B). One in-flight lock for all of them;
  // allowedActions decides from backend state whether an action is still needed.
  const lock = useRef(createInFlightLock()).current
  const [op, setOp] = useState({ name: null, error: null, status: null })
  const [profiles, setProfiles] = useState({ status: 'loading', list: [], error: null })
  const [hndlParams, setHndlParams] = useState({ profileId: 'payment_records', horizon: 15, migration: 3, analyst: 'llm' })
  const [assessment, setAssessment] = useState(null)

  // Step 37: on a deployment without live inference, Chapter 2's Threat
  // Analyst defaults to rules only and the live-LLM option is unavailable.
  const [liveModelEnabled, setLiveModelEnabled] = useState(null)
  useEffect(() => {
    let active = true
    ensureGuestSession().then((session) => {
      if (!active || !session) return
      const enabled = session.live_model_enabled !== false
      setLiveModelEnabled(enabled)
      if (!enabled) setHndlParams((p) => ({ ...p, analyst: defaultAnalyst(false) }))
    })
    return () => { active = false }
  }, [])

  const runOp = async (name, fn) => {
    if (!lock.tryAcquire()) return
    setOp({ name, error: null, status: null })
    try {
      await fn()
      setOp({ name: null, error: null, status: null })
    } catch (err) {
      setOp({ name: null, error: err?.message || 'The operation failed.', status: err?.status ?? null })
      // Refused, failed or timed out: reload the authoritative backend state (read-only). After a
      // timeout the backend may already have acted (e.g. executed the migration); never trust stale state.
      revalidate()
    } finally {
      lock.release()
    }
  }

  // Read the session back after a mutation and share it with the Migration page's store.
  const refresh = async (id) => {
    const mine = ++seq.current
    const [session, records] = await Promise.all([workflowApi.getSession(id), workflowApi.getEvidence(id)])
    if (mine !== seq.current) return null
    hydrateSession(session)
    setStoreEvidence(records?.evidence || [])
    const fresh = { status: 'ok', session, records: records?.evidence || [] }
    setReval(fresh)
    return fresh
  }

  // ── Chapters 4–6 state (Step 33C). In-tab results are held in memory only.
  const [verification, setVerification] = useState(null) // validated POST /verify response for this session
  const [verifyError, setVerifyError] = useState(null)
  const [acknowledged, setAcknowledged] = useState(false)
  const [rejectionReason, setRejectionReason] = useState('')
  const [report, setReport] = useState({ status: 'idle', envelope: null, error: null })
  const [integrity, setIntegrity] = useState({ status: 'idle', result: null, error: null, checkedAt: null })
  const [lookup, setLookup] = useState({ status: 'idle', existing: null })
  const [suppSelected, setSuppSelected] = useState([])
  const reportGuard = useRef(createLatestGuard()).current
  const integrityGuard = useRef(createLatestGuard()).current
  const linkedSessionId = reval.status === 'ok' ? reval.session?.session_id ?? null : null

  // A different session (or a session that no longer exists) invalidates everything held for the
  // previous one. A refresh's brief "loading" state is not a session change.
  const heldFor = useRef(null)
  const sessionGone = reval.status === 'none' || reval.status === 'missing'
  useEffect(() => {
    const changed = linkedSessionId && heldFor.current !== null && linkedSessionId !== heldFor.current
    if (!changed && !(sessionGone && heldFor.current !== null)) {
      if (linkedSessionId) heldFor.current = linkedSessionId
      return
    }
    setVerification(null); setVerifyError(null); setAcknowledged(false); setRejectionReason('')
    setReport({ status: 'idle', envelope: null, error: null })
    setIntegrity({ status: 'idle', result: null, error: null, checkedAt: null })
    setLookup({ status: 'idle', existing: null })
    setSuppSelected([])
    reportGuard.invalidate(); integrityGuard.invalidate()
    heldFor.current = linkedSessionId || null
  }, [linkedSessionId, sessionGone, reportGuard, integrityGuard])

  const reportView = useMemo(() => (report.status === 'ready' ? normalizeReport(report.envelope.report) : null), [report])
  const archive = useMemo(() => archiveView({ report: report.status === 'ready' ? report.envelope.report : null, view: reportView }), [report, reportView])
  const seal = useMemo(() => sealState(integrity, reportView?.auditReferences || []), [integrity, reportView])

  const evidence = useMemo(
    () => experienceEvidence(reval, {
      tlsExperiment: tlsRecord?.view ? tlsRecord : null, hndl: assessment,
      verification,
      canonical: report.status === 'ready' ? { reportId: report.envelope.reportId, statusLabel: reportView?.status?.label } : null,
      integrity: integrity.status === 'done' ? integrity.result : null,
    }),
    [reval, tlsRecord, assessment, verification, report, reportView, integrity]
  )
  const facts = useMemo(() => cueEvidence(evidence), [evidence])
  const allowed = useMemo(() => allowedActions({ reval, busy: op.name !== null, tlsRecord }), [reval, op.name, tlsRecord])
  const discovery = useMemo(() => (reval.status === 'ok' ? discoveryView(reval.records, discoveryAuditId) : null), [reval, discoveryAuditId])
  const investigation = useMemo(() => (reval.status === 'ok' ? investigationView(reval.records) : null), [reval])

  // Chapter 1: create a session only if none is linked, then run the real classical discovery once.
  const onDiscover = () => runOp('discover', async () => {
    if (!allowed.discover) return
    let id = reval.status === 'ok' ? reval.session?.session_id : null
    if (!id) {
      const created = await workflowApi.createSession()
      id = created.session_id
      setLinkedId(id)
    }
    const res = await workflowApi.discover(id)
    if (UUID_RE.test(res?.audit_log_id || '')) setDiscoveryAuditId(res.audit_log_id)
    await refresh(id)
    const f = cueEvidence(experienceEvidence({ status: 'ok', session: { session_id: id, approvals: [] }, records: [{ phase: 'DISCOVER', output: res?.evidence }] }))
    const r = audio?.playCue('tls_verified', f)
    if (r?.played) setLastCaption(r.caption)
  })

  // Chapter 2: one real TLS experiment (the HNDL backend reloads it from its audit record).
  const onRecordTls = (experiment) => runOp('tls', async () => {
    const requested = { experiment, authentication: 'rsa' }
    const raw = await tlsApi.runExperiment(experiment, 'rsa')
    const check = validateTlsResult(raw, requested)
    if (!check.ok) throw new Error(`The TLS response failed validation. ${check.errors.join(' ')}`)
    const view = deriveEvidence(raw)
    setTlsRecord({ auditId: raw.audit_log_id, raw, view })
    setAssessment(null)
    // The rejection cue is gated by the validated response, through the same evidence adapter as every cue.
    const r = audio?.playCue('tls_rejected', cueEvidence(experienceEvidence({ status: 'none' }, { tlsExperiment: { auditId: raw.audit_log_id, raw, view } })))
    if (r?.played) setLastCaption(r.caption)
  })

  useEffect(() => {
    if (narrative.chapter !== 1 || profiles.status === 'ready') return undefined
    let live = true
    hndlApi.getProfiles()
      .then((raw) => {
        if (!live) return
        const v = validateProfiles(raw)
        setProfiles(v.ok ? { status: 'ready', list: v.profiles, error: null } : { status: 'error', list: [], error: v.errors.join(' ') })
        // The selected profile must be one the backend offers (the shown option is the one sent).
        if (v.ok) setHndlParams((p) => (v.profiles.some((x) => x.id === p.profileId) ? p : { ...p, profileId: v.profiles[0].id }))
      })
      .catch((err) => { if (live) setProfiles({ status: 'error', list: [], error: err?.message || 'Profiles unavailable.' }) })
    return () => { live = false }
  }, [narrative.chapter]) // eslint-disable-line react-hooks/exhaustive-deps

  const onAssess = () => runOp('hndl', async () => {
    if (!tlsRecord?.auditId) return
    const requested = { tlsAuditLogId: tlsRecord.auditId, profileId: hndlParams.profileId, horizon: hndlParams.horizon, migration: hndlParams.migration, analyst: hndlParams.analyst }
    const raw = await hndlApi.assess(requested)
    const check = validateHndl(raw, requested)
    if (!check.ok) throw new Error(`The assessment failed validation. ${check.errors.join(' ')}`)
    setAssessment(raw)
    if (UUID_RE.test(raw.audit_log_id || '')) setHndlAuditId(raw.audit_log_id) // reference only, for the Chapter 6 report
  })

  // Exposure chamber: backend-assessed values, or a labelled local preview of the published rules.
  const hndlProfile = profiles.list.find((p) => p.id === hndlParams.profileId) || null
  const assessedCurrent = assessment && assessment.parameters?.data_profile?.id === hndlParams.profileId &&
    assessment.parameters?.quantum_horizon_years === hndlParams.horizon && assessment.parameters?.migration_years === hndlParams.migration
  const previewKey = tlsRecord?.view ? (tlsRecord.view.verdict === 'VERIFIED_CONNECTION' ? tlsRecord.view.keyEstablishment : 'NOT_VERIFIED') : null
  const scenarioView = useMemo(() => {
    if (assessedCurrent) {
      const p = assessment.parameters
      return scenario(assessment.tls_evidence.key_establishment, p.data_profile, p.quantum_horizon_years, p.migration_years)
    }
    return previewKey && hndlProfile ? scenario(previewKey, hndlProfile, hndlParams.horizon, hndlParams.migration) : null
  }, [assessedCurrent, assessment, previewKey, hndlProfile, hndlParams])
  const preview = !assessedCurrent && scenarioView && hndlProfile ? assessRules(scenarioView.keyEstablishment, hndlProfile, hndlParams.horizon, hndlParams.migration) : null

  // Step 37: Performance Analyst prerequisite. Readiness is a read-only check of
  // this visitor's benchmarks; nothing expensive starts until the visitor chooses
  // "Run required benchmarks & investigate". A generation counter drops results
  // that arrive after the chapter or session changed.
  const [benchReadiness, setBenchReadiness] = useState({ status: 'idle', view: null })
  const [prepStage, setPrepStage] = useState(null)
  const prepGen = useRef(0)
  const readinessSeq = useRef(0)
  const loadReadiness = useCallback(async () => {
    const mine = ++readinessSeq.current
    setBenchReadiness((r) => ({ status: 'loading', view: r.view }))
    try {
      const view = readinessView(await cryptoApi.benchmarkReadiness())
      if (mine !== readinessSeq.current) return
      setBenchReadiness(view ? { status: 'ok', view } : { status: 'error', view: null })
    } catch {
      if (mine === readinessSeq.current) setBenchReadiness({ status: 'error', view: null })
    }
  }, [])
  const chapter3Open = narrative.chapter === 2 && reval.status === 'ok' && !investigation
  useEffect(() => {
    prepGen.current += 1
    setPrepStage(null)
    if (chapter3Open) loadReadiness()
    return () => { prepGen.current += 1; readinessSeq.current += 1 }
  }, [chapter3Open, linkedSessionId, loadReadiness])

  // Chapter 3: advance DISCOVER → INVESTIGATE only if needed, then investigate once. Never recommend or approve here.
  // Step 37: with prepare === true (the explicit "Run required benchmarks & investigate"
  // control), the missing X25519 / ML-KEM-768 / hybrid benchmarks are measured first,
  // sequentially, and the investigation starts only once a compatible set is verified.
  // Called without it (or with a click event), the existing investigation runs as before.
  const onInvestigate = (prepare) => runOp('investigate', async () => {
    if (!allowed.investigate) return
    const id = reval.session.session_id
    const investigateSession = async () => {
      if (reval.session.current_phase === 'DISCOVER') await workflowApi.advance(id, 'INVESTIGATE')
      await workflowApi.investigate(id)
      await refresh(id)
    }
    if (prepare !== true) {
      await investigateSession()
      return
    }
    const mine = prepGen.current
    try {
      await prepareAndInvestigate({
        getReadiness: () => cryptoApi.benchmarkReadiness(),
        runBenchmark: (algorithm, iterations, payloadBytes) => cryptoApi.benchmark(algorithm, iterations, payloadBytes),
        investigate: investigateSession,
        onStage: setPrepStage,
        isCurrent: () => mine === prepGen.current,
      })
    } catch (err) {
      if (err?.stale) return // the visitor moved on; drop the result silently
      throw err
    } finally {
      if (mine === prepGen.current) loadReadiness()
    }
  })
  const onPrepareAndInvestigate = () => onInvestigate(true)

  // ── Chapters 4–6 (Step 33C): the same session, the same lock, backend phase enforcement.
  const outcome = useMemo(() => workflowOutcome(reval, verification), [reval, verification])
  const final = useMemo(() => finalActions({ reval, busy: op.name !== null, verification, reportLookup: lookup }), [reval, op.name, verification, lookup])
  const decision = reval.status === 'ok' ? decisionOf(reval.session) : null
  const recView = useMemo(() => (reval.status === 'ok' ? recommendationView(reval.records) : null), [reval])
  const transformation = useMemo(() => transformationView({ verification, records: reval.status === 'ok' ? reval.records : [], outcome }), [verification, reval, outcome])
  const chamberInput = useMemo(() => (reval.status === 'ok'
    ? { sessionId: reval.session.session_id, currentPhase: reval.session.current_phase, configuration: reval.session.configuration,
      configurationHash: reval.session.configuration_hash, approvals: reval.session.approvals, evidence: reval.records, verification }
    : { sessionId: null, currentPhase: null, configuration: null, configurationHash: null, approvals: [], evidence: [], verification: null }), [reval, verification])
  const chamber = useMemo(() => chamberModel(chamberInput), [chamberInput])
  const cueAfter = (id, extra = {}) => {
    const r = audio?.playCue(id, extra)
    if (r?.played) setLastCaption(r.caption)
  }

  // Chapter 4: record the plan (advancing only through permitted transitions) and open the human decision.
  const onPrepare = () => runOp('prepare', async () => {
    if (!final.prepare) return
    const id = reval.session.session_id
    if (reval.session.current_phase === 'INVESTIGATE') await workflowApi.advance(id, 'RECOMMEND')
    if (!reval.records.some((r) => r?.phase === 'RECOMMEND')) await workflowApi.recommend(id)
    await workflowApi.advance(id, 'APPROVE')
    await refresh(id)
  })

  // Chapter 4: the human decision. Never automatic; the backend enforces phase, hash binding and the risk acknowledgment.
  const onApprove = () => runOp('approve', async () => {
    const plan = recView?.plan
    if (!plan || !canApprove(final, plan.raw, acknowledged)) return
    const id = reval.session.session_id
    await workflowApi.approve(id, plan.actionItemId, acknowledged === true)
    const fresh = await refresh(id)
    if (decisionOf(fresh?.session)?.decision === 'APPROVED') cueAfter('approval_recorded', cueEvidence(experienceEvidence(fresh)))
  })
  const onReject = () => runOp('reject', async () => {
    const plan = recView?.plan
    if (!plan || !final.reject || !rejectionReasonValid(rejectionReason)) return
    const id = reval.session.session_id
    await workflowApi.reject(id, plan.actionItemId, rejectionReason.trim())
    const fresh = await refresh(id)
    if (decisionOf(fresh?.session)?.decision === 'REJECTED') cueAfter('rejection', cueEvidence(experienceEvidence(fresh)))
  })

  // Chapter 5: execute the approved migration once (the existing backend migration and verification engine).
  const onExecute = () => runOp('execute', async () => {
    if (!final.execute) return
    const id = reval.session.session_id
    setVerifyError(null)
    const raw = await workflowApi.verify(id)
    const check = validateVerificationResult(raw, id)
    if (check.ok) setVerification(raw)
    else setVerifyError(`The verification response failed validation and is not shown. ${check.errors.join(' ')} Record the outcome to read it from the workflow.`)
    const fresh = await refresh(id)
    if (!fresh) return // superseded by a newer read; no cue from stale state
    const facts = cueEvidence(experienceEvidence(fresh, { verification: check.ok ? raw : null }))
    if (facts.migrationVerified) cueAfter('migration_verified', facts)
    else if (facts.rollbackVerified) cueAfter('rollback_verified', facts)
    else if (facts.migrationFailed) cueAfter('migration_failed', facts)
  })

  // Chapter 5: persist the outcome (VERIFY → REPORT); the workflow report records it from the backend.
  const onRecordOutcome = () => runOp('record', async () => {
    if (!final.recordOutcome) return
    const id = reval.session.session_id
    await workflowApi.advance(id, 'REPORT')
    await refresh(id)
  })

  // Chapter 6: integrity verification (read-only GET; the backend recomputes the hash).
  const verifyIntegrity = useCallback(async (id) => {
    if (!isUuid(id)) return
    const mine = integrityGuard.next()
    setIntegrity({ status: 'checking', result: null, error: null, checkedAt: null })
    try {
      const raw = await reportsApi.verify(id)
      if (!integrityGuard.isCurrent(mine)) return
      const check = validateVerification(raw, id)
      setIntegrity(check.ok ? { status: 'done', result: raw, error: null, checkedAt: new Date().toLocaleString() }
        : { status: 'error', result: null, error: check.errors.join(' '), checkedAt: null })
    } catch (err) {
      if (!integrityGuard.isCurrent(mine)) return
      setIntegrity({ status: 'error', result: null, checkedAt: null, error: err?.status ? `Verification failed (HTTP ${err.status}).` : 'The backend is unreachable.' })
    }
  }, [integrityGuard])

  // Chapter 6: find an existing report for this session (read-only), so a report is never generated twice.
  useEffect(() => {
    if (narrative.chapter !== 5 || !linkedSessionId || lookup.status !== 'idle') return
    const mine = reportGuard.next()
    setLookup({ status: 'loading', existing: null })
    ;(async () => {
      try {
        const list = await reportsApi.list(200, linkedSessionId) // session-scoped on the backend
        if (!reportGuard.isCurrent(mine)) return
        const row = latestSessionReport(list?.reports, linkedSessionId)
        if (!row) { setLookup({ status: 'ready', existing: null }); return }
        const raw = await reportsApi.get(row.report_id)
        if (!reportGuard.isCurrent(mine)) return
        const env = validateEnvelope(raw, row.report_id)
        if (!env.ok) { setLookup({ status: 'error', existing: null }); setReport({ status: 'error', envelope: null, error: `The stored report failed validation. ${env.errors.join(' ')}` }); return }
        setLookup({ status: 'ready', existing: env })
        setReport({ status: 'ready', envelope: env, error: null })
        setReportId(env.reportId)
        verifyIntegrity(env.reportId)
      } catch (err) {
        if (!reportGuard.isCurrent(mine)) return
        setLookup({ status: 'error', existing: null })
        setReport({ status: 'error', envelope: null,
          error: err?.status === 409 ? 'The backend refused the stored report: its content no longer matches its integrity hash.' : 'The report library could not be read. Nothing is shown as reported.' })
      }
    })()
  }, [narrative.chapter, linkedSessionId, lookup.status, reportGuard, verifyIntegrity])

  // Chapter 6: generate the canonical evidence report once (explicit, locked, existing report service).
  const onGenerateReport = () => runOp('report', async () => {
    if (!final.generateReport) return
    const id = reval.session.session_id
    const allowedIds = supplementalCandidates({ tlsAuditId: tlsRecord?.auditId, hndlAuditId }).map((c) => c.id)
    const request = validateGenerationRequest({ sessionId: id, supplementalIds: suppSelected.filter((x) => allowedIds.includes(x)) })
    if (!request.ok) throw new Error(request.errors.join(' '))
    const mine = reportGuard.next()
    const raw = await reportsApi.generateReport(request.body)
    const env = validateEnvelope(raw)
    if (!env.ok) throw new Error(`The generated report failed validation. ${env.errors.join(' ')}`)
    if (!reportGuard.isCurrent(mine)) return
    setLookup({ status: 'ready', existing: env })
    setReport({ status: 'ready', envelope: env, error: null })
    setReportId(env.reportId)
    await refresh(id)
    verifyIntegrity(env.reportId)
  })

  // Outcome narration and the final integrity cue follow the recorded evidence only.
  const variantNow = narrative.chapter === 5 ? finalVariant(outcome, archive.ready ? archive.outcome.id : null) : outcomeVariant(outcome)
  useEffect(() => { setNarrationVariant(variantNow) }, [variantNow])
  const sealedCue = useRef(null)
  useEffect(() => {
    const id = report.envelope?.reportId
    if (!id || integrity.status !== 'done' || integrity.result?.verified !== true || sealedCue.current === id) return
    if (finalVariant(outcome, archive.ready ? archive.outcome.id : null) !== 'verified') return // success sound only for a verified migration
    sealedCue.current = id
    const r = audio?.playCue('integrity_verified', cueEvidence(evidence))
    if (r?.played) setLastCaption(r.caption)
  }, [integrity, report, outcome, archive, evidence]) // eslint-disable-line react-hooks/exhaustive-deps
  const overlay = stageOverlay({
    chapterId: chapter.id, sceneId: scene?.id, outcome, decision: decision?.decision ?? null,
    sealed: seal.sealed === true, reportOutcomeId: archive.ready ? archive.outcome.id : null,
  })

  // ── Continuous story flow (storyFlow.js). Presentation only: it moves scenes and chapters,
  // never calls an operation. A chapter whose evidence is missing waits at its checkpoint
  // (one waiting line, never looped) and continues by itself once the backend records it.
  const [waitingFor, setWaitingFor] = useState(null)
  const waitSpoken = useRef(new Set())
  const narrationStatus = audio?.narration?.status
  const met = checkpointMet(narrative.chapter, {
    items: evidence.items, hndlRecorded: isUuid(hndlAuditId), decision: decision?.decision ?? null, outcome,
    reportSettled: report.status === 'ready' && (integrity.status === 'done' || integrity.status === 'error'),
    reportNotApplicable: lookup.status === 'ready' && !lookup.existing &&
      !finalActions({ reval, busy: false, verification, reportLookup: lookup }).generateReport,
  })
  useEffect(() => {
    const lastScene = chapter.scenes.length - 1
    const step = storyStep({
      finished: playback.state.finished, paused: userPaused.current, hidden: pageHidden, offerResume, manual: reducedMotion,
      narrating: Boolean(narrator?.active), chapterIndex: narrative.chapter, chapterCount: CHAPTERS.length, met,
      waitingHere: waitingFor === narrative.chapter, outcomeScene: Boolean(chapter.scenes[lastScene].narrationVariants),
    })
    // Every step is deferred briefly: right after a chapter change one render still carries the
    // previous chapter's "finished" state; the timeline reset that follows cancels the timer.
    if (step === 'wait') {
      const t = setTimeout(() => {
        if (userPaused.current || pageHiddenRef.current) return
        if (waitingFor !== narrative.chapter) setWaitingFor(narrative.chapter)
        if (narrator && chapter.checkpoint && !waitSpoken.current.has(narrative.chapter)) {
          waitSpoken.current.add(narrative.chapter) // once per chapter visit: never looped
          setLine(null)
          narrator.play(chapter.checkpoint.narration, { onLine: (l) => setLine(l) })
        }
      }, FLOW_SETTLE_MS)
      return () => clearTimeout(t)
    }
    if (step === 'replayOutcome') {
      // The evidence arrived while waiting: tell the outcome scene again, now with the recorded outcome.
      const t = setTimeout(() => {
        if (userPaused.current || pageHiddenRef.current) return
        setWaitingFor(null)
        playback.actions.goto(lastScene)
        playback.actions.play()
      }, FLOW_SETTLE_MS)
      return () => clearTimeout(t)
    }
    if (step === 'complete') { if (waitingFor !== null) setWaitingFor(null); return undefined } // the end: no automatic replay
    if (step === 'advance') {
      const t = setTimeout(() => {
        if (userPaused.current || pageHiddenRef.current) return // a pause or hidden tab during the delay wins
        setWaitingFor(null)
        goChapterRef.current(narrative.chapter + 1)
      }, TIMING.afterNarrationMs)
      return () => clearTimeout(t)
    }
    return undefined
  }, [playback.state.finished, pageHidden, offerResume, reducedMotion, narrationStatus, narrative.chapter, met, waitingFor, narrator]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Navigation
  // A chapter change clears a user pause, so the audio graph resumes too (bundled narration plays through it).
  const goChapter = (i) => {
    if (i < 0 || i >= CHAPTERS.length) return
    userPaused.current = false
    clearHold()
    audio?.narrator?.stop() // cancel the current script and its pending fades at once
    dispatch({ type: 'GOTO_CHAPTER', index: i })
    audio?.resume()
  }
  goChapterRef.current = goChapter
  const skip = () => playback.actions.goto(chapter.scenes.length - 1) // presentation only; gates stay unsatisfied
  // Skipping cancels pending narration and keeps the story playing from the last scene.
  const onSkip = () => { clearHold(); audio?.narrator?.stop(); skip(); if (!reducedMotion) playback.actions.play() }
  // Restart always narrates Chapter 1 again from its opening, even when already on its
  // first scene (the restart counter changes the narration key; the intro plays again).
  const restart = () => {
    setConfirmRestart(false)
    clearProgress(storage)
    clearHold()
    userPaused.current = false
    audio?.narrator?.stop()
    lastNarratedChapter.current = null
    waitSpoken.current.clear()
    setWaitingFor(null)
    setRestarts((n) => n + 1)
    dispatch({ type: 'RESTART' })
    if (reducedMotion) playback.actions.goto(0)
    else playback.actions.replay() // plays from scene 1 (goto would leave the story paused)
    audio?.resume()
  }
  // Chapter 6 finale: replay from Chapter 1 (presentation only; backend evidence is untouched).
  const replayExperience = () => {
    restart()
    document.querySelector('.qvc3-stage')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' })
  }
  const exit = () => navigate('/')
  const demoCue = (id) => {
    const r = audio?.playCue(id, facts)
    setLastCaption(r?.played ? r.caption : r?.reason ? `${CUES[id].caption ?? id}: ${r.reason}` : null)
  }

  const progress = narrativeProgress(narrative)

  return (
    <div className="qvc3-page">
      <header className="qvc3-top">
        <Link to="/" className="qvx-back"><ArrowLeft size={16} aria-hidden="true" /> Dashboard</Link>
        <p className="qvc3-brand">QuantumVault AI · <span>The Frankenstein Experience</span></p>
        <div className="qvc3-top-actions">
          <button type="button" className="qvc3-btn" onClick={() => setConfirmRestart(true)}><RotateCcw size={15} aria-hidden="true" /> Restart</button>
          <button type="button" className="qvc3-btn" onClick={exit}><LogOut size={15} aria-hidden="true" /> Exit experience</button>
        </div>
      </header>

      <main className="qvc3-main">
        <div className="qvc3-progress" aria-label={`Narrative progress ${Math.round(progress * 100)} percent (presentation only)`}>
          <span style={{ width: `${progress * 100}%` }} />
        </div>

        {offerResume && (
          <section className="qvc3-panel qvc3-resume-offer" aria-label="Resume the experience">
            <h2>Continue the story?</h2>
            <p>You last reached Chapter {saved.chapter + 1}: {CHAPTERS[saved.chapter].title}. This is narrative progress only; it does not mean any experiment or migration happened.</p>
            <div className="qvc3-top-actions">
              <button type="button" className="qvc3-btn is-primary" onClick={() => { dispatch({ type: 'RESTORE', progress: saved }); setOfferResume(false); audio?.startProfile(CHAPTERS[saved.chapter].audioProfile) }}>
                Resume Chapter {saved.chapter + 1}
              </button>
              <button type="button" className="qvc3-btn" onClick={() => { clearProgress(storage); setOfferResume(false) }}>Start from Chapter 1</button>
            </div>
          </section>
        )}

        {confirmRestart && (
          <section className="qvc3-panel" role="alertdialog" aria-label="Confirm restart">
            <p>Restart the narrative from Chapter 1? Backend evidence, approvals, audit records and migration sessions are not affected.</p>
            <div className="qvc3-top-actions">
              <button type="button" className="qvc3-btn is-primary" onClick={restart}>Restart narrative</button>
              <button type="button" className="qvc3-btn" onClick={() => setConfirmRestart(false)}>Cancel</button>
            </div>
          </section>
        )}

        <Stage title={`Chapter ${chapter.number} · ${chapter.title}`} kindLabel={provenanceLabel(scene?.provenance)} fullscreen
          note={chapter.purpose}>
          {({ active: stageActive }) => (
              <>
              <CinematicShell chapterIndex={narrative.chapter} scene={scene} sceneIndex={playback.state.stageIndex}
                playback={holding ? { ...playback.state, playing: true } : playback.state} actions={actions} reducedMotion={reducedMotion} active={stageActive}
                prefs={audio?.prefs || { muted: false, volume: 0.45, captions: true }} audioStatus={audio?.status || 'unavailable'}
                evidence={evidence} lastCaption={lastCaption} line={line} overlay={overlay} narration={audio?.narration || { status: 'off', source: 'none' }}
                narrationEnabled={audio?.prefs?.narration !== false} onNarration={(on) => audio?.setNarration(on)}
                onChapter={goChapter} onSkip={onSkip} onCaptions={(c) => audio?.setCaptions(c)}
                onMute={(m) => audio?.setMuted(m)} onVolume={(v) => audio?.setVolume(v)} onResumeAudio={() => audio?.retry()} />
              </>
          )}
        </Stage>

        {narrative.chapter === 0 && (
          <Chapter1Panel discovery={discovery} allowed={allowed} op={op} onDiscover={onDiscover} revalStatus={reval.status} />
        )}
        {narrative.chapter === 1 && (
          <Chapter2Panel tls={tlsRecord} allowed={allowed} op={op} onRecordTls={onRecordTls} profiles={profiles}
            params={hndlParams} setParams={setHndlParams} onAssess={onAssess} assessment={assessedCurrent ? assessment : null}
            preview={preview} scenarioView={scenarioView} liveModelEnabled={liveModelEnabled} />
        )}
        {narrative.chapter === 2 && (
          <Chapter3Panel investigation={investigation} allowed={allowed} op={op} onInvestigate={onInvestigate} hasDiscovery={Boolean(discovery)}
            readiness={benchReadiness} prepStage={prepStage} onPrepareAndInvestigate={onPrepareAndInvestigate} />
        )}
        {narrative.chapter === 3 && (
          <Chapter4Panel rec={recView} allowed={final} op={op} onPrepare={onPrepare} phase={reval.session?.current_phase ?? null}
            decision={decision} acknowledged={acknowledged} setAcknowledged={setAcknowledged}
            reason={rejectionReason} setReason={setRejectionReason} onApprove={onApprove} onReject={onReject} />
        )}
        {narrative.chapter === 4 && (
          <Chapter5Panel outcome={outcome} view={transformation} allowed={final} op={op} onExecute={onExecute}
            onRecordOutcome={onRecordOutcome} phase={reval.session?.current_phase ?? null} chamber={chamber} chamberInput={chamberInput}
            verifyError={verifyError} />
        )}
        {narrative.chapter === 5 && (
          <Chapter6Panel items={['tlsDiscovery', 'investigation', 'recommendation', 'approval', 'verification', 'tlsExperiment', 'hndl', 'report', 'integrity'].map((k) => evidence.items[k])}
            report={report} archive={archive} seal={seal} view={reportView} allowed={final} op={op} onGenerate={onGenerateReport}
            candidates={supplementalCandidates({ tlsAuditId: tlsRecord?.auditId, hndlAuditId })} selected={suppSelected} setSelected={setSuppSelected}
            integrity={integrity} onVerifyIntegrity={() => verifyIntegrity(report.envelope?.reportId)} variant={variantNow}
            onReplay={replayExperience} lookup={lookup} />
        )}

        <div className="qvc3-columns">
          <section className="qvc3-panel" aria-label="Evidence for this chapter">
            <h2>Evidence links · Chapter {chapter.number}</h2>
            <p className="qvc3-muted">
              {reval.status === 'none' && 'No migration session is linked yet. Nothing has been executed in this story.'}
              {reval.status === 'loading' && 'Revalidating the linked session with the backend…'}
              {reval.status === 'ok' && `Linked session ${evidence.sessionId} revalidated with the backend.`}
              {reval.status === 'missing' && 'The linked session no longer exists in the backend. Nothing is shown as recorded.'}
              {reval.status === 'unavailable' && 'The backend is unavailable. Nothing is shown as recorded.'}
            </p>
            <ul className="qvc3-evidence">
              {chapter.integrations.map((k) => {
                const it = evidence.items[k]
                return (
                  <li key={k}>
                    <StatusBadge kind={it.status === 'recorded' ? 'verified' : it.status === 'unavailable' ? 'warning' : 'pending'}>{it.label}</StatusBadge>
                    <span>{it.status === 'recorded' ? `${provenanceLabel(it.provenance)} · ${it.detail}` : it.detail}</span>
                  </li>
                )
              })}
            </ul>
            <Link to={chapter.labPath} className="qvc3-btn"><ExternalLink size={14} aria-hidden="true" /> Open the {chapter.labLabel}</Link>
            <p className="qvc3-muted">Your narrative progress is kept; return here from the dashboard's "Begin the experience".</p>
          </section>

          <section className="qvc3-panel" aria-label="Audio demonstration">
            <h2>Sound cues · demonstration</h2>
            <p className="qvc3-muted">Outcome cues play only when recorded evidence supports them. Atmosphere is fiction and is never evidence of a security event.</p>
            <div className="qvc3-cues">
              {DEMO_CUES.map((id) => {
                const gate = cueAllowed(id, facts)
                return (
                  <button key={id} type="button" className="qvc3-btn" disabled={!gate.allowed} onClick={() => demoCue(id)}
                    title={gate.reason || CUES[id].caption || id} aria-label={`${CUES[id].caption || id}${gate.allowed ? '' : ` (unavailable: ${gate.reason})`}`}>
                    {(CUES[id].caption || id).replace(/[[\]]/g, '')}
                  </button>
                )
              })}
            </div>
          </section>
        </div>

        <footer className="qvc3-footer">
          <p>{INSTITUTION.note}</p>
        </footer>
      </main>
    </div>
  )
}
