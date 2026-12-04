import { apiClient } from './index'

export const auditApi = {

  // Retrieve a specific audit record
  getEvent: (log_id) =>
    apiClient.get(
      `/audit/events/${encodeURIComponent(log_id)}`
    ).then(r => r.data.event),

  // Retrieve investigation-specific audit records
  getSessionEvents: (session_id, limit = 100) =>
    apiClient.get(
      `/audit/sessions/${encodeURIComponent(session_id)}`,
      { params: { limit } }
    ).then(r => r.data),

  // Retrieve audit statistics
  getSummary: () =>
    apiClient.get('/audit/summary')
      .then(r => r.data),

  // Retrieve general or session-specific audit events
  getEvents: (session_id, limit = 50, offset = 0) => {

    if (session_id) {
      return apiClient.get(
        `/audit/sessions/${encodeURIComponent(session_id)}`,
        { params: { limit } }
      ).then(r => r.data)
    }

    return apiClient.get(
      '/audit/events',
      { params: { limit } }
    ).then(r => r.data)
  },

  // Retrieve agent tool permission matrix
  getPermissions: () =>
    apiClient.get('/audit/permissions')
      .then(r => r.data),

  // Existing security testing methods
  getSecurityTests: (limit = 200) =>
    apiClient.get('/audit/security-tests', { params: { limit } })
      .then(r => r.data),

  runSecurityTests: () =>
    apiClient.post('/audit/security-tests/run')
      .then(r => r.data),
}