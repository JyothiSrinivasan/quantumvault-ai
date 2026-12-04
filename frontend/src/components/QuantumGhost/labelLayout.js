/**
 * Screen-space label de-overlap (pure; no React or Three.js).
 *
 * Labels are placed greedily in priority order (higher first; ties by id).
 * A label that would overlap an already placed label is hidden. A label
 * that was hidden in the previous frame needs extra clearance before it is
 * shown again (hysteresis), so labels do not flicker at the boundary.
 */

export function rectsOverlap(a, b, pad = 0) {
  return a.x < b.x + b.w + pad && b.x < a.x + a.w + pad &&
    a.y < b.y + b.h + pad && b.y < a.y + a.h + pad
}

/**
 * @param items [{ id, priority, rect: {x, y, w, h} | null }]
 * @param opts  { pad = 4, reveal = 10, prevVisible = Set }
 * @returns Set of visible ids
 */
export function resolveOverlaps(items, { pad = 4, reveal = 10, prevVisible = null } = {}) {
  const order = [...items].sort((a, b) =>
    b.priority - a.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const placed = []
  const visible = new Set()
  for (const item of order) {
    const r = item.rect
    if (!r || !(r.w > 0) || !(r.h > 0)) continue
    const wasVisible = !prevVisible || prevVisible.has(item.id)
    const clearance = wasVisible ? pad : pad + reveal
    if (placed.some((p) => rectsOverlap(p, r, clearance))) continue
    placed.push(r)
    visible.add(item.id)
  }
  return visible
}
