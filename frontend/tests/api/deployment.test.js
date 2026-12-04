// Step 35A: same-origin API base, public-demo disclosure, disabled-model status.
// Run: node --test tests/api/deployment.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { LOCAL_BACKEND_URL, resolveBackendUrl } from '../../src/api/apiConfig.js'
import { deploymentNotice } from '../../src/api/deploymentNotice.js'
import { OLLAMA_META, ollamaView, parseHealth } from '../../src/components/Dashboard/dashboardModel.js'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('backend URL: local default, same-origin /api, trailing slashes removed', () => {
  assert.equal(resolveBackendUrl(undefined), LOCAL_BACKEND_URL)
  assert.equal(resolveBackendUrl(''), 'http://localhost:8000')
  assert.equal(resolveBackendUrl('  '), 'http://localhost:8000')
  assert.equal(resolveBackendUrl('/api'), '/api')
  assert.equal(resolveBackendUrl('/api/'), '/api')
  assert.equal(resolveBackendUrl('https://example.test/api//'), 'https://example.test/api')
})

test('API client and report downloads share one base URL', () => {
  const client = read('../../src/api/index.js')
  const reports = read('../../src/api/reportsApi.js')
  assert.match(client, /export const BACKEND_URL = resolveBackendUrl\(import\.meta\.env\.VITE_BACKEND_URL\)/)
  assert.match(client, /baseURL: BACKEND_URL/)
  assert.match(reports, /const BASE = BACKEND_URL/)
  assert.doesNotMatch(reports, /localhost:8000/)
})

const PUBLIC_SESSION = { access: 'GUEST', public_deployment: true, evidence_may_reset: true, live_model_enabled: false }

test('public demo notice discloses temporary storage and the deterministic agents', () => {
  const notice = deploymentNotice(PUBLIC_SESSION, '/')
  assert.ok(notice)
  assert.equal(notice.lines.length, 2)
  assert.match(notice.lines[0], /temporary storage/)
  assert.match(notice.lines[0], /reset when the server restarts/)
  assert.match(notice.lines[1], /deterministic/)
  assert.match(notice.lines[1], /No live AI model runs on this server/)
  // Never claims live cloud inference.
  assert.doesNotMatch(notice.lines.join(' '), /live (cloud )?LLM analysis (is|runs) (here|on this server)/i)
})

test('notice is absent locally, before the session loads and on the frozen cinematic route', () => {
  assert.equal(deploymentNotice({ evidence_may_reset: false, live_model_enabled: true }, '/'), null)
  assert.equal(deploymentNotice(null, '/'), null)
  assert.equal(deploymentNotice(PUBLIC_SESSION, '/experience'), null)
  assert.equal(deploymentNotice(PUBLIC_SESSION, '/experience/chapter'), null)
  assert.ok(deploymentNotice(PUBLIC_SESSION, '/experiences-lab'))
  assert.ok(deploymentNotice(PUBLIC_SESSION, '/reports'))
})

test('notice component is mounted once, dismissible and outside the routes', () => {
  const main = read('../../src/main.jsx')
  assert.equal(main.match(/<DeploymentNotice \/>/g)?.length, 1)
  assert.ok(main.indexOf('<DeploymentNotice />') < main.indexOf('<Routes>'))
  const component = read('../../src/components/DeploymentNotice.jsx')
  assert.match(component, /aria-label="Dismiss this notice"/)
  assert.match(component, /role="note"/)
  assert.match(component, /sessionStorage/)
})

test('a disabled live model is shown as disabled, not as an outage', () => {
  const view = ollamaView({ status: 'ok', ollama: { state: 'DISABLED', reachable: false, inference_verified: false } })
  assert.equal(view.state, 'DISABLED')
  assert.equal(view.label, OLLAMA_META.DISABLED.label)
  assert.equal(view.tone, 'neutral')
  assert.match(view.label, /deterministic rules/)
  assert.equal(view.inferenceVerified, false)

  // Unchanged behaviour for a real outage.
  const down = ollamaView({ ollama: { state: 'UNREACHABLE', reachable: false } })
  assert.equal(down.state, 'UNREACHABLE')
  assert.equal(down.tone, 'bad')

  const health = parseHealth({ status: 'ok', python_version: '3.13.7', ollama: { state: 'DISABLED', reachable: false } })
  assert.equal(health.ok, true)
  assert.equal(health.ollama.state, 'DISABLED')
})
