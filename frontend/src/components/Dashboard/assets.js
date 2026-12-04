/**
 * QuantumVault AI — dashboard image asset slots (pure; Step 32).
 *
 * Raster artwork is optional and lives in frontend/public/assets/dashboard/.
 * A manifest (manifest.json in that folder) lists the files that actually
 * exist; a slot without a manifest entry renders its procedural fallback, so
 * the page never requests a missing image.
 *
 * Specifications for every slot (dimensions, formats, byte budgets, content
 * brief) are documented in .kiro/specs/quantumvault-ai/step32_visual_assets.md
 * and mirrored here so tests can check the manifest against them.
 */

export const ASSET_BASE = 'assets/dashboard/'

const MODULE_BRIEFS = {
  'crypto-lab': 'Machined key cylinder resting in a lattice cradle; cyan rim light; dark workbench.',
  benchmarks: 'Precision instrument bay: rows of timing gauges and a calibrated waveform trace on glass.',
  'tls-lab': 'Two server towers joined by a sealed light conduit through a certificate gate.',
  agents: 'Four distinct analyst stations around a central evidence table, figures abstracted, no faces.',
  hndl: 'Hooded particle figure siphoning sealed data capsules into an archive vault, far in the haze.',
  network: 'Glass topology sculpture of nodes and links suspended over a dark plinth.',
  'security-lab': 'Containment bench with a sealed specimen chamber and a single flipped bit glowing amber.',
  monitor: 'Circular surveillance console with a radar sweep over guardrail checkpoints.',
  migration: 'A corridor of six gates leading from a cyan classical hall to a violet-cyan hybrid hall.',
  reports: 'Stacked evidence dossiers sealed with a hash-chain ribbon under a reading lamp.',
}

const moduleSlot = (id) => ({
  id: `module-${id}`,
  role: 'module',
  width: 1200,
  height: 750,
  variants: [600, 1200],
  budgetKB: { avif: 90, webp: 130 },
  brief: MODULE_BRIEFS[id],
})

export const ASSET_SLOTS = Object.freeze([
  {
    id: 'hero-backdrop', role: 'hero', width: 2560, height: 1440, variants: [1280, 2560],
    budgetKB: { avif: 320, webp: 450 },
    brief: 'Vast dark vault hall seen from the entrance; architecture recedes into haze. The right-centre and lower 45% stay dark and uncluttered (the live 3D vault is composited there); the left third stays darkest for the headline. Horizon at 58% of the height.',
  },
  {
    id: 'hero-poster', role: 'poster', width: 2560, height: 1440, variants: [1280, 2560],
    budgetKB: { avif: 300, webp: 420 },
    brief: 'Complete still of the vault chamber with the circular vault door right of centre (door centre at about 66% width, 50% height): engraved dial, cyan and violet conduits spiralling into a glass core, faint particle ghost in the haze. Left third dark for the headline. Used when 3D is off.',
  },
  ...Object.keys(MODULE_BRIEFS).map(moduleSlot),
  {
    id: 'section-agents', role: 'section', width: 2400, height: 900, variants: [1200, 2400],
    budgetKB: { avif: 160, webp: 240 },
    brief: 'Low-contrast command-room panorama; evidence light paths converge on a single amber approval gate. Text sits on top: keep luminance low and even.',
  },
  {
    id: 'section-journey', role: 'section', width: 2400, height: 900, variants: [1200, 2400],
    budgetKB: { avif: 160, webp: 240 },
    brief: 'Long horizontal passage of six gates, cool classical light at left becoming hybrid violet-cyan at right. Low contrast for text.',
  },
])

const SLOT_IDS = new Set(ASSET_SLOTS.map((s) => s.id))
const FILE_RE = /^[a-z0-9][a-z0-9-]*\.(avif|webp|jpg)$/

function variantList(list, ext) {
  if (!Array.isArray(list)) return []
  return list.filter((v) => v && Number.isInteger(v.w) && v.w > 0 && v.w <= 4096 &&
    typeof v.file === 'string' && FILE_RE.test(v.file) && v.file.endsWith(`.${ext}`))
    .sort((a, b) => a.w - b.w)
}

/**
 * Validate manifest.json. Unknown slots, unsafe file names and entries
 * without a WebP or JPEG fallback are dropped (reported in `dropped`).
 */
export function parseManifest(raw) {
  const assets = {}
  const dropped = []
  if (!raw || typeof raw !== 'object' || !raw.assets || typeof raw.assets !== 'object') {
    return { ok: false, assets, dropped }
  }
  for (const [id, entry] of Object.entries(raw.assets)) {
    if (!SLOT_IDS.has(id) || !entry || typeof entry !== 'object') { dropped.push(id); continue }
    const avif = variantList(entry.avif, 'avif')
    const webp = variantList(entry.webp, 'webp')
    const jpg = variantList(entry.jpg, 'jpg')
    if (!webp.length && !jpg.length) { dropped.push(id); continue }
    const slot = ASSET_SLOTS.find((s) => s.id === id)
    assets[id] = { id, avif, webp, jpg, width: slot.width, height: slot.height }
  }
  return { ok: true, assets, dropped }
}

const srcset = (base, list) => list.map((v) => `${base}${v.file} ${v.w}w`).join(', ')

/**
 * One file for a WebGL texture: the smallest WebP (else JPEG) variant at
 * least `targetWidth` wide, or the largest available. WebP is used because
 * every WebGL-capable browser decodes it through <img>.
 */
export function textureVariant(manifest, id, targetWidth, base = `/${ASSET_BASE}`) {
  const a = manifest?.assets?.[id]
  if (!a) return null
  const list = a.webp.length ? a.webp : a.jpg
  if (!list.length) return null
  const pick = list.find((v) => v.w >= targetWidth) || list[list.length - 1]
  return { url: `${base}${pick.file}`, width: pick.w }
}

/** <picture> sources for a slot, or null when the asset is not installed. */
export function assetSources(manifest, id, base = `/${ASSET_BASE}`) {
  const a = manifest?.assets?.[id]
  if (!a) return null
  const fallbackList = a.webp.length ? a.webp : a.jpg
  const largest = fallbackList[fallbackList.length - 1]
  return {
    avif: a.avif.length ? srcset(base, a.avif) : null,
    webp: a.webp.length ? srcset(base, a.webp) : null,
    jpg: a.jpg.length ? srcset(base, a.jpg) : null,
    src: `${base}${largest.file}`,
    width: a.width,
    height: a.height,
  }
}
