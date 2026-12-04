/**
 * QuantumVault AI — HNDL exposure chamber model (pure; Step 32B).
 *
 * Draws the three quantities of the hypothetical scenario on one time axis:
 *   x  how long the data must stay confidential (synthetic data profile)
 *   y  how long the organisation needs to migrate (assumption)
 *   z  when a cryptographically relevant quantum computer might exist
 *      (assumption, never a prediction)
 * and the state of the hypothetical archive of harvested ciphertext:
 *   - rejected TLS session: nothing exists to harvest (no capsules);
 *   - classical session: sealed capsules; those still confidential after z
 *     are marked "hypothetically exposed";
 *   - hybrid session: capsules wrapped by the ML-KEM-768 lattice layer
 *     ("mitigated under current assumptions", not a guarantee).
 * The recorded part is only the TLS classification; everything else is
 * hypothetical and labelled so.
 */

const finite = (v) => Number.isFinite(v)

export const CAPSULES = 6

export function exposureView({ x, y, z, sessionEstablished, keyEstablishment, exposure = null }) {
  if (![x, y, z].every(finite) || x < 0 || y < 0 || z <= 0) return { valid: false }
  const span = Math.max(x + y, z) * 1.15 + 1
  const pct = (v) => Math.min(100, (v / span) * 100)
  const outlives = x > z // today's harvested traffic still confidential at z
  const mosca = x + y > z // last classical traffic (end of migration) outlives z
  let archive
  if (!sessionEstablished || keyEstablishment === 'NOT_VERIFIED') archive = 'none'
  else if (keyEstablishment === 'HYBRID') archive = 'lattice'
  else archive = 'sealed'

  // Capsules harvested at evenly spaced times across the migration window;
  // a capsule is exposed (hypothetically) if harvested at t and t + x > z.
  const capsules = archive === 'none' ? [] : Array.from({ length: CAPSULES }, (_, i) => {
    const t = CAPSULES === 1 ? 0 : (y * i) / (CAPSULES - 1)
    const expires = t + x
    return {
      i,
      harvestedAt: t,
      expires,
      state: archive === 'lattice' ? 'mitigated' : expires > z ? 'exposed' : 'expired',
    }
  })

  return {
    valid: true,
    span,
    x, y, z,
    bars: {
      confidentiality: { from: 0, to: pct(x) },
      migration: { from: 0, to: pct(y) },
      lastClassical: { from: pct(y), to: pct(y + x) },
      horizon: pct(z),
      riskFrom: pct(z),
    },
    outlives,
    mosca,
    archive,
    capsules,
    exposedCount: capsules.filter((c) => c.state === 'exposed').length,
    exposure,
  }
}

export const ARCHIVE_TEXT = Object.freeze({
  none: 'Recorded evidence: the connection was rejected, so no application traffic existed to harvest.',
  sealed: 'Hypothetical archive of harvested classical (X25519) ciphertext. Capsules still confidential after the assumed horizon are marked exposed.',
  lattice: 'Hypothetical archive of hybrid (X25519MLKEM768) ciphertext: also protected by ML-KEM-768 under current assumptions. A mitigation, not a guarantee.',
})
