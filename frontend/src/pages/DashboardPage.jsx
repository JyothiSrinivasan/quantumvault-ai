/**
 * QuantumVault AI — dashboard (Step 32). Read-only.
 *
 * Sections: a full-bleed cinematic hero (conceptual 3D vault chamber over
 * optional painted backdrop, or a still poster), the system overview from
 * recorded backend data, the ten laboratory modules by domain with key art,
 * the AI command centre and the migration journey. Every metric names its
 * source and scope; see components/Dashboard/dashboardModel.js.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowRight, RefreshCw } from 'lucide-react'

import '../components/Dashboard/dashboard.css'
import HeroStage from '../components/Dashboard/HeroStage.jsx'
import SystemOverview from '../components/Dashboard/SystemOverview.jsx'
import ModuleGrid from '../components/Dashboard/ModuleGrid.jsx'
import AgentCommandCentre from '../components/Dashboard/AgentCommandCentre.jsx'
import MigrationJourney from '../components/Dashboard/MigrationJourney.jsx'
import { useDashboardData } from '../components/Dashboard/useDashboardData.js'
import { useAssetManifest } from '../components/Dashboard/ArtImage.jsx'
import { ArtDefs } from '../components/Dashboard/ModuleArt.jsx'
import { usePrefersReducedMotion } from '../components/SecurityLab/hooks.js'
import { useWorkflowStore } from '../store/useWorkflowStore'
import { useCinematicAudio } from '../experience/audio/CinematicAudioProvider.jsx'

function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

function BackendDot({ health }) {
  const state = health.status === 'loading' ? 'wait' : health.status === 'ok' && health.data?.status === 'ok' ? 'ok' : 'bad'
  const label = state === 'wait' ? 'checking' : state === 'ok' ? 'online' : 'unavailable'
  return (
    <span className="qvd-status" role="status">
      <span className={`qvd-dot ${state}`} aria-hidden="true" /> Backend {label}
    </span>
  )
}

export default function DashboardPage() {
  const sessionId = useWorkflowStore((s) => s.sessionId)
  const { resources, refresh, loading } = useDashboardData(sessionId)
  const reducedMotion = usePrefersReducedMotion()
  const now = useNow()
  const modulesHeading = useRef(null)
  const manifest = useAssetManifest()
  const audio = useCinematicAudio()

  // Step 33A: start cinematic audio synchronously inside this trusted click,
  // before the lazy /experience route loads (so browser user activation is used).
  const beginExperience = useCallback(() => { audio?.begin('vault') }, [audio])

  const explore = useCallback((e) => {
    e.preventDefault()
    document.getElementById('qvd-modules')?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' })
    modulesHeading.current?.focus({ preventScroll: true })
  }, [reducedMotion])

  return (
    <div className="qvd-page">
      <ArtDefs />

      <header className="qvd-topbar">
        <p className="qvd-brand"><span className="c">Quantum</span><span className="v">Vault</span> AI</p>
        <div className="qvd-status">
          <BackendDot health={resources.health} />
          <button type="button" className="qvd-refresh" onClick={refresh} disabled={loading}>
            <RefreshCw size={13} aria-hidden="true" className={loading ? 'qvd-spin' : ''} />
            {loading ? 'Refreshing…' : 'Refresh data'}
          </button>
        </div>
      </header>

      <main>
        <section className="qvd-hero" aria-labelledby="qvd-hero-title">
          <HeroStage manifest={manifest} />
          <div className="qvd-hero-scrim" aria-hidden="true" />
          <div className="qvd-hero-copy">
            <p className="qvd-kicker">Post-quantum security laboratory</p>
            <h1 id="qvd-hero-title" className="qvd-h1">
              Reinventing digital trust for the <span className="accent">quantum era.</span>
            </h1>
            <p className="qvd-lede">
              A local laboratory for post-quantum migration: real TLS 1.3 handshakes, measured
              cryptographic benchmarks, evidence-bound AI agents and a human-approved move from
              classical X25519 to hybrid X25519 + ML-KEM-768.
            </p>
            <div className="qvd-ctas">
              <Link to="/experience" className="qvd-cta primary" onClick={beginExperience}>
                Begin the experience <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <a href="#qvd-modules" onClick={explore} className="qvd-cta secondary">
                Explore the security laboratory <ArrowDown size={16} aria-hidden="true" />
              </a>
            </div>
          </div>
        </section>

        <div className="qvd-wrap">
          <SystemOverview resources={resources} now={now} />
          <ModuleGrid ref={modulesHeading} manifest={manifest} />
          <AgentCommandCentre resources={resources} now={now} reducedMotion={reducedMotion} manifest={manifest} />
          <MigrationJourney sessionId={sessionId} resources={resources} manifest={manifest} />
        </div>
      </main>

      <footer className="qvd-wrap qvd-footer">
        <p>
          QuantumVault AI is a controlled educational security laboratory for cryptographic
          experimentation, post-quantum migration analysis and evidence-backed security
          investigations. Illustrations marked conceptual are not measurements.
        </p>
        <p>Kiroween 2026 · Frankenstein category</p>
      </footer>
    </div>
  )
}
