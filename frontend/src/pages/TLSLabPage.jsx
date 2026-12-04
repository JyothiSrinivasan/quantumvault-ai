
import React, { useState, useEffect, useMemo } from 'react'

import {
  ArrowLeft,
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  Atom,
  Play,
  Loader2,
  Fingerprint,
  Download,
  Server,
  Monitor,
  LockKeyhole,
  AlertTriangle,
} from 'lucide-react'

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Cell,
} from 'recharts'

import { tlsApi } from '../api/tlsApi'
import { unsupportedMessage } from '../api/labStatus'
import LabShell from '../components/LabShell/LabShell.jsx'
import Stage from '../components/LabShell/Stage.jsx'
import TlsTunnel from '../components/TlsLab/TlsTunnel.jsx'
import { tunnelModel } from '../components/TlsLab/tlsModel.js'

const experiments = [
  {
    id: 'classical',
    title: 'Classical TLS',
    subtitle: 'X25519',
    description: 'Establish a real classical TLS 1.3 connection.',
    icon: KeyRound,
    color: '#22d3ee',
  },
  {
    id: 'hybrid',
    title: 'Hybrid Post-Quantum TLS',
    subtitle: 'X25519MLKEM768',
    description: 'Verify real hybrid key establishment.',
    icon: Atom,
    color: '#a78bfa',
  },
  {
    id: 'hostname_mismatch',
    title: 'Hostname Mismatch',
    subtitle: 'Identity verification',
    description: 'Reject a mismatched server identity.',
    icon: ShieldAlert,
    color: '#f87171',
  },
  {
    id: 'untrusted_ca',
    title: 'Untrusted Certificate Authority',
    subtitle: 'Certificate trust',
    description: 'Reject an untrusted certificate chain.',
    icon: ShieldAlert,
    color: '#fbbf24',
  },
  {
    id: 'group_mismatch',
    title: 'Cryptographic Group Mismatch',
    subtitle: 'Hybrid-only policy',
    description: 'Reject an incompatible classical-only client.',
    icon: ShieldAlert,
    color: '#f87171',
  },
  {
    id: 'signature_mismatch',
    title: 'Signature Algorithm Mismatch',
    subtitle: 'Authentication compatibility',
    description: 'Reject incompatible client and server signature algorithms.',
    icon: ShieldAlert,
    color: '#f87171',
  },
]

const explanations = {
  CONNECTED:
    'The TLS connection, certificate identity, negotiated group and HTTP response were verified.',
  HOSTNAME_MISMATCH:
    'The certificate did not match the expected server identity. The connection was rejected.',
  UNTRUSTED_CA:
    'The issuing certificate authority was not trusted. The connection was rejected.',
  GROUP_MISMATCH:
    'The client and server offered incompatible cryptographic groups. The connection was rejected.',
  SIGNATURE_MISMATCH:
    'The client and server offered incompatible signature algorithms. The connection was rejected.',
}

export default function TLSLabPage() {

  const [selected, setSelected] = useState('hybrid')
  const [authentication, setAuthentication] = useState('rsa')
  const [profiles, setProfiles] = useState([])
  const [availableExperiments, setAvailableExperiments] = useState([])
  const [loadingProfiles, setLoadingProfiles] = useState(true)
  const [profileError, setProfileError] = useState('')
  const [results, setResults] = useState([])
  const [activeResult, setActiveResult] = useState(null)
  const [running, setRunning] = useState(false)
  const [current, setCurrent] = useState('')
  const [error, setError] = useState('')
  
  useEffect(() => {
    let cancelled = false

    async function loadProfiles() {
      try {
        const data = await tlsApi.getExperiments()

        if (!cancelled) {
          setProfiles(data.authentication_profiles || [])
          setAvailableExperiments(data.experiments || [])
        }
      } catch (err) {
        if (!cancelled) {
          setProfileError(err.message)
        }
      } finally {
        if (!cancelled) {
          setLoadingProfiles(false)
        }
      }
    }

    loadProfiles()

    return () => {
      cancelled = true
    }
  }, [])

  const supportedExperiments = experiments.filter(
    experiment => availableExperiments.some(
      item => item.id === experiment.id
    )
  )

  const selectedProfile = profiles.find(
    profile => profile.id === authentication
  )

  const totalConfigurations =
    profiles.length * supportedExperiments.length

  const passedCount = results.filter(
    result => result.test_passed
  ).length

  const connected =
    activeResult?.actual_outcome === 'CONNECTED'

  const verifiedConnection =
    connected && activeResult?.test_passed

  const rejected =
    activeResult?.test_passed &&
    activeResult?.expected_outcome !== 'CONNECTED'

  const tunnel = useMemo(() => tunnelModel(activeResult), [activeResult])

  async function execute(ids) {

    setRunning(true)
    setError('')

    try {

      for (const id of ids) {

        setCurrent(id)

        const result = await tlsApi.runExperiment(
          id,
          authentication
        )

        setResults(previous => [
          ...previous.filter(
            item => !(
              item.experiment === id &&
              item.authentication_profile === authentication
            )
          ),
          result,
        ])

        setActiveResult(result)
      }

    } catch (err) {

      const detail = err.response?.data?.detail

      // Step 37: an UNSUPPORTED environment is not a failed experiment.
      setError(
        unsupportedMessage(err) ||
        err.message || 'TLS experiment execution failed.'
      )

    } finally {

      setRunning(false)
      setCurrent('')
    }
  }

  
  function exportEvidence() {

    if (!results.length) {
      setError('No experiment evidence to export.')
      return
    }

    try {

      const json = JSON.stringify(
        results,
        null,
        2
      )

      const blob = new Blob(
        [json],
        { type: 'application/json;charset=utf-8' }
      )

      const url = URL.createObjectURL(blob)

      const link = document.createElement('a')

      const timestamp = new Date()
        .toISOString()
        .replace(/[:.]/g, '-')

      link.href = url

      link.download =
        `quantumvault-tls-evidence-${timestamp}.json`

      link.style.display = 'none'

      document.body.appendChild(link)

      link.click()

      setTimeout(() => {
        link.remove()
        URL.revokeObjectURL(url)
      }, 10000)

      setError('')

    } catch (err) {

      setError(
        err.message || 'Evidence export failed.'
      )

    }
  }


  const chartData = results.map(result => {

    const experiment = experiments.find(
      item => item.id === result.experiment
    )

    return {
      name:
        result.authentication_algorithm +
        ' / ' +
        result.experiment,

      time: result.connection_execution_ms,

      color: experiment?.color || '#94a3b8',
    }
  })
    .filter(Boolean)

  return (

    <LabShell moduleId="tls-lab"
      intro="Real classical and hybrid post-quantum TLS 1.3 connections, certificate validation and adversarial security experiments, run with OpenSSL on this machine."
      chips={<span className="qvx-chip">Live local OpenSSL</span>}>
    <main className="qvt-page">

      <div className="qvt-stats">

        <div className="qvt-panel">
          <span>Supported configurations</span>
          <strong>{totalConfigurations}</strong>
        </div>

        <div className="qvt-panel">
          <span>Executed this session</span>
          <strong>
            {results.length}/{totalConfigurations}
          </strong>
        </div>

        <div className="qvt-panel">
          <span>Verified tests</span>
          <strong className="qvt-green">
            {passedCount}
          </strong>
        </div>

        <div className="qvt-panel">
          <span>Execution environment</span>
          <strong className="qvt-small">
            LIVE LOCAL
          </strong>
        </div>

      </div>

      <section className="qvt-panel">

        <h2>Authentication Profile</h2>

        <p className="qvt-muted">
          Select the server authentication algorithm.
          Key establishment and authentication are
          independent cryptographic mechanisms.
        </p>

        {loadingProfiles && (
          <p className="qvt-muted">
            Loading authentication profiles...
          </p>
        )}

        {profileError && (
          <div className="qvt-error">
            {profileError}
          </div>
        )}

        <div className="qvt-experiments">

          {profiles.map(profile => (

            <button
              key={profile.id}
              disabled={running}
              aria-pressed={
                authentication === profile.id
              }
              onClick={() => {
                setAuthentication(profile.id)
                setActiveResult(null)
                setError('')
              }}
              className={
                'qvt-experiment ' +
                (authentication === profile.id
                  ? 'qvt-selected'
                  : '')
              }
            >

              {profile.authentication_type
                === 'POST_QUANTUM'
                ? <ShieldCheck
                    size={28}
                    color="#a78bfa"
                  />
                : <KeyRound
                    size={28}
                    color="#22d3ee"
                  />
              }

              <h3>{profile.label}</h3>

              <small>
                {profile.authentication_type
                  === 'POST_QUANTUM'
                  ? 'Post-Quantum Authentication'
                  : 'Classical Authentication'}
              </small>

              <p>{profile.signature_algorithm}</p>

            </button>

          ))}

        </div>

        <div
          className="qvt-group-label"
          style={{ margin: '16px 0 24px' }}
        >
          Selected authentication:
          {' '}
          {selectedProfile?.label || 'Unavailable'}
        </div>

        <h2>Experiment Selection</h2>

        <div className="qvt-experiments">

          {supportedExperiments.map(experiment => {

            const Icon = experiment.icon

            const result = results.find(
              item =>
                item.experiment === experiment.id &&
                item.authentication_profile === authentication
            )

            return (

              <button
                key={experiment.id}
                disabled={
                  running ||
                  loadingProfiles ||
                  !selectedProfile ||
                  !supportedExperiments.some(
                    item => item.id === selected
                  )
                }
                onClick={() =>
                  setSelected(experiment.id)
                }
                className={
                  'qvt-experiment ' +
                  (selected === experiment.id
                    ? 'qvt-selected'
                    : '')
                }
              >

                <Icon
                  size={25}
                  style={{ color: experiment.color }}
                />

                <h3>{experiment.title}</h3>

                <small>{experiment.subtitle}</small>

                <p>{experiment.description}</p>

                {result && (
                  <span className={
                    result.test_passed
                      ? 'qvt-green'
                      : 'qvt-red'
                  }>
                    {result.test_passed
                      ? 'TEST PASSED'
                      : 'TEST FAILED'}
                  </span>
                )}

              </button>
            )
          })}

        </div>

        
        <div className="qvt-actions">

          <button
            type="button"
            className="qvt-primary"
            disabled={
              running ||
              loadingProfiles ||
              !selectedProfile ||
              !supportedExperiments.some(
                item => item.id === selected
              )
            }
            onClick={() => execute([selected])}
          >
            {running
              ? <Loader2 className="qvt-spin" size={18}/>
              : <Play size={18}/>
            }
            Run Selected Experiment
          </button>

          <button
            type="button"
            className="qvt-secondary"
            disabled={
              running ||
              loadingProfiles ||
              !selectedProfile ||
              !supportedExperiments.length
            }
            onClick={() =>
              execute(
                supportedExperiments.map(item => item.id)
              )
            }
          >
            <ShieldCheck size={18}/>
            Run All Tests for Selected Profile
          </button>

          <button
            type="button"
            className="qvt-secondary"
            disabled={running || !results.length}
            onClick={exportEvidence}
          >
            <Download size={18}/>
            Export Evidence
          </button>

        </div>


        {running && (
          <div className="qvt-running">
            Executing real OpenSSL experiment:
            {' '}{current}
          </div>
        )}

        {error && (
          <div className="qvt-error">
            <AlertTriangle size={18}/>
            {error}
          </div>
        )}

      </section>

      <Stage title="Secure communication tunnel" kind="CONCEPTUAL" fullscreen
        note="Conceptual handshake playback built from the recorded outcome and negotiated parameters. The backend does not capture packets; application data is shown only for a verified connection.">
        {({ active }) => (
          activeResult
            ? <TlsTunnel key={`${activeResult.audit_log_id}-${activeResult.experiment}`} model={tunnel} active={active} />
            : <div className="qvx-caption"><p>{running ? 'Executing live experiment…' : 'Run an experiment to play back its handshake.'}</p></div>
        )}
      </Stage>

      <section className="qvt-panel">

        <div className="qvt-network-status">

          {running
            ? 'Executing live experiment...'
            : !activeResult
              ? 'Run an experiment to inspect the connection.'
              : verifiedConnection
                ? 'VERIFIED ENCRYPTED CONNECTION'
                : rejected
                  ? 'CONNECTION REJECTED AS EXPECTED'
                  : 'EXPERIMENT VERIFICATION FAILED'
          }

        </div>

        {activeResult && (

          <div className="qvt-group-label">

            Client offered: {activeResult.client_group}

            <br/>

            Server configured: {activeResult.server_group}

            <br/>

            Negotiated group:
            {' '}
            {activeResult.evidence.negotiated_group
              || 'Not verified'}

          </div>

        )}

      </section>

      {activeResult && (

        <section className="qvt-panel">

          <div className="qvt-section-title">

            <Fingerprint size={23}/>

            <h2>Evidence Inspector</h2>

          </div>

          <div className={
            'qvt-outcome ' +
            (activeResult.test_passed
              ? 'qvt-green'
              : 'qvt-red')
          }>

            {activeResult.test_passed
              ? 'SECURITY TEST PASSED'
              : 'SECURITY TEST FAILED'}

          </div>

          <p>
            {explanations[activeResult.actual_outcome]
              || 'The expected security outcome was not verified.'}
          </p>

          <div className="qvt-evidence">

            {Object.entries({

              'Experiment': activeResult.experiment,

              'Authentication profile':
                activeResult.authentication_algorithm,

              'Configured authentication type':
                activeResult.configured_authentication_type,

              'Client signature configuration':
                activeResult.client_signature_algorithm,

              'Server signature configuration':
                activeResult.server_signature_algorithm,

              'Root CA PEM size':
                activeResult.certificate_sizes_bytes
                  ?.root_ca_pem != null
                  ? `${activeResult.certificate_sizes_bytes.root_ca_pem} bytes`
                  : null,

              'Server certificate PEM size':
                activeResult.certificate_sizes_bytes
                  ?.server_certificate_pem != null
                  ? `${activeResult.certificate_sizes_bytes.server_certificate_pem} bytes`
                  : null,

              'Server diagnostics':
                activeResult.server_diagnostics?.length
                  ? activeResult.server_diagnostics.join(', ')
                  : 'None recorded',

              'Expected outcome':
                activeResult.expected_outcome,

              'Actual outcome':
                activeResult.actual_outcome,

              'TLS protocol':
                activeResult.evidence.protocol,

              'Negotiated group':
                activeResult.evidence.negotiated_group,

              'Cipher suite':
                activeResult.evidence.cipher_suite,

              'Signature algorithm':
                activeResult.evidence.signature_algorithm,

              'Verified hostname':
                activeResult.evidence.verified_peername,

              'Certificate verified':
                activeResult.evidence.certificate_verified,

              'HTTP status':
                activeResult.evidence.http_status,

              'Exit code':
                activeResult.exit_code,

              'Execution time':
                `${activeResult.connection_execution_ms} ms`,

              'Audit identifier':
                activeResult.audit_log_id,

              'Timestamp':
                activeResult.created_at,

            }).map(([label, value]) => (

              <div
                key={label}
                className="qvt-evidence-field"
              >

                <small>{label}</small>

                <strong>
                  {value === null || value === undefined
                    ? 'Not available'
                    : String(value)}
                </strong>

              </div>

            ))}

          </div>

          <p className="qvt-muted">
            {activeResult.measurement_note}
          </p>

          <p className="qvt-muted">
            {activeResult.security_note}
          </p>

        </section>

      )}

      {results.length > 0 && (

        <section className="qvt-panel">

          <h2>Execution Performance</h2>

          <p className="qvt-muted">
            Latest local execution per experiment.
            Not isolated handshake latency.
          </p>

          <ResponsiveContainer
            width="100%"
            height={300}
          >

            <BarChart data={chartData}>

              <CartesianGrid
                stroke="#293348"
                strokeDasharray="3 3"
              />

              <XAxis
                dataKey="name"
                tick={{ fill: '#94a3b8', fontSize: 10 }}
                interval={0}
                angle={-15}
                height={65}
              />

              <YAxis
                tick={{ fill: '#94a3b8' }}
                unit=" ms"
              />

              <Tooltip
                contentStyle={{
                  background: '#151e30',
                  border: '1px solid #334155',
                  color: '#e2e8f0',
                }}
                formatter={value => [
                  `${value} ms`,
                  'Execution time',
                ]}
              />

              <Bar
                dataKey="time"
                radius={[5, 5, 0, 0]}
              >

                {chartData.map(item => (
                  <Cell
                    key={item.name}
                    fill={item.color}
                  />
                ))}

              </Bar>

            </BarChart>

          </ResponsiveContainer>

        </section>

      )}

      <section className="qvt-panel">

        <h2>Session Test Results</h2>

        {!results.length && (
          <p className="qvt-muted">
            No experiments executed in this session.
          </p>
        )}

        <div className="qvt-table-wrap">

          <table className="qvt-table">

            <thead>
              <tr>
                <th>Experiment</th>
                <th>Authentication</th>
                <th>Outcome</th>
                <th>Result</th>
                <th>Time (ms)</th>
                <th>Evidence</th>
              </tr>
            </thead>

            <tbody>

              {results.map(result => (

                <tr key={
                  `${result.authentication_profile}-${result.experiment}`
                }>

                  <td>{result.experiment}</td>

                  <td>{result.authentication_algorithm}</td>

                  <td>{result.actual_outcome}</td>

                  <td className={
                    result.test_passed
                      ? 'qvt-green'
                      : 'qvt-red'
                  }>
                    {result.test_passed
                      ? 'PASSED'
                      : 'FAILED'}
                  </td>

                  <td>
                    {result.connection_execution_ms}
                  </td>

                  <td>

                    <button
                      className="qvt-secondary"
                      onClick={() => {

                        setActiveResult(result)

                        requestAnimationFrame(() => {
                          document.querySelector(
                            '.qvt-evidence'
                          )?.scrollIntoView({
                            behavior:
                              window.matchMedia(
                                '(prefers-reduced-motion: reduce)'
                              ).matches
                                ? 'auto'
                                : 'smooth',
                            block: 'center',
                          })
                        })
                      }}
                    >
                      Inspect
                    </button>

                  </td>

                </tr>

              ))}

            </tbody>

          </table>

        </div>

      </section>

      <footer className="qvt-muted">
        Controlled educational laboratory.
        Hybrid key establishment does not make classical
        RSA or ECDSA authentication post-quantum secure.
        ML-DSA authentication must be confirmed through
        actual negotiated signature evidence.
      </footer>

    </main>
    </LabShell>
  )
}
