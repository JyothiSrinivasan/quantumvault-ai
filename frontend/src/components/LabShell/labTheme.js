/**
 * QuantumVault AI — laboratory identities and shared status vocabulary
 * (pure; Step 32B).
 *
 * Each laboratory keeps the identity colour of its homepage card
 * (MODULE_HUES), its installed key art (`module-<id>`) and its homepage
 * motion motif (CardMotion). Red is reserved for real failures and
 * rejections; green for verified outcomes, including successful defences.
 */

import { MODULE_HUES } from '../Dashboard/modules.js'

export const LAB_IDENTITIES = Object.freeze({
  'crypto-lab': { title: ['Cryptography', 'Lab'], eyebrow: 'Cryptographic engineering chamber' },
  benchmarks: { title: ['Benchmark', 'Arena'], eyebrow: 'Precision performance arena' },
  'tls-lab': { title: ['TLS & PKI', 'Lab'], eyebrow: 'Secure communication tunnel' },
  agents: { title: ['AI', 'Investigation'], eyebrow: 'Investigation command centre' },
  hndl: { title: ['HNDL &', 'Quantum Ghost'], eyebrow: 'Hypothetical quantum threat chamber' },
  network: { title: ['Network', 'Visualizer'], eyebrow: 'Interactive network environment' },
  'security-lab': { title: ['Security', 'Experiments'], eyebrow: 'Security containment chamber' },
  monitor: { title: ['AI Security', 'Monitor'], eyebrow: 'AI security operations centre' },
  migration: { title: ['Migration', 'Workflow'], eyebrow: 'Transformation chamber' },
  reports: { title: ['Reports &', 'Evidence Centre'], eyebrow: 'Digital forensic archive' },
})

/**
 * Entrance artwork composition (Step 32B visual correction).
 *
 * Every module artwork is 16:10 (1200×750 largest installed variant). The
 * earlier generic entrance stretched it across a ~3.4–4.2:1 banner with
 * object-fit: cover, which kept only 38–47 % of its height (subjects cut at
 * the top), upscaled it up to 1.6× (soft), and laid a full-width dark scrim
 * over it (hazy). The entrance now frames each artwork by its measured
 * subject box (fractions of the image, read from the 600 px WebP files):
 *
 *   split   the artwork panel keeps the artwork's own 16:10 shape, so
 *           nothing is cropped. On wide screens it sits at the right, pct %
 *           of the viewport wide and at most ART_MAX_WIDTH px (so the
 *           1200 px source is never enlarged at 1× pixel density); the copy
 *           sits at the left on navy. Below SPLIT_BREAKPOINT the artwork
 *           stacks above the copy, full width, still 16:10.
 *   custom  the corrected HNDL composition, kept as-is in labshell.css.
 *
 * Per laboratory: pct (panel width; wider for wide subjects), fade (soft
 * left edge into navy, % of the panel; always left of the subject) and the
 * measured subject box { x: [from, to], y: [from, to] } in % of the image.
 * A full-width banner was not used: the largest installed variant (1200 px)
 * would be enlarged 1.2–1.6× at 1440–1920 px and look soft, and a wide crop
 * would cut each artwork's subject or its bottom-band motion graphics.
 */
export const ART_ASPECT = 1.6
export const ART_SOURCE_WIDTH = 1200
export const ART_MAX_WIDTH = 880
export const SPLIT_BREAKPOINT = 960
export const COPY_CONTAINER = 1320

export const ENTRANCE_ART = Object.freeze({
  'crypto-lab': { layout: 'split', pct: 58, fade: 14, subject: { x: [16, 96], y: [1, 75] } }, // key ring and lattice cradle, side jars
  benchmarks: { layout: 'split', pct: 60, fade: 2, subject: { x: [3, 98], y: [0, 64] } }, // timing gauges reach the left edge
  'tls-lab': { layout: 'split', pct: 60, fade: 8, subject: { x: [9, 98], y: [8, 82] } }, // servers, shield gate, key cube, certificate
  agents: { layout: 'split', pct: 58, fade: 14, subject: { x: [26, 90], y: [10, 78] } }, // neural core and four evidence stations
  hndl: { layout: 'custom', pct: 62, fade: 24, subject: { x: [38, 77], y: [12, 80] } }, // hooded ghost (dedicated CSS, unchanged)
  network: { layout: 'split', pct: 60, fade: 14, subject: { x: [20, 98], y: [7, 67] } }, // main globe and satellite nodes
  'security-lab': { layout: 'split', pct: 56, fade: 10, subject: { x: [12, 98], y: [0, 76] } }, // specimen chamber, side jars
  monitor: { layout: 'split', pct: 60, fade: 8, subject: { x: [9, 99], y: [4, 74] } }, // radar dome, guardrail pillars, consoles
  migration: { layout: 'split', pct: 62, fade: 3, subject: { x: [4, 98], y: [16, 72] } }, // wide seven-gate corridor
  reports: { layout: 'split', pct: 58, fade: 6, subject: { x: [8, 94], y: [0, 72] } }, // dossiers, archive tower, lamp
})

export const entranceArt = (moduleId) => ENTRANCE_ART[moduleId] || null

/** Rendered artwork box (CSS px) for a viewport width; mirrors labshell.css. */
export function artGeometry(art, viewportWidth) {
  const vw = viewportWidth
  if (!art || art.layout === 'custom') return null
  if (vw < SPLIT_BREAKPOINT) return { layout: 'stacked', width: vw, height: vw / ART_ASPECT }
  const width = Math.min((art.pct / 100) * vw, ART_MAX_WIDTH)
  return { layout: 'split', width, height: width / ART_ASPECT }
}

/** Visible part of a 16:10 image (fractions) under object-fit: cover at focus "px% py%". */
export function visibleBox(width, height, focus = '50% 50%') {
  const [px, py] = focus.split(' ').map((v) => parseFloat(v) / 100)
  if (width / height >= ART_ASPECT) {
    const dh = width / ART_ASPECT
    const off = (dh - height) * py
    return { x: [0, 1], y: [off / dh, (off + height) / dh] }
  }
  const dw = height * ART_ASPECT
  const off = (dw - width) * px
  return { x: [off / dw, (off + width) / dw], y: [0, 1] }
}

/** Width left for the entrance copy beside a split artwork (CSS px). */
export function copySpace(art, viewportWidth) {
  const g = artGeometry(art, viewportWidth)
  if (!g || g.layout !== 'split') return viewportWidth
  const containerOffset = Math.max(0, (viewportWidth - COPY_CONTAINER) / 2)
  return viewportWidth - g.width - containerOffset - 72
}

/** `sizes` for the entrance <picture>, so the browser picks the right variant. */
export function artSizes(art) {
  if (!art) return '100vw'
  if (art.layout === 'custom') return '(min-width: 1001px) min(62vw, 860px), 100vw'
  return `(min-width: ${SPLIT_BREAKPOINT}px) min(${art.pct}vw, ${ART_MAX_WIDTH}px), 100vw`
}

export function labIdentity(moduleId) {
  const id = LAB_IDENTITIES[moduleId]
  if (!id) return null
  return { moduleId, hue: MODULE_HUES[moduleId], artSlot: `module-${moduleId}`, ...id }
}

/**
 * What a visualization shows, labelled on every stage:
 *   REAL        a live backend experiment's own result
 *   RECORDED    playback of persisted / recorded evidence
 *   CONCEPTUAL  an explanatory illustration built from that evidence
 *   HYPOTHETICAL a simulated future scenario
 */
export const STAGE_KINDS = Object.freeze({
  REAL: { label: 'Real experiment', tone: 'cyan' },
  RECORDED: { label: 'Recorded playback', tone: 'violet' },
  CONCEPTUAL: { label: 'Conceptual illustration of real evidence', tone: 'neutral' },
  HYPOTHETICAL: { label: 'Hypothetical simulation', tone: 'magenta' },
})

/**
 * Outcome vocabulary shared by all laboratories.
 *   verified   green   the property was checked and holds
 *   defended   green   an attack / misconfiguration was correctly rejected
 *   rejected   red     the connection or message was refused (the event)
 *   failed     red     a check failed or the experiment did not verify
 *   warning    amber   fallback, partial or unverifiable evidence
 *   pending    neutral not reached / not run
 */
export const OUTCOMES = Object.freeze({
  verified: { tone: 'ok', label: 'Verified' },
  defended: { tone: 'ok', label: 'Defended' },
  rejected: { tone: 'bad', label: 'Rejected' },
  failed: { tone: 'bad', label: 'Failed' },
  warning: { tone: 'warn', label: 'Warning' },
  pending: { tone: 'neutral', label: 'Not reached' },
})

export const outcomeMeta = (kind) => OUTCOMES[kind] || OUTCOMES.pending

/** Pause/resume decision when a stage leaves or re-enters view (pure). */
export function autoPause({ active, playing, pausedByVisibility }) {
  if (!active && playing) return { action: 'pause', pausedByVisibility: true }
  if (active && pausedByVisibility && !playing) return { action: 'play', pausedByVisibility: false }
  if (active && pausedByVisibility && playing) return { action: null, pausedByVisibility: false }
  return { action: null, pausedByVisibility }
}
