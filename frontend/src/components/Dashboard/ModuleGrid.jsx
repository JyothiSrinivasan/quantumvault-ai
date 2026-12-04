import React, { forwardRef, useRef } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'

import Emblem from './Emblems.jsx'
import ModuleArt from './ModuleArt.jsx'
import { MODULES, MODULE_HUES, modulesByDomain } from './modules.js'
import { useInView, usePageHidden, useReveal } from './useReveal.js'

function DomainSection({ domain, manifest }) {
  const [ref, cls] = useReveal()
  // Card motion runs continuously, but only while this section is on screen
  // and the tab is visible.
  const list = useRef(null)
  const inView = useInView(list, '80px')
  const hidden = usePageHidden()
  const motion = inView && !hidden ? 'qvd-motion-on' : ''

  return (
    <section ref={ref} className={`qvd-domain qvd-domain-${domain.accent} ${cls}`} aria-labelledby={`qvd-domain-${domain.id}`}>
      <header className="qvd-domain-head">
        <span className={`qvd-domain-bar qvd-tone-${domain.accent}`} aria-hidden="true" />
        <div>
          <h3 id={`qvd-domain-${domain.id}`} className="qvd-domain-title">{domain.title}</h3>
          <p className="qvd-domain-blurb">{domain.blurb}</p>
        </div>
      </header>
      <ul ref={list} className={`qvd-module-list ${motion}`}>
        {domain.modules.map((m, i) => (
          <li key={m.id} style={{ '--qvd-delay': `${i * 90}ms` }}>
            <Link to={m.path} className={`qvd-module qvd-accent-${domain.accent}`} data-module={m.id}
              style={{ '--qvd-hue': MODULE_HUES[m.id] }}>
              <span className="qvd-module-hue" style={{ color: MODULE_HUES[m.id] }}>
                <ModuleArt manifest={manifest} moduleId={m.id} accent={domain.accent} />
              </span>
              <span className="qvd-module-badge"><Emblem kind={m.emblem} hue={MODULE_HUES[m.id]} accent={domain.accent} /></span>
              <span className="qvd-module-body">
                <span className="qvd-module-title">{m.title}</span>
                <span className="qvd-module-desc">{m.desc}</span>
                <span className="qvd-module-cta">{m.cta} <ArrowRight size={13} aria-hidden="true" /></span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

const ModuleGrid = forwardRef(function ModuleGrid({ manifest }, headingRef) {
  return (
    <section id="qvd-modules" className="qvd-section" aria-labelledby="qvd-modules-title">
      <div className="qvd-section-head">
        <p className="qvd-eyebrow">Security laboratory</p>
        <h2 id="qvd-modules-title" ref={headingRef} tabIndex={-1} className="qvd-h2">
          {MODULES.length} laboratory modules in four domains
        </h2>
      </div>
      <div className="qvd-domain-stack">
        {modulesByDomain().map((d) => <DomainSection key={d.id} domain={d} manifest={manifest} />)}
      </div>
    </section>
  )
})

export default ModuleGrid
