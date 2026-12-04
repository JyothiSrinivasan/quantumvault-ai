// Step 35A: one source for the backend base URL (pure, testable).
//
// Local development: VITE_BACKEND_URL unset -> http://localhost:8000.
// Public single-origin build: VITE_BACKEND_URL=/api -> same-origin /api.

export const LOCAL_BACKEND_URL = 'http://localhost:8000'

export function resolveBackendUrl(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return LOCAL_BACKEND_URL
  // Strip trailing slashes so `${base}/reports/...` never doubles them.
  const trimmed = raw.replace(/\/+$/, '')
  return trimmed || '/'
}
