/**
 * QuantumVault AI — dashboard data hook (Step 32). Read-only.
 *
 * Each endpoint is fetched independently, so one failure never hides the
 * others. A latest-request-wins guard per resource discards replies that
 * arrive after a newer refresh or after unmount.
 *
 * Refresh policy: everything loads once; "Refresh" reloads on demand.
 * /health alone re-checks every 60 s while the tab is visible (the backend
 * caches its Ollama probe for 45 s, so this never polls Ollama faster).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { dashboardApi, EVENT_WINDOW } from '../../api/dashboardApi'
import { createLatestGuard } from '../Reports/reportModel.js'

const HEALTH_INTERVAL_MS = 60000

const LOADING = { status: 'loading', data: null, error: null, at: null }

function makeLoaders(sessionId) {
  const loaders = {
    health: () => dashboardApi.health(),
    summary: () => dashboardApi.summary(),
    reportEvents: () => dashboardApi.eventsByType('WORKFLOW_REPORT_COMPLETED', EVENT_WINDOW),
    decisionEvents: () => dashboardApi.eventsByType('HUMAN_MIGRATION_DECISION', EVENT_WINDOW),
    agentEvents: () => dashboardApi.eventsByType('AGENT_EXECUTION', EVENT_WINDOW),
    suiteEvents: () => dashboardApi.eventsByType('ADVERSARIAL_SECURITY_TEST', 1),
    tests: () => dashboardApi.securityTests(EVENT_WINDOW),
    permissions: () => dashboardApi.permissions(),
    reports: () => dashboardApi.reports(EVENT_WINDOW),
  }
  if (sessionId) {
    loaders.session = () => dashboardApi.session(sessionId)
    loaders.sessionEvents = () => dashboardApi.sessionEvents(sessionId, EVENT_WINDOW)
  }
  return loaders
}

export function useDashboardData(sessionId) {
  const loaders = useMemo(() => makeLoaders(sessionId), [sessionId])
  const keys = useMemo(() => Object.keys(loaders), [loaders])
  const [state, setState] = useState(() => Object.fromEntries(keys.map((k) => [k, LOADING])))
  const guards = useRef({})

  const guardFor = (key) => {
    if (!guards.current[key]) guards.current[key] = createLatestGuard()
    return guards.current[key]
  }

  const load = useCallback((key) => {
    const guard = guardFor(key)
    const token = guard.next()
    setState((s) => ({ ...s, [key]: { ...LOADING, data: s[key]?.data ?? null } }))
    loaders[key]()
      .then((data) => {
        if (!guard.isCurrent(token)) return
        setState((s) => ({ ...s, [key]: { status: 'ok', data, error: null, at: new Date().toISOString() } }))
      })
      .catch((error) => {
        if (!guard.isCurrent(token)) return
        setState((s) => ({
          ...s,
          [key]: { status: 'error', data: null, error: { message: error?.message || 'Request failed.', status: error?.status ?? null }, at: new Date().toISOString() },
        }))
      })
  }, [loaders])

  const refresh = useCallback(() => { keys.forEach(load) }, [keys, load])

  useEffect(() => {
    // Drop resources of a previous session.
    setState((s) => Object.fromEntries(keys.map((k) => [k, s[k] && !k.startsWith('session') ? s[k] : LOADING])))
    refresh()
    const current = guards.current
    return () => { Object.values(current).forEach((g) => g.invalidate()) }
  }, [keys, refresh])

  // Visibility-aware /health re-check.
  useEffect(() => {
    let timer = 0
    const schedule = () => {
      clearInterval(timer)
      if (!document.hidden) timer = setInterval(() => load('health'), HEALTH_INTERVAL_MS)
    }
    const onVisibility = () => {
      if (!document.hidden) load('health')
      schedule()
    }
    schedule()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [load])

  const loading = keys.some((k) => state[k]?.status === 'loading')
  return { resources: state, refresh, loading }
}
