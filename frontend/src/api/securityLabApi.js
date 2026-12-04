import { apiClient } from './index'

// Step 30A backend endpoints. Every call runs a real, self-contained
// laboratory experiment or an explicitly hypothetical simulation.
export const securityLabApi = {

  getCatalog: () =>
    apiClient.get('/crypto/security-experiments').then((r) => r.data),

  runReplay: () =>
    apiClient.post('/crypto/replay-demo').then((r) => r.data),

  runNonceReuse: (pairId) =>
    apiClient.post('/crypto/nonce-reuse-demo', { pair_id: pairId }).then((r) => r.data),

  runTamper: (target, byteIndex) =>
    apiClient.post('/crypto/tamper-demo', { target, byte_index: byteIndex }).then((r) => r.data),
}

export const hndlApi = {

  getProfiles: () =>
    apiClient.get('/agents/threat-analyst/hndl/profiles').then((r) => r.data),

  // The LLM path can take several model attempts, so allow more time than
  // the default client timeout.
  assess: ({ tlsAuditLogId, profileId, horizon, migration, analyst }) =>
    apiClient.post(
      '/agents/threat-analyst/hndl',
      {
        tls_audit_log_id: tlsAuditLogId,
        data_profile: profileId,
        quantum_horizon_years: horizon,
        migration_years: migration,
        analyst,
      },
      { timeout: 180000 }
    ).then((r) => r.data),
}
