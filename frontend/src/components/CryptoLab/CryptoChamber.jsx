/**
 * QuantumVault AI — cryptographic engineering chamber (Step 32B).
 *
 * Conceptual illustration of a completed backend experiment:
 *   synthetic plaintext → key establishment (cyan classical X25519 strand,
 *   violet post-quantum ML-KEM-768 strand, HKDF-SHA256 for the educational
 *   hybrid) → AES-256-GCM core → sealed ciphertext in transit →
 *   authenticated decryption gate → tampered-ciphertext probe.
 *
 * Lit parts come from cryptoModel.chamberView (stage + real evidence);
 * values printed in the chamber are the experiment's measured values. No
 * key, shared secret or derived key exists in the result or the drawing.
 */

import React from 'react'

const CYAN = '#00D9FF'
const VIOLET = '#A855F7'
const GREEN = '#22C55E'
const RED = '#EF4444'
const AMBER = '#F59E0B'

// Null-safe: before an experiment runs, measured values are absent.
const fmtMs = (v) => (Number.isFinite(v) ? `${v.toFixed(4)} ms` : 'not measured')
const fmtB = (v) => (Number.isFinite(v) ? `${v} B` : '—')
const has = (v) => Number.isFinite(v)
const lerp = (a, b, t) => a + (b - a) * t

function Pod({ x, label, sub, color }) {
  return (
    <g>
      <rect x={x} y="118" width="112" height="124" rx="16" fill="#0c1428" stroke={color} strokeOpacity="0.55" />
      <rect x={x + 30} y="140" width="52" height="34" rx="5" fill="none" stroke={color} strokeOpacity="0.8" />
      <line x1={x + 56} y1="174" x2={x + 56} y2="186" stroke={color} strokeOpacity="0.8" />
      <line x1={x + 40} y1="188" x2={x + 72} y2="188" stroke={color} strokeOpacity="0.8" />
      <text x={x + 56} y="214" textAnchor="middle" fontSize="13" fontWeight="700" fill="#eef2fb">{label}</text>
      <text x={x + 56} y="230" textAnchor="middle" fontSize="10.5" fill="#94a3b8">{sub}</text>
    </g>
  )
}

export default function CryptoChamber({ view, evidence, progress = 1, algorithm }) {
  const m = evidence?.measured || {}
  const p = Math.max(0, Math.min(1, progress))
  const hybrid = algorithm === 'hybrid'
  const keyed = algorithm !== 'aes'
  const plainX = view.stage === 'encrypt' ? lerp(142, 318, p) : 142
  const failCheck = evidence?.failedAt

  return (
    <svg viewBox="0 0 760 330" className="qvx-svg qvc-chamber" role="img"
      aria-label={`Conceptual chamber: ${view.stage} stage of the ${algorithm} experiment${view.failed ? ', experiment verification failed' : ''}.`}>
      <defs>
        <radialGradient id="qvc-core" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={CYAN} stopOpacity="0.45" />
          <stop offset="100%" stopColor="#0a0f20" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Chamber floor grid */}
      <g stroke="#1d2742" strokeWidth="1">
        {[60, 140, 220, 300].map((y) => <line key={y} x1="0" y1={y} x2="760" y2={y} opacity="0.35" />)}
      </g>

      <Pod x={20} label="Sender" sub="client · synthetic data" color={CYAN} />
      <Pod x={628} label="Receiver" sub="server" color={VIOLET} />

      {/* Key establishment lane */}
      {(algorithm === 'x25519' || hybrid) && (
        <g opacity={view.classical ? 1 : 0.18}>
          <path d="M76 118 C 140 40, 260 40, 372 58" fill="none" stroke={CYAN} strokeWidth="3" className={view.classical ? 'qvc-flow' : ''} />
          <path d="M684 118 C 620 40, 500 40, 388 58" fill="none" stroke={CYAN} strokeWidth="1.6" strokeDasharray="4 6" opacity="0.7" />
          <text x="150" y="38" fontSize="11" fill={CYAN}>X25519 · classical key agreement</text>
        </g>
      )}
      {(algorithm === 'mlkem' || hybrid) && (
        <g opacity={view.pq ? 1 : 0.18}>
          <path d="M684 118 C 620 26, 500 26, 388 52" fill="none" stroke={VIOLET} strokeWidth="3" className={view.pq ? 'qvc-flow is-reverse' : ''} />
          <text x="470" y="22" fontSize="11" fill={VIOLET}>ML-KEM-768 · post-quantum KEM</text>
          {has(m.kemCiphertextBytes) && <text x="540" y="76" fontSize="10" fill="#c4b5fd">KEM ciphertext {fmtB(m.kemCiphertextBytes)}</text>}
        </g>
      )}
      {keyed && has(m.publicKeyBytes) && (
        <text x="150" y="76" fontSize="10" fill="#9adfff" opacity={view.classical || view.pq ? 1 : 0.4}>public key {fmtB(m.publicKeyBytes)}</text>
      )}
      {hybrid && (
        <g opacity={view.hkdf ? 1 : 0.25}>
          <circle cx="380" cy="56" r="15" fill="#0c1428" stroke="#7C8CFF" strokeWidth="2" className={view.hkdf ? 'qvc-breathe' : ''} />
          <text x="380" y="60" textAnchor="middle" fontSize="9" fill="#dfe6ff">HKDF</text>
          <text x="404" y="98" fontSize="10" fill="#aab6ff">HKDF-SHA256 · educational construction, not TLS</text>
        </g>
      )}
      {/* Derived / generated AES key (shown as a symbol only; its value never leaves the backend) */}
      <g opacity={view.aesKey ? 1 : 0.2}>
        <line x1="380" y1={hybrid ? 72 : 64} x2="380" y2="130" stroke="#dfe6ff" strokeWidth="1.4" strokeDasharray="3 4" />
        <circle cx="372" cy="118" r="6" fill="none" stroke="#f2f5fc" strokeWidth="1.6" />
        <path d="M378 118 h14 M388 118 v5 M392 118 v4" stroke="#f2f5fc" strokeWidth="1.6" />
        <text x="398" y="138" fontSize="10" fill="#cbd5e1">{keyed ? 'derived AES-256 key · value never shown' : 'AES-256 key · backend only'}</text>
      </g>

      {/* AES-256-GCM core */}
      <circle cx="380" cy="190" r="62" fill="url(#qvc-core)" opacity={view.cipher || view.plaintext ? 1 : 0.4} />
      <polygon points="380,146 418,168 418,212 380,234 342,212 342,168" fill="#0c1428" stroke={CYAN} strokeWidth="2" />
      <text x="380" y="186" textAnchor="middle" fontSize="11" fontWeight="700" fill="#eef2fb">AES-256</text>
      <text x="380" y="201" textAnchor="middle" fontSize="11" fontWeight="700" fill="#eef2fb">-GCM</text>
      {evidence?.valid && (
        <text x="380" y="256" textAnchor="middle" fontSize="10" fill="#9adfff">enc {fmtMs(m.encryptionMs)} · dec {fmtMs(m.decryptionMs)}</text>
      )}

      {/* Plaintext capsule */}
      {view.plaintext && (
        <g transform={`translate(${plainX} 172)`}>
          {[0, 1, 2, 3].map((i) => <rect key={i} x="0" y={i * 9} width={36 - (i % 2) * 8} height="5" rx="2" fill="#e6ebf5" opacity="0.85" />)}
          <text x="0" y="-6" fontSize="9.5" fill="#cbd5e1">plaintext</text>
        </g>
      )}

      {/* Channel and sealed ciphertext */}
      <line x1="420" y1="190" x2="628" y2="190" stroke={CYAN} strokeOpacity="0.35" strokeWidth="2" strokeDasharray="5 7" />
      {view.cipher && !view.transit && !view.decrypt && (
        <g transform="translate(432 180)">{[0, 1, 2].map((i) => <rect key={i} x={i * 14} y="0" width="10" height="20" rx="2" fill={CYAN} opacity={0.5 + i * 0.15} />)}</g>
      )}
      {view.transit && [0, 1, 2].map((i) => {
        const t = (p + i / 3) % 1
        return (
          <g key={i} transform={`translate(${lerp(428, 600, t)} 180)`}>
            <rect width="18" height="20" rx="3" fill="#0c2638" stroke={CYAN} />
            <path d="M5 9 v-3 a4 4 0 0 1 8 0 v3" fill="none" stroke={CYAN} strokeWidth="1.4" />
          </g>
        )
      })}
      {evidence?.valid && (
        <text x="430" y="226" fontSize="10" fill="#9adfff">ciphertext+tag {fmtB(m.ciphertextBytes)} · nonce {fmtB(m.nonceBytes)} · tag {fmtB(m.tagBytes)}</text>
      )}

      {/* Authenticated decryption gate */}
      <g opacity={view.decrypt ? 1 : 0.3}>
        <rect x="604" y="160" width="14" height="60" rx="4" fill="#0c1428" stroke={view.failed && failCheck === 'decrypt' ? RED : GREEN} strokeWidth="2" />
      </g>

      {/* Tamper probe: a modified ciphertext block is refused at the gate */}
      {view.tamper && (
        <g>
          <path d="M520 290 C 560 270, 580 240, 598 214" fill="none" stroke={AMBER} strokeWidth="1.6" strokeDasharray="4 5" />
          <rect x="508" y="282" width="16" height="18" rx="3" fill="#2a1a05" stroke={AMBER} />
          <text x="452" y="318" fontSize="10" fill="#fcd34d">one modified ciphertext byte</text>
          {evidence?.checks?.find((c) => c.id === 'tamper')?.state === 'defended' ? (
            <g>
              <path d="M590 206 L606 222 M606 206 L590 222" stroke={RED} strokeWidth="2.4" />
              <text x="560" y="300" fontSize="10.5" fill="#fca5a5">tag mismatch · message rejected</text>
            </g>
          ) : (
            <text x="560" y="300" fontSize="10.5" fill="#fca5a5">tampering NOT detected</text>
          )}
        </g>
      )}

      {/* Checkpoint states are listed below the drawing (accessible HTML). */}

      {view.verified && (
        <g>
          <rect x="250" y="292" width="260" height="26" rx="13" fill="rgba(34,197,94,0.12)" stroke={GREEN} />
          <text x="380" y="309" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#86efac">Backend evidence verified</text>
        </g>
      )}
      {view.failed && (
        <g>
          <rect x="230" y="292" width="300" height="26" rx="13" fill="rgba(239,68,68,0.12)" stroke={RED} />
          <text x="380" y="309" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#fca5a5">Experiment did not verify — see evidence</text>
        </g>
      )}
    </svg>
  )
}
