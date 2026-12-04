/**
 * Hero composition (pure; Step 32).
 *
 * The painted backdrop and poster are shown with `object-fit: cover`, and
 * the live 3D vault must stand on the painted floor circle. This module
 * computes, for a given stage size:
 *   - the CSS object-position that keeps the vault area in frame; and
 *   - where the door centre falls on screen (fx, fy as fractions of the
 *     stage) and how tall it is (h, fraction of the stage height).
 * The camera then frames the 3D door at exactly that place and size, so
 * the 3D foreground lines up with the artwork at every aspect ratio.
 */

export const IMAGE_ASPECT = 16 / 9 // hero-backdrop and hero-poster are 2560×1440

// Door in image coordinates (fractions of the artwork), measured on
// hero-poster (door centre, door height incl. brackets) and matched to the
// floor circle in hero-backdrop.
export const DOOR_ANCHOR = Object.freeze({ u: 0.69, v: 0.48, h: 0.58 })

// Wide stages keep the door right of centre (copy on the left); narrow
// stages centre it.
export const WIDE_ASPECT = 1.15

const clamp01 = (x) => Math.min(1, Math.max(0, x))

/**
 * Map an image point (u, v) to stage fractions under object-fit: cover
 * with object-position (px, py). Returns the point and the scale factors.
 */
export function coverMap(u, v, stageAspect, px = 0.5, py = 0.5, imageAspect = IMAGE_ASPECT) {
  if (stageAspect < imageAspect) {
    // Scaled to the stage height; horizontal overflow is cropped.
    const r = imageAspect / stageAspect
    return { x: u * r - (r - 1) * px, y: v, sx: r, sy: 1 }
  }
  // Scaled to the stage width; vertical overflow is cropped.
  const k = stageAspect / imageAspect
  return { x: u, y: v * k - (k - 1) * py, sx: 1, sy: k }
}

export function heroLayout(width, height, anchor = DOOR_ANCHOR, imageAspect = IMAGE_ASPECT) {
  const w = Math.max(1, width || 1)
  const h = Math.max(1, height || 1)
  const aspect = w / h
  const wide = aspect >= WIDE_ASPECT
  let px = 0.5
  let py = 0.5
  if (aspect < imageAspect) {
    const r = imageAspect / aspect
    const target = wide ? 0.68 : 0.5
    px = clamp01((anchor.u * r - target) / (r - 1))
  } else if (aspect > imageAspect) {
    const k = aspect / imageAspect
    py = clamp01((anchor.v * k - 0.5) / (k - 1))
  }
  const m = coverMap(anchor.u, anchor.v, aspect, px, py, imageAspect)
  return {
    aspect,
    wide,
    objectPosition: `${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%`,
    door: { fx: m.x, fy: m.y, h: anchor.h * m.sy },
  }
}

// Painted Quantum Ghost in hero-poster (image fractions): centre and height.
export const GHOST_ANCHOR = Object.freeze({ u: 0.885, v: 0.42, h: 0.6 })
// From this aspect up there is room beside the door to stand the ghost where
// the poster paints it. Below it (≈4:3 tablets, portrait phones) the door
// fills most of the width, so the ghost rises behind the door's upper-right
// rim instead: hood and shoulders stay visible, nothing covers the copy.
export const POSTER_GHOST_ASPECT = 1.6
export const GHOST_COMPACT = Object.freeze({ fx: 0.86, fy: 0.29, h: 0.42 })
export const GHOST_NARROW = Object.freeze({ fx: 0.82, fy: 0.3, h: 0.38 })
const TOP_SAFE = 0.12 // keep clear of the floating top bar
const EDGE_SAFE = 0.02

/**
 * Where the live ghost should appear on screen (fractions of the stage).
 * Stages of at least POSTER_GHOST_ASPECT: over the painted ghost in the
 * poster, so the poster-to-3D cross-fade does not jump. Always kept fully inside the frame
 * and below the top bar. `widthRatio` = ghost width / height.
 */
export function ghostScreen(layout, widthRatio, anchor = GHOST_ANCHOR) {
  let fx
  let fy
  let h
  if (layout.aspect >= POSTER_GHOST_ASPECT) {
    const [px, py] = layout.objectPosition.split(' ').map((s) => parseFloat(s) / 100)
    const m = coverMap(anchor.u, anchor.v, layout.aspect, px, py)
    fx = m.x
    fy = m.y
    h = anchor.h * m.sy
  } else {
    ({ fx, fy, h } = layout.wide ? GHOST_COMPACT : GHOST_NARROW)
  }
  h = Math.min(h, 1 - TOP_SAFE - EDGE_SAFE)
  const halfW = ((h * widthRatio) / 2) / layout.aspect
  fx = Math.min(fx, 1 - EDGE_SAFE - halfW)
  fy = Math.max(fy, TOP_SAFE + h / 2)
  fy = Math.min(fy, 1 - EDGE_SAFE - h / 2)
  return { fx, fy, h }
}

/**
 * World placement that makes the ghost appear at `screen` when the camera
 * frames the door as in HeroVault (door centre at door.fx/fy, distance
 * `dist`, vertical FOV `fovDeg`, looking down by `elevation` radians).
 * The ghost stands `depthBehind` units behind the door plane.
 */
export function ghostWorld({ screen, door, aspect, dist, fovDeg, elevation, depthBehind, doorCenter, ghostHeight, ghostCenterY }) {
  const t = Math.tan((fovDeg * Math.PI) / 360)
  const D = dist + depthBehind * Math.cos(elevation)
  const x = (screen.fx - door.fx) * 2 * t * aspect * D
  // A point further back along the same view ray sits lower when looking down.
  const y = (door.fy - screen.fy) * 2 * t * D - depthBehind * Math.tan(elevation)
  const scale = (screen.h * 2 * t * D) / ghostHeight
  return {
    position: [doorCenter[0] + x, doorCenter[1] + y - ghostCenterY * scale, doorCenter[2] - depthBehind],
    scale,
  }
}

/**
 * Camera distance that makes a door of world diameter `diameter` fill
 * `heightFraction` of the frame with a vertical field of view `fovDeg`.
 */
export function cameraDistance(diameter, heightFraction, fovDeg) {
  const t = Math.tan((fovDeg * Math.PI) / 360)
  return diameter / (Math.max(0.05, heightFraction) * 2 * t)
}
