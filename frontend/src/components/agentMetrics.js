/**
 * QuantumVault AI — agent retry accounting (pure; shared by AI interfaces).
 *
 * BaseAgent makes up to MAX_RETRIES + 1 model attempts (3 by default). It
 * logs "CORRECTIVE_RETRY REQUIRED" after every failed validation, including
 * the final attempt, after which no retry happens and the deterministic
 * fallback runs. The number of retries actually performed is therefore
 * attempts - 1, never the number of CORRECTIVE_RETRY events.
 */

const isEvent = (e, stage, decision) =>
  e !== null && typeof e === 'object' && e.stage === stage && (!decision || e.decision === decision)

/**
 * Retries actually performed.
 * Priority: the attempts field, then attempt markers in the event list,
 * then a backend-provided retry_count (older records), then 0.
 */
export function performedRetries({ attempts, events, retryCount } = {}) {
  if (Number.isInteger(attempts) && attempts > 0) return attempts - 1
  if (Array.isArray(events)) {
    const started = events.filter((e) => isEvent(e, 'LLM_EXECUTION', 'STARTED')).length
    if (started > 0) return started - 1
  }
  return Number.isInteger(retryCount) && retryCount >= 0 ? retryCount : 0
}

/**
 * Annotate a guardrail trail: a CORRECTIVE_RETRY that is not followed by
 * another model attempt is marked limitReached (the retry was required but
 * the limit had been reached, so none was performed).
 */
export function annotateRetryEvents(events) {
  const list = Array.isArray(events) ? events : []
  return list.map((e, i) => {
    if (!isEvent(e, 'CORRECTIVE_RETRY')) return { ...e, limitReached: false }
    const followed = list.slice(i + 1).some((n) => isEvent(n, 'LLM_EXECUTION', 'STARTED'))
    return { ...e, limitReached: !followed }
  })
}
