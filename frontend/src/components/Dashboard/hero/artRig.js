/**
 * Living-painting rig for hero-poster (pure; Step 32).
 *
 * Every animated element of the cinematic hero is anchored to a feature
 * measured on the 2560×1440 hero-poster artwork, so live motion sits exactly
 * on the painted vault, conduits and Quantum Ghost. Positions are image
 * fractions (u right, v down); radii are fractions of the image HEIGHT so
 * circles stay round at any crop.
 *
 * Motion rules (owner direction):
 *   - outer wheel   45–60 s per revolution (light chase + glint on the frame)
 *   - inner rings   25–35 s per revolution (relit dial ticks, violet ring)
 *   - core crystal  20–30 s per revolution (the enclosed sphere rotates)
 *   - ghost         14–20 s seamless float cycle
 * Everything is slow and continuous; nothing fades out.
 *
 * Why the painted rings are relit rather than rotated as pixels: the eight
 * locking clamps cover the ring band from about 0.15 to 0.35 of the image
 * height around the door centre and protrude beyond the frame, so rotating
 * that band would cut through the clamps. The enclosed core sphere (inside
 * the clamp tips) is the only region that can rotate as pixels cleanly.
 */

const W = 2560
const H = 1440
const px = (x, y) => [x / W, y / H]
const r = (pixels) => pixels / H

export const IMAGE = Object.freeze({ width: W, height: H, aspect: W / H })

export const DOOR = Object.freeze({
  center: px(1770, 700),
  frame: r(465), // outer metal frame
  ledRing: r(428), // painted cyan / violet LED dots on the frame
  violetRing: r(290),
  tickRing: [r(215), r(265)], // dark dial band with cyan ticks
  orbit: r(196), // free annulus between the core sphere and the clamp tips
  sphere: r(180),
  crystal: r(82),
  // Clamp axes: eight clamps at 45° steps, starting at 0° (east).
  clampAngles: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => (k * Math.PI) / 4),
  clampHalfWidth: 0.2, // radians kept free of ring relighting either side of each clamp axis
})

export const SPEEDS = Object.freeze({
  outerWheel: 52, // s / rev
  innerRings: 30,
  crystal: 24,
  ghostCycle: 16,
})

export const GHOST = Object.freeze({
  center: px(2330, 600),
  radii: [r(220), r(430)], // soft elliptical float mask (x, y)
  eyes: [px(2287, 283), px(2326, 283)],
  hem: px(2360, 1000),
  floatAmplitude: r(10),
  // The part of the ghost behind the door frame never moves.
  doorClearance: r(480),
})

/** Painted energy conduits (image px → fractions); flow direction = path order. */
export const CONDUITS = Object.freeze({
  cyan: [px(620, 1085), px(900, 1062), px(1120, 1020), px(1230, 960), px(1300, 905)],
  violet: [px(2560, 1095), px(2420, 1065), px(2320, 990), px(2260, 930), px(2225, 905)],
})

export const HELIX = Object.freeze({
  x: 1770 / W,
  top: 0,
  bottom: 300 / H,
  amplitude: 95 / W,
  wavelength: r(300),
})

/** Ceiling spotlights in the artwork (source, aim) that sway slowly. */
export const BEAMS = Object.freeze([
  { from: px(1090, 120), to: px(1240, 700), width: r(70) },
  { from: px(1090, 120), to: px(1420, 560), width: r(55) },
  { from: px(2450, 70), to: px(2380, 520), width: r(45) },
])

/** Subject window kept in view at every crop: door left edge to the ghost's right. */
export const SUBJECT = Object.freeze({ left: 1300 / W, right: 1, top: 0.08, bottom: 0.84 })

export const TAU = Math.PI * 2
export const angularSpeed = (secondsPerRev) => TAU / secondsPerRev
