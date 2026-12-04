/**
 * Quantum Ghost motion envelope (pure; Step 32).
 *
 * Every periodic term uses an integer harmonic of one 14-second phase, so
 * the whole animation (float, sway, breathing, luminosity, eye glow and the
 * shader's particle lifetimes) repeats exactly every GHOST_CYCLE seconds.
 *
 * The figure emerges once (smoothstep over EMERGE_SECONDS from its first
 * rendered frame) and afterwards never drops below MIN_LUMINOSITY: it
 * breathes, but it never fades away during active animation.
 */

export const GHOST_CYCLE = 14
// Matches the poster cross-fade (dashboard.css, 1.2 s ease-in-out), so the
// painted ghost fades out while the live one fades in: no dip, no gap.
export const EMERGE_SECONDS = 1.2
export const MIN_LUMINOSITY = 0.8

const TAU = Math.PI * 2

export function ghostPhase(t) {
  return (TAU * t) / GHOST_CYCLE
}

export function emergence(t, start = 0) {
  const x = Math.min(1, Math.max(0, (t - start) / EMERGE_SECONDS))
  return x * x * (3 - 2 * x)
}

export function ghostEnvelope(t, start = 0) {
  const ph = ghostPhase(t)
  return {
    phase: ph,
    emerge: emergence(t, start),
    // 0.8 … 1.0
    luminosity: 0.9 + 0.1 * Math.sin(ph),
    floatY: Math.sin(ph * 2) * 0.1 + Math.sin(ph) * 0.05,
    swayX: Math.sin(ph) * 0.18,
    yaw: -0.4 + Math.sin(ph) * 0.07,
    breathe: 1 + Math.sin(ph * 3) * 0.02,
    // 0.65 … 1.0
    eyes: 0.825 + 0.175 * Math.sin(ph * 2 + 1.1),
  }
}

/**
 * Per-particle lifetime rates for the shader: an integer number of cycles
 * per 14 s (1–3), so particle trails loop with the rest of the animation.
 */
export function cycleRate(k) {
  const cycles = Math.min(3, Math.max(1, Math.round(k)))
  return cycles / GHOST_CYCLE
}
