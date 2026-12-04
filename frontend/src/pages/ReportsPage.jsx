/**
 * QuantumVault AI — Reports & Evidence Centre (Step 31B).
 *
 * The canonical backend report is the single source of truth. This page
 * never recomputes a migration outcome or asserts integrity itself:
 *   - reports are loaded through GET /reports/{id}, which the backend
 *     integrity-checks first (409 if the stored content was altered);
 *   - integrity results come from GET /reports/{id}/verify;
 *   - exports come from the backend's verified export endpoints.
 *
 * Request safety: every async action uses a latest-request-wins guard, and
 * report generation has an in-flight lock against duplicate submissions.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileSearch, Loader2, ShieldAlert } from 'lucide-react'

import LabShell from '../components/LabShell/LabShell.jsx'
import Stage from '../components/LabShell/Stage.jsx'
import EvidenceArchive from '../components/ReportsLab/EvidenceArchive.jsx'
import { archiveView, sealState } from '../components/ReportsLab/archiveModel.js'

import '../components/SecurityLab/lab.css'
import '../components/Reports/reports.css'
import { reportsApi } from '../api/reportsApi'
import { useWorkflowStore } from '../store/useWorkflowStore'
import {
  createInFlightLock, createLatestGuard, generationErrorMessage, integrityState, knownSessions,
  normalizeReport, validateEnvelope, validateVerification,
} from '../components/Reports/reportModel.js'
import ReportsHero from '../components/Reports/ReportsHero.jsx'
import GeneratePanel from '../components/Reports/GeneratePanel.jsx'
import ReportLibrary from '../components/Reports/ReportLibrary.jsx'
import EvidenceExplorer from '../components/Reports/EvidenceExplorer.jsx'
import IntegrityCentre from '../components/Reports/IntegrityCentre.jsx'
import ExportPanel from '../components/Reports/ExportPanel.jsx'
import {
  AgentPanel, ExecutiveSummary, MigrationVisual, ReadableReport, RisksPanel, VerificationChecklist,
} from '../components/Reports/ReportSections.jsx'
import { Card, ErrorNote, FOCUS } from '../components/SecurityLab/ui.jsx'

const IDLE_INTEGRITY = { status: 'idle', result: null, error: null, checkedAt: null }

export default function ReportsPage() {
  const storeSessionId = useWorkflowStore((s) => s.sessionId)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  // Request guards (pure helpers, unit-tested in tests/reports).
  const libraryGuard = useRef(createLatestGuard()).current
  const selectGuard = useRef(createLatestGuard()).current
  const verifyGuard = useRef(createLatestGuard()).current
  const generationLock = useRef(createInFlightLock()).current

  // ── Library ────────────────────────────────────────────────────────────────
  const [library, setLibrary] = useState({ status: 'loading', items: [], error: null })
  const loadLibrary = useCallback(async () => {
    const mine = libraryGuard.next()
    setLibrary((l) => ({ ...l, status: 'loading', error: null }))
    try {
      const data = await reportsApi.list(200)
      if (!mounted.current || !libraryGuard.isCurrent(mine)) return
      setLibrary({ status: 'ready', items: Array.isArray(data?.reports) ? data.reports : [], error: null })
    } catch (err) {
      if (!mounted.current || !libraryGuard.isCurrent(mine)) return
      setLibrary({ status: 'error', items: [], error: err?.status ? `The report library could not be loaded (HTTP ${err.status}).`
        : 'The backend is unreachable. Check that it is running on port 8000.' })
    }
  }, [libraryGuard])
  useEffect(() => { loadLibrary() }, [loadLibrary])

  // ── Selected report ────────────────────────────────────────────────────────
  const [selected, setSelected] = useState({ status: 'idle', id: null, envelope: null, error: null, corrupted: false })

  // ── Integrity ──────────────────────────────────────────────────────────────
  const [integrity, setIntegrity] = useState(IDLE_INTEGRITY)
  const verify = useCallback(async (id) => {
    if (!id) return
    const mine = verifyGuard.next()
    setIntegrity({ status: 'checking', result: null, error: null, checkedAt: null })
    try {
      const raw = await reportsApi.verify(id)
      if (!mounted.current || !verifyGuard.isCurrent(mine)) return
      const check = validateVerification(raw, id)
      if (!check.ok) {
        setIntegrity({ status: 'error', result: null, error: check.errors.join(' '), checkedAt: null })
        return
      }
      setIntegrity({ status: 'done', result: raw, error: null, checkedAt: new Date().toLocaleString() })
    } catch (err) {
      if (!mounted.current || !verifyGuard.isCurrent(mine)) return
      setIntegrity({ status: 'error', result: null, checkedAt: null,
        error: err?.status === 404 ? 'The report was not found.' : err?.status ? `Verification failed (HTTP ${err.status}).`
          : 'The backend is unreachable.' })
    }
  }, [verifyGuard])

  const select = useCallback(async (id) => {
    const mine = selectGuard.next()
    verifyGuard.invalidate()
    setIntegrity(IDLE_INTEGRITY)
    setSelected({ status: 'loading', id, envelope: null, error: null, corrupted: false })
    try {
      const raw = await reportsApi.get(id)
      if (!mounted.current || !selectGuard.isCurrent(mine)) return
      const env = validateEnvelope(raw, id)
      if (!env.ok) {
        setSelected({ status: 'error', id, envelope: null, error: `The report response failed validation. ${env.errors.join(' ')}`, corrupted: false })
        return
      }
      setSelected({ status: 'ready', id, envelope: env, error: null, corrupted: false })
      verify(id)
    } catch (err) {
      if (!mounted.current || !selectGuard.isCurrent(mine)) return
      const corrupted = err?.status === 409
      setSelected({
        status: 'error', id, envelope: null, corrupted,
        error: corrupted
          ? 'The backend refused this report: its stored content no longer matches its integrity hash. The content is not displayed.'
          : err?.status === 404 ? 'The report was not found.'
            : err?.status ? `The report could not be loaded (HTTP ${err.status}).` : 'The backend is unreachable.',
      })
      if (corrupted) verify(id)
    }
  }, [verify, selectGuard, verifyGuard])

  // ── Generation ─────────────────────────────────────────────────────────────
  const [generating, setGenerating] = useState(false)
  const [generationError, setGenerationError] = useState(null)

  const generate = useCallback(async (body) => {
    if (!generationLock.tryAcquire()) return // duplicate submission guard
    setGenerating(true)
    setGenerationError(null)
    const selectionAtStart = selectGuard.peek()
    try {
      const raw = await reportsApi.generateReport(body)
      if (!mounted.current) return
      const env = validateEnvelope(raw)
      if (!env.ok) { setGenerationError(`The generated report failed validation. ${env.errors.join(' ')}`); return }
      loadLibrary()
      // Show the new report unless the user selected another one meanwhile.
      if (selectGuard.isCurrent(selectionAtStart)) {
        selectGuard.next()
        setSelected({ status: 'ready', id: env.reportId, envelope: env, error: null, corrupted: false })
        verify(env.reportId)
      }
    } catch (err) {
      if (!mounted.current) return
      setGenerationError(generationErrorMessage(err?.status, err?.message))
    } finally {
      generationLock.release()
      if (mounted.current) setGenerating(false)
    }
  }, [loadLibrary, verify, selectGuard, generationLock])

  const view = useMemo(() => (selected.envelope ? normalizeReport(selected.envelope.report) : null), [selected.envelope])
  const known = useMemo(() => knownSessions(library.items, storeSessionId ? [storeSessionId] : []), [library.items, storeSessionId])
  const integritySummary = integrityState(integrity, view?.auditReferences || []).label

  // Forensic archive: recorded playback of the selected report only.
  const archive = useMemo(
    () => archiveView({ report: selected.status === 'ready' ? selected.envelope?.report : null, view }),
    [selected.status, selected.envelope, view]
  )
  const seal = useMemo(() => sealState(integrity, view?.auditReferences || []), [integrity, view])

  return (
    <LabShell moduleId="reports"
      intro="Deterministic reports from recorded laboratory evidence. The canonical backend report is the single source of truth; integrity results come from the backend."
      chips={<>
        <span className="qvx-chip">SHA-256 integrity check · not a digital signature</span>
        <span className="qvx-chip">Recorded evidence archive</span>
      </>}>
    <div className="qvx-legacy qvr-page text-white overflow-x-hidden">
      <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8">

        <ReportsHero stats={{
          reports: library.status === 'ready' ? library.items.length : '…',
          selected: selected.id ? `${selected.id.slice(0, 8)}…` : null,
          integrity: selected.id ? integritySummary : 'no report selected',
        }} />

        <div className="mb-6">
          <GeneratePanel storeSessionId={storeSessionId} knownSessionIds={known}
            generating={generating} generationError={generationError} onGenerate={generate} />
        </div>

        <Stage title="Digital forensic archive" kind={archive.ready ? 'RECORDED' : 'CONCEPTUAL'} fullscreen
          note="Recorded playback of the selected report's evidence. The migration outcome and integrity seal come only from the backend.">
          {({ active }) => <EvidenceArchive view={archive} seal={seal} active={active} />}
        </Stage>

        <div className="grid xl:grid-cols-[340px_minmax(0,1fr)] gap-5 items-start">
          <div className="xl:sticky xl:top-4">
            <ReportLibrary library={library} selectedId={selected.id} onSelect={select} onRefresh={loadLibrary} />
          </div>

          <div className="space-y-5 min-w-0" aria-live="polite">
            {selected.status === 'idle' && (
              <Card>
                <div className="py-10 text-center">
                  <FileSearch size={40} className="mx-auto text-violet-light qvr-glow" />
                  <p className="text-white font-semibold mt-3">Select a report from the library or generate a new one</p>
                  <p className="text-xs text-gray-400 mt-1">The executive summary, migration evidence, integrity status and exports appear here.</p>
                </div>
              </Card>
            )}
            {selected.status === 'loading' && (
              <Card><p className="py-8 text-center text-sm text-gray-300 flex items-center justify-center gap-2">
                <Loader2 size={16} className="animate-spin" /> Loading and integrity-checking the report…</p></Card>
            )}
            {selected.status === 'error' && (
              <>
                <Card title={selected.corrupted ? 'Report refused' : 'Report unavailable'}
                  icon={<ShieldAlert size={18} className="text-red-400" />}>
                  <ErrorNote title={selected.error} />
                </Card>
                {selected.corrupted && (
                  <IntegrityCentre key={`int-${selected.id}`} reportId={selected.id} contentHash={null}
                    integrity={integrity} onVerify={() => verify(selected.id)} auditReferences={[]} />
                )}
              </>
            )}
            {selected.status === 'ready' && view && (
              <div key={selected.id} className="space-y-5 qvr-in">
                <ExecutiveSummary view={view} integrity={integrity} />
                <div className="grid 2xl:grid-cols-2 gap-5">
                  <MigrationVisual view={view} />
                  <VerificationChecklist view={view} />
                </div>
                <EvidenceExplorer report={selected.envelope.report} />
                <AgentPanel report={selected.envelope.report} />
                <RisksPanel view={view} />
                <div className="grid 2xl:grid-cols-2 gap-5">
                  <IntegrityCentre reportId={selected.id} contentHash={selected.envelope.contentHash}
                    integrity={integrity} onVerify={() => verify(selected.id)} auditReferences={view.auditReferences} />
                  <ExportPanel reportId={selected.id} />
                </div>
                <ReadableReport view={view} />
              </div>
            )}
          </div>
        </div>

        <p className="mt-10 text-center text-xs text-gray-500">
          QuantumVault AI · Reports &amp; Evidence Centre · Deterministic reports from recorded laboratory evidence
        </p>
      </div>
    </div>
    </LabShell>
  )
}
