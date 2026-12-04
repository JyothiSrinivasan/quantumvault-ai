import { apiClient } from './index'

// Read-only requests used by the Step 32 dashboard. Every call is a GET.
const SHORT = { timeout: 10000 }

export const EVENT_WINDOW = 200 // backend maximum for /audit/events

export const dashboardApi = {
  health: () => apiClient.get('/health', SHORT).then(r => r.data),

  summary: () => apiClient.get('/audit/summary', SHORT).then(r => r.data),

  eventsByType: (event_type, limit = EVENT_WINDOW) =>
    apiClient.get('/audit/events', { ...SHORT, params: { event_type, limit } }).then(r => r.data),

  securityTests: (limit = EVENT_WINDOW) =>
    apiClient.get('/audit/security-tests', { ...SHORT, params: { limit } }).then(r => r.data),

  permissions: () => apiClient.get('/audit/permissions', SHORT).then(r => r.data),

  reports: (limit = EVENT_WINDOW) =>
    apiClient.get('/reports', { ...SHORT, params: { limit } }).then(r => r.data),

  session: (sessionId) =>
    apiClient.get(`/workflow/sessions/${encodeURIComponent(sessionId)}`, SHORT).then(r => r.data),

  sessionEvents: (sessionId, limit = EVENT_WINDOW) =>
    apiClient.get(`/audit/sessions/${encodeURIComponent(sessionId)}`, { ...SHORT, params: { limit } }).then(r => r.data),
}
