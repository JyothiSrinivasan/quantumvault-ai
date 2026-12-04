// Step 34B.1: guest session helpers. Run: node --test tests/api/guestSession.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import {
  CSRF_COOKIE,
  CSRF_HEADER,
  csrfHeaders,
  friendlyStatusMessage,
  isMutation,
  needsSessionRefresh,
  readCookie,
} from '../../src/api/guestSession.js'

test('reads the CSRF cookie by exact name', () => {
  const cookies = `other=1; ${CSRF_COOKIE}=abc_DEF-123; ${CSRF_COOKIE}x=wrong`
  assert.equal(readCookie(cookies, CSRF_COOKIE), 'abc_DEF-123')
  assert.equal(readCookie('', CSRF_COOKIE), null)
  assert.equal(readCookie(undefined, CSRF_COOKIE), null)
  assert.equal(readCookie(`${CSRF_COOKIE}x=wrong`, CSRF_COOKIE), null)
})

test('only state-changing requests carry the CSRF header', () => {
  const cookies = `${CSRF_COOKIE}=tok`
  for (const method of ['post', 'PUT', 'patch', 'delete']) {
    assert.equal(isMutation(method), true)
    assert.deepEqual(csrfHeaders(method, cookies), { [CSRF_HEADER]: 'tok' })
  }
  for (const method of ['get', 'HEAD', 'options', undefined]) {
    assert.equal(isMutation(method), false)
    assert.deepEqual(csrfHeaders(method, cookies), {})
  }
  // No cookie (local cross-site development): no header, no failure.
  assert.deepEqual(csrfHeaders('post', ''), {})
})

test('friendly messages for expired, unauthorized, oversized, limited and busy responses', () => {
  for (const status of [401, 403, 413, 429, 503]) {
    const message = friendlyStatusMessage(status)
    assert.equal(typeof message, 'string')
    assert.ok(message.length > 10)
    assert.doesNotMatch(message, /traceback|exception|stack/i)
  }
  assert.match(friendlyStatusMessage(503), /try again/i)
  assert.equal(friendlyStatusMessage(200), null)
})

test('session refresh only for new/expired guest sessions or failed CSRF', () => {
  assert.equal(needsSessionRefresh(403, 'GUEST_SESSION_REFRESHED'), true)
  assert.equal(needsSessionRefresh(403, 'CSRF_FAILED'), true)
  assert.equal(needsSessionRefresh(401, undefined), true)
  assert.equal(needsSessionRefresh(403, 'ORIGIN_REJECTED'), false)
  assert.equal(needsSessionRefresh(403, undefined), false)
  assert.equal(needsSessionRefresh(429, 'RATE_LIMITED'), false)
  assert.equal(needsSessionRefresh(503, 'SERVER_BUSY'), false)
})

test('API client: credentials on, no automatic retry, guest session on load', () => {
  const client = readFileSync(new URL('../../src/api/index.js', import.meta.url), 'utf8')
  assert.match(client, /withCredentials:\s*true/)
  assert.match(client, /\.get\('\/visitor\/session'\)/)
  // The error interceptor rejects; it never re-sends the original request.
  assert.doesNotMatch(client, /apiClient\(\s*error\.config|apiClient\.request\(\s*error\.config|axios\(\s*error\.config/)
  assert.doesNotMatch(client, /retry\s*:/i)

  const main = readFileSync(new URL('../../src/main.jsx', import.meta.url), 'utf8')
  assert.match(main, /ensureGuestSession\(\)/)

  const helpers = readFileSync(new URL('../../src/api/guestSession.js', import.meta.url), 'utf8')
  // No login, password or registration flow is introduced.
  assert.doesNotMatch(helpers, /\blogin\(|password\s*:|register\(/i)
})
