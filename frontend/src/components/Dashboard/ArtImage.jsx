/**
 * Optional raster artwork (Step 32). Reads the asset manifest once per page
 * load; renders a responsive <picture> (AVIF → WebP → JPEG) when the slot is
 * installed, otherwise the given procedural fallback. A file that fails to
 * load also falls back.
 */

import React, { useEffect, useMemo, useState } from 'react'

import { ASSET_BASE, assetSources, parseManifest } from './assets.js'

const BASE = `${import.meta.env.BASE_URL || '/'}${ASSET_BASE}`
/** Asset URL prefix honouring Vite's base path (shared with the WebGL texture). */
export const ASSET_URL_BASE = BASE
let manifestPromise = null

function loadManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch(`${BASE}manifest.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => parseManifest(raw))
      .catch(() => parseManifest(null))
  }
  return manifestPromise
}

export function useAssetManifest() {
  const [manifest, setManifest] = useState(null)
  useEffect(() => {
    let live = true
    loadManifest().then((m) => { if (live) setManifest(m) })
    return () => { live = false }
  }, [])
  return manifest
}

export default function ArtImage({ manifest, id, sizes = '100vw', className = '', eager = false, fallback = null, onState, imgStyle }) {
  const [failed, setFailed] = useState(false)
  const src = useMemo(() => (manifest ? assetSources(manifest, id, BASE) : null), [manifest, id])
  const shown = Boolean(src) && !failed

  useEffect(() => { onState?.(shown ? 'image' : 'fallback') }, [shown, onState])

  if (!src || failed) return fallback
  return (
    <picture className={className}>
      {src.avif && <source type="image/avif" srcSet={src.avif} sizes={sizes} />}
      {src.webp && <source type="image/webp" srcSet={src.webp} sizes={sizes} />}
      {src.jpg && <source type="image/jpeg" srcSet={src.jpg} sizes={sizes} />}
      <img
        src={src.src}
        width={src.width}
        height={src.height}
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        style={imgStyle}
        fetchpriority={eager ? 'high' : 'auto'}
        onError={() => setFailed(true)}
      />
    </picture>
  )
}
