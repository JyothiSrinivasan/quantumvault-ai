import { apiClient, BACKEND_URL } from './index'

// Step 35A: same resolution as the API client (one source of truth).
const BASE = BACKEND_URL

export const reportsApi = {
  // ── Existing helpers (unchanged) ──────────────────────────────────────────
  generate: (session_id) =>
    apiClient.post(`/reports/${session_id}/generate`).then(r => r.data),

  downloadJson: (report_id) => `${BASE}/reports/${report_id}/json`,
  downloadHtml: (report_id) => `${BASE}/reports/${report_id}/html`,
  downloadPdf: (report_id) => `${BASE}/reports/${report_id}/pdf`,

  // ── Step 31B ──────────────────────────────────────────────────────────────

  // Session and/or explicitly selected supplemental evidence.
  generateReport: (body) =>
    apiClient.post('/reports/generate', body).then(r => r.data),

  // Optional session filter (backend GET /reports?session_id=…), used by the experience's
  // Chapter 6 to find an existing report for its session without a library-size limit.
  list: (limit = 100, session_id = null) =>
    apiClient.get('/reports', { params: session_id ? { limit, session_id } : { limit } }).then(r => r.data),

  // The backend verifies the stored hash before returning (409 if altered).
  get: (report_id) =>
    apiClient.get(`/reports/${encodeURIComponent(report_id)}`).then(r => r.data),

  verify: (report_id) =>
    apiClient.get(`/reports/${encodeURIComponent(report_id)}/verify`).then(r => r.data),

  // Verified exports, fetched through the client so integrity (409), missing
  // (404) and unavailable-PDF (503) responses can be shown in the UI.
  exportBlob: (report_id, format) =>
    apiClient.get(`/reports/${encodeURIComponent(report_id)}/${format}`, {
      responseType: 'blob',
      timeout: 120000,
    }).then(r => r.data),

  exportHtmlText: (report_id) =>
    apiClient.get(`/reports/${encodeURIComponent(report_id)}/html`, {
      responseType: 'text',
      transformResponse: [(d) => d],
    }).then(r => r.data),

  // Standalone experiment records for supplemental evidence selection.
  listEvidence: (event_type, limit = 40) =>
    apiClient.get('/audit/events', { params: { event_type, limit } }).then(r => r.data),
}
