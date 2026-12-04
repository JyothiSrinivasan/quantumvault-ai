import React, { useState, useRef, useEffect, useMemo } from 'react'
import {
  ShieldCheck,
  ShieldAlert,
  ArrowRight,
  Brain,
  Activity,
  KeyRound,
  Database,
  Loader2,
  Download,
  RefreshCw,
  CheckCircle2,
  XCircle,
} from 'lucide-react'

import { workflowApi } from '../api/workflowApi'
import { unsupportedMessage } from '../api/labStatus'
import { classifyExecution } from '../components/AgentLab/agentModel.js'
import { useWorkflowStore } from '../store/useWorkflowStore'
import WorkflowStepper from '../components/WorkflowStepper'
import LabShell from '../components/LabShell/LabShell.jsx'
import Stage from '../components/LabShell/Stage.jsx'
import Gateways from '../components/MigrationLab/Gateways.jsx'
import { chamberModel } from '../components/MigrationLab/gatewayModel.js'

const agentIcons = [
  KeyRound,
  ShieldAlert,
  Activity,
  Brain,
]

function EvidenceViewer({ title, data }) {
  if (!data) return null

  return (
    <details className="qvm-evidence">
      <summary>{title}</summary>
      <pre>{JSON.stringify(data, null, 2)}</pre>
    </details>
  )
}

export default function MigrationPage() {

  const store = useWorkflowStore()

  const {
    sessionId,
    currentPhase,
    configuration,
    configurationHash,
    approvals,
    evidence,
    busy,
    activeOperation,
    error,
  } = store

  const [sessionInput, setSessionInput] = useState('')
  const [acknowledged, setAcknowledged] = useState(false)
  const [rejectionReason, setRejectionReason] = useState('')
  const [verification, setVerification] = useState(null)
  const [completed, setCompleted] = useState(false)
  const [guidedMode, setGuidedMode] = useState(true)

  const operationLock = useRef(false)
  const nextStepRef = useRef(null)
  const approvalRef = useRef(null)

  // Guide the user to the next step when the workflow actually changes
  // (session created or loaded, phase advanced, operation finished), never on
  // arrival: opening the page must show the laboratory entrance even when the
  // store already holds a session. Comparing with the previous value (not a
  // "first run" flag) also keeps StrictMode's double effect from scrolling.
  const workflowKey = `${sessionId}|${currentPhase}|${busy}`
  const lastWorkflowKey = useRef(workflowKey)

  useEffect(() => {
    if (workflowKey === lastWorkflowKey.current) return
    lastWorkflowKey.current = workflowKey

    if (sessionId && !busy) {
      nextStepRef.current?.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'nearest',
      })
    }
  }, [workflowKey, sessionId, busy])

  const discovery = evidence.find(
    item => item.phase === 'DISCOVER'
  )?.output

  const investigation = evidence.find(
    item => item.phase === 'INVESTIGATE'
  )?.output

  const recommendation = evidence.find(
    item => item.phase === 'RECOMMEND'
  )?.output

  const report = evidence.find(
    item => item.phase === 'REPORT'
  )?.output

  const approval = approvals.find(
    item => item.action_item_id === 'migrate-to-hybrid'
  )

  const riskRequired =
    recommendation?.performance_acceptable !== 'YES'

  // Transformation chamber: derived only from persisted session state and
  // the backend verification result. Approval alone never shows a migration.
  const chamberInput = useMemo(
    () => ({
      sessionId,
      currentPhase,
      configuration,
      configurationHash,
      approvals,
      evidence,
      verification,
    }),
    [sessionId, currentPhase, configuration, configurationHash, approvals, evidence, verification]
  )

  const chamber = useMemo(
    () => chamberModel(chamberInput),
    [chamberInput]
  )

  async function refreshSession(id) {

    const session = await workflowApi.getSession(id)
    const records = await workflowApi.getEvidence(id)

    store.hydrateSession(session)
    store.setEvidence(records.evidence || [])

    setCompleted(Boolean(session.completed_at))
  }

  async function runOperation(name, operation) {

    if (operationLock.current) return

    operationLock.current = true
    store.startOperation(name)

    try {

      await operation()

    } catch (err) {

      // Step 37: UNSUPPORTED (e.g. no OpenSSL 3.5 hybrid support) is not a failed migration.
      store.setError(
        unsupportedMessage(err, { migration: true }) ||
        err.message || 'Laboratory operation failed.'
      )

    } finally {

      store.finishOperation()
      operationLock.current = false

    }
  }

  function createSession() {

    runOperation('Initializing laboratory', async () => {

      const session = await workflowApi.createSession()

      setSessionInput(session.session_id)
      setAcknowledged(false)
      setRejectionReason('')
      setVerification(null)
      setCompleted(false)

      await refreshSession(session.session_id)

    })
  }

  function loadSession() {

    if (!sessionInput.trim()) return

    runOperation('Loading stored evidence', async () => {

      setAcknowledged(false)
      setRejectionReason('')
      setVerification(null)

      await refreshSession(sessionInput.trim())

    })
  }

  function executePhase(name, operation) {

    runOperation(name, async () => {

      await operation(sessionId)
      await refreshSession(sessionId)

    })
  }

  function advance(target) {

    executePhase(
      `Advancing to ${target}`,
      id => workflowApi.advance(id, target)
    )
  }

  function approveMigration() {

    executePhase(
      'Recording human approval',
      id => workflowApi.approve(
        id,
        recommendation.action_item_id,
        acknowledged
      )
    )
  }

  function rejectMigration() {

    executePhase(
      'Recording human rejection',
      id => workflowApi.reject(
        id,
        recommendation.action_item_id,
        rejectionReason.trim()
      )
    )
  }

  function executeMigration() {

    runOperation(
      'Executing approved TLS migration',
      async () => {

        const result = await workflowApi.verify(sessionId)

        setVerification(result)

        await refreshSession(sessionId)

      }
    )
  }

  function exportReport() {

    if (!report) return

    const blob = new Blob(
      [JSON.stringify(report, null, 2)],
      { type: 'application/json' }
    )

    const url = URL.createObjectURL(blob)

    const link = document.createElement('a')

    link.href = url
    link.download = `quantumvault-${sessionId}.json`

    document.body.appendChild(link)
    link.click()
    link.remove()

    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  // ==========================================
  // GUIDED WORKFLOW
  // ==========================================

  const guidance = {

    DISCOVER:
      'Identify the current TLS protocol, key establishment algorithm and certificate authentication.',

    INVESTIGATE:
      'AI agents examine cryptographic evidence, quantum exposure and available performance measurements.',

    RECOMMEND:
      'Prepare a hybrid migration plan without changing the existing configuration.',

    APPROVE:
      'A human operator must review the proposed changes and acknowledge any performance uncertainty.',

    VERIFY:
      'Review the actual TLS migration outcome and any recovery operations.',

    REPORT:
      'Review the final security outcome, evidence and remaining cryptographic risks.',

  }

  // Single source of workflow action buttons

  let nextAction = null

  if (sessionId && !completed) {

    switch (currentPhase) {

      case 'DISCOVER':

        nextAction = discovery
          ? {
              label: 'Begin AI investigation',
              run: () => advance('INVESTIGATE'),
            }
          : {
              label: 'Run TLS discovery',
              run: () => executePhase(
                'Running TLS discovery',
                workflowApi.discover
              ),
            }

        break

      case 'INVESTIGATE':

        nextAction = investigation
          ? {
              label: 'Proceed to recommendation',
              run: () => advance('RECOMMEND'),
            }
          : {
              label: 'Activate AI agents',
              run: () => executePhase(
                'Running AI investigation',
                workflowApi.investigate
              ),
            }

        break

      case 'RECOMMEND':

        nextAction = recommendation
          ? {
              label: 'Review human authorization',
              run: () => advance('APPROVE'),
            }
          : {
              label: 'Generate migration plan',
              run: () => executePhase(
                'Generating migration recommendation',
                workflowApi.recommend
              ),
            }

        break

      case 'APPROVE':

        if (approval?.decision === 'APPROVED') {

          nextAction = {
            label: 'Execute approved hybrid migration',
            run: executeMigration,
          }

        } else if (!approval && recommendation) {

          nextAction = {
            label: 'Review approval and risks',
            run: () => approvalRef.current?.scrollIntoView({
              behavior: 'smooth',
              block: 'center',
            }),
          }

        }

        break

      case 'VERIFY':

        nextAction = {
          label: 'Generate final report',
          run: () => advance('REPORT'),
        }

        break

      default:
        break

    }
  }

  return (

    <LabShell
      moduleId="migration"
      intro="Discover cryptographic exposure, investigate with AI, authorize migration and verify real TLS evidence. The chamber transforms the configuration only after the backend verifies the hybrid connection."
      chips={<>
        <span className="qvx-chip">Frankenstein protocol</span>
        <span className="qvx-chip">CONTROLLED LOCAL LAB</span>
        <span className="qvx-chip">Human approval enforced by the backend</span>
      </>}
    >
    <main className="qvm-page qvx-legacy">

      {/* LABORATORY SESSION */}

      <section className="qvm-panel">

        <div className="qvm-section-title">
          <Database size={20} />
          Laboratory session
        </div>

        <div className="qvm-actions">

          <button
            className="qvm-button"
            disabled={busy}
            onClick={createSession}
          >
            Initialize new session
          </button>

          {sessionId && (

            <button
              className="qvm-button secondary"
              disabled={busy}
              onClick={() =>
                executePhase(
                  'Refreshing session',
                  async () => {}
                )
              }
            >
              <RefreshCw size={16} />
              Refresh
            </button>

          )}

        </div>

        <div className="qvm-load-session">

          <input
            value={sessionInput}
            onChange={e => setSessionInput(e.target.value)}
            placeholder="Enter an existing session UUID"
            disabled={busy}
          />

          <button
            className="qvm-button secondary"
            disabled={busy || !sessionInput.trim()}
            onClick={loadSession}
          >
            Load session
          </button>

        </div>

        {sessionId && (

          <p className="qvm-session-id">
            Session: {sessionId}
          </p>

        )}

      </section>

      {/* SIX-PHASE WORKFLOW STEPPER */}

      <WorkflowStepper
        currentPhase={currentPhase}
        completed={completed}
      />

      {/* SINGLE GUIDED ACTION PANEL */}

      <section
        ref={nextStepRef}
        className="qvm-panel qvm-next-step"
      >

        <div className="qvm-next-heading">

          <div>

            <small>GUIDED MIGRATION WORKFLOW</small>

            <h2>
              {completed
                ? 'Laboratory workflow completed'
                : 'Your next step'}
            </h2>

          </div>

          <label className="qvm-guided-toggle">

            <input
              type="checkbox"
              checked={guidedMode}
              onChange={e => setGuidedMode(e.target.checked)}
            />

            Guided practice mode

          </label>

        </div>

        {guidedMode && (

          <p>
            {sessionId
              ? guidance[currentPhase]
              : 'Initialize a laboratory session to begin.'}
          </p>

        )}

        {busy ? (

          <div className="qvm-operation" role="status">

            <Loader2
              className="qvm-spinner"
              size={20}
            />

            {activeOperation}

          </div>

        ) : completed ? (

          <p>Review the final security report below.</p>

        ) : nextAction ? (

          <button
            className="qvm-button qvm-next-button"
            disabled={busy}
            onClick={nextAction.run}
          >
            {nextAction.label}
            <ArrowRight size={20} />
          </button>

        ) : !sessionId ? (

          <p>
            Use Initialize new session above to begin.
          </p>

        ) : (

          <p>
            Review the current session outcome before continuing.
          </p>

        )}

      </section>

      {/* ERROR DISPLAY */}

      {error && (

        <div className="qvm-error" role="alert">

          <ShieldAlert size={20} />

          {error}

          {' '}Refresh the session before retrying an operation.

        </div>

      )}

      {/* TRANSFORMATION CHAMBER (recorded playback of persisted evidence) */}

      <Stage
        title="Transformation chamber · six gateways"
        kind="RECORDED"
        fullscreen
        note={busy
          ? `Laboratory operation in progress: ${activeOperation || ''}. The chamber updates from persisted evidence when it completes.`
          : 'Gateways reflect persisted session records and the backend verification result only.'}
      >
        {({ active }) => (
          <Gateways model={chamber} input={chamberInput} active={active} />
        )}
      </Stage>

      {/* CURRENT CRYPTOGRAPHIC CONFIGURATION */}

      {configuration && (

        <div className="qvm-metrics">

          {[
            [
              'Key establishment',
              configuration.server_group
            ],
            [
              'Protocol',
              configuration.tls_version
            ],
            [
              'Authentication',
              configuration.authentication
            ],
            [
              'Configuration version',
              configuration.config_version
            ],
          ].map(([label, value]) => (

            <div className="qvm-metric" key={label}>

              <small>{label}</small>

              <strong>{value}</strong>

            </div>

          ))}

        </div>

      )}

      {/* CHAPTER 01 — THE SLEEPING VAULT */}

      {currentPhase === 'DISCOVER' && (

        <section className="qvm-panel">

          <h2>01 — The Sleeping Vault</h2>

          <p>
            Inspect the existing classical TLS connection
            using the real OpenSSL laboratory.
          </p>

        </section>

      )}

      {/* TLS DISCOVERY EVIDENCE */}

      {discovery && (

        <section className="qvm-panel">

          <h2>Classical TLS discovery evidence</h2>

          <div className="qvm-metrics">

            {[
              [
                'Negotiated group',
                discovery.negotiated_group
              ],
              [
                'Certificate',
                discovery.certificate_verified
                  ? 'Verified'
                  : 'Not verified'
              ],
              [
                'HTTP status',
                discovery.http_status
              ],
              [
                'Execution time',
                `${discovery.connection_execution_ms} ms`
              ],
            ].map(([label, value]) => (

              <div className="qvm-metric" key={label}>

                <small>{label}</small>

                <strong>{value}</strong>

              </div>

            ))}

          </div>

          <EvidenceViewer
            title="Inspect TLS evidence"
            data={discovery}
          />

        </section>

      )}

      {/* CHAPTER 02 — THE AWAKENING */}

      {currentPhase === 'INVESTIGATE' && (

        <section className="qvm-panel">

          <h2>02 — The Awakening</h2>

          <p>
            Four security agents analyze cryptographic,
            threat and benchmark evidence.
          </p>

        </section>

      )}

      {/* AI INVESTIGATION TEAM */}

      {investigation && (

        <section className="qvm-panel">

          <h2>AI investigation team</h2>

          <div className="qvm-agent-grid">

            {Object.entries(
              investigation.agent_results || {}
            ).map(([name, result], index) => {

              const Icon =
                agentIcons[index % agentIcons.length]

              return (

                <article
                  className="qvm-agent-card"
                  key={name}
                >

                  <Icon size={26} />

                  <h3>
                    {name.replaceAll('_', ' ')}
                  </h3>

                  <div className="qvm-agent-mode" title={result.mode || 'UNKNOWN'}>

                    {/* Step 37: the shared execution-mode wording (raw mode kept as the tooltip). */}
                    {classifyExecution(result).label}

                  </div>

                  <p>Status: {result.status}</p>

                  <p>Attempts: {result.attempts}</p>

                  <p>
                    Execution: {result.execution_ms} ms
                  </p>

                  <EvidenceViewer
                    title="Agent analysis"
                    data={result.output}
                  />

                  <EvidenceViewer
                    title="Security events"
                    data={result.security_events_summary}
                  />

                </article>

              )

            })}

          </div>

        </section>

      )}

      {/* CHAPTER 03 — FRANKENSTEIN PROTOCOL */}

      {currentPhase === 'RECOMMEND' && (

        <section className="qvm-panel">

          <h2>03 — The Frankenstein Protocol</h2>

          <p>
            Prepare a controlled migration plan using
            classical and post-quantum key establishment.
          </p>

        </section>

      )}

      {/* MIGRATION RECOMMENDATION */}

      {recommendation && (

        <section className="qvm-panel">

          <h2>Migration recommendation</h2>

          <div className="qvm-transform">

            <div>

              <small>Current</small>

              <strong>
                {
                  recommendation
                    .current_configuration?.server_group
                }
              </strong>

            </div>

            <ArrowRight size={28} />

            <div>

              <small>Proposed</small>

              <strong>
                {
                  recommendation
                    .target_configuration?.server_group
                }
              </strong>

            </div>

          </div>

          <p>
            Priority: {recommendation.priority}
          </p>

          <p>
            Performance acceptable under lab policy:
            {' '}{recommendation.performance_acceptable}
          </p>

          <div className="qvm-warning">

            RSA certificate authentication remains classical.
            Hybrid key establishment does not provide
            full post-quantum authentication.

          </div>

          <EvidenceViewer
            title="Inspect complete migration plan"
            data={recommendation}
          />

        </section>

      )}

      {/* CHAPTER 04 — HUMAN AUTHORIZATION */}

      {currentPhase === 'APPROVE' && recommendation && (

        <section
          ref={approvalRef}
          className="qvm-panel qvm-approval"
        >

          <h2>

            <ShieldCheck size={23} />

            04 — Human authorization

          </h2>

          {!approval && (

            <>

              <p>
                AI agents cannot independently authorize
                cryptographic configuration changes.
              </p>

              {riskRequired && (

                <label className="qvm-risk-check">

                  <input
                    type="checkbox"
                    checked={acknowledged}
                    disabled={busy}
                    onChange={e =>
                      setAcknowledged(e.target.checked)
                    }
                  />

                  I acknowledge the laboratory performance
                  risk and authorize this controlled experiment.

                </label>

              )}

              <button
                className="qvm-button"
                disabled={
                  busy || (riskRequired && !acknowledged)
                }
                onClick={approveMigration}
              >
                Authorize migration
              </button>

              <div className="qvm-reject">

                <textarea
                  placeholder="Reason for rejecting migration"
                  maxLength={500}
                  value={rejectionReason}
                  disabled={busy}
                  onChange={e =>
                    setRejectionReason(e.target.value)
                  }
                />

                <button
                  className="qvm-button danger"
                  disabled={busy || !rejectionReason.trim()}
                  onClick={rejectMigration}
                >
                  Reject migration
                </button>

              </div>

            </>

          )}

          {approval?.decision === 'APPROVED' && (

            <div className="qvm-success">

              <CheckCircle2 size={20} />

              Human approval recorded.
              Migration has not yet been executed.

            </div>

          )}

          {approval?.decision === 'REJECTED' && (

            <div className="qvm-error">

              <XCircle size={20} />

              Migration rejected. No configuration change
              authorized. Start a new session if required.

            </div>

          )}

        </section>

      )}

      {/* CHAPTER 05 — THE TRANSFORMATION */}

      {verification && (

        <section className="qvm-panel">

          <h2>05 — The Transformation</h2>

          <div className={
            verification.status === 'SUCCESS'
              ? 'qvm-success'
              : 'qvm-error'
          }>

            Migration outcome: {verification.status}

          </div>

          <p>
            Rollback status: {verification.rollback_status}
          </p>

          <EvidenceViewer
            title="Real TLS verification evidence"
            data={verification}
          />

        </section>

      )}

      {/* VERIFICATION STAGE */}

      {currentPhase === 'VERIFY' && (

        <section className="qvm-panel">

          <h2>Verification stage</h2>

          <p>
            Review the persisted migration outcome and
            generate the final security report.
          </p>

        </section>

      )}

      {/* CHAPTER 06 — THE FINAL SEAL */}

      {report && (

        <section className="qvm-panel">

          <h2>06 — The Final Seal</h2>

          <div className={
            report.migration_outcome === 'SUCCESS'
              ? 'qvm-success'
              : 'qvm-warning'
          }>

            {report.final_status.replaceAll('_', ' ')}

          </div>

          <p>
            Migration outcome: {report.migration_outcome}
          </p>

          <p>
            Rollback: {report.rollback_status}
          </p>

          <p>

            Final configuration:

            {' '}{report.final_configuration?.server_group}

          </p>

          <p>

            Authentication remains classical:

            {' '}{report.authentication_remains_classical
              ? 'Yes'
              : 'No'}

          </p>

          <EvidenceViewer
            title="Complete security report"
            data={report}
          />

          <button
            className="qvm-button"
            onClick={exportReport}
          >

            <Download size={18} />

            Export JSON report

          </button>

        </section>

      )}

      {/* PERSISTENT EVIDENCE CHAIN */}

      <section className="qvm-panel">

        <h2>Evidence chain</h2>

        {evidence.length === 0 && (

          <p>No stored workflow evidence yet.</p>

        )}

        {evidence.map(record => (

          <EvidenceViewer
            key={record.evidence_id}
            title={`${record.phase} / ${record.source}`}
            data={record}
          />

        ))}

      </section>

      {/* FOOTER */}

      <footer className="qvm-footer">

        Educational security laboratory. Network animations
        illustrate laboratory state and are not live packet captures.
        No production banking infrastructure is modified.

      </footer>

    </main>
    </LabShell>

  )
}