/**
 * Vendor chunk assignment for the production build (Step 32).
 *
 * Only libraries used EXCLUSIVELY by lazy routes are grouped. A package that
 * the entry also imports (react, react-dom, scheduler, zustand, axios,
 * react-router, lucide-react, …) is never assigned here: placing it in a
 * lazy vendor chunk would make the entry load that whole chunk eagerly.
 *
 *   vendor-three   three.js core. @react-three/fiber v8 registers the full
 *                  THREE namespace, so three cannot be tree-shaken; it is one
 *                  stable, separately cached file shared by every 3D view.
 *   vendor-r3f     React Three Fiber, drei and their 3D-only dependencies.
 *   vendor-charts  Recharts and its d3 / smoothing dependencies.
 */

const NM = /[\\/]node_modules[\\/]/

const THREE_RE = /[\\/]node_modules[\\/]three[\\/]/
// zustand is deliberately absent: the app's stores use it in the entry.
const R3F_RE = /[\\/]node_modules[\\/](@react-three|three-stdlib|three-mesh-bvh|troika-[^\\/]+|maath|camera-controls|meshline|stats-gl|stats\.js|detect-gpu|@monogrid|@mediapipe|hls\.js|suspend-react|its-fine|react-reconciler|react-use-measure)[\\/]/
// Generic helpers (react-transition-group, lodash, eventemitter3, …) are
// left to Rollup's default splitting in case other code shares them.
const CHARTS_RE = /[\\/]node_modules[\\/](recharts|recharts-scale|d3-[^\\/]+|victory-vendor|react-smooth|decimal\.js-light|internmap)[\\/]/

export function vendorChunk(id) {
  if (!NM.test(id)) return undefined
  if (THREE_RE.test(id)) return 'vendor-three'
  if (R3F_RE.test(id)) return 'vendor-r3f'
  if (CHARTS_RE.test(id)) return 'vendor-charts'
  return undefined
}
