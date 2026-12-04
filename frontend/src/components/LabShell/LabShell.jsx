/**
 * QuantumVault AI — cinematic laboratory shell (Step 32B).
 *
 * Every laboratory page renders inside this shell:
 *   - an entrance: the laboratory's own key art (`module-<id>`, already
 *     installed and optimised) with its homepage motion motif (CardMotion)
 *     running at entrance scale, the identity colour and the title;
 *   - a slow ambient light field in the identity colour (CSS only);
 *   - the page's existing content, unchanged, below.
 *
 * Motion pauses offscreen and in a hidden tab and stops with reduced
 * motion. No WebGL is used here; laboratories keep at most one WebGL scene.
 */

import React, { useRef } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

import '../Dashboard/dashboard.css'
import './labshell.css'
import ArtImage, { useAssetManifest } from '../Dashboard/ArtImage.jsx'
import CardMotion from '../Dashboard/CardMotion.jsx'
import { useInView, usePageHidden } from '../Dashboard/useReveal.js'
import { artSizes, entranceArt, labIdentity } from './labTheme.js'

export default function LabShell({ moduleId, intro, chips = null, children }) {
  const id = labIdentity(moduleId)
  const art = entranceArt(moduleId)
  const manifest = useAssetManifest()
  const entrance = useRef(null)
  const inView = useInView(entrance, '0px')
  const hidden = usePageHidden()
  const motion = inView && !hidden ? 'qvd-motion-on' : ''

  // Per-laboratory framing (labTheme.ENTRANCE_ART); the CSS reads these.
  const artVars = art && art.layout !== 'custom'
    ? { '--qvx-art-pct': art.pct, '--qvx-art-fade': `${art.fade}%` }
    : {}

  return (
    <div className="qvx-shell" style={{ '--qvx-hue': id?.hue || '#00D9FF', ...artVars }} data-lab={moduleId}
      data-art-layout={art?.layout || 'split'}>
      <div className="qvx-ambient" aria-hidden="true" />
      <header ref={entrance} className={`qvx-entrance ${motion}`}>
        {/* Back link pinned to the header's upper-left (in flow above the art on narrow screens). */}
        <div className="qvx-entrance-nav">
          <Link to="/" className="qvx-back"><ArrowLeft size={16} aria-hidden="true" /> Dashboard</Link>
        </div>
        <div className="qvx-entrance-art" aria-hidden="true">
          <ArtImage manifest={manifest} id={id?.artSlot} sizes={artSizes(art)} className="qvd-art-fill" eager
            fallback={<div className="qvx-entrance-fallback" />} />
          <span className="qvx-entrance-motion" style={{ color: id?.hue }}>
            <CardMotion moduleId={moduleId} />
          </span>
          {/* Optional spectral light + drifting motes; styled per laboratory (hidden unless a lab override enables it). */}
          <span className="qvx-entrance-spectral" />
          <span className="qvx-entrance-motes" />
        </div>
        <div className="qvx-entrance-scrim" aria-hidden="true" />
        <div className="qvx-entrance-copy">
          <p className="qvx-eyebrow">QuantumVault AI · {id?.eyebrow}</p>
          <h1 className="qvx-title">
            {id?.title[0]} <span>{id?.title[1]}</span>
          </h1>
          {intro && <p className="qvx-intro">{intro}</p>}
          {chips && <div className="qvx-chips">{chips}</div>}
        </div>
      </header>
      <div className="qvx-body">{children}</div>
    </div>
  )
}
