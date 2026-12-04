import { apiClient } from './index'

const sessionPath = (sessionId) =>
  `/workflow/sessions/${sessionId}`

export const workflowApi = {

  // Create a new controlled laboratory session
  createSession: () =>
    apiClient
      .post('/workflow/sessions')
      .then(r => r.data),

  // Retrieve persistent session state
  getSession: (sessionId) =>
    apiClient
      .get(sessionPath(sessionId))
      .then(r => r.data),

  // Execute real TLS discovery
  discover: (sessionId) =>
    apiClient
      .post(`${sessionPath(sessionId)}/discover`)
      .then(r => r.data),

  // Run four-agent investigation
  investigate: (sessionId) =>
    apiClient
      .post(
        `${sessionPath(sessionId)}/investigate`,
        undefined,
        { timeout: 210000 }
      )
      .then(r => r.data),

  // Generate migration recommendation
  recommend: (sessionId) =>
    apiClient
      .post(`${sessionPath(sessionId)}/recommend`)
      .then(r => r.data),

  // Advance to an explicitly permitted phase
  advance: (sessionId, targetPhase) =>
    apiClient
      .post(`${sessionPath(sessionId)}/advance`, {
        target_phase: targetPhase,
      })
      .then(r => r.data),

  // Record human authorization
  approve: (
    sessionId,
    actionItemId,
    acknowledgePerformanceRisk = false
  ) =>
    apiClient
      .post(`${sessionPath(sessionId)}/approve`, {
        action_item_id: actionItemId,
        acknowledge_performance_risk:
          acknowledgePerformanceRisk,
      })
      .then(r => r.data),

  // Record human rejection
  reject: (
    sessionId,
    actionItemId,
    rejectionReason
  ) =>
    apiClient
      .post(`${sessionPath(sessionId)}/reject`, {
        action_item_id: actionItemId,
        rejection_reason: rejectionReason,
      })
      .then(r => r.data),

  // Execute approved migration
  verify: (sessionId) =>
    apiClient
      .post(
        `${sessionPath(sessionId)}/verify`,
        undefined,
        { timeout: 120000 }
      )
      .then(r => r.data),

  // Retrieve stored investigation evidence
  getEvidence: (sessionId) =>
    apiClient
      .get(`${sessionPath(sessionId)}/evidence`)
      .then(r => r.data),

  // Retrieve completed report
  getReport: (sessionId) =>
    apiClient
      .get(`${sessionPath(sessionId)}/report`)
      .then(r => r.data),
}