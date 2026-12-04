// Step 34B.1: transparent guest session helpers (pure, no browser globals).
//
// The backend issues a signed, HttpOnly visitor cookie automatically. This
// module only reads the readable CSRF cookie for state-changing requests and
// turns access, rate-limit and busy responses into friendly messages.
// Nothing here retries a request: a mutation whose outcome is uncertain is
// never sent again automatically.

export const CSRF_COOKIE = 'qv_csrf'
export const CSRF_HEADER = 'X-CSRF-Token'

const SAFE_METHODS = new Set(['get', 'head', 'options'])

export function isMutation(method) {
  return !SAFE_METHODS.has(String(method || 'get').toLowerCase())
}

export function readCookie(cookieString, name) {
  if (typeof cookieString !== 'string' || !cookieString) return null
  for (const part of cookieString.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    if (part.slice(0, index).trim() === name) {
      const value = part.slice(index + 1).trim()
      return value || null
    }
  }
  return null
}

// Headers to add to an outgoing request (only mutations carry the token).
export function csrfHeaders(method, cookieString) {
  if (!isMutation(method)) return {}
  const token = readCookie(cookieString, CSRF_COOKIE)
  return token ? { [CSRF_HEADER]: token } : {}
}

// Codes whose response means "refresh the guest session before the user's
// next action". The failed action itself is not repeated.
export const SESSION_REFRESH_CODES = new Set(['GUEST_SESSION_REFRESHED', 'CSRF_FAILED'])

const DEFAULTS = {
  401: 'Your guest session has expired. Reload the page to continue exploring.',
  403: 'This action is not available to your guest session.',
  413: 'The request is larger than this lab accepts.',
  429: "You're moving faster than the lab can keep up. Please wait a moment and try again.",
  503: 'The lab is busy right now. Please try again in a few seconds.',
}

// Friendly text for statuses that may arrive without a backend message
// (for example a hosting platform's own 429 or 503 page).
export function friendlyStatusMessage(status) {
  return DEFAULTS[status] || null
}

export function needsSessionRefresh(status, code) {
  return status === 401 || (status === 403 && SESSION_REFRESH_CODES.has(code))
}
