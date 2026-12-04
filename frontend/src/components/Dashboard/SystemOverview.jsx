/**
 * Live system overview (Step 32). Each tile reads its own endpoint(s), shows
 * its own loading / unavailable / empty state, and states the scope of its
 * numbers (all-time from /audit/summary, or "latest N records").
 */

import React, { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Activity, Bot, FileCheck2, GitBranch, Server, ShieldCheck, ScrollText, ListChecks } from 'lucide-react'

import {
  SECTION, freshness, latestSuite, migrationOutcomes, parseEventWindow, parseHealth, parseSummary,
  reportsOverview, resourceError, scopeLabel, sectionState, testHistory,
} from './dashboardModel.js'
import { Source, StateBlock, Tone } from './DashUi.jsx'

function Tile({ icon: Icon, title, children, wide = false }) {
  return (
    <article className={`qvd-tile ${wide ? 'is-wide' : ''}`}>
      <h3 className="qvd-tile-title"><Icon size={15} aria-hidden="true" /> {title}</h3>
      {children}
    </article>
  )
}

function Row({ k, v, tone }) {
  return (
    <div className="qvd-row">
      <dt>{k}</dt>
      <dd className={tone ? `qvd-text-${tone}` : ''}>{v}</dd>
    </div>
  )
}

const n = (v) => (v === null || v === undefined ? '—' : String(v))

export default function SystemOverview({ resources: r, now }) {
  const health = useMemo(() => (r.health.status === 'ok' ? parseHealth(r.health.data) : null), [r.health])
  const summary = useMemo(() => (r.summary.status === 'ok' ? parseSummary(r.summary.data) : null), [r.summary])
  const reportWin = useMemo(() => (r.reportEvents.status === 'ok' ? parseEventWindow(r.reportEvents.data, 'WORKFLOW_REPORT_COMPLETED') : null), [r.reportEvents])
  const decisionWin = useMemo(() => (r.decisionEvents.status === 'ok' ? parseEventWindow(r.decisionEvents.data, 'HUMAN_MIGRATION_DECISION') : null), [r.decisionEvents])
  const suiteWin = useMemo(() => (r.suiteEvents.status === 'ok' ? parseEventWindow(r.suiteEvents.data, 'ADVERSARIAL_SECURITY_TEST', 1) : null), [r.suiteEvents])

  const suite = useMemo(() => latestSuite(suiteWin, r.tests.status === 'ok' ? r.tests.data : null), [suiteWin, r.tests])
  const history = useMemo(() => (r.tests.status === 'ok' ? testHistory(r.tests.data) : null), [r.tests])
  const reports = useMemo(() => (r.reports.status === 'ok' ? reportsOverview(r.reports.data) : null), [r.reports])
  const migrations = useMemo(() => migrationOutcomes({ summary, reportWindow: reportWin, decisionWindow: decisionWin }), [summary, reportWin, decisionWin])

  const healthState = sectionState([r.health], { parsed: health })
  const summaryState = sectionState([r.summary], { parsed: summary, empty: summary?.ok && summary.total === 0 })
  const suiteState = sectionState([r.suiteEvents], { parsed: suite, empty: suite.ok && suite.empty })
  const historyState = sectionState([r.tests], { parsed: history, empty: history?.ok && history.empty })
  const reportsState = sectionState([r.reports], { parsed: reports, empty: reports?.ok && reports.empty })
  const migrationState = sectionState([r.summary, r.reportEvents, r.decisionEvents], {
    parsed: summary?.ok && reportWin?.ok && decisionWin?.ok ? { ok: true } : null,
    empty: migrations.empty,
  })

  const healthErr = [resourceError(r.health, 'GET /health'), ...(health?.errors || []).map((m) => ({ message: m }))]
  const ollama = health?.ok ? health.ollama : null

  return (
    <section className="qvd-section" aria-labelledby="qvd-overview-title">
      <div className="qvd-section-head">
        <p className="qvd-eyebrow">Recorded state of this laboratory</p>
        <h2 id="qvd-overview-title" className="qvd-h2">System overview</h2>
      </div>

      <div className="qvd-tiles">
        <Tile icon={Server} title="Backend">
          <StateBlock state={healthState} errors={healthErr} compact />
          {healthState === SECTION.VALID && (
            <>
              <p className="qvd-big qvd-text-ok">Online</p>
              <dl>
                <Row k="Python" v={n(health.python)} />
                <Row k="cryptography" v={n(health.cryptography)} />
                <Row k="OpenSSL" v={n(health.openssl)} />
              </dl>
            </>
          )}
          <Source>GET /health · checked {r.health.at ? freshness(r.health.at, now).label : '—'}</Source>
        </Tile>

        <Tile icon={Bot} title="Local LLM (Ollama)">
          <StateBlock state={healthState} errors={healthErr} compact />
          {healthState === SECTION.VALID && (
            <>
              <p className="qvd-big"><Tone tone={ollama.tone}>{ollama.label}</Tone></p>
              <dl>
                <Row k="Connectivity" v={ollama.connectivity} tone={ollama.reachable ? 'ok' : ollama.reachable === false ? 'bad' : null} />
                <Row k="Configured model" v={n(ollama.model)} />
                <Row k="Model installed" v={ollama.readiness}
                  tone={ollama.modelAvailable === true ? 'ok' : ollama.modelAvailable === false ? 'warn' : null} />
                <Row k="Inference" v={ollama.inference} tone={ollama.inferenceVerified ? 'ok' : null} />
              </dl>
              <p className="qvd-note">
                Installation is read from the model list; no prompt is sent. Live model use is shown per agent
                run in AI Investigation.
              </p>
              <Source>
                {ollama.source === 'probe'
                  ? `Backend probe · ${ollama.checkedAt ? freshness(ollama.checkedAt, now).label : 'time not recorded'}${ollama.cached ? ' (cached)' : ''}`
                  : 'This backend reports only a startup connectivity check.'}
              </Source>
            </>
          )}
        </Tile>

        <Tile icon={ScrollText} title="Audit trail">
          <StateBlock state={summaryState} errors={[resourceError(r.summary, 'GET /audit/summary')]} emptyText="No audit records yet." compact />
          {summaryState === SECTION.VALID && (
            <>
              <p className="qvd-big">{summary.total.toLocaleString()}</p>
              <dl>
                <Row k="Event types" v={Object.keys(summary.eventTypes).length} />
                <Row k="Agent executions" v={summary.count('AGENT_EXECUTION')} />
              </dl>
            </>
          )}
          <Source>GET /audit/summary · all-time</Source>
        </Tile>

        <Tile icon={ShieldCheck} title="Latest guardrail suite">
          <StateBlock state={suiteState} errors={[resourceError(r.suiteEvents, 'GET /audit/events')]} emptyText="No guardrail suite has been run." compact />
          {suiteState === SECTION.VALID && (
            <>
              <p className="qvd-big">
                <Tone tone={suite.allPassed ? 'ok' : 'bad'}>{suite.allPassed ? 'All tests passed' : `Outcome: ${n(suite.outcome)}`}</Tone>
              </p>
              <dl>
                <Row k="Tests passed" v={suite.rowsAvailable ? `${suite.passed} / ${suite.total}`
                  : r.tests.status === 'loading' ? 'Loading…'
                    : r.tests.status === 'error' ? 'Test records unavailable' : 'Per-test rows not found'} />
                <Row k="Run" v={freshness(suite.runAt, now).label} />
                {summary?.ok && <Row k="Suites run (all-time)" v={summary.count('ADVERSARIAL_SECURITY_TEST')} />}
              </dl>
            </>
          )}
          <Source>Newest ADVERSARIAL_SECURITY_TEST record</Source>
        </Tile>

        <Tile icon={ListChecks} title="Individual test records">
          <StateBlock state={historyState} errors={[resourceError(r.tests, 'GET /audit/security-tests')]} emptyText="No test records yet." compact />
          {historyState === SECTION.VALID && (
            <>
              <p className="qvd-big">{history.records}</p>
              <dl>
                <Row k="Passed" v={history.passed} tone="ok" />
                <Row k="Failed" v={history.failed} tone={history.failed ? 'bad' : null} />
                <Row k="Distinct runs" v={history.runs} />
              </dl>
            </>
          )}
          <Source>GET /audit/security-tests · {history?.ok ? scopeLabel(history.complete, history.limit) : 'scope unknown'} · historical rows, not one suite</Source>
        </Tile>

        <Tile icon={FileCheck2} title="Evidence reports">
          <StateBlock state={reportsState} errors={[resourceError(r.reports, 'GET /reports')]} emptyText="No reports generated yet." compact />
          {reportsState === SECTION.VALID && (
            <>
              <p className="qvd-big">{reports.count}{reports.complete ? '' : '+'}</p>
              <dl>
                <Row k="Latest" v={<Tone tone={reports.latest.status.tone}>{reports.latest.status.short}</Tone>} />
                <Row k="Generated" v={freshness(reports.latest.generatedAt, now).label} />
              </dl>
              <Link to="/reports" className="qvd-inline-link">Open Evidence Centre</Link>
            </>
          )}
          <Source>GET /reports · {reports?.ok ? scopeLabel(reports.complete, reports.limit) : 'scope unknown'}</Source>
        </Tile>

        <Tile icon={GitBranch} title="Migration outcomes" wide>
          <StateBlock state={migrationState} emptyText="No migration workflow sessions recorded."
            errors={[resourceError(r.summary, 'GET /audit/summary'), resourceError(r.reportEvents, 'GET /audit/events (reports)'), resourceError(r.decisionEvents, 'GET /audit/events (decisions)')]} compact />
          {migrationState === SECTION.VALID && (
            <>
              <ul className="qvd-outcomes">
                <li><span className="qvd-outcome-n qvd-text-ok">{migrations.verified}</span><span>Verified</span></li>
                <li><span className="qvd-outcome-n qvd-text-warn">{migrations.rolledBack}</span><span>Failed · rollback verified</span></li>
                <li><span className="qvd-outcome-n qvd-text-bad">{migrations.manualReview}</span><span>Failed · manual review</span></li>
                <li><span className="qvd-outcome-n">{migrations.rejected}</span><span>Rejected by a human</span></li>
                <li><span className="qvd-outcome-n">{migrations.incomplete === null ? '—' : migrations.incomplete}</span><span>Incomplete</span></li>
              </ul>
              <p className="qvd-note">
                {migrations.sessions} workflow session{migrations.sessions === 1 ? '' : 's'} recorded (all-time).
                {' '}Failed = {migrations.failed} in total. Incomplete covers sessions still in progress,
                approved but not executed, or abandoned.
                {!migrations.exact && ' Counts cover only the latest 200 records of each kind, so the incomplete count is not computed.'}
              </p>
              {migrations.otherReported > 0 && (
                <p className="qvd-note">{migrations.otherReported} completed report record(s) carry an unrecognised status.</p>
              )}
            </>
          )}
          <Source>WORKFLOW_REPORT_COMPLETED and HUMAN_MIGRATION_DECISION records · session total from /audit/summary</Source>
        </Tile>
      </div>
      <p className="qvd-footnote"><Activity size={12} aria-hidden="true" /> Read-only. Nothing on this page runs an experiment or changes state.</p>
    </section>
  )
}
