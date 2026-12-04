/**
 * QuantumVault AI — cinematic audio policy (pure data; Step 33B clarity
 * correction). One place for every level and timing, used by the engine,
 * the narrator, the chapter durations and the page. Applies to all six
 * chapters.
 *
 * Sequence per chapter:
 *   1. chapter opens: the atmospheric soundscape plays alone (chapterIntroMs);
 *   2. before a narration script, the background buses fade to silence
 *      (FADE.outSeconds) and the first line starts only after the fade;
 *   3. during the script only the voice plays: background ambience and
 *      pulses are silent and sound effects are suppressed, also in the
 *      pauses between lines;
 *   4. after the script has actually ended, the background fades back in
 *      (FADE.inSeconds) at the low MIX.background level;
 *   5. brief effects (chapter transition, evidence cues) play only while
 *      no narration is speaking;
 *   6. the next script fades the background out again.
 */

/** Bus levels (0–1) under the master volume. Separate gains for background, narration and effects. */
export const MIX = Object.freeze({
  background: 0.12, // ambience + environment pulses: initial tuning target 10–15 %
  narration: 1,     // bundled voice (narration bus) and browser voice volume factor
  effects: 1,       // brief cues: transition, interaction, security, crypto, outcome
})

export const FADE = Object.freeze({
  outSeconds: 0.9, // background → silence before speech
  inSeconds: 2.5,  // silence → MIX.background after speech
})

export const TIMING = Object.freeze({
  chapterIntroMs: 3000,     // soundscape alone at the start of each chapter
  sceneStartMs: 200,        // later scenes: short settle before their script
  lineGapMs: 900,           // silent, dramatic pause between lines of one script
  afterNarrationMs: 1500,   // background returns before the next scene
})

/** Browser-voice delivery (fallback only): slightly slower and lower, documentary pace. */
export const VOICE = Object.freeze({ rate: 0.88, pitch: 0.9 })

/**
 * Narration is never cut off by the scene clock: once a scene reaches
 * SCENE_HOLD_AT of its time while its narration is still running, the page
 * holds the scene and continues after the narration has ended
 * (plus TIMING.afterNarrationMs).
 */
export const SCENE_HOLD_AT = 0.95
export const shouldHoldScene = ({ playing, progress, narrationActive }) =>
  Boolean(playing && narrationActive && progress >= SCENE_HOLD_AT)

export const BACKGROUND_LAYERS = Object.freeze(['ambience', 'environment'])
export const EFFECT_LAYERS = Object.freeze(['transition', 'interaction', 'security', 'crypto', 'outcome'])

/** Seconds a narrated scene needs: lead-in, fade-out, speech, gaps and the return of the background. */
export function narratedSceneSeconds(speechMs, lineCount, opening = false) {
  const lead = (opening ? TIMING.chapterIntroMs : TIMING.sceneStartMs) / 1000
  const gaps = (TIMING.lineGapMs / 1000) * Math.max(0, lineCount - 1)
  return lead + FADE.outSeconds + speechMs / 1000 + gaps + TIMING.afterNarrationMs / 1000
}
