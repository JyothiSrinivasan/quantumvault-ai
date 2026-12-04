// Step 37: UNSUPPORTED experiments (pure, testable).
//
// The backend answers 503 with detail.outcome = "UNSUPPORTED" when this
// server's OpenSSL lacks a capability the experiment needs (Step 35A). Nothing
// was executed or recorded, and for a migration the human approval is still
// valid and unused. This is not a failed experiment and not a security
// rejection, so it is shown in its own words.

export function isUnsupported(err) {
  return err?.status === 503 && err?.detail?.outcome === 'UNSUPPORTED'
}

export function unsupportedMessage(err, { migration = false } = {}) {
  if (!isUnsupported(err)) return null
  const reason = typeof err.detail.reason === 'string' && err.detail.reason
    ? err.detail.reason
    : 'A required laboratory capability is not available on this server.'
  const consequence = migration
    ? 'Nothing was executed or recorded, and your approval is unchanged.'
    : 'Nothing was executed or recorded.'
  return `Unsupported on this server (not a security rejection): ${reason} ${consequence}`
}
