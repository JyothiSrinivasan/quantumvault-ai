/**
 * QuantumVault AI — interactive panels for Chapters 4–6 (Step 33C).
 *
 * Each panel shows recorded evidence of the same workflow session and
 * offers only the explicit actions finalChapterModel.finalActions permits;
 * the handlers live in ExperiencePage (one in-flight lock). Existing
 * components are reused: the Migration Workflow's transformation chamber
 * (Gateways), the Reports & Evidence Centre's forensic archive, risks,
 * integrity centre and verified exports. Nothing here calls the backend
 * except the reused export panel's download buttons.
 */

import React from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, LayoutDashboard, Loader2, Play, RotateCcw, ShieldCheck, XCircle, FileSearch, FlaskConical } from 'lucide-react'

import StatusBadge from '../components/LabShell/StatusBadge.jsx'
import { Fact } from '../components/SecurityLab/ui.jsx'
import Gateways from '../components/MigrationLab/Gateways.jsx'
import EvidenceArchive from '../components/ReportsLab/EvidenceArchive.jsx'
import IntegrityCentre from '../components/Reports/IntegrityCentre.jsx'
import ExportPanel from '../components/Reports/ExportPanel.jsx'
import { RisksPanel } from '../components/Reports/ReportSections.jsx'
import { OUTCOMES } from '../components/MigrationLab/gatewayModel.js'
import { PROTOCOL_COMPONENTS, canApprove, rejectionReasonValid, riskAcknowledgmentRequired } from './finalChapterModel.js'

const short = (h) => (typeof h === 'string' && h.length > 16 ? `${h.slice(0, 16)}…` : h || 'Not recorded')
const cfg = (c) => (c ? `${c.server_group} / ${c.client_group} · ${c.tls_version} · ${c.authentication} · v${c.config_version}` : 'Not recorded')

function Action({ allowed, busy, onClick, children, tone = 'is-primary' }) {
  return (
    <button type="button" className={`qvc3-btn ${tone}`} disabled={!allowed} onClick={onClick}>
      {busy ? <Loader2 size={15} className="qvc3-spin" aria-hidden="true" /> : <Play size={15} aria-hidden="true" />} {children}
    </button>
  )
}

function OpError({ op }) {
  if (!op.error) return null
  return (
    <p className="qvc3-error" role="alert">
      {op.error} {op.status ? 'The backend refused the operation; its state was reloaded.' : 'The backend may be unavailable; nothing was recorded.'}
    </p>
  )
}

function ModeBadge({ exec }) {
  return <StatusBadge kind={exec.kind}>{exec.label}</StatusBadge>
}

// ─── Chapter 4 ───────────────────────────────────────────────────────────────

export function Chapter4Panel({ rec, allowed, op, onPrepare, phase, decision, acknowledged, setAcknowledged, reason, setReason, onApprove, onReject }) {
  const plan = rec?.plan
  const riskRequired = plan ? riskAcknowledgmentRequired(plan.raw) : false
  return (
    <section className="qvc3-panel qvc3-ch4" aria-label="The Frankenstein Protocol">
      <h2>The Frankenstein Protocol · recorded recommendation and human decision</h2>
      {!rec && <p className="qvc3-muted">No investigation is recorded for this session yet. Complete Chapter 3 first; nothing is shown as recommended.</p>}

      {rec && (
        <div className="qvc3-agents">
          <article className="qvc3-agent is-pathways">
            <h3>Migration Advisor</h3>
            <ModeBadge exec={rec.advisor.exec} />
            <p className="qvc3-muted">{rec.advisor.exec.text}</p>
            <dl>
              <div><dt>Recommended action</dt><dd>{rec.action || 'Not recorded'}</dd></div>
              <div><dt>Target group</dt><dd className="qvc3-mono">{rec.algorithm || 'Not recorded'}</dd></div>
              <div><dt>Urgency</dt><dd>{rec.urgency || 'Not recorded'}</dd></div>
              <div><dt>Human approval</dt><dd>{rec.requiresHumanApproval ? 'Required' : 'Not recorded'}</dd></div>
            </dl>
          </article>
          <article className="qvc3-agent is-pulse">
            <h3>Performance Analyst</h3>
            <ModeBadge exec={rec.performance.exec} />
            {rec.performance.measured.length > 0 ? (
              <ul className="qvc3-explain">
                {rec.performance.measured.map(([k, v]) => <li key={k}><span className="qvc3-mono">{k}</span>: {String(v)}</li>)}
              </ul>
            ) : (
              <p className="qvc3-muted">No comparable benchmark measurement is recorded for this investigation. No figures are shown.</p>
            )}
            <p className="qvc3-muted">Recorded by the analyst from comparable benchmark runs (local cryptographic timing, not TLS handshake latency).</p>
          </article>
        </div>
      )}

      <div className="qvc3-subpanel">
        <p><strong>Five separate security components</strong> <span className="qvc3-muted">(conceptual explanation; the Cryptography Lab's key-combination experiment is educational, not a TLS handshake)</span></p>
        <ul className="qvc3-components">
          {PROTOCOL_COMPONENTS.map((c) => (
            <li key={c.id} className={`is-${c.id}`}><strong>{c.name}</strong> · {c.role}<span>{c.text}</span></li>
          ))}
        </ul>
      </div>

      {!plan && (
        <>
          <Action allowed={allowed.prepare} busy={op.name === 'prepare'} onClick={onPrepare}>
            {op.name === 'prepare' ? 'Recording the migration plan…' : 'Prepare the migration plan for human review'}
          </Action>
          {!allowed.prepare && rec && <p className="qvc3-muted">The plan can be prepared once the investigation is recorded and the session is ready for it.</p>}
        </>
      )}
      <OpError op={op} />

      {plan && (
        <div className="qvc3-subpanel">
          <p><strong>Migration plan</strong> <span className="qvc3-muted">· recorded, bound to the configuration hash; nothing has changed yet</span></p>
          <div className="qvc3-facts">
            <Fact k="Source configuration" v={cfg(plan.current)} mono />
            <Fact k="Target configuration" v={cfg(plan.target)} mono />
            <Fact k="Source hash" v={short(plan.currentHash)} mono />
            <Fact k="Target hash" v={short(plan.targetHash)} mono />
            <Fact k="Performance acceptable (lab policy)" v={plan.performanceAcceptable ?? 'Not recorded'} />
            <Fact k="Priority" v={plan.priority ?? 'Not recorded'} />
          </div>
          <ul className="qvc3-explain">
            <li><strong>Verification:</strong> {typeof plan.verificationStep === 'string' ? plan.verificationStep : 'A real TLS connection must negotiate the hybrid group before success can be recorded.'}</li>
            <li><strong>Rollback plan:</strong> {typeof plan.rollbackStep === 'string' ? plan.rollbackStep : 'A configuration snapshot is taken first; on failure the classical configuration is restored and re-verified.'}</li>
            <li><strong>Residual authentication risk:</strong> certificate authentication stays classical (RSA). Hybrid key establishment does not provide post-quantum authentication.</li>
            {plan.disclaimer && <li className="qvc3-muted">{plan.disclaimer}</li>}
          </ul>
        </div>
      )}

      {plan && phase === 'RECOMMEND' && (
        <Action allowed={allowed.prepare} busy={op.name === 'prepare'} onClick={onPrepare}>Open the human decision</Action>
      )}

      {plan && phase === 'APPROVE' && !decision && (
        <div className="qvc3-subpanel qvc3-decision" aria-label="Human decision">
          <p><ShieldCheck size={16} aria-hidden="true" /> <strong>Your decision.</strong> The AI agents cannot authorize changes. Nothing is approved unless you choose to.</p>
          {riskRequired && (
            <label className="qvc3-check">
              <input type="checkbox" checked={acknowledged} disabled={!allowed.approve} onChange={(e) => setAcknowledged(e.target.checked)} />
              I acknowledge the laboratory performance risk recorded for this plan and authorize this controlled experiment.
            </label>
          )}
          <div className="qvc3-cues">
            <button type="button" className="qvc3-btn is-amber" disabled={!canApprove(allowed, plan.raw, acknowledged)} onClick={onApprove}>
              <CheckCircle2 size={15} aria-hidden="true" /> {op.name === 'approve' ? 'Recording approval…' : 'Authorize the migration'}
            </button>
          </div>
          <label className="qvc3-reason">Reason for rejecting (required to reject, up to 500 characters)
            <textarea maxLength={500} value={reason} disabled={!allowed.reject} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button type="button" className="qvc3-btn is-danger" disabled={!allowed.reject || !rejectionReasonValid(reason)} onClick={onReject}>
            <XCircle size={15} aria-hidden="true" /> {op.name === 'reject' ? 'Recording rejection…' : 'Reject the migration'}
          </button>
        </div>
      )}

      {decision?.decision === 'APPROVED' && (
        <p className="qvc3-gate is-amber" role="status">Human approval recorded {decision.timestamp ? `at ${decision.timestamp}` : ''}. The migration has not been executed; approval alone changes nothing.</p>
      )}
      {decision?.decision === 'REJECTED' && (
        <p className="qvc3-gate is-rejected" role="status">Migration rejected by a human. No configuration change was authorized.</p>
      )}
    </section>
  )
}

// ─── Chapter 5 ───────────────────────────────────────────────────────────────

export function Chapter5Panel({ outcome, view, allowed, op, onExecute, onRecordOutcome, phase, chamber, chamberInput, verifyError }) {
  const meta = OUTCOMES[outcome] || OUTCOMES.NO_SESSION
  const n = view?.negotiated
  return (
    <section className="qvc3-panel qvc3-ch5" aria-label="The Transformation">
      <h2>The Transformation · controlled execution and verification</h2>
      <div className="qvc3-checks">
        <StatusBadge kind={meta.kind}>{meta.label}</StatusBadge>
      </div>
      <p className="qvc3-muted">{meta.text}</p>

      {allowed.execute && (
        <>
          <p className="qvc3-muted">The backend applies the approved change in the controlled laboratory, takes a rollback snapshot first, verifies a real TLS connection, and restores the classical configuration if verification fails. It can run once.</p>
          <Action allowed={allowed.execute} busy={op.name === 'execute'} onClick={onExecute}>
            {op.name === 'execute' ? 'Executing and verifying in the laboratory…' : 'Execute the approved migration'}
          </Action>
        </>
      )}
      {verifyError && <p className="qvc3-error" role="alert">{verifyError}</p>}
      <OpError op={op} />

      {view?.available ? (
        <div className="qvc3-subpanel">
          <p><strong>{view.source === 'verification' ? 'Verification evidence (validated backend response)' : 'Persisted workflow outcome'}</strong></p>
          <div className="qvc3-facts">
            <Fact k="Configured before" v={view.configured.before || 'Not recorded'} mono />
            <Fact k="Configured (attempted)" v={view.configured.attempted || 'Not recorded'} mono />
            <Fact k="Configured after" v={view.configured.after || 'Not recorded'} mono />
            <Fact k="Negotiated group (verified)" v={n.group ? `${n.group} · ${n.label}` : 'Not negotiated'} mono tone={view.verified ? 'ok' : 'bad'} />
            <Fact k="TLS protocol" v={n.protocol || (view.source === 'report' ? 'Not in the persisted report' : 'Not recorded')} />
            <Fact k="Cipher suite" v="Not recorded by the workflow verification" />
            <Fact k="Certificate verified" v={n.certificateVerified === null ? 'Not in the persisted report' : n.certificateVerified ? 'Yes' : 'No'} tone={n.certificateVerified ? 'ok' : 'neutral'} />
            <Fact k="Signature authentication" v={n.signature ? `${n.signature} · ${n.authentication}` : 'Not recorded'} mono />
            <Fact k="Application response" v={n.httpStatus === null ? 'Not recorded' : `HTTP ${n.httpStatus}`} />
            <Fact k="Rollback" v={view.rollback || 'Not recorded'} tone={view.rollback === 'RECOVERY_NOT_VERIFIED' ? 'bad' : 'neutral'} />
            <Fact k="Audit reference" v={view.auditId || 'Not recorded'} mono />
          </div>
          {view.failureReason && <p className="qvc3-muted">Recorded failure reason: {view.failureReason}</p>}
          <p className="qvc3-muted">Authentication remains classical (RSA) in every outcome. Hybrid key establishment is one part of a complete security strategy.</p>
        </div>
      ) : (
        <p className="qvc3-muted">
          {phase === 'VERIFY' ? 'The verification ran, but its detailed evidence is not available in this tab (for example after a reload). Record the outcome to read it from the persisted workflow.'
            : 'No verification evidence exists yet. Nothing is revealed and no connection is animated as protected.'}
        </p>
      )}

      {allowed.recordOutcome && (
        <Action allowed={allowed.recordOutcome} busy={op.name === 'record'} onClick={onRecordOutcome}>
          {op.name === 'record' ? 'Recording the workflow outcome…' : 'Record the outcome in the workflow'}
        </Action>
      )}

      <div className="qvc3-subpanel qvc3-chamber">
        <p className="qvc3-muted">Transformation chamber · recorded playback of this session (the Migration Workflow's gateways)</p>
        <Gateways model={chamber} input={chamberInput} active />
      </div>
    </section>
  )
}

// ─── Chapter 6 ───────────────────────────────────────────────────────────────

export function Chapter6Panel({
  items, report, archive, seal, view, allowed, op, onGenerate, candidates, selected, setSelected,
  integrity, onVerifyIntegrity, variant, onReplay, lookup,
}) {
  const ready = report.status === 'ready'
  return (
    <section className="qvc3-panel qvc3-ch6" aria-label="The Final Seal">
      <h2>The Final Seal · evidence, assessment and resolution</h2>

      <div className="qvc3-subpanel">
        <p><strong>Session evidence</strong> <span className="qvc3-muted">· recorded items only; missing records are shown as missing</span></p>
        <ul className="qvc3-evidence">
          {items.map((it) => (
            <li key={it.key}>
              <StatusBadge kind={it.status === 'recorded' ? 'verified' : it.status === 'unavailable' ? 'warning' : 'pending'}>{it.label}</StatusBadge>
              <span>{it.detail}</span>
            </li>
          ))}
        </ul>
      </div>

      {!ready && (
        <div className="qvc3-subpanel">
          {lookup.status === 'loading' && <p className="qvc3-muted"><Loader2 size={13} className="qvc3-spin" aria-hidden="true" /> Looking for an existing report for this session…</p>}
          {allowed.generateReport && (
            <>
              {candidates.length > 0 && (
                <fieldset className="qvc3-supp">
                  <legend>Attach supplemental evidence from earlier chapters (optional)</legend>
                  {candidates.map((c) => (
                    <label key={c.id} className="qvc3-check">
                      <input type="checkbox" checked={selected.includes(c.id)}
                        onChange={(e) => setSelected(e.target.checked ? [...selected, c.id] : selected.filter((x) => x !== c.id))} />
                      {c.label} <span className="qvc3-mono">{c.id.slice(0, 8)}…</span>
                    </label>
                  ))}
                </fieldset>
              )}
              <Action allowed={allowed.generateReport} busy={op.name === 'report'} onClick={onGenerate}>
                {op.name === 'report' ? 'Generating the evidence report…' : 'Generate the evidence report'}
              </Action>
            </>
          )}
          {!allowed.generateReport && lookup.status !== 'loading' && (
            <p className="qvc3-muted">The evidence report becomes available once the workflow has a recorded outcome (Chapter 5) or a recorded rejection (Chapter 4).</p>
          )}
          {report.status === 'error' && <p className="qvc3-error" role="alert">{report.error}</p>}
        </div>
      )}
      <OpError op={op} />

      <div className="qvc3-subpanel qvc3-archive">
        <EvidenceArchive view={archive} seal={seal} active />
      </div>

      {ready && view && (
        <>
          <div className="qvc3-subpanel">
            <p><strong>Final assessment</strong> · {archive.outcome?.label}</p>
            <ul className="qvc3-explain">
              <li>Hybrid key establishment (X25519MLKEM768) protects how session keys are agreed. It does not replace the classical RSA certificate authentication.</li>
              <li>Performance overhead is a measured laboratory result and needs further evaluation before any production decision.</li>
              <li>This is a controlled local laboratory. Nothing here is a production certification.</li>
            </ul>
          </div>
          <RisksPanel view={view} />
          <div className="qvc3-columns">
            <IntegrityCentre reportId={report.envelope.reportId} contentHash={report.envelope.contentHash}
              integrity={integrity} onVerify={onVerifyIntegrity} auditReferences={view.auditReferences} />
            <ExportPanel reportId={report.envelope.reportId} />
          </div>
        </>
      )}

      <div className="qvc3-finale" data-variant={variant}>
        <Link to="/reports" className="qvc3-btn"><FileSearch size={14} aria-hidden="true" /> Inspect the report</Link>
        <Link to={{ pathname: '/', hash: '#qvd-modules' }} className="qvc3-btn"><FlaskConical size={14} aria-hidden="true" /> Explore the laboratories</Link>
        <Link to="/" className="qvc3-btn"><LayoutDashboard size={14} aria-hidden="true" /> Return to the dashboard</Link>
        <button type="button" className="qvc3-btn" onClick={onReplay}><RotateCcw size={14} aria-hidden="true" /> Replay the experience</button>
      </div>
    </section>
  )
}
