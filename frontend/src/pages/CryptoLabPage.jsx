import CryptoPlayback from '../components/CryptoPlayback'
import React, { useState } from 'react'
import {
  ShieldCheck, LockKeyhole, KeyRound, Combine,
  Play, CheckCircle2,
  AlertTriangle, Activity, Fingerprint, Copy,
  LoaderCircle, ShieldAlert, BookOpen
} from 'lucide-react'
import { cryptoApi } from '../api/cryptoApi'
import LabShell from '../components/LabShell/LabShell.jsx'
import Stage from '../components/LabShell/Stage.jsx'
import CryptoChamber from '../components/CryptoLab/CryptoChamber.jsx'
import { chamberView } from '../components/CryptoLab/cryptoModel.js'

const algorithms = [
  {
    id: 'aes',
    name: 'AES-256-GCM',
    category: 'Symmetric Encryption',
    icon: LockKeyhole,
    description: 'Encrypt and authenticate data using a 256-bit symmetric key.',
    explanation: 'AES-GCM provides confidentiality and integrity. Modified ciphertext fails authentication.',
  },
  {
    id: 'x25519',
    name: 'X25519',
    category: 'Classical Key Agreement',
    icon: KeyRound,
    description: 'Establish a shared secret using elliptic-curve cryptography.',
    explanation: 'X25519 allows two parties to establish a shared secret. It is not designed to resist a sufficiently capable quantum computer.',
  },
  {
    id: 'mlkem',
    name: 'ML-KEM-768',
    category: 'Post-Quantum Security',
    icon: ShieldCheck,
    description: 'Establish a shared secret using lattice-based cryptography.',
    explanation: 'ML-KEM-768 is a standardized key encapsulation mechanism targeting NIST security category 3.',
  },
  {
    id: 'hybrid',
    name: 'Hybrid Cryptography',
    category: 'Classical + Post-Quantum',
    icon: Combine,
    description: 'Combine X25519 and ML-KEM-768 through HKDF-SHA256.',
    explanation: 'This educational experiment combines two shared secrets to derive an AES key. It is not a standardized TLS handshake.',
  },
]

function Verification({ label, value }) {
  return (
    <div className="qv-metric">
      <span>{label}</span>
      <strong className={value ? 'qv-success' : 'qv-danger'}>
        {value
          ? <CheckCircle2 size={18} />
          : <AlertTriangle size={18} />}
        {value ? 'Verified' : 'Failed'}
      </strong>
    </div>
  )
}

function Metric({ label, value }) {
  return (
    <div className="qv-metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

export default function CryptoLabPage() {
  const [algorithm, setAlgorithm] = useState('hybrid')
  const [message, setMessage] = useState(
    'Synthetic bank transaction INR 50000'
  )
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [playbackComplete, setPlaybackComplete] = useState(false)
  const selected = algorithms.find(a => a.id === algorithm)

  async function runExperiment() {
    if (!message.trim() || loading) return

    setLoading(true)
    setPlaybackComplete(false)
    setResult(null)
    setError('')
    setCopied(false)

    try {
      const data = await cryptoApi.runExperiment(
        algorithm, message
      )
      setResult(data)
    } catch (err) {
      setError(err.message || 'Experiment failed')
    } finally {
      setLoading(false)
    }
  }

  async function copyCiphertext() {
    try {
      await navigator.clipboard.writeText(
        result.ciphertext_base64
      )
      setCopied(true)
    } catch {
      setError('Clipboard unavailable. Select and copy the ciphertext manually.')
    }
  }

  return (
    <LabShell moduleId="crypto-lab"
      intro="Explore classical, post-quantum and hybrid cryptographic security through real experiments. Private keys, raw shared secrets and derived keys never leave the backend."
      chips={<span className="qvx-chip"><Activity size={13} aria-hidden="true" /> Local experiment mode</span>}>
    <main className="qv-lab">
      <section className="qv-algorithms">
        {algorithms.map(item => {
          const Icon = item.icon
          return (
            <button
              key={item.id}
              disabled={loading}
              aria-pressed={algorithm === item.id}
              className={`qv-algorithm ${
                algorithm === item.id ? 'selected' : ''
              }`}
              onClick={() => {
                setAlgorithm(item.id)
                setResult(null)
                setError('')
                setCopied(false)
                setPlaybackComplete(false)
              }}
            >
              <Icon size={28} />
              <small>{item.category}</small>
              <h3>{item.name}</h3>
              <p>{item.description}</p>
            </button>
          )
        })}
      </section>

      <div className="qv-workspace">
        <section className="qv-panel">
          <h2><Fingerprint size={21} /> Experiment Setup</h2>

          <label htmlFor="message">
            Synthetic message
          </label>

          <textarea
            id="message"
            value={message}
            disabled={loading}
            maxLength={4096}
            onChange={e => {
              setMessage(e.target.value)
              setResult(null)
              setCopied(false)
              setPlaybackComplete(false)
            }}
            rows={5}
          />

          <div className="qv-character-count">
            {message.length} / 4096 characters
          </div>

          <p className="qv-muted">
            Use synthetic data only. Do not enter passwords,
            personal information or real financial records.
          </p>

          <button
            className="qv-run"
            disabled={loading || !message.trim()}
            onClick={runExperiment}
          >
            {loading
              ? <LoaderCircle className="qv-spin" size={20} />
              : <Play size={20} />}
            {loading ? 'Executing...' : 'Run Live Experiment'}
          </button>

          <div className="qv-learning">
            <BookOpen size={20} />
            <div>
              <h3>Understand the technology</h3>
              <p>{selected.explanation}</p>
            </div>
          </div>
        </section>

        <section className="qv-panel">
          <h2><Activity size={21} /> {selected.name}</h2>
          <p className="qv-muted">{selected.description}</p>
          <div className="qv-metrics">
            <Metric label="Encryption" value="AES-256-GCM" />
            <Metric label="Key size" value="256 bits" />
            <Metric label="Category" value={selected.category} />
          </div>
          {algorithm === 'hybrid' && (
            <p className="qv-muted">
              Educational hybrid construction: two shared secrets combined with HKDF-SHA256 inside
              the backend. This is not the standardised hybrid TLS key exchange; see the TLS &amp; PKI Lab for that.
            </p>
          )}
          <p className="qv-muted">
            Educational visualization of backend operations. This is not a live network packet capture.
          </p>
        </section>
      </div>

      {/* Visual centrepiece: lit from the real experiment result */}
      <div style={{ marginTop: 22 }}>
        {result ? (
          <CryptoPlayback
            key={result.audit_log_id}
            algorithm={algorithm}
            result={result}
            onComplete={() => setPlaybackComplete(true)}
          />
        ) : (
          <Stage title="Cryptographic chamber" kind="CONCEPTUAL" fullscreen
            note={loading ? 'Executing real cryptographic experiment…' : 'Run an experiment to light the chamber with its real result.'}>
            <CryptoChamber view={chamberView(algorithm, 0, null)} evidence={null} algorithm={algorithm} />
          </Stage>
        )}
      </div>

      {error && (
        <div className="qv-error" role="alert">
          <AlertTriangle size={20} /> {error}
        </div>
      )}

      {result && (
        playbackComplete ||
        result.status !== 'SUCCESS' ||
        result.decryption_verified !== true ||
        result.tampering_detected !== true ||
        (algorithm !== 'aes' && result.agreement_verified !== true)
      ) && (
        <section className="qv-results">
          <div className="qv-results-header">
            <h2>Experiment Evidence</h2>
            <span className={
              result.status === 'SUCCESS'
                ? 'qv-success'
                : 'qv-danger'
            }>
              {result.status}
            </span>
          </div>

          <div className="qv-metrics">
            <Verification
              label="Decryption"
              value={result.decryption_verified}
            />

            <div className="qv-metric">
              <span>Tampering detection</span>
              <strong className={
                result.tampering_detected
                  ? 'qv-success'
                  : 'qv-danger'
              }>
                <ShieldAlert size={18} />
                {result.tampering_detected
                  ? 'Tampering rejected'
                  : 'Detection failed'}
              </strong>
            </div>

            {result.agreement_verified !== undefined && (
              <Verification
                label="Key agreement"
                value={result.agreement_verified}
              />
            )}

            <Metric
              label="Encryption time"
              value={
                Number.isFinite(result.encryption_ms)
                  ? `${result.encryption_ms.toFixed(4)} ms`
                  : 'Not available'
              }
            />

            <Metric
              label="Decryption time"
              value={
                Number.isFinite(result.decryption_ms)
                  ? `${result.decryption_ms.toFixed(4)} ms`
                  : 'Not available'
              }
            />

            <Metric
              label="Ciphertext + tag"
              value={`${result.ciphertext_size_bytes} bytes`}
            />

            <Metric
              label="Nonce size"
              value={`${result.nonce_size_bytes} bytes`}
            />

            <Metric
              label="Authentication tag"
              value={`${result.authentication_tag_size_bytes} bytes`}
            />

            {result.public_key_size_bytes !== undefined && (
              <Metric
                label="Public key size"
                value={`${result.public_key_size_bytes} bytes`}
              />
            )}

            {result.kem_ciphertext_size_bytes !== undefined && (
              <Metric
                label="KEM ciphertext"
                value={`${result.kem_ciphertext_size_bytes} bytes`}
              />
            )}

            {result.nist_security_category !== undefined && (
              <Metric
                label="NIST security category"
                value={result.nist_security_category}
              />
            )}

            {result.classical_agreement_verified !== undefined && (
              <Verification
                label="Classical agreement"
                value={result.classical_agreement_verified}
              />
            )}

            {result.pq_agreement_verified !== undefined && (
              <Verification
                label="Post-quantum agreement"
                value={result.pq_agreement_verified}
              />
            )}
          </div>

          <div className="qv-ciphertext">
            <div className="qv-results-header">
              <h3>Encrypted ciphertext (Base64)</h3>
              <button
                className="qv-copy"
                onClick={copyCiphertext}
              >
                <Copy size={15} />
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>

            <pre>{result.ciphertext_base64}</pre>

            <h3>Nonce (Base64)</h3>
            <pre>{result.nonce_base64}</pre>

            <h3>Audit evidence ID</h3>
            <pre>{result.audit_log_id}</pre>
          </div>

          <div className="qv-learning">
            <ShieldCheck size={22} />
            <div>
              <h3>Security boundary</h3>
              <p>
                Private keys, raw shared secrets and derived
                encryption keys are not returned by this experiment.
              </p>
              <p>
                Timing values measure AES-GCM operations,
                not complete key establishment.
              </p>
              {result.protocol_note && (
                <p>{result.protocol_note}</p>
              )}
            </div>
          </div>
        </section>
      )}
    </main>
    </LabShell>
  )
}
