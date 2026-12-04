/**
 * QuantumVault AI — interactive panels for Chapters 1–3 (Step 33B).
 *
 * Each panel shows recorded evidence and offers only the explicit actions
 * that chapterActions.allowedActions still permits. Existing components are
 * reused: ExposureChamber and ThreatAnalystPanel (HNDL), the shared Fact and
 * StatusBadge, and the agent / HNDL models. Conceptual and hypothetical
 * content is labelled; nothing is shown as recorded unless the backend
 * returned it.
 */

import React from 'react'
import { Link } from 'react-router-dom'
import { Loader2, Play } from 'lucide-react'

import StatusBadge from '../components/LabShell/StatusBadge.jsx'
import { Fact } from '../components/SecurityLab/ui.jsx'
import ExposureChamber from '../components/HndlLab/ExposureChamber.jsx'
import ThreatAnalystPanel from '../components/QuantumGhost/ThreatAnalystPanel.jsx'
import { EXPOSURE, HORIZON_RANGE, LIVE_MODEL_UNAVAILABLE_NOTE, MIGRATION_RANGE, MOSCA, URGENCY, moscaText } from '../components/QuantumGhost/hndlModel.js'
import { STAGE_LABEL, WHY_MEASUREMENTS, skippedPerformanceNote } from './benchmarkPrep.js'
import { CHECK_KIND } from '../components/AgentLab/agentModel.js'

function Action({ allowed, busy, onClick, children, doneLabel }) {
  if (!allowed && doneLabel) return <p className="qvc3-muted">{doneLabel}</p>
  return (
    <button type="button" className="qvc3-btn is-primary" disabled={!allowed} onClick={onClick}>
      {busy ? <Loader2 size={15} className="qvc3-spin" aria-hidden="true" /> : <Play size={15} aria-hidden="true" />} {children}
    </button>
  )
}

function OpError({ op }) {
  if (!op.error) return null
  return (
    <p className="qvc3-error" role="alert">
      {op.error} {op.status ? '' : 'The backend may be unavailable; nothing was recorded.'}
    </p>
  )
}

// ─── Chapter 1 ───────────────────────────────────────────────────────────────

export function Chapter1Panel({ discovery, allowed, op, onDiscover, revalStatus }) {
  return (
    <section className="qvc3-panel" aria-label="Classical TLS discovery">
      <h2>Classical TLS discovery · real local experiment</h2>
      <p className="qvc3-muted">
        Runs the workflow's real OpenSSL discovery against the laboratory server and stores it in a migration session.
        The animation above is conceptual; only the values below are measured evidence.
      </p>
      {!discovery && (
        <Action allowed={allowed.discover} busy={op.name === 'discover'} onClick={onDiscover}
          doneLabel={revalStatus === 'unavailable' ? 'The backend is unavailable. Try again when it is running.' : revalStatus === 'loading' ? 'Checking the linked session…' : 'This session is past discovery; its record is not available here.'}>
          {op.name === 'discover' ? 'Running discovery…' : 'Run classical TLS discovery'}
        </Action>
      )}
      <OpError op={op} />
      {discovery && (
        <>
          <div className="qvc3-checks">
            <StatusBadge kind={discovery.verified ? 'verified' : 'failed'}>{discovery.verified ? 'Classical connection verified' : 'Discovery not verified'}</StatusBadge>
            <StatusBadge kind="pending">Recorded evidence</StatusBadge>
          </div>
          <div className="qvc3-facts">
            <Fact k="Protocol" v={discovery.protocol || 'Not recorded'} />
            <Fact k="Key establishment" v={`${discovery.group || 'Not recorded'} · ${discovery.keyEstablishment}`} mono />
            <Fact k="Authentication" v={`${discovery.signature || 'Not recorded'} · ${discovery.authentication}`} mono />
            <Fact k="Data protection" v={`${discovery.dataProtection} (${discovery.cipherSuite || 'cipher suite not recorded'})`} mono />
            <Fact k="Certificate verified" v={discovery.certificateVerified ? 'Yes' : 'No'} tone={discovery.certificateVerified ? 'ok' : 'bad'} />
            <Fact k="HTTP status" v={discovery.httpStatus ?? 'Not recorded'} />
            <Fact k="Connection time" v={discovery.executionMs === null ? 'Not recorded' : `${discovery.executionMs} ms`} />
            <Fact k="Audit reference" v={discovery.auditId || 'Recorded in the session (reference shown in the Migration Workflow)'} mono />
          </div>
          <ul className="qvc3-explain">
            <li><strong>X25519</strong> agrees the session key (key establishment). It is classical, not post-quantum.</li>
            <li><strong>RSA</strong> signs the server's proof of identity (authentication). It is a separate job.</li>
            <li><strong>AES-GCM</strong> encrypts and authenticates the application data with keys derived from the exchange.</li>
            <li>This connection is protected today. Nothing here has been broken.</li>
          </ul>
        </>
      )}
    </section>
  )
}

// ─── Chapter 2 ───────────────────────────────────────────────────────────────

export function Chapter2Panel({ tls, allowed, op, onRecordTls, profiles, params, setParams, onAssess, assessment, preview, scenarioView, liveModelEnabled = null }) {
  const profile = profiles.list.find((p) => p.id === params.profileId) || null
  const exposure = assessment?.classification ? EXPOSURE[assessment.classification.harvest_exposure] : null
  const s = scenarioView
  return (
    <section className="qvc3-panel" aria-label="Harvest now, decrypt later">
      <h2>Harvest now, decrypt later · hypothetical simulation</h2>
      <p className="qvc3-muted">
        1) Record a real TLS session (the backend later reloads it from its audit record). 2) Choose hypothetical assumptions. 3) Assess.
        No traffic is captured and nothing is decrypted.
      </p>
      <div className="qvc3-cues">
        <button type="button" className="qvc3-btn" disabled={!allowed.recordTls} onClick={() => onRecordTls('classical')}>Record a classical session</button>
        <button type="button" className="qvc3-btn" disabled={!allowed.recordTls} onClick={() => onRecordTls('untrusted_ca')}>Record a rejected session (untrusted CA)</button>
      </div>
      {op.name === 'tls' && <p className="qvc3-muted"><Loader2 size={13} className="qvc3-spin" aria-hidden="true" /> Running the real TLS experiment…</p>}
      <OpError op={op} />
      {tls?.view && (
        <div className="qvc3-checks">
          <StatusBadge kind={tls.view.verdict === 'VERIFIED_CONNECTION' ? 'verified' : tls.view.verdict === 'EXPECTED_REJECTION' ? 'defended' : 'failed'}>
            {tls.view.verdict === 'VERIFIED_CONNECTION' ? `Session recorded · ${tls.view.negotiatedGroup}` : `Connection rejected · ${tls.view.outcome} · nothing to harvest`}
          </StatusBadge>
          <span className="qvc3-muted">Audit {tls.auditId}</span>
        </div>
      )}
      {!tls?.view && tls?.auditId && <p className="qvc3-muted">Linked TLS record {tls.auditId} (from your saved progress). The backend reloads it when you assess.</p>}

      {profiles.status === 'error' && <p className="qvc3-error" role="alert">Data profiles unavailable: {profiles.error}</p>}
      {profiles.status === 'ready' && (
        <div className="qvc3-params">
          <label>Synthetic data profile
            <select value={params.profileId} onChange={(e) => setParams({ ...params, profileId: e.target.value })}>
              {profiles.list.map((p) => <option key={p.id} value={p.id}>{p.label} · secret for {p.confidentiality_years} y</option>)}
            </select>
          </label>
          <label>Migration duration y: {params.migration} years
            <input type="range" min={MIGRATION_RANGE.min} max={MIGRATION_RANGE.max} value={params.migration} onChange={(e) => setParams({ ...params, migration: Number(e.target.value) })} />
          </label>
          <label>Hypothetical quantum horizon z: {params.horizon} years (an assumption, not a prediction)
            <input type="range" min={HORIZON_RANGE.min} max={HORIZON_RANGE.max} value={params.horizon} onChange={(e) => setParams({ ...params, horizon: Number(e.target.value) })} />
          </label>
          <label>Threat analyst
            <select value={params.analyst} onChange={(e) => setParams({ ...params, analyst: e.target.value })}>
              <option value="llm" disabled={liveModelEnabled === false}>
                {liveModelEnabled === false ? 'Live local LLM (unavailable on this deployment)' : 'Live local LLM (validated against the rules)'}
              </option>
              <option value="rules">Deterministic rules only</option>
            </select>
          </label>
          {liveModelEnabled === false && <p className="qvc3-muted">{LIVE_MODEL_UNAVAILABLE_NOTE}</p>}
        </div>
      )}
      <Action allowed={allowed.assessHndl} busy={op.name === 'hndl'} onClick={onAssess}>
        {op.name === 'hndl' ? 'Assessing…' : tls?.auditId ? 'Run the hypothetical assessment' : 'Record a session first'}
      </Action>

      {s && profile && (
        <div className="qvc3-subpanel">
          <p className="qvc3-muted">{assessment ? 'Backend-assessed (hypothetical)' : 'Preview computed in your browser · not assessed'}</p>
          <ExposureChamber x={profile.confidentiality_years} y={params.migration} z={params.horizon}
            sessionEstablished={s.sessionEstablished} keyEstablishment={s.keyEstablishment}
            exposure={assessment?.classification?.harvest_exposure ?? preview?.harvest_exposure ?? null} />
          {(assessment?.classification || preview) && (() => {
            const c = assessment?.classification || preview
            const m = moscaText(s)
            return (
              <div className="qvc3-checks">
                <StatusBadge kind={EXPOSURE[c.harvest_exposure]?.tone === 'bad' ? 'warning' : 'pending'}>{EXPOSURE[c.harvest_exposure]?.label}</StatusBadge>
                <StatusBadge kind="pending">Mosca: {MOSCA[c.mosca_condition]?.label} · {m.expression}</StatusBadge>
                <StatusBadge kind="pending">Urgency: {URGENCY[c.migration_urgency]?.label}</StatusBadge>
              </div>
            )
          })()}
          {exposure && <p className="qvc3-muted">{exposure.text}</p>}
        </div>
      )}
      {assessment?.threat_analyst && (
        <ThreatAnalystPanel analyst={assessment.threat_analyst} classification={assessment.classification} />
      )}
    </section>
  )
}

// ─── Chapter 3 ───────────────────────────────────────────────────────────────

// Step 37: Performance Analyst prerequisite (readiness, one combined action, progress).
function BenchmarkReadiness({ readiness, prepStage, allowed, op, onInvestigate, onPrepareAndInvestigate, hasDiscovery }) {
  const busy = op.name === 'investigate'
  const view = readiness?.view
  if (!readiness || readiness.status === 'idle' || (readiness.status === 'loading' && !view)) {
    return <p className="qvc3-muted">{STAGE_LABEL.CHECKING}…</p>
  }
  if (view?.ready) {
    return (
      <div className="qvc3-subpanel">
        <StatusBadge kind="verified">Benchmark evidence ready · {view.parameters.iterations} iterations · {view.parameters.payloadBytes} B payload</StatusBadge>
        <ul>
          {view.runs.map((r) => (
            <li key={r.algorithm}>
              {r.label}: verified {r.verificationRatePct === null ? 'rate not recorded' : `${r.verificationRatePct}%`}
              {r.meanMs === null ? '' : ` · mean ${r.meanMs} ms`} · run <span className="qvc3-mono">{r.runId || 'not recorded'}</span>
              {' '}· audit <span className="qvc3-mono">{r.auditId || 'none'}</span>
            </li>
          ))}
        </ul>
        <Action allowed={allowed.investigate} busy={busy} onClick={onInvestigate}
          doneLabel={hasDiscovery ? 'The investigation is not available for this session phase.' : 'Run the Chapter 1 discovery first.'}>
          {busy ? 'Investigation running in the backend…' : 'Begin the AI investigation'}
        </Action>
      </div>
    )
  }
  return (
    <div className="qvc3-subpanel">
      <StatusBadge kind="pending">
        {readiness.status === 'error' ? 'Benchmark evidence could not be checked' : 'Benchmark evidence incomplete'}
      </StatusBadge>
      <p className="qvc3-muted">{WHY_MEASUREMENTS}</p>
      {view?.reason && <p className="qvc3-muted">{view.reason}</p>}
      <Action allowed={allowed.investigate} busy={busy} onClick={onPrepareAndInvestigate}
        doneLabel={hasDiscovery ? 'The investigation is not available for this session phase.' : 'Run the Chapter 1 discovery first.'}>
        {busy ? 'Working…' : 'Run required benchmarks & investigate'}
      </Action>
      <p className="qvc3-muted">
        Runs one real benchmark each for X25519, ML-KEM-768 and the hybrid (100 iterations, 1,024-byte synthetic payload), one
        after another and only those still missing, then starts the investigation. It approves and changes nothing.
      </p>
      {allowed.investigate && !busy && (
        <button type="button" className="qvc3-btn" onClick={onInvestigate}>
          Investigate without benchmarks (the Performance Analyst will be skipped)
        </button>
      )}
      {prepStage && <p className="qvc3-muted" role="status">{STAGE_LABEL[prepStage] || prepStage}</p>}
    </div>
  )
}

export function Chapter3Panel({ investigation, allowed, op, onInvestigate, hasDiscovery, readiness = null, prepStage = null, onPrepareAndInvestigate = null }) {
  const skippedNote = skippedPerformanceNote(investigation)
  return (
    <section className="qvc3-panel" aria-label="AI investigation">
      <h2>Four-agent investigation · recorded results</h2>
      <p className="qvc3-muted">
        Uses the same migration session as Chapter 1. Each agent may call only its authorized tool; inputs, evidence and outputs are validated, and every
        execution is audited. The run can take up to about three minutes; the backend streams no progress, so none is shown.
      </p>
      {!investigation && !onPrepareAndInvestigate && (
        <Action allowed={allowed.investigate} busy={op.name === 'investigate'} onClick={onInvestigate}
          doneLabel={hasDiscovery ? 'The investigation is not available for this session phase.' : 'Run the Chapter 1 discovery first.'}>
          {op.name === 'investigate' ? 'Investigation running in the backend…' : 'Begin the AI investigation'}
        </Action>
      )}
      {!investigation && onPrepareAndInvestigate && (
        <BenchmarkReadiness readiness={readiness} prepStage={prepStage} allowed={allowed} op={op} onInvestigate={onInvestigate}
          onPrepareAndInvestigate={onPrepareAndInvestigate} hasDiscovery={hasDiscovery} />
      )}
      <OpError op={op} />
      {skippedNote && <p className="qvc3-muted" role="note">{skippedNote} <Link to="/benchmarks">Open the Benchmarks lab</Link></p>}
      {investigation && (
        <>
          <div className="qvc3-agents">
            {investigation.agents.map((a) => (
              <article key={a.id} className={`qvc3-agent is-${a.motif}`}>
                <h3>{a.name}</h3>
                <StatusBadge kind={a.exec.kind}>{a.exec.label}</StatusBadge>
                <p className="qvc3-muted">{a.exec.text}</p>
                {a.facts && (
                  <dl>
                    <div><dt>Attempts</dt><dd>{a.facts.attempts ?? 'Not recorded'}</dd></div>
                    <div><dt>Retries performed</dt><dd>{a.facts.retries ?? 'Not recorded'}</dd></div>
                    <div><dt>Duration</dt><dd>{a.facts.durationMs === null ? 'Not recorded' : `${(a.facts.durationMs / 1000).toFixed(2)} s`}</dd></div>
                    <div><dt>Audit</dt><dd className="qvc3-mono">{a.facts.auditId || 'none'}</dd></div>
                  </dl>
                )}
                <details>
                  <summary>Guardrail and tool checkpoints (inferred from the recorded status)</summary>
                  <ul>{a.checks.map((c) => <li key={c.id}><StatusBadge kind={CHECK_KIND[c.state]}>{c.title}</StatusBadge> <span>{c.text}</span></li>)}</ul>
                </details>
                {a.findings.length > 0 && (
                  <details>
                    <summary>Recorded findings</summary>
                    <ul>{a.findings.map(([k, v]) => <li key={k}><span className="qvc3-mono">{k}</span>: {typeof v === 'object' ? JSON.stringify(v) : String(v)}</li>)}</ul>
                  </details>
                )}
                {a.reason && <p className="qvc3-muted">{a.reason}</p>}
              </article>
            ))}
          </div>
          <div className="qvc3-subpanel">
            <p><strong>Recommendation:</strong> {investigation.recommendation.action || 'Not recorded'} · target {investigation.recommendation.algorithm || 'not recorded'} ·
              performance acceptable: {String(investigation.recommendation.performanceAcceptable ?? 'not recorded')}</p>
            <StatusBadge kind="warning">{investigation.recommendation.requiresHumanApproval ? 'Human approval required · nothing approved or changed' : 'Approval requirement not recorded'}</StatusBadge>
            <p className="qvc3-muted">Chapter 4, the Frankenstein Protocol, is where a human decides. Nothing has been approved or executed.</p>
          </div>
        </>
      )}
    </section>
  )
}
