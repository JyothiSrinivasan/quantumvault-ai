import { apiClient } from './index'

export const tlsApi = {

  async getExperiments() {
    const response = await apiClient.get(
      '/crypto/tls/experiments'
    )

    return response.data
  },

  async runExperiment(
    experiment,
    authentication = 'rsa'
  ) {
    const response = await apiClient.post(
      '/crypto/tls/experiment',
      {
        experiment,
        authentication,
      }
    )

    return response.data
  },

}