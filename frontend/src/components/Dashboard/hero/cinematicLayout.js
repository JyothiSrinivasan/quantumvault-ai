/**
 * Crop for the living-painting hero (pure; Step 32).
 *
 * The poster <img> (CSS object-fit: cover) and the WebGL living painting
 * use the same object-position, so the two are pixel-aligned and the
 * fade from one to the other shows no jump, duplicate or replacement.
 *
 * Rule: keep the subject window (door's left edge to the ghost's right
 * edge, see artRig.SUBJECT) in view. When the stage is narrower than the
 * image, prefer the right edge (the ghost sits at the image's right edge);
 * if even that cannot fit the window, centre the window.
 */

import { IMAGE, SUBJECT } from './artRig.js'
import { coverMap } from './layout.js'

const clamp01 = (x) => Math.min(1, Math.max(0, x))

export function cinematicCrop(width, height, imageAspect = IMAGE.aspect) {
  const aspect = Math.max(1, width || 1) / Math.max(1, height || 1)
  let px = 0.5
  let py = 0.5
  if (aspect < imageAspect) {
    const r = imageAspect / aspect
    const visible = 1 / r
    const span = SUBJECT.right - SUBJECT.left
    px = visible >= span
      ? clamp01((SUBJECT.right * r - 1) / (r - 1))
      : clamp01((((SUBJECT.left + SUBJECT.right) / 2) * r - 0.5) / (r - 1))
  } else if (aspect > imageAspect) {
    const k = aspect / imageAspect
    const mid = (SUBJECT.top + SUBJECT.bottom) / 2
    py = clamp01((mid * k - 0.5) / (k - 1))
  }
  return { aspect, px, py, objectPosition: `${(px * 100).toFixed(2)}% ${(py * 100).toFixed(2)}%` }
}

/** Where an image point lands on the stage for a given crop (fractions). */
export function imageToStage(u, v, crop, imageAspect = IMAGE.aspect) {
  const m = coverMap(u, v, crop.aspect, crop.px, crop.py, imageAspect)
  return { x: m.x, y: m.y }
}
