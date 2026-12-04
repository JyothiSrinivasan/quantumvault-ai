/**
 * QuantumVault AI — continuous story flow (pure; Step 33C refinement).
 *
 * After "Begin the experience", the story plays on by itself: each scene
 * ends when its narration has finished (scene hold), and each chapter moves
 * on to the next when its last scene ends. Narration and the story clock do
 * not depend on the stage being on screen; only the visuals pause offscreen.
 *
 * Automatic storytelling never automates a security decision. A chapter
 * whose required evidence does not exist yet is an interaction checkpoint:
 * the story waits (one short waiting line, never looped) and continues by
 * itself once the user's explicit action has been recorded by the backend.
 * Nothing here calls the backend.
 *
 * Steps:
 *   none           nothing to do (still playing, paused, hidden, narrating…)
 *   wait           the chapter's checkpoint evidence is missing
 *   replayOutcome  the evidence arrived while waiting: narrate the chapter's
 *                  outcome scene again, now with the recorded outcome
 *   advance        go to the next chapter
 *   complete       the final chapter has ended (no automatic replay)
 */

/** Workflow outcomes that are recorded results (not "nothing yet"). */
export const RECORDED_OUTCOMES = Object.freeze(['VERIFIED', 'FAILED_ROLLED_BACK', 'FAILED_RECOVERY_UNVERIFIED', 'MANUAL_REVIEW', 'APPROVAL_REJECTED'])

/**
 * Whether a chapter's interaction checkpoint is satisfied by recorded evidence.
 * ctx: { items (experienceEvidence items), hndlRecorded, decision, outcome, reportSettled, reportNotApplicable }
 */
export function checkpointMet(chapterIndex, ctx = {}) {
  const recorded = (k) => ctx.items?.[k]?.status === 'recorded'
  switch (chapterIndex) {
    case 0: return recorded('tlsDiscovery')
    case 1: return recorded('hndl') || ctx.hndlRecorded === true
    case 2: return recorded('investigation')
    case 3: return ctx.decision === 'APPROVED' || ctx.decision === 'REJECTED'
    case 4: return RECORDED_OUTCOMES.includes(ctx.outcome)
    // The seal is told once the report and its integrity check are settled, or when no
    // report can be generated for this session (the conclusion is then "incomplete").
    case 5: return ctx.reportSettled === true || ctx.reportNotApplicable === true
    default: return true
  }
}

/** The next automatic step. Every input is presentation state; the result never mutates anything. */
export function storyStep({
  finished, paused = false, hidden = false, offerResume = false, manual = false, narrating = false,
  chapterIndex, chapterCount, met, waitingHere = false, outcomeScene = false,
}) {
  if (!finished || paused || hidden || offerResume || manual || narrating) return 'none'
  if (!met) return 'wait'
  if (waitingHere && outcomeScene) return 'replayOutcome'
  if (chapterIndex >= chapterCount - 1) return 'complete'
  return 'advance'
}
