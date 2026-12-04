/**
 * QuantumVault AI — experience persistence (pure; Step 33A).
 *
 * Two bounded, versioned records in localStorage:
 *   progress  presentation state only: chapter, visited scenes, and a
 *             validated migration session id (a UUID, revalidated against
 *             the backend before anything is shown from it).
 *   prefs     audio and caption preferences, kept separate from workflow
 *             state. First-time visitors: audio enabled, not muted, volume
 *             0.45, captions on. An explicit mute is remembered.
 * Never stored: keys, secrets, tokens, credentials or experiment data.
 * A stored chapter index never implies a completed migration.
 */

import { CHAPTERS } from './chapters.js'

export const PROGRESS_KEY = 'qv-experience-progress'
export const PREFS_KEY = 'qv-experience-prefs'
export const VERSION = 1
export const DEFAULT_VOLUME = 0.45

export const DEFAULT_PREFS = Object.freeze({ v: VERSION, audioEnabled: true, muted: false, volume: DEFAULT_VOLUME, captions: true, narration: true })

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

function readJson(storage, key) {
  try {
    const raw = storage?.getItem?.(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeJson(storage, key, value) {
  try { storage?.setItem?.(key, JSON.stringify(value)); return true } catch { return false }
}

/** Validate saved progress; anything malformed or from another version is discarded. */
export function sanitizeProgress(raw) {
  if (!isObject(raw) || raw.v !== VERSION) return null
  if (!Number.isInteger(raw.chapter) || raw.chapter < 0 || raw.chapter >= CHAPTERS.length) return null
  const visited = {}
  if (isObject(raw.visited)) {
    for (const c of CHAPTERS) {
      const s = raw.visited[c.id]
      if (Number.isInteger(s) && s >= 0 && s < c.scenes.length) visited[c.id] = s
    }
  }
  const uuid = (v) => (typeof v === 'string' && UUID_RE.test(v) ? v : null)
  const clean = { v: VERSION, chapter: raw.chapter, visited, sessionId: uuid(raw.sessionId) }
  // Audit references only (Step 33B continuity), stored only when valid; the evidence itself is reloaded or re-requested.
  // Step 33C: the HNDL simulation record and the canonical report id (references only).
  for (const key of ['discoveryAuditId', 'tlsAuditId', 'hndlAuditId', 'reportId']) {
    const id = uuid(raw[key])
    if (id) clean[key] = id
  }
  return clean
}

export function loadProgress(storage) { return sanitizeProgress(readJson(storage, PROGRESS_KEY)) }

/** Only presentation fields and a validated id are written. */
export function saveProgress(storage, { chapter, visited, sessionId = null, discoveryAuditId = null, tlsAuditId = null, hndlAuditId = null, reportId = null }) {
  const clean = sanitizeProgress({ v: VERSION, chapter, visited, sessionId, discoveryAuditId, tlsAuditId, hndlAuditId, reportId })
  return clean ? writeJson(storage, PROGRESS_KEY, clean) : false
}

export function clearProgress(storage) {
  try { storage?.removeItem?.(PROGRESS_KEY) } catch { /* ignore */ }
}

export function sanitizePrefs(raw) {
  if (!isObject(raw) || raw.v !== VERSION) return { ...DEFAULT_PREFS }
  const volume = typeof raw.volume === 'number' && Number.isFinite(raw.volume) ? Math.min(Math.max(raw.volume, 0), 1) : DEFAULT_VOLUME
  return {
    v: VERSION,
    audioEnabled: raw.audioEnabled !== false,
    muted: raw.muted === true,
    volume,
    captions: raw.captions !== false,
    narration: raw.narration !== false,
  }
}

export function loadPrefs(storage) { return sanitizePrefs(readJson(storage, PREFS_KEY)) }
export function savePrefs(storage, prefs) { return writeJson(storage, PREFS_KEY, sanitizePrefs({ ...prefs, v: VERSION })) }

/** Browser storage if usable (privacy modes may throw). */
export function browserStorage() {
  try {
    const s = window.localStorage
    s.setItem('__qv_probe__', '1')
    s.removeItem('__qv_probe__')
    return s
  } catch {
    return null
  }
}
