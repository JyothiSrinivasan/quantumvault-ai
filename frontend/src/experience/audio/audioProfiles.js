/**
 * QuantumVault AI — cinematic audio profiles and cues (pure data; Step 33A).
 *
 * Every sound is synthesized procedurally with the Web Audio API (original,
 * locally generated; no recordings, no external assets, no licensing
 * obligations). Frequencies stay low and warm; the master bus is low-passed
 * and compressed by audioEngine.js, so nothing is harsh or clipped.
 *
 * Profiles describe a chapter's ambience: drones (oscillators), a filtered
 * noise bed, a slow filter LFO, periodic pulses and an optional rising
 * tension. The final chapter soundtracks and scene-level sync are completed
 * in Steps 33B / 33C; these are the reusable base layers.
 */

export const LAYERS = Object.freeze(['ambience', 'environment', 'transition', 'interaction', 'security', 'crypto', 'outcome', 'narration'])

export const PROFILES = Object.freeze({
  vault: {
    title: 'Deep vault ambience', caption: '[Vault machinery hums]',
    drones: [{ f: 55, type: 'sine', g: 0.42 }, { f: 82.4, type: 'triangle', g: 0.14 }, { f: 110.2, type: 'sine', g: 0.05 }],
    filter: { type: 'lowpass', f: 340, q: 0.8 }, lfo: { rate: 0.06, depth: 90 },
    noise: { g: 0.07, filter: { type: 'lowpass', f: 240 } },
    pulse: { every: 4.2, f: 196, decay: 1.1, g: 0.05, type: 'sine', caption: '[Slow electronic pulse]' },
  },
  harvest: {
    title: 'Spectral harvest', caption: '[Low spectral hum intensifies]',
    drones: [{ f: 49, type: 'sine', g: 0.38 }, { f: 73.6, type: 'sine', g: 0.16, detune: 7 }, { f: 98.4, type: 'triangle', g: 0.05, detune: -9 }],
    filter: { type: 'lowpass', f: 520, q: 1.2 }, lfo: { rate: 0.035, depth: 160 },
    noise: { g: 0.05, filter: { type: 'bandpass', f: 1500, q: 4 }, swell: { rate: 0.11, depth: 0.04 } }, // whisper-like breath
    pulse: { every: 7.5, f: 110, decay: 2.4, g: 0.05, type: 'sine', caption: '[Distant spectral echo]' },
    tension: { seconds: 90, gain: 1.35 },
  },
  awakening: {
    title: 'AI systems awaken', caption: '[AI investigation systems activate]',
    drones: [{ f: 65.4, type: 'sine', g: 0.3 }, { f: 98, type: 'triangle', g: 0.1 }],
    filter: { type: 'lowpass', f: 900, q: 1 }, lfo: { rate: 0.18, depth: 220 },
    noise: { g: 0.025, filter: { type: 'highpass', f: 1800 } },
    pulse: { every: 1.6, f: 523.3, decay: 0.16, g: 0.025, type: 'sine', caption: '[Holographic scanning]' },
  },
  frankenstein: {
    title: 'The protocol charges', caption: '[Electrical energy builds]',
    drones: [{ f: 41.2, type: 'sawtooth', g: 0.12 }, { f: 61.7, type: 'sine', g: 0.3 }],
    filter: { type: 'lowpass', f: 260, q: 2 }, lfo: { rate: 0.09, depth: 120 },
    noise: { g: 0.035, filter: { type: 'bandpass', f: 2600, q: 1.5 }, swell: { rate: 0.23, depth: 0.025 } }, // electrical crackle
    pulse: { every: 11, f: 55, decay: 3.2, g: 0.09, type: 'triangle', noise: true, caption: '[Thunder-like rumble]' },
    tension: { seconds: 75, gain: 1.4 },
  },
  transformation: {
    title: 'Energy fusion', caption: '[Energy fusion ambience]',
    drones: [{ f: 55, type: 'sine', g: 0.3 }, { f: 82.5, type: 'sine', g: 0.16 }, { f: 82.9, type: 'sine', g: 0.16 }], // slow 0.4 Hz beating: two systems meeting
    filter: { type: 'lowpass', f: 700, q: 1 }, lfo: { rate: 0.12, depth: 180 },
    noise: { g: 0.03, filter: { type: 'lowpass', f: 500 } },
    pulse: { every: 3, f: 329.6, decay: 0.6, g: 0.03, type: 'sine', caption: '[Checkpoint pulse]' },
  },
  seal: {
    title: 'The archive and the seal', caption: '[Evidence assembly]',
    drones: [{ f: 61.7, type: 'triangle', g: 0.26 }, { f: 92.5, type: 'sine', g: 0.12 }],
    filter: { type: 'lowpass', f: 950, q: 0.7 }, lfo: { rate: 0.05, depth: 100 },
    noise: { g: 0.02, filter: { type: 'lowpass', f: 400 } },
    pulse: { every: 5, f: 70, decay: 0.45, g: 0.08, type: 'sine', caption: '[Mechanical lock engages]' },
  },
})

/**
 * One-shot cues by layer. `requires` (if present) names a cueEvidence fact
 * that must be true: outcome and verification sounds never play without the
 * recorded evidence. Narrative cues are atmosphere and say so in captions.
 */
export const CUES = Object.freeze({
  transition: { layer: 'transition', caption: '[Chapter transition]', notes: [[110, 0], [164.8, 0.18]], decay: 2.4, g: 0.06 },
  interaction: { layer: 'interaction', caption: null, notes: [[440, 0]], decay: 0.12, g: 0.02 },
  security_checkpoint: { layer: 'security', caption: '[Security checkpoint tone · demonstration]', notes: [[220, 0], [196, 0.22]], decay: 0.5, g: 0.05 },
  rejection: { layer: 'security', caption: '[Migration rejected by a human]', notes: [[146.8, 0], [110, 0.3]], decay: 0.9, g: 0.05, requires: 'approvalRejected' },
  tls_rejected: { layer: 'security', caption: '[TLS connection rejected]', notes: [[155.6, 0], [123.5, 0.28]], decay: 0.8, g: 0.045, requires: 'tlsRejected' },
  tls_verified: { layer: 'crypto', caption: '[Classical connection verified]', notes: [[392, 0], [493.9, 0.16]], decay: 1, g: 0.04, requires: 'tlsVerified' },
  approval_recorded: { layer: 'outcome', caption: '[Human approval recorded · not yet executed]', notes: [[261.6, 0]], decay: 1.2, g: 0.04, requires: 'approvalRecorded' },
  migration_verified: { layer: 'outcome', caption: '[Hybrid connection verified]', notes: [[261.6, 0], [329.6, 0.2], [392, 0.4]], decay: 1.8, g: 0.045, requires: 'migrationVerified' },
  migration_failed: { layer: 'outcome', caption: '[Connection verification failed]', notes: [[164.8, 0], [130.8, 0.35]], decay: 1.6, g: 0.05, requires: 'migrationFailed' },
  rollback_verified: { layer: 'outcome', caption: '[Verification failed · rollback verified]', notes: [[164.8, 0], [196, 0.35]], decay: 1.6, g: 0.045, requires: 'rollbackVerified' },
  integrity_verified: { layer: 'outcome', caption: '[Report integrity verified]', notes: [[349.2, 0], [440, 0.2]], decay: 1.4, g: 0.04, requires: 'integrityVerified' },
})

/** Whether a cue may play given the evidence facts (see evidenceAdapters.cueEvidence). */
export function cueAllowed(id, facts) {
  const cue = CUES[id]
  if (!cue) return { allowed: false, reason: 'Unknown cue.' }
  if (!cue.requires) return { allowed: true, reason: null }
  return facts?.[cue.requires] === true
    ? { allowed: true, reason: null }
    : { allowed: false, reason: 'No recorded evidence supports this outcome yet.' }
}
