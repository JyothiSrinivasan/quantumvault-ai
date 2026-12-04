import { apiClient } from './index'

export const agentsApi = {

  // Integrated multi-agent investigation
  investigate: (
    tls_experiment = 'classical',
    authentication = 'rsa',
    timeout_seconds = 180
  ) =>
    apiClient.post(
      '/agents/investigate',
      {
        tls_experiment,
        authentication,
        timeout_seconds,
      },
      {
        timeout: (timeout_seconds + 20) * 1000,
      }
    ).then(r => r.data),

  // Available TLS experiments and authentication profiles
  getExperiments: () =>
    apiClient.get('/agents/experiments')
      .then(r => r.data),

  // Existing individual agent methods
  invokeCryptoAnalyst: (config, session_id) =>
    apiClient.post(
      '/agents/crypto-analyst/analyze',
      { config, session_id }
    ).then(r => r.data),

  invokeThreatAnalyst: (findings, session_id) =>
    apiClient.post(
      '/agents/threat-analyst/assess',
      { findings, session_id }
    ).then(r => r.data),

  invokePerformanceAnalyst: (benchmark_ids, session_id) =>
    apiClient.post(
      '/agents/performance-analyst/analyze',
      { benchmark_ids, session_id }
    ).then(r => r.data),

  invokeMigrationAdvisor: (all_agent_outputs, session_id) =>
    apiClient.post(
      '/agents/migration-advisor/recommend',
      { all_agent_outputs, session_id }
    ).then(r => r.data),

  getFallback: (agent_name) =>
    apiClient.get(`/agents/fallback/${agent_name}`)
      .then(r => r.data),

  getStatus: () =>
    apiClient.get('/agents/status')
      .then(r => r.data),
}