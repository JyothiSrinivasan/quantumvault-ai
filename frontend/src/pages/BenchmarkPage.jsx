
import React, { useEffect, useMemo, useState, useRef } from 'react'

import LabShell from '../components/LabShell/LabShell.jsx'
import Stage from '../components/LabShell/Stage.jsx'
import MeasurementArena from '../components/BenchLab/MeasurementArena.jsx'
import { BENCHMARK_METHODOLOGY, arenaTimeline, arenaView } from '../components/BenchLab/benchModel.js'

import {
  Activity,
  Lock,
  KeyRound,
  ShieldCheck,
  Layers,
  Play,
  Database,
  Download,
  BarChart3,
  Loader2,
  AlertTriangle
} from 'lucide-react'

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell
} from 'recharts'

import { cryptoApi } from '../api/cryptoApi'

const algorithms = [
  {
    id: 'aes',
    name: 'AES-256-GCM',
    type: 'Symmetric baseline',
    icon: Lock,
    color: '#22d3ee'
  },
  {
    id: 'x25519',
    name: 'X25519',
    type: 'Classical key agreement',
    icon: KeyRound,
    color: '#60a5fa'
  },
  {
    id: 'mlkem',
    name: 'ML-KEM-768',
    type: 'Post-quantum security',
    icon: ShieldCheck,
    color: '#a78bfa'
  },
  {
    id: 'hybrid',
    name: 'Hybrid Cryptography',
    type: 'Classical + Post-Quantum',
    icon: Layers,
    color: '#c084fc'
  }
]

const metricOptions = [
  ['mean_ms', 'Mean'],
  ['median_ms', 'Median'],
  ['p95_ms', 'P95'],
  ['min_ms', 'Minimum'],
  ['max_ms', 'Maximum'],
  ['std_ms', 'Std. deviation']
]

const formatMs = value =>
  Number.isFinite(value)
    ? value.toFixed(6)
    : '—'

const operationName = value =>
  value.replaceAll('_', ' ')

function downloadFile(content, name, type) {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = name
  link.click()

  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function BenchmarkPage() {

  const [algorithm, setAlgorithm] = useState('hybrid')
  const [iterations, setIterations] = useState(100)
  const [payload, setPayload] = useState(1024)

  const [results, setResults] = useState([])
  const [history, setHistory] = useState([])
  const [activeResult, setActiveResult] = useState(null)

  const [metric, setMetric] = useState('mean_ms')
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const evidenceRef = useRef(null)

  const [inspectRequest, setInspectRequest] = useState(0)

  async function loadHistory() {
    try {
      const data = await cryptoApi.benchmarkHistory()
      setHistory(data.results || [])
    } catch {
      setError('Unable to retrieve benchmark history.')
    }
  }

  useEffect(() => {
    loadHistory()
  }, [])

  useEffect(() => {
    if (inspectRequest > 0) {
      evidenceRef.current?.scrollIntoView({
        behavior: window.matchMedia(
          '(prefers-reduced-motion: reduce)'
        ).matches ? 'auto' : 'smooth',
        block: 'start'
      })
    }
  }, [inspectRequest])

  async function runBenchmark(runAll = false) {
    setRunning(true)
    setError('')
    setResults([])
    setActiveResult(null)

    const selected = runAll
      ? algorithms.map(item => item.id)
      : [algorithm]

    const completed = []

    try {
      for (let i = 0; i < selected.length; i++) {

        const id = selected[i]

        setProgress(
          `Running ${id.toUpperCase()} — ${i + 1}/${selected.length}`
        )

        const result = await cryptoApi.benchmark(
          id,
          iterations,
          payload
        )

        if (
          result.status !== 'SUCCESS' ||
          result.verified_iterations !== iterations
        ) {
          throw new Error('Benchmark verification failed.')
        }

        completed.push(result)

        setResults([...completed])
        setActiveResult(result)
      }

      setProgress('Benchmark completed successfully.')

    } catch (err) {

      const detail = err.response?.data?.detail

      setError(
        typeof detail === 'string'
          ? detail
          : err.message || 'Benchmark failed.'
      )

      setProgress('Benchmark interrupted.')

    } finally {
      await loadHistory()
      setRunning(false)
    }
  }

  const total =
    activeResult?.measurements?.total_experiment

  // Arena: this run's results, or the inspected record when no run is shown.
  // Only validated backend results are drawn (benchModel.arenaView).
  const arena = useMemo(
    () => arenaView(results.length ? results : activeResult ? [activeResult] : []),
    [results, activeResult]
  )
  const arenaSteps = useMemo(() => (running ? [] : arenaTimeline(arena)), [arena, running])

  const comparison = results.map(item => ({
    name: item.algorithm_id.toUpperCase(),
    value: item.measurements.total_experiment[metric],
    color: algorithms.find(
      a => a.id === item.algorithm_id
    )?.color || '#22d3ee'
  }))

  const operations = Object.entries(
    activeResult?.measurements || {}
  )
    .filter(([name]) => name !== 'total_experiment')
    .map(([name, values]) => ({
      name: operationName(name),
      value: values[metric]
    }))

  function exportJSON() {
    downloadFile(
      JSON.stringify(activeResult, null, 2),
      `quantumvault-${activeResult.run_id}.json`,
      'application/json'
    )
  }

  function exportCSV() {

    const rows = [
      [
        'run_id',
        'algorithm',
        'payload_bytes',
        'operation',
        'iterations',
        'mean_ms',
        'median_ms',
        'p95_ms',
        'min_ms',
        'max_ms',
        'std_ms'
      ].join(',')
    ]

    Object.entries(activeResult.measurements)
      .forEach(([name, values]) => {

        rows.push([
          activeResult.run_id,
          activeResult.algorithm_id,
          activeResult.payload_bytes,
          name,
          values.iterations,
          values.mean_ms,
          values.median_ms,
          values.p95_ms,
          values.min_ms,
          values.max_ms,
          values.std_ms
        ].join(','))

      })

    downloadFile(
      rows.join('\n'),
      `quantumvault-${activeResult.run_id}.csv`,
      'text/csv'
    )
  }

  return (
    <LabShell moduleId="benchmarks"
      intro="Measure classical, post-quantum and hybrid cryptographic performance using real experiments. Every number below comes from a recorded backend benchmark."
      chips={<>
        <span className="qvx-chip"><Activity size={13} aria-hidden="true" /> LIVE LOCAL BENCHMARK MODE</span>
        <span className="qvx-chip">Primitive benchmarks · not TLS handshake latency</span>
      </>}>
    <main className="qv-lab qv-benchmark">

      <section className="qv-algorithms">

        {algorithms.map(item => {

          const Icon = item.icon

          return (
            <button
              key={item.id}
              disabled={running}
              className={`qv-algorithm ${
                algorithm === item.id ? 'selected' : ''
              }`}
              onClick={() => setAlgorithm(item.id)}
            >
              <Icon size={26} />
              <small>{item.type}</small>
              <h3>{item.name}</h3>
            </button>
          )
        })}

      </section>

      <section className="qv-panel">

        <h2>
          <Activity size={20} />
          Benchmark Configuration
        </h2>

        <div className="qvb-controls">

          <label>
            Number of iterations

            <select
              value={iterations}
              disabled={running}
              onChange={e =>
                setIterations(Number(e.target.value))
              }
            >
              {[10, 50, 100, 250, 500].map(n => (
                <option key={n} value={n}>
                  {n} iterations
                </option>
              ))}
            </select>
          </label>

          <label>
            Synthetic payload size

            <select
              value={payload}
              disabled={running}
              onChange={e =>
                setPayload(Number(e.target.value))
              }
            >
              <option value={64}>64 bytes</option>
              <option value={1024}>1 KiB</option>
              <option value={10240}>10 KiB</option>
              <option value={102400}>100 KiB</option>
            </select>
          </label>

        </div>

        <div className="qvb-controls">

          <button
            className="qv-run"
            disabled={running}
            onClick={() => runBenchmark(false)}
          >
            {running
              ? <Loader2 className="qv-spin" size={18} />
              : <Play size={18} />
            }
            Run Selected Benchmark
          </button>

          <button
            className="qv-run"
            disabled={running}
            onClick={() => runBenchmark(true)}
          >
            <Layers size={18} />
            Compare All Four
          </button>

        </div>

        <p className="qv-muted" role="status">
          {progress || 'Configure and execute an experiment.'}
        </p>

        {error && (
          <div className="qv-error" role="alert">
            <AlertTriangle size={20} />
            {error}
          </div>
        )}

      </section>

      <Stage title="Performance measurement arena" kind={arena.hasEvidence && !running ? 'RECORDED' : 'CONCEPTUAL'} fullscreen
        note="Recorded playback of backend benchmark results. Pulse speed encodes the recorded mean on a relative scale; it is not live iteration telemetry.">
        {({ active }) => (
          <MeasurementArena view={arena} timeline={arenaSteps} active={active} running={running} />
        )}
      </Stage>

      {results.length > 0 && (

        <section className="qv-results">

          <h2>
            <BarChart3 size={20} />
            Performance Comparison
          </h2>

          <div className="qvb-controls">

            <label>
              Statistical metric

              <select
                value={metric}
                onChange={e => setMetric(e.target.value)}
              >
                {metricOptions.map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>

            </label>

            <label>
              Inspect configuration

              <select
                value={activeResult?.run_id || ''}
                onChange={e => setActiveResult(
                  results.find(
                    r => r.run_id === e.target.value
                  )
                )}
              >
                {activeResult &&
                  !results.some(
                    r => r.run_id === activeResult.run_id
                  ) && (
                    <option value={activeResult.run_id}>
                      Historical: {activeResult.algorithm}
                    </option>
                  )
                }

                {results.map(item => (
                  <option
                    key={item.run_id}
                    value={item.run_id}
                  >
                    {item.algorithm}
                  </option>
                ))}
              </select>

            </label>

          </div>

          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={comparison}>
              <CartesianGrid
                stroke="#263449"
                strokeDasharray="3 3"
              />

              <XAxis
                dataKey="name"
                stroke="#94a3b8"
              />

              <YAxis
                stroke="#94a3b8"
                unit=" ms"
              />

              <Tooltip
                contentStyle={{
                  background: '#111827',
                  border: '1px solid #334155',
                  color: '#e2e8f0'
                }}
                formatter={value => [
                  `${formatMs(value)} ms`,
                  'Execution time'
                ]}
              />

              <Bar
                dataKey="value"
                radius={[6, 6, 0, 0]}
                isAnimationActive={false}
              >
                {comparison.map(item => (
                  <Cell
                    key={item.name}
                    fill={item.color}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>

          <p className="qv-muted">
            Lower execution time does not necessarily
            indicate stronger security.
          </p>

        </section>
      )}

      {activeResult && total && (

        <>

          <section className="qv-results">

            <h2>
              <ShieldCheck size={20} />
              {activeResult.algorithm} — Verified Results
            </h2>

            <div className="qv-metrics">

              <div className="qv-metric">
                <span>Verified iterations</span>
                <strong className="qv-success">
                  {activeResult.verified_iterations}
                  /{activeResult.iterations}
                </strong>
              </div>

              <div className="qv-metric">
                <span>Mean total time</span>
                <strong>
                  {formatMs(total.mean_ms)} ms
                </strong>
              </div>

              <div className="qv-metric">
                <span>Median total time</span>
                <strong>
                  {formatMs(total.median_ms)} ms
                </strong>
              </div>

              <div className="qv-metric">
                <span>P95 total time</span>
                <strong>
                  {formatMs(total.p95_ms)} ms
                </strong>
              </div>

              <div className="qv-metric">
                <span>Payload</span>
                <strong>
                  {activeResult.payload_bytes} bytes
                </strong>
              </div>

              <div className="qv-metric">
                <span>AES ciphertext + tag</span>
                <strong>
                  {activeResult.ciphertext_size_bytes} B
                </strong>
              </div>

            </div>

          </section>

          <section className="qv-results">

            <h2>
              <Activity size={20} />
              Operation-Level Intelligence
            </h2>

            <ResponsiveContainer
              width="100%"
              height={Math.max(240, operations.length * 45)}
            >
              <BarChart
                data={operations}
                layout="vertical"
                margin={{ left: 10, right: 25 }}
              >

                <CartesianGrid
                  stroke="#263449"
                  strokeDasharray="3 3"
                />

                <XAxis
                  type="number"
                  stroke="#94a3b8"
                  unit=" ms"
                />

                <YAxis
                  type="category"
                  dataKey="name"
                  width={150}
                  stroke="#94a3b8"
                  tick={{ fontSize: 11 }}
                />

                <Tooltip
                  contentStyle={{
                    background: '#111827',
                    border: '1px solid #334155'
                  }}
                  formatter={value => [
                    `${formatMs(value)} ms`,
                    'Execution time'
                  ]}
                />

                <Bar
                  dataKey="value"
                  fill="#a78bfa"
                  radius={[0, 5, 5, 0]}
                  isAnimationActive={false}
                />

              </BarChart>
            </ResponsiveContainer>

            <div className="qvb-table-wrap">
              <table className="qvb-table">

                <thead>
                  <tr>
                    <th>Operation</th>
                    {metricOptions.map(([key, name]) => (
                      <th key={key}>{name} (ms)</th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {Object.entries(
                    activeResult.measurements
                  ).map(([name, values]) => (
                    <tr key={name}>
                      <td>{operationName(name)}</td>

                      {metricOptions.map(([key]) => (
                        <td key={key}>
                          {formatMs(values[key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>

              </table>
            </div>

          </section>

          <section
  		ref={evidenceRef}
  		className="qv-results qvb-inspector"
	   >

  		 <h2>
       			<Database size={20} />
    			Evidence Inspector
  		 </h2>

  		 <div className="qvb-inspector-title">
    			{activeResult.algorithm}
  		 </div>

            <div className="qvb-evidence">

              <p>
                <strong>Run ID:</strong>
                {' '}{activeResult.run_id}
              </p>

              <p>
                <strong>Audit ID:</strong>
                {' '}{activeResult.audit_log_id}
              </p>

              <p>
                <strong>Execution time:</strong>
                {' '}{activeResult.created_at}
              </p>

              <p>
                <strong>Warm-up iterations:</strong>
                {' '}{activeResult.warmup_iterations}
              </p>

              <p>
                <strong>Evidence mode:</strong>
                {' '}{activeResult.mode}
              </p>

            </div>

            <p className="qv-muted">
              {activeResult.measurement_note}
            </p>

            <div className="qv-playback-controls">

              <button onClick={exportJSON}>
                <Download size={15} />
                Export JSON
              </button>

              <button onClick={exportCSV}>
                <Download size={15} />
                Export CSV
              </button>

            </div>

          </section>

        </>
      )}

      <section className="qv-results">

        <h2>
          <Database size={20} />
          Benchmark History
        </h2>

        {history.length === 0 ? (
          <p className="qv-muted">
            No stored benchmark records available.
          </p>
        ) : (

          <div className="qvb-table-wrap">

            <table className="qvb-table">

              <thead>
                <tr>
                  <th>Algorithm</th>
                  <th>Iterations</th>
                  <th>Payload</th>
                  <th>Mean (ms)</th>
                  <th>Timestamp</th>
                  <th>Evidence</th>
                </tr>
              </thead>

              <tbody>

                {history.map(item => (

                  <tr key={item.run_id}>

                    <td>{item.algorithm}</td>
                    <td>{item.iterations}</td>
                    <td>{item.payload_bytes} B</td>

                    <td>
                      {formatMs(
                        item.measurements
                          ?.total_experiment?.mean_ms
                      )}
                    </td>

                    <td>
                      {new Date(
                        item.created_at
                      ).toLocaleString()}
                    </td>

                    <td>
                      
                      <button
                        className={`qv-copy ${
                          activeResult?.run_id === item.run_id
                            ? 'qvb-inspect-active'
                            : ''
                        }`}
                        disabled={running}
                        onClick={() => {
                          setActiveResult(item)
                          setInspectRequest(previous => previous + 1)
                        }}
                      >
                        {activeResult?.run_id === item.run_id
                          ? 'Inspect Again'
                          : 'Inspect'}
                      </button>

                    </td>

                  </tr>

                ))}

              </tbody>

            </table>

          </div>
        )}

      </section>

      <div className="qv-learning">

        <ShieldCheck size={22} />

        <div>
          <h3>Scientific measurement boundaries</h3>

          <p>
            All displayed timings originate from real local
            cryptographic operations. These experiments
            do not measure TLS handshake latency or
            production network performance.
          </p>

          {/* Step 37: benchmark methodology disclosure. */}
          <p>
            {BENCHMARK_METHODOLOGY}
          </p>

          <p>
            The Performance Analyst uses only a complete,
            verified set of X25519, ML-KEM-768 and hybrid
            runs recorded with the same payload size and
            iteration count.
          </p>
        </div>

      </div>

    </main>
    </LabShell>
  )
}
