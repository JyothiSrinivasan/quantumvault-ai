/**
 * QuantumVault AI — narrative state model (pure; Step 33A).
 *
 * Scene playback inside a chapter reuses the shared playback reducer
 * (NetworkVisualizer/playback.js via usePlayback): play, pause, replay,
 * previous / next scene, speed. This module adds the chapter layer:
 * current chapter, visited scenes, chapter navigation, restart, and the
 * evidence gates.
 *
 * Safety rules:
 *   - Narrative state is presentation only. No action here (or in the
 *     shell) calls the backend; replaying replays presentation.
 *   - Narrative progress is separate from workflow progress. Visiting or
 *     skipping a gated scene never satisfies the gate: approval, evidence,
 *     risk acknowledgment and verification come only from backend records.
 */

import { CHAPTERS } from './chapters.js'

export const PROVENANCE = Object.freeze({
  FICTIONAL_NARRATIVE: { label: 'Fictional narrative', tone: 'magenta' },
  CONCEPTUAL: { label: 'Conceptual visualization', tone: 'neutral' },
  HYPOTHETICAL: { label: 'Hypothetical simulation', tone: 'magenta' },
  REAL_EXPERIMENT: { label: 'Real local experiment', tone: 'cyan' },
  RECORDED_EVIDENCE: { label: 'Recorded experimental evidence', tone: 'cyan' },
  LIVE_LLM: { label: 'Live LLM analysis', tone: 'violet' },
  DETERMINISTIC_FALLBACK: { label: 'Deterministic fallback analysis', tone: 'warn' },
  DETERMINISTIC_DISABLED: { label: 'Deterministic analysis — live model disabled on this deployment', tone: 'neutral' },
  UNAVAILABLE: { label: 'Missing or unavailable evidence', tone: 'neutral' },
})

export const provenanceLabel = (p) => (PROVENANCE[p] || PROVENANCE.UNAVAILABLE).label

export const initialNarrative = Object.freeze({
  chapter: 0,
  visited: Object.freeze({}),
  started: false,
})

const clampChapter = (i) => Math.min(Math.max(Number.isInteger(i) ? i : 0, 0), CHAPTERS.length - 1)

/** Chapter-level reducer. Scene playback state lives in usePlayback. */
export function narrativeReducer(state, action) {
  switch (action.type) {
    case 'START':
      return { ...state, started: true }
    case 'GOTO_CHAPTER': {
      const chapter = clampChapter(action.index)
      return chapter === state.chapter ? state : { ...state, chapter, started: true }
    }
    case 'NEXT_CHAPTER':
      return state.chapter >= CHAPTERS.length - 1 ? state : { ...state, chapter: state.chapter + 1, started: true }
    case 'PREV_CHAPTER':
      return state.chapter <= 0 ? state : { ...state, chapter: state.chapter - 1, started: true }
    case 'SCENE_SEEN': {
      const id = CHAPTERS[state.chapter].id
      const prev = state.visited[id] ?? -1
      if (!Number.isInteger(action.scene) || action.scene <= prev) return state
      return { ...state, visited: { ...state.visited, [id]: Math.min(action.scene, CHAPTERS[state.chapter].scenes.length - 1) } }
    }
    case 'RESTORE':
      return action.progress ? { chapter: clampChapter(action.progress.chapter), visited: action.progress.visited, started: true } : state
    case 'RESTART':
      // Presentation only: backend evidence, approvals and sessions are untouched.
      return { ...initialNarrative, started: true }
    default:
      return state
  }
}

/** Fraction of the narrative seen (presentation progress, never workflow progress). */
export function narrativeProgress(state) {
  const total = CHAPTERS.reduce((n, c) => n + c.scenes.length, 0)
  const seen = CHAPTERS.reduce((n, c) => n + ((state.visited[c.id] ?? -1) + 1), 0)
  return total ? seen / total : 0
}

/**
 * Gate state for a scene. `evidence` is the adapter summary
 * (evidenceAdapters.experienceEvidence); only backend records satisfy a gate.
 *   none        scene has no gate
 *   satisfied   the backend record exists and supports it
 *   unexecuted  no record yet (the experiment or decision has not happened)
 *   unavailable the backend could not be reached / revalidated
 */
export function gateState(scene, evidence) {
  if (!scene?.gate) return 'none'
  const item = evidence?.items?.[scene.gate]
  if (!item) return 'unexecuted'
  if (item.status === 'unavailable') return 'unavailable'
  return item.status === 'recorded' ? 'satisfied' : 'unexecuted'
}

/** Scenes of a chapter as a usePlayback timeline (stable per chapter). */
const TIMELINES = CHAPTERS.map((c) => c.scenes.map((s) => ({ id: s.id, title: s.title, duration: s.duration })))
export const chapterTimeline = (index) => TIMELINES[clampChapter(index)]
