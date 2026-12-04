/**
 * QuantumVault AI — Security Experiments Lab (Step 30B).
 *
 * Three REAL, self-contained AES-256-GCM experiments run by the backend with
 * throwaway keys and fixed synthetic messages: replay protection, nonce
 * reuse, and tampering. Every animation is derived from a validated backend
 * response. Hypothetical quantum scenarios live on a separate page (/hndl).
 */

import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { FlaskConical, Ghost, KeyRound, Repeat, ScanLine } from 'lucide-react'

import '../components/SecurityLab/lab.css'
import LabShell from '../components/LabShell/LabShell.jsx'
import Stage from '../components/LabShell/Stage.jsx'
import ReplayLab from '../components/SecurityLab/ReplayLab.jsx'
import NonceLab from '../components/SecurityLab/NonceLab.jsx'
import TamperLab from '../components/SecurityLab/TamperLab.jsx'
import { usePrefersReducedMotion } from '../components/SecurityLab/hooks.js'
import { FOCUS } from '../components/SecurityLab/ui.jsx'

const TABS = [
  { id: 'replay', label: 'Replay protection', icon: Repeat, stage: 'Replay protection pathway' },
  { id: 'nonce', label: 'Nonce reuse', icon: KeyRound, stage: 'Nonce reuse comparison chamber' },
  { id: 'tamper', label: 'Tampering', icon: ScanLine, stage: 'Sealed message containment chamber' },
]

export default function SecurityLabPage() {
  const reducedMotion = usePrefersReducedMotion()
  const [tab, setTab] = useState('replay')

  const onKey = (e) => {
    const i = TABS.findIndex((t) => t.id === tab)
    if (e.key === 'ArrowRight') setTab(TABS[(i + 1) % TABS.length].id)
    if (e.key === 'ArrowLeft') setTab(TABS[(i - 1 + TABS.length) % TABS.length].id)
  }

  return (
    <LabShell moduleId="security-lab"
      intro="Watch what AES-256-GCM really does when messages are replayed, when a nonce is reused, and when a single bit is changed in transit."
      chips={<>
        <span className="qvx-chip">Real experiments · synthetic data</span>
        <span className="qvx-chip">Application layer · not TLS</span>
      </>}>
    <div className="qvx-legacy qvl-backdrop text-white overflow-x-hidden">
      <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8">

        <div className="mb-5 p-3 rounded-xl border border-cyan-qv/40 bg-cyan-qv/5 flex items-start gap-3" role="note">
          <FlaskConical size={18} className="text-cyan-qv shrink-0 mt-0.5" />
          <p className="text-xs text-cyan-50 leading-relaxed">
            <strong className="font-semibold">Real experiments, synthetic data.</strong>{' '}
            Each run performs live AES-256-GCM operations in the local backend with a throwaway
            key and fixed synthetic messages, and records an audit event. Keys, keystreams and
            authentication subkeys are never returned. Diagrams illustrate the returned results;
            they are not packet captures. Hypothetical quantum scenarios are on the{' '}
            <Link to="/hndl" className={`underline text-violet-light inline-flex items-center gap-1 ${FOCUS}`}>
              <Ghost size={12} /> HNDL simulation
            </Link>{' '}page.
          </p>
        </div>

        <div role="tablist" aria-label="Security experiments" className="flex flex-wrap gap-2 mb-5" onKeyDown={onKey}>
          {TABS.map((t) => {
            const Icon = t.icon
            const active = tab === t.id
            return (
              <button key={t.id} role="tab" type="button" id={`tab-${t.id}`}
                aria-selected={active} aria-controls={`panel-${t.id}`} tabIndex={active ? 0 : -1}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-sm font-semibold transition-all ${FOCUS} ${
                  active ? 'bg-violet/30 border-violet text-white qvl-glow-violet' : 'bg-navy-light border-navy-mid text-gray-300 hover:border-violet/50'}`}>
                <Icon size={16} /> {t.label}
              </button>
            )
          })}
        </div>

        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          <Stage title={TABS.find((t) => t.id === tab).stage} kind="RECORDED" fullscreen
            note="Recorded playback of the real experiment returned by the backend. Playback never calls the backend.">
            {({ active }) => (
              <>
                {tab === 'replay' && <ReplayLab reducedMotion={reducedMotion} active={active} />}
                {tab === 'nonce' && <NonceLab reducedMotion={reducedMotion} active={active} />}
                {tab === 'tamper' && <TamperLab reducedMotion={reducedMotion} active={active} />}
              </>
            )}
          </Stage>
        </div>

        <p className="mt-10 text-center text-xs text-gray-500">
          QuantumVault AI · Security Experiments · Local laboratory · Synthetic data only
        </p>
      </div>
    </div>
    </LabShell>
  )
}
