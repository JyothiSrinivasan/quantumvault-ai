/**
 * Particle layout for the Quantum Ghost (pure; no three.js).
 *
 * Silhouette in local units (about 2.3 wide with sleeves, 2.82 tall): a hood
 * shell with an empty face opening, a robe that widens towards a ragged hem,
 * and two sleeve tendrils. Three particle kinds:
 *   0 body      fixed on the silhouette (breathes and flutters in the shader);
 *   1 trail     seeded on the lower robe and sleeves; detach, drift up and
 *               back, and dissolve;
 *   2 streamer  flow down the cloak surface from shoulders to hem. For this
 *               kind `base` holds (angle, 0, radial jitter); the shader
 *               computes the position.
 * Every particle has a lifetime rate of 1–3 cycles per 14 s (ghostMotion),
 * so trails and streamers loop seamlessly with the rest of the figure.
 *
 * Returns { base, seed, kind, rate, count }.
 */

import { cycleRate } from './ghostMotion.js'

export function seeded(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

export const HOOD = { cx: 0, cy: 1.0, r: 0.42 }
export const GHOST_TOP = HOOD.cy + HOOD.r * 1.12
export const GHOST_HEM = -1.35
export const GHOST_HEIGHT = GHOST_TOP - GHOST_HEM
export const GHOST_WIDTH = 2.3

export const KIND = Object.freeze({ BODY: 0, TRAIL: 1, STREAMER: 2 })
export const SHARES = Object.freeze({ trail: 0.25, streamer: 0.2 })

/** The face opening that stays dark (hood front). */
export function inFace(x, y, z) {
  return z > 0.12 && Math.abs(x) < 0.24 && y > 0.78 && y < 1.2
}

/** Robe radius from the shoulders (y 0.72) to the hem (y -1.35); mirrored in GHOST_VERT. */
export function robeRadius(y) {
  const t = (0.72 - y) / 2.07
  return 0.34 + t * 0.46
}

/**
 * Lathe profile [radius, y] for the translucent veil, top to hem, traced
 * over the same hood and robe the particles are sampled from.
 */
export function veilProfile(steps = 28) {
  const top = GHOST_TOP
  const pts = []
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps
    const y = top - t * (top - GHOST_HEM)
    let r
    if (y > HOOD.cy) {
      const k = (top - y) / (top - HOOD.cy)
      r = HOOD.r * Math.sin((k * Math.PI) / 2) ** 0.8
    } else if (y > 0.72) {
      r = HOOD.r + (HOOD.cy - y) * 0.05
    } else {
      // The hood's lower edge drapes over the shoulders, then the robe widens.
      const drape = HOOD.r + (HOOD.cy - 0.72) * 0.05 - (0.72 - y) * 0.3
      r = Math.max(robeRadius(y), drape)
    }
    pts.push([Math.max(r, 0.001), y])
  }
  return pts
}

export function ghostParticles(count, seed = 1) {
  const rand = seeded(seed)
  const base = new Float32Array(count * 3)
  const seeds = new Float32Array(count)
  const kind = new Float32Array(count)
  const rate = new Float32Array(count)
  const nTrail = Math.round(count * SHARES.trail)
  const nStream = Math.round(count * SHARES.streamer)
  const nBody = count - nTrail - nStream
  let i = 0
  let guard = 0

  const push = (x, y, z, k) => {
    base[i * 3] = x
    base[i * 3 + 1] = y
    base[i * 3 + 2] = z
    seeds[i] = rand()
    kind[i] = k
    rate[i] = cycleRate(1 + Math.floor(rand() * 3))
    i += 1
  }

  // Body: hood shell, robe surface, sleeves.
  while (i < nBody && guard < count * 20) {
    guard += 1
    const pick = rand()
    if (pick < 0.3) {
      const u = rand() * Math.PI * 2
      const v = Math.acos(2 * rand() - 1)
      const r = HOOD.r * (0.93 + rand() * 0.1)
      const x = Math.sin(v) * Math.cos(u) * r
      const y = HOOD.cy + Math.cos(v) * r * 1.12
      const z = Math.sin(v) * Math.sin(u) * r
      if (y < 0.7 || inFace(x, y, z)) continue
      push(x, y, z, KIND.BODY)
    } else if (pick < 0.85) {
      const y = 0.72 - rand() * 2.07
      const a = rand() * Math.PI * 2
      const fold = 1 + Math.sin(a * 6 + y * 2) * 0.06
      const r = robeRadius(y) * fold * (0.92 + rand() * 0.1)
      push(Math.cos(a) * r, y, Math.sin(a) * r * 0.8, KIND.BODY)
    } else {
      const side = rand() < 0.5 ? -1 : 1
      const t = rand()
      const s = 0.08 * (1 - t * 0.6)
      push(side * (0.38 + t * 0.75) + (rand() - 0.5) * s,
        0.55 - t * 1.05 - t * t * 0.3 + (rand() - 0.5) * s,
        0.08 + Math.sin(t * 3) * 0.12 + (rand() - 0.5) * s, KIND.BODY)
    }
  }

  // Streamers: angle and radial jitter only.
  for (let k = 0; k < nStream && i < count; k += 1) {
    push(rand() * Math.PI * 2, 0, (rand() - 0.5) * 0.06, KIND.STREAMER)
  }

  // Trails: lower robe and sleeve tips.
  while (i < count) {
    if (rand() < 0.75) {
      const y = -0.4 - rand() * 0.95
      const a = rand() * Math.PI * 2
      const r = robeRadius(y)
      push(Math.cos(a) * r, y, Math.sin(a) * r * 0.8, KIND.TRAIL)
    } else {
      const side = rand() < 0.5 ? -1 : 1
      push(side * (0.9 + rand() * 0.25), -0.55 - rand() * 0.3, 0.1, KIND.TRAIL)
    }
  }
  return { base, seed: seeds, kind, rate, count: i }
}
