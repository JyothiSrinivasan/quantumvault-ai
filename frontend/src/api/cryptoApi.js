import { apiClient } from './index'

export const cryptoApi = {

  runExperiment: async (algorithm, message) => {
    const response = await apiClient.post(
      `/crypto/${algorithm}`,
      { message }
    )

    return response.data
  },

  benchmark: async (
    algorithm,
    iterations = 100,
    payloadBytes = 1024
  ) => {
    const response = await apiClient.post(
      '/crypto/benchmark',
      {
        algorithm,
        iterations,
        payload_bytes: payloadBytes
      }
    )

    return response.data
  },

  // Step 37: read-only. Uses the Performance Analyst's own selection policy
  // on this visitor's benchmark history.
  benchmarkReadiness: async () => {
    const response = await apiClient.get(
      '/crypto/benchmark/readiness'
    )

    return response.data
  },

  benchmarkHistory: async () => {
    const response = await apiClient.get(
      '/crypto/benchmark/history'
    )

    return response.data
  },

  tlsDemo: async (mode = 'classical') => {
    const response = await apiClient.post(
      '/crypto/tls/demo',
      { mode }
    )

    return response.data
  }

}