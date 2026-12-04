/**
 * QuantumVault AI — Harvest-Now-Decrypt-Later simulation model (pure logic,
 * Step 30B). No React and no Three.js imports.
 *
 * What is REAL: the TLS session classification, loaded by the backend from
 * the audit record of a real TLS experiment.
 * What is HYPOTHETICAL: the recording adversary (the "Quantum Ghost") and
 * the year a cryptographically relevant quantum computer might exist. No
 * traffic is captured and no decryption of any kind is performed.
 *
 * The browser keeps a mirror of the backend's deterministic rules for two
 * purposes only:
 *   - a clearly labelled PREVIEW while the user moves the sliders, before
 *     the backend assessment is requested;
 *   - an independent consistency check of the backend's classification.
 * The displayed assessment always comes from the validated backend response.
 */

import { annotateRetryEvents, performedRetries } from '../agentMetrics.js'

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isString = (v) => typeof v === 'string'
const isInt = (v) => Number.isInteger(v)
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const HORIZON_RANGE = Object.freeze({ min: 5, max: 40 })
export const MIGRATION_RANGE = Object.freeze({ min: 0, max: 15 })

export const SENSITIVITY = ['LOW', 'MODERATE', 'HIGH', 'CRITICAL']
export const KEY_ESTABLISHMENT = ['CLASSICAL', 'HYBRID', 'NOT_VERIFIED']

export const EXPOSURE = Object.freeze({
  EXPOSED_BEFORE_EXPIRY: {
    label: 'Exposed before expiry',
    tone: 'bad',
    text: 'Traffic harvested today (hypothetically) would still be confidential when the assumed quantum computer arrives (x > z).',
  },
  EXPIRES_BEFORE_HORIZON: {
    // Enum name kept for compatibility; the condition is x <= z, so the
    // confidentiality requirement ends no later than (possibly exactly at)
    // the horizon.
    label: 'Expires by the horizon',
    tone: 'ok',
    text: 'The confidentiality requirement ends no later than the assumed horizon (x ≤ z).',
  },
  MITIGATED_BY_HYBRID: {
    label: 'Mitigated by hybrid',
    tone: 'violet',
    text: 'Also protected by ML-KEM-768, under current assumptions. A mitigation, not a guarantee.',
  },
  NO_SESSION_ESTABLISHED: {
    label: 'No session established',
    tone: 'muted',
    text: 'The connection was rejected, so there is no application traffic to harvest.',
  },
})

export const URGENCY = Object.freeze({
  IMMEDIATE: { label: 'Immediate', tone: 'bad' },
  SHORT_TERM: { label: 'Short term', tone: 'warn' },
  LONG_TERM: { label: 'Long term', tone: 'ok' },
  INSUFFICIENT_EVIDENCE: { label: 'Insufficient evidence', tone: 'muted' },
})

export const MOSCA = Object.freeze({
  AT_RISK: { label: 'At risk', tone: 'warn' },
  NOT_AT_RISK: { label: 'Not at risk', tone: 'ok' },
})

export const ANALYST_MODES = Object.freeze({
  LIVE_LOCAL_LLM: {
    label: 'Live local LLM',
    tone: 'cyan',
    text: 'The local model produced the classification and it passed validation against the deterministic rules.',
  },
  DETERMINISTIC_FALLBACK: {
    label: 'Deterministic fallback',
    tone: 'amber',
    text: 'The model output was rejected or unavailable. The deterministic rules produced the classification.',
  },
  SECURITY_BLOCK: {
    label: 'Security block',
    tone: 'red',
    text: 'A guardrail blocked the request before the model was called.',
  },
  SAFE_FAILURE: {
    label: 'Safe failure',
    tone: 'red',
    text: 'Neither the model nor the fallback produced a validated result.',
  },
  RULES_ONLY: {
    label: 'Rules only',
    tone: 'gray',
    text: 'The LLM was not requested. The deterministic rules produced the classification.',
  },
})

// Step 37: the LLM was requested, but live inference is disabled on this
// deployment (backend model_inference = DISABLED_BY_DEPLOYMENT): no model
// call was attempted. Distinct from a fallback after a rejected model output.
export const ANALYST_DISABLED = Object.freeze({
  label: 'Deterministic analysis — live model disabled on this deployment',
  tone: 'gray',
  text: 'No live model inference was attempted. Validated deterministic rules produced this analysis from recorded evidence.',
})

export function analystModeMeta(analyst) {
  if (analyst?.mode === 'DETERMINISTIC_FALLBACK' && analyst?.model_inference === 'DISABLED_BY_DEPLOYMENT') {
    return ANALYST_DISABLED
  }
  return ANALYST_MODES[analyst?.mode] || null
}

export const LIVE_MODEL_UNAVAILABLE_NOTE =
  'Live local LLM analysis is not available on this deployment. It runs when QuantumVault AI is ' +
  'started locally with Ollama. The deterministic rules produce the same validated classification.'

/** Analyst choice for a new assessment: rules only when live inference is off. */
export function defaultAnalyst(liveModelEnabled) {
  return liveModelEnabled === false ? 'rules' : 'llm'
}

const TIMELINE_KINDS = ['EVIDENCE', 'HYPOTHETICAL', 'PARAMETER', 'NOT_APPLICABLE']
const TIMELINE_IDS = [
  'today_session', 'harvest', 'migration_done', 'confidentiality_ends',
  'migration_window_expires', 'crqc', 'outcome',
]

// ─── Rules mirror (must match backend/app/services/hndl_engine.assess) ────────

export function assessRules(keyEstablishment, profile, horizon, migration) {
  const x = profile.confidentiality_years
  const mosca = x + migration > horizon ? 'AT_RISK' : 'NOT_AT_RISK'
  let exposure
  let urgency
  if (keyEstablishment === 'NOT_VERIFIED') {
    exposure = 'NO_SESSION_ESTABLISHED'
    urgency = 'INSUFFICIENT_EVIDENCE'
  } else if (keyEstablishment === 'HYBRID') {
    exposure = 'MITIGATED_BY_HYBRID'
    urgency = 'LONG_TERM'
  } else if (x > horizon) {
    exposure = 'EXPOSED_BEFORE_EXPIRY'
    urgency = profile.sensitivity === 'HIGH' || profile.sensitivity === 'CRITICAL' ? 'IMMEDIATE' : 'SHORT_TERM'
  } else {
    exposure = 'EXPIRES_BEFORE_HORIZON'
    urgency = mosca === 'AT_RISK' ? 'SHORT_TERM' : 'LONG_TERM'
  }
  return {
    harvest_exposure: exposure,
    migration_urgency: urgency,
    mosca_condition: mosca,
    sensitivity: profile.sensitivity,
  }
}

const sameClassification = (a, b) =>
  isObject(a) && isObject(b) &&
  ['harvest_exposure', 'migration_urgency', 'mosca_condition', 'sensitivity']
    .every((k) => a[k] === b[k]) &&
  Object.keys(a).length === 4

// ─── Validation ───────────────────────────────────────────────────────────────

export function validateProfiles(raw) {
  const errors = []
  if (!isObject(raw) || !Array.isArray(raw.profiles)) {
    return { ok: false, errors: ['The profile catalogue is not recognised.'], profiles: [] }
  }
  const profiles = raw.profiles.filter((p) =>
    isObject(p) && isString(p.id) && isString(p.label) &&
    SENSITIVITY.includes(p.sensitivity) &&
    isInt(p.confidentiality_years) && p.confidentiality_years >= 0 && p.confidentiality_years <= 100
  )
  if (profiles.length !== raw.profiles.length || profiles.length === 0) {
    errors.push('Some data profiles are invalid.')
  }
  if (raw.mode !== 'EDUCATIONAL_SIMULATION') errors.push('The catalogue is not marked as a simulation.')
  return { ok: errors.length === 0, errors, profiles }
}

/**
 * Validate an HNDL response against the request that produced it.
 * `requested` = { tlsAuditLogId, profileId, horizon, migration, analyst }.
 */
export function validateHndl(raw, requested) {
  const errors = []
  if (!isObject(raw)) return { ok: false, errors: ['The response is not an object.'] }

  if (raw.status !== 'SUCCESS') errors.push('The simulation did not succeed.')
  if (raw.mode !== 'EDUCATIONAL_SIMULATION') errors.push('The response is not marked as an educational simulation.')
  if (!isString(raw.disclaimer) || !/hypothetical/i.test(raw.disclaimer)) errors.push('Missing simulation disclaimer.')
  if (!isString(raw.audit_log_id) || !UUID_RE.test(raw.audit_log_id)) errors.push('Missing or invalid audit reference.')

  const tls = raw.tls_evidence
  if (!isObject(tls)) {
    errors.push('Missing TLS evidence.')
  } else {
    if (requested && tls.audit_log_id !== requested.tlsAuditLogId) errors.push('The evidence is for a different TLS experiment.')
    if (!KEY_ESTABLISHMENT.includes(tls.key_establishment)) errors.push('Unknown key establishment.')
    if (typeof tls.session_established !== 'boolean') errors.push('Missing session flag.')
    else if (tls.session_established !== (tls.key_establishment !== 'NOT_VERIFIED')) {
      errors.push('Session flag contradicts the key establishment.')
    }
  }

  const params = raw.parameters
  const profile = params?.data_profile
  if (!isObject(params) || !isObject(profile) || !SENSITIVITY.includes(profile.sensitivity) ||
      !isInt(profile.confidentiality_years)) {
    errors.push('Missing simulation parameters.')
  } else if (requested && (
    profile.id !== requested.profileId ||
    params.quantum_horizon_years !== requested.horizon ||
    params.migration_years !== requested.migration
  )) {
    errors.push('The parameters differ from the request.')
  }

  const c = raw.classification
  if (!isObject(c) || !(c.harvest_exposure in EXPOSURE) || !(c.migration_urgency in URGENCY) ||
      !(c.mosca_condition in MOSCA) || !SENSITIVITY.includes(c.sensitivity)) {
    errors.push('Invalid classification.')
  }

  if (errors.length) return { ok: false, errors }

  // Independent check: the backend's classification must equal the rules.
  const expected = assessRules(tls.key_establishment, profile, params.quantum_horizon_years, params.migration_years)
  if (!sameClassification(c, expected)) errors.push('The classification is inconsistent with the published rules.')

  // Timeline: known points, sorted, and NO harvesting for a rejected session.
  if (!Array.isArray(raw.timeline) || raw.timeline.length < 3) {
    errors.push('Missing timeline.')
  } else {
    let last = -Infinity
    for (const p of raw.timeline) {
      if (!isObject(p) || !TIMELINE_IDS.includes(p.id) || !TIMELINE_KINDS.includes(p.kind) ||
          !isInt(p.year) || !isString(p.label) || !isString(p.detail)) {
        errors.push('Invalid timeline point.')
        break
      }
      if (p.year < last) { errors.push('Timeline is not in order.'); break }
      last = p.year
    }
    const harvest = raw.timeline.find((p) => p?.id === 'harvest')
    if (!harvest) errors.push('Missing harvest point.')
    else if (tls.key_establishment === 'NOT_VERIFIED' && harvest.kind !== 'NOT_APPLICABLE') {
      errors.push('A rejected connection must not show harvested ciphertext.')
    } else if (tls.key_establishment !== 'NOT_VERIFIED' && harvest.kind !== 'HYPOTHETICAL') {
      errors.push('The harvest must be labelled hypothetical.')
    }
  }

  if (!Array.isArray(raw.commentary) || raw.commentary.length === 0 || !raw.commentary.every(isString)) {
    errors.push('Missing commentary.')
  }

  // Comparison: exactly one CLASSICAL and one HYBRID rule row.
  if (!Array.isArray(raw.comparison) || raw.comparison.length !== 2) {
    errors.push('Missing comparison.')
  } else {
    for (const row of raw.comparison) {
      if (!isObject(row) || !['CLASSICAL', 'HYBRID'].includes(row.key_establishment)) {
        errors.push('Invalid comparison row.')
        continue
      }
      if (row.from_your_experiment !== (row.key_establishment === tls.key_establishment)) {
        errors.push('Comparison provenance is inconsistent.')
      }
      const rule = assessRules(row.key_establishment, profile, params.quantum_horizon_years, params.migration_years)
      if (row.harvest_exposure !== rule.harvest_exposure || row.migration_urgency !== rule.migration_urgency) {
        errors.push('Comparison row disagrees with the rules.')
      }
    }
  }

  // Analyst: mode must be known; a produced output must equal the classification.
  const a = raw.threat_analyst
  if (!isObject(a) || !(a.mode in ANALYST_MODES)) {
    errors.push('Unknown Threat Analyst mode.')
  } else {
    if (a.mode === 'RULES_ONLY' && requested && requested.analyst !== 'rules') errors.push('Analyst mode disagrees with the request.')
    if (a.mode !== 'RULES_ONLY' && requested && requested.analyst !== 'llm') errors.push('Analyst mode disagrees with the request.')
    if ((a.mode === 'LIVE_LOCAL_LLM' || a.mode === 'DETERMINISTIC_FALLBACK') && !sameClassification(a.output, c)) {
      errors.push('The analyst output differs from the classification.')
    }
    if (!Array.isArray(a.security_events)) errors.push('Missing guardrail events.')
  }

  return { ok: errors.length === 0, errors }
}

// ─── Derived views ────────────────────────────────────────────────────────────

/**
 * Summary of the analyst's guardrail trail (counts and an ordered list).
 * Retries are the retries actually performed (attempts - 1); the final
 * CORRECTIVE_RETRY event of an exhausted run is marked limitReached.
 */
export function analystSummary(analyst) {
  const events = Array.isArray(analyst?.security_events) ? analyst.security_events : []
  const attempts = isInt(analyst?.attempts) ? analyst.attempts : 0
  return {
    mode: analystModeMeta(analyst),
    liveModelDisabled: analyst?.model_inference === 'DISABLED_BY_DEPLOYMENT',
    attempts,
    blocked: events.filter((e) => e?.decision === 'BLOCKED').length,
    retries: performedRetries({ attempts, events }),
    fallbackUsed: events.some((e) => e?.stage === 'FALLBACK'),
    events: annotateRetryEvents(events).map((e, i) => ({
      i,
      stage: String(e?.stage ?? ''),
      decision: String(e?.decision ?? ''),
      reason: String(e?.reason ?? ''),
      limitReached: e.limitReached === true,
    })),
  }
}

/** Parameters used by the timeline (from a response or a preview). */
export function scenario(keyEstablishment, profile, horizon, migration) {
  const x = profile.confidentiality_years
  return {
    keyEstablishment,
    x,
    y: migration,
    z: horizon,
    sessionEstablished: keyEstablishment !== 'NOT_VERIFIED',
    endYear: Math.max(horizon, x, x + migration) + 4,
  }
}

/** Timeline markers derived locally (used in preview mode). */
export function previewMarkers(s) {
  const marks = [
    s.sessionEstablished
      ? { id: 'today_session', year: 0, label: 'Today: lab TLS session', kind: 'EVIDENCE' }
      : { id: 'today_session', year: 0, label: 'Today: lab TLS connection rejected', kind: 'EVIDENCE' },
    s.sessionEstablished
      ? { id: 'harvest', year: 0, label: 'Hypothetical: ciphertext harvested', kind: 'HYPOTHETICAL' }
      : { id: 'harvest', year: 0, label: 'Harvest not applicable', kind: 'NOT_APPLICABLE' },
    { id: 'migration_done', year: s.y, label: 'Migration complete', kind: 'PARAMETER' },
    { id: 'confidentiality_ends', year: s.x, label: 'Confidentiality ends', kind: 'PARAMETER' },
    { id: 'migration_window_expires', year: s.x + s.y, label: 'Last classical traffic expires', kind: 'PARAMETER' },
    { id: 'crqc', year: s.z, label: 'Hypothetical CRQC', kind: 'HYPOTHETICAL' },
  ]
  return marks.sort((a, b) => a.year - b.year || TIMELINE_IDS.indexOf(a.id) - TIMELINE_IDS.indexOf(b.id))
}

/**
 * Phase of the simulated story at a year on the timeline. Drives the 3D
 * scene and the caption. A rejected session never harvests.
 */
export function phaseAt(s, classification, year) {
  if (!s.sessionEstablished) {
    return year >= s.z ? 'nothing_recorded_horizon' : 'nothing_to_record'
  }
  if (year < 0.6) return 'harvest'
  if (year < s.z) return year >= s.x ? 'storage_expired' : 'storage'
  const exposure = classification?.harvest_exposure
  if (exposure === 'MITIGATED_BY_HYBRID') return 'horizon_shielded'
  if (exposure === 'EXPOSED_BEFORE_EXPIRY') return 'horizon_exposed'
  return 'horizon_expired'
}

// Terminology: "recorded" is reserved for the real lab TLS session and its
// audit record; the adversary's copies are "harvested" (hypothetical).
export const PHASE_CAPTIONS = Object.freeze({
  nothing_to_record: 'Recorded evidence: the lab connection was rejected before any application data was sent, so the hypothetical adversary has nothing to harvest.',
  nothing_recorded_horizon: 'Hypothetical horizon reached. Nothing could be harvested from the rejected connection, so there is nothing to attack.',
  harvest: 'Hypothetical harvesting: an adversary stores copies of the established session’s encrypted traffic to attack later. Simulated; nothing is captured.',
  storage: 'Hypothetical: years pass. The harvested ciphertext waits in storage while the data is still confidential.',
  storage_expired: 'Hypothetical: the confidentiality period has ended. Even if broken later, this data no longer needs to stay secret.',
  horizon_exposed: 'Hypothetical future outcome: a quantum computer arrives while the data is still confidential. The harvested X25519 exchange could become breakable. No decryption is shown or performed.',
  horizon_expired: 'Hypothetical future outcome: the assumed quantum computer arrives when or after the confidentiality requirement ends, so harvesting gained the adversary little.',
  horizon_shielded: 'Hypothetical future outcome: the recorded session also used ML-KEM-768, designed to resist known quantum attacks under current assumptions. A mitigation, not a guarantee.',
})

/**
 * Provenance of each story phase, shown next to the caption:
 *   EVIDENCE      what the recorded TLS experiment showed
 *   HARVEST       hypothetical harvesting and storage of copies
 *   FUTURE        hypothetical future outcome at the assumed horizon
 */
export const PHASE_PROVENANCE = Object.freeze({
  idle: null,
  nothing_to_record: 'EVIDENCE',
  nothing_recorded_horizon: 'FUTURE',
  harvest: 'HARVEST',
  storage: 'HARVEST',
  storage_expired: 'HARVEST',
  horizon_exposed: 'FUTURE',
  horizon_expired: 'FUTURE',
  horizon_shielded: 'FUTURE',
})

export function phaseProvenance(phase) {
  return PHASE_PROVENANCE[phase] ?? null
}

/**
 * State for the Quantum Ghost scene at a given year. Every value is derived
 * from the validated classification and the year cursor.
 */
export function ghostState(s, classification, year) {
  const phase = phaseAt(s, classification, year)
  const harvesting = phase === 'harvest'
  const stored = s.sessionEstablished ? Math.min(1, Math.max(0, year / 0.6)) : 0
  const confidential = s.sessionEstablished && year < s.x
  return {
    phase,
    caption: PHASE_CAPTIONS[phase],
    harvesting,
    trafficFlowing: s.sessionEstablished,
    rejected: !s.sessionEstablished,
    hybrid: s.keyEstablishment === 'HYBRID',
    storedFraction: stored,
    confidential,
    atRisk: phase === 'horizon_exposed',
    shielded: phase === 'horizon_shielded',
    horizonReached: year >= s.z,
    // Ghost presence ramps up toward the horizon (purely narrative).
    intensity: Math.min(1, 0.35 + 0.65 * Math.min(1, year / Math.max(s.z, 1))),
  }
}

/**
 * Optional Ghost layer on the Network Visualizer. It harvests only while a
 * VERIFIED connection's encrypted application-data stage plays. Any other
 * verdict (rejection, unexpected or incomplete evidence) is dormant and
 * never harvests. Returns null when the layer is off.
 */
export function networkGhost({ enabled, verdict, stageId }) {
  if (!enabled) return null
  const verified = verdict === 'VERIFIED_CONNECTION'
  return {
    harvesting: verified && stageId === 'data',
    rejected: Boolean(verdict) && !verified,
  }
}

/**
 * Look of the stored-ciphertext archive. A rejected session never has
 * anything stored. A hybrid session's recording was protected by ML-KEM-768
 * from the start, so its lattice layer is shown as soon as shards exist.
 */
export function archiveLook(g) {
  if (!g.trafficFlowing || g.storedFraction === 0) return 'empty'
  if (g.hybrid) return 'shielded'
  if (g.atRisk) return 'atRisk'
  return g.confidential ? 'confidential' : 'expired'
}

/**
 * Story clock: the "present" (harvest) segment plays slowly so it can be
 * seen, then years pass faster. Returns years per second.
 */
export function yearRate(year) {
  return year < 1 ? 0.3 : 2.4
}

/**
 * Today's-harvest comparison of confidentiality (x) and horizon (z), with
 * the x = z boundary stated explicitly (not exposed: the requirement ends
 * as the horizon is reached).
 */
export function confidentialityComparison(s) {
  if (s.x > s.z) return { relation: '>', exposed: true, text: `x = ${s.x} > z = ${s.z}` }
  if (s.x === s.z) {
    return {
      relation: '=',
      exposed: false,
      text: `x = z = ${s.z} · boundary: the requirement ends as the horizon is reached, treated as not exposed`,
    }
  }
  return { relation: '<', exposed: false, text: `x = ${s.x} < z = ${s.z}` }
}

/** Mosca's inequality, written out with the actual numbers. */
export function moscaText(s) {
  const holds = s.x + s.y > s.z
  return {
    holds,
    expression: `${s.x} + ${s.y} ${holds ? '>' : '≤'} ${s.z}`,
    sentence: holds
      ? `Traffic sent at the end of migration must stay confidential until year ${s.x + s.y}, after the assumed horizon of ${s.z} years.`
      : `Traffic sent at the end of migration stops being confidential in year ${s.x + s.y}, no later than the assumed horizon of ${s.z} years.`,
  }
}
