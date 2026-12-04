import axios from 'axios'

import {
  csrfHeaders,
  friendlyStatusMessage,
  needsSessionRefresh,
} from './guestSession'

import { resolveBackendUrl } from './apiConfig'

// Step 35A: '/api' in the public single-origin build, localhost:8000 locally.
export const BACKEND_URL = resolveBackendUrl(import.meta.env.VITE_BACKEND_URL)

export const apiClient = axios.create({
  baseURL: BACKEND_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 60000,
  // Step 34B.1: send the signed guest cookie with every API request.
  withCredentials: true,
})

// Step 34B.1: state-changing requests echo the readable CSRF cookie.
apiClient.interceptors.request.use((config) => {
  const cookies = typeof document !== 'undefined' ? document.cookie : ''
  const extra = csrfHeaders(config.method, cookies)
  for (const [name, value] of Object.entries(extra)) {
    config.headers[name] = value
  }
  return config
})

// Step 34B.1: establish the guest session once (a safe GET). Called on page
// load and again after the backend reports a new or expired session.
let guestSessionPromise = null

export function ensureGuestSession({ refresh = false } = {}) {
  if (refresh || !guestSessionPromise) {
    guestSessionPromise = apiClient
      .get('/visitor/session')
      .then(r => r.data)
      .catch(() => {
        guestSessionPromise = null
        return null
      })
  }
  return guestSessionPromise
}

apiClient.interceptors.response.use(

  (response) => response,

  (error) => {

    const data = error.response?.data
    const detail = data?.detail
    const status = error.response?.status

    let message

    if (error.code === 'ECONNABORTED' ||
        error.code === 'ETIMEDOUT') {

      message = 'The request timed out. Please try again.'

    } else if (!error.response) {

      message =
        'Backend unavailable or network request failed. ' +
        'Check the QuantumVault AI backend connection.'

    } else if (typeof detail === 'string') {

      message = detail

    } else if (Array.isArray(detail)) {

      message = detail
        .map(item => item.msg || 'Invalid input')
        .join('; ')

    } else if (detail && typeof detail === 'object') {

      message =
        detail.reason ||
        detail.error ||
        detail.message ||
        'The backend rejected the request.'

    } else {

      message =
        data?.error ||
        friendlyStatusMessage(status) ||
        error.message ||
        'Unknown error'
    }

    const apiError = new Error(
      typeof message === 'string'
        ? message
        : 'The backend rejected the request.'
    )

    apiError.status = status

    // Step 34B.1: guest-session / abuse-limit code (e.g. RATE_LIMITED).
    if (data && typeof data.code === 'string') {
      apiError.code = data.code
    }

    // Structured detail (e.g. a failed investigation's recorded step log).
    if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
      apiError.detail = detail
    }

    // A new or expired guest session: refresh it for the user's next action.
    // The failed request is never retried automatically.
    if (needsSessionRefresh(status, apiError.code)) {
      ensureGuestSession({ refresh: true })
    }

    return Promise.reject(apiError)
  }
)
