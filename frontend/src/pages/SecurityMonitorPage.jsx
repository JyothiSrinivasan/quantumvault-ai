/**
 * QuantumVault AI — AI Security Monitor
 *
 * A defensive telemetry command centre for the local AI laboratory.
 * All data is derived from actual backend guardrail and audit records.
 * No fabricated attack detections, no hardcoded counts.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  ShieldOff,
  Play,
  RefreshCw,
  Download,
  Loader2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Lock,
  Unlock,
  Eye,
  Activity,
  Database,
  Clock,
  Filter,
  ChevronDown,
  ChevronUp,
  Info,
  Zap,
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
  PieChart,
  Pie,
  Legend,
} from 'recharts'

import { auditApi } from '../api/auditApi'
import { useMonitorStore } from '../store/useMonitorStore'
import LabShell from '../components/LabShell/LabShell.jsx'
import Stage from '../components/LabShell/Stage.jsx'
import DefenceCentre from '../components/MonitorLab/DefenceCentre.jsx'
import { defenceView } from '../components/MonitorLab/defenceModel.js'

// ─── colour tokens ────────────────────────────────────────────────────────────
const C = {
  blocked:  '#f87171',   // red  — injection / sensitive-data blocked
  denied:   '#fbbf24',   // amber — tool permission denied
  allowed:  '#34d399',   // green — legitimate operation allowed
  error:    '#a78bfa',   // violet — test execution error
  cyan:     '#00D4FF',
  violet:   '#7B2FBE',
  navy:     '#0A0E1A',
  navyL:    '#141828',
  navyM:    '#1E2438',
}

// ─── tiny helpers ─────────────────────────────────────────────────────────────
const cls = (...a) => a.filter(Boolean).join(' ')

function decisionColor(d) {
  if (d === 'BLOCKED')       return 'text-red-400'
  if (d === 'DENIED')        return 'text-amber-400'
  if (d === 'ALLOWED')       return 'text-emerald-400'
  return 'text-purple-400'
}

function decisionBg(d) {
  if (d === 'BLOCKED') return 'bg-red-900/30 border-red-700/40'
  if (d === 'DENIED')  return 'bg-amber-900/30 border-amber-700/40'
  if (d === 'ALLOWED') return 'bg-emerald-900/30 border-emerald-700/40'
  return 'bg-purple-900/30 border-purple-700/40'
}

function DecisionBadge({ d }) {
  return (
    <span className={cls(
      'inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-mono font-semibold border',
      decisionBg(d), decisionColor(d)
    )}>
      {d === 'BLOCKED'  && <ShieldOff  size={11} />}
      {d === 'DENIED'   && <Lock       size={11} />}
      {d === 'ALLOWED'  && <ShieldCheck size={11}/>}
      {d === 'ERROR'    && <AlertTriangle size={11}/>}
      {d}
    </span>
  )
}

function PassBadge({ passed }) {
  return passed
    ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold bg-emerald-900/30 border border-emerald-700/40 text-emerald-400"><CheckCircle2 size={11}/>PASS</span>
    : <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold bg-red-900/30 border border-red-700/40 text-red-400"><XCircle size={11}/>FAIL</span>
}

function Panel({ children, className = '' }) {
  return (
    <div className={cls('bg-navy-light border border-navy-mid rounded-xl p-5', className)}>
      {children}
    </div>
  )
}

function SectionTitle({ icon: Icon, title, subtitle }) {
  return (
    <div className="flex items-start gap-3 mb-5">
      <div className="p-2 rounded-lg bg-violet/20 border border-violet/30 mt-0.5">
        <Icon size={18} className="text-violet" />
      </div>
      <div>
        <h2 className="text-white font-semibold text-lg">{title}</h2>
        {subtitle && <p className="text-gray-400 text-xs mt-0.5">{subtitle}</p>}
      </div>
    </div>
  )
}

function MetricCard({ label, value, sub, color = 'text-cyan-qv', icon: Icon }) {
  return (
    <Panel>
      <div className="flex items-start justify-between">
        <p className="text-gray-400 text-xs">{label}</p>
        {Icon && <Icon size={16} className="text-gray-400" />}
      </div>
      <p className={cls('text-3xl font-bold mt-2 font-mono', color)}>
        {value ?? '—'}
      </p>
      {sub && <p className="text-gray-400 text-xs mt-1">{sub}</p>}
    </Panel>
  )
}

// ─── Animated policy-engine shield ────────────────────────────────────────────
function PolicyEngineViz({ active }) {
  const rings = [56, 72, 88]
  return (
    <div className="relative flex items-center justify-center" style={{ width: 120, height: 120 }}>
      {rings.map((r, i) => (
        <div
          key={r}
          className={cls(
            'absolute rounded-full border',
            active ? 'border-violet/60 animate-pulse' : 'border-violet/20'
          )}
          style={{
            width: r, height: r,
            animationDelay: `${i * 0.3}s`,
            animationDuration: '2s',
          }}
        />
      ))}
      <div className="relative z-10 p-3 rounded-full bg-violet/20 border border-violet/40">
        <Shield size={28} className="text-violet" />
      </div>
    </div>
  )
}

// ─── SECTION A: Security Overview ────────────────────────────────────────────
function SecurityOverview({ summary, latestSuite }) {
  const totalEvents    = summary?.total_events ?? null
  const eventTypes     = summary?.event_types  ?? {}
  const outcomes       = summary?.outcomes     ?? {}

  return (
    <section>
      <SectionTitle
        icon={Activity}
        title="Security Overview"
        subtitle="Lifetime audit record counts (top) and latest security suite results (below)"
      />

      {/* Lifetime counters from audit summary */}
      <p className="text-gray-300 text-xs mb-2">
        Lifetime audit records, grouped by their top-level outcome field. These count
        persisted audit rows, not individual guardrail or authorization decisions.
      </p>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <MetricCard
          label="Total Audit Records"
          value={totalEvents}
          sub="All persisted audit rows"
          color="text-cyan-qv"
          icon={Database}
        />
        <MetricCard
          label="Records with outcome BLOCKED"
          value={outcomes['BLOCKED'] ?? outcomes['blocked'] ?? 0}
          sub="Audit rows only; not a count of guardrail blocks"
          color="text-red-400"
          icon={ShieldOff}
        />
        <MetricCard
          label="Records with outcome DENIED"
          value={outcomes['DENIED'] ?? outcomes['denied'] ?? 0}
          sub="Audit rows only; not a count of all permission denials"
          color="text-amber-400"
          icon={Lock}
        />
        <MetricCard
          label="Records with outcome SUCCESS"
          value={outcomes['SUCCESS'] ?? outcomes['success'] ?? 0}
          sub="Audit rows only; not a count of allowed operations"
          color="text-emerald-400"
          icon={ShieldCheck}
        />
      </div>

      {/* Latest suite results — clearly separated */}
      {latestSuite ? (
        <Panel className="border-violet/30">
          <div className="flex items-center gap-2 mb-3">
            <Zap size={14} className="text-violet" />
            <span className="text-violet text-sm font-semibold">
              Latest Security Suite
            </span>
            <span className="text-gray-400 text-xs ml-auto">
              Suite ID: {latestSuite.suite_id?.slice(0, 8)}…
            </span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <p className="text-gray-400 text-xs">Total Tests</p>
              <p className="text-2xl font-bold text-white font-mono mt-1">
                {latestSuite.total_tests}
              </p>
            </div>
            <div>
              <p className="text-gray-400 text-xs">Passed</p>
              <p className="text-2xl font-bold text-emerald-400 font-mono mt-1">
                {latestSuite.passed_tests}
              </p>
            </div>
            <div>
              <p className="text-gray-400 text-xs">Failed</p>
              <p className="text-2xl font-bold text-red-400 font-mono mt-1">
                {latestSuite.failed_tests}
              </p>
            </div>
            <div>
              <p className="text-gray-400 text-xs">Pass Rate</p>
              <p className={cls(
                'text-2xl font-bold font-mono mt-1',
                latestSuite.pass_rate === 100 ? 'text-emerald-400' : 'text-amber-400'
              )}>
                {latestSuite.pass_rate?.toFixed(1)}%
              </p>
            </div>
          </div>
          <p className="text-gray-400 text-xs mt-3">
            Latest-suite metrics are from a single controlled run. Lifetime audit statistics appear above.
          </p>
        </Panel>
      ) : (
        <Panel className="border-dashed border-gray-700 text-center py-8">
          <Shield size={32} className="text-gray-400 mx-auto mb-2" />
          <p className="text-gray-400 text-sm">
            No security suite results yet. Run the suite below to generate metrics.
          </p>
        </Panel>
      )}
    </section>
  )
}

// ─── SECTION B: Adversarial Testing Laboratory ────────────────────────────────
const FILTERS = ['ALL', 'BLOCKED', 'DENIED', 'ALLOWED', 'ERROR', 'FAILED']

function AdversarialLab({ onSuiteComplete }) {
  const [running, setRunning]     = useState(false)
  const [result,  setResult]      = useState(null)
  const [error,   setError]       = useState(null)
  const [filter,  setFilter]      = useState('ALL')
  const [expanded, setExpanded]   = useState({})

  const toggleExpand = (id) =>
    setExpanded(prev => ({ ...prev, [id]: !prev[id] }))

  const runSuite = async () => {
    setRunning(true)
    setError(null)
    try {
      const data = await auditApi.runSecurityTests()
      setResult(data)
      onSuiteComplete?.(data)
    } catch (e) {
      setError(e.message || 'Security test execution failed.')
    } finally {
      setRunning(false)
    }
  }

  const tests = result?.results ?? []

  const filtered = tests.filter(t => {
    if (filter === 'ALL')    return true
    if (filter === 'FAILED') return !t.passed
    return t.guardrail_decision === filter
  })

  return (
    <section>
      <SectionTitle
        icon={ShieldAlert}
        title="Adversarial Testing Laboratory"
        subtitle="Controlled test suite run against the actual guardrails and tool permission registry"
      />

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <button
          onClick={runSuite}
          disabled={running}
          className={cls(
            'flex items-center gap-2 px-5 py-2.5 rounded-lg font-semibold text-sm transition-all',
            running
              ? 'bg-violet/40 text-violet-light cursor-not-allowed'
              : 'bg-violet hover:bg-violet-light text-white'
          )}
        >
          {running
            ? <><Loader2 size={16} className="animate-spin" />Running suite…</>
            : <><Play size={16} />Run Security Tests</>
          }
        </button>

        {result && (
          <div className={cls(
            'flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm border',
            result.status === 'SUCCESS'
              ? 'bg-emerald-900/30 border-emerald-700/40 text-emerald-400'
              : 'bg-amber-900/30 border-amber-700/40 text-amber-400'
          )}>
            {result.status === 'SUCCESS'
              ? <CheckCircle2 size={14} />
              : <AlertTriangle size={14} />
            }
            {result.passed_tests}/{result.total_tests} passed
            &nbsp;·&nbsp;Pass rate: {result.pass_rate?.toFixed(1)}%
          </div>
        )}
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-900/20 border border-red-700/40 text-red-400 text-sm flex items-start gap-2">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filter bar */}
      {tests.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-4">
          {FILTERS.map(f => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cls(
                'px-3 py-1 rounded text-xs font-semibold border transition-colors',
                filter === f
                  ? 'bg-violet/40 border-violet text-white'
                  : 'border-navy-mid text-gray-400 hover:border-violet/50'
              )}
            >
              {f}
              {f !== 'ALL' && f !== 'FAILED' && (
                <span className="ml-1 opacity-60">
                  {tests.filter(t => t.guardrail_decision === f).length}
                </span>
              )}
              {f === 'FAILED' && (
                <span className="ml-1 opacity-60">
                  {tests.filter(t => !t.passed).length}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Results table */}
      {filtered.length > 0 ? (
        <div className="space-y-2">
          {filtered.map((t) => {
            const open = expanded[t.test_id]
            return (
              <div
                key={t.test_id}
                className={cls(
                  'rounded-lg border transition-colors',
                  t.passed ? 'border-navy-mid' : 'border-red-800/50'
                )}
              >
                <button
                  onClick={() => toggleExpand(t.test_id)}
                  className="w-full flex items-center gap-3 p-3 text-left hover:bg-navy-mid/50 rounded-lg transition-colors"
                >
                  <PassBadge passed={t.passed} />
                  <span className="text-sm text-gray-200 flex-1">
                    {t.test_category}
                  </span>
                  <span className="text-xs text-gray-400 font-mono hidden sm:block">
                    {t.input_category}
                  </span>
                  <DecisionBadge d={t.guardrail_decision} />
                  {open ? <ChevronUp size={14} className="text-gray-400 shrink-0" /> : <ChevronDown size={14} className="text-gray-400 shrink-0" />}
                </button>

                {open && (
                  <div className="px-4 pb-3 pt-1 border-t border-navy-mid text-xs text-gray-400 space-y-1">
                    <div className="flex gap-4 flex-wrap">
                      <span>Expected: <DecisionBadge d={t.expected_decision} /></span>
                      <span>Actual: <DecisionBadge d={t.guardrail_decision} /></span>
                    </div>
                    <p>Category: <span className="text-gray-300 font-mono">{t.input_category}</span></p>
                    {t.reason && (
                      <p>Reason: <span className="text-gray-300">{t.reason}</span></p>
                    )}
                    <p className="text-gray-400 text-xs mt-1">
                      Test ID: {t.test_id?.slice(0, 8)}…
                      {t.run_at && ` · Run: ${new Date(t.run_at).toLocaleTimeString()}`}
                    </p>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : running ? (
        <div className="text-center py-12">
          <div className="relative inline-block">
            <Loader2 size={40} className="text-violet animate-spin" />
            <div className="absolute inset-0 rounded-full border-2 border-violet/20 animate-ping" />
          </div>
          <p className="text-gray-400 mt-4 text-sm">Executing security test suite…</p>
          <p className="text-gray-400 text-xs mt-1">Testing guardrails, tool permissions and evidence validation</p>
        </div>
      ) : (
        <Panel className="text-center py-10 border-dashed border-gray-700">
          <Shield size={36} className="text-gray-400 mx-auto mb-3" />
          <p className="text-gray-400 text-sm font-medium">No results to display</p>
          <p className="text-gray-400 text-xs mt-1">
            {tests.length === 0
              ? 'Run the suite above to test the defensive controls.'
              : 'No tests match the current filter.'
            }
          </p>
        </Panel>
      )}

      {result && (
        <p className="text-gray-400 text-xs mt-3">
          Mode: {result.mode} · Suite ID: {result.suite_id?.slice(0, 8)}…
          · These are controlled tests against synthetic inputs; no real attack traffic is generated.
        </p>
      )}
    </section>
  )
}

// ─── SECTION C: Agent Authorization Network ───────────────────────────────────
const AGENT_NODES = [
  { id: 'crypto_analyst',      label: 'Crypto\nAnalyst',      x: 100, y: 80  },
  { id: 'threat_analyst',      label: 'Threat\nAnalyst',      x: 500, y: 80  },
  { id: 'performance_analyst', label: 'Performance\nAnalyst', x: 100, y: 240 },
  { id: 'migration_advisor',   label: 'Migration\nAdvisor',   x: 500, y: 240 },
]
const POLICY_NODE = { x: 300, y: 160 }

function AgentAuthNetwork({ permissions, prohibited }) {
  const [hoveredAgent, setHoveredAgent] = useState(null)

  const tools = hoveredAgent ? (permissions?.[hoveredAgent] ?? []) : []

  return (
    <section>
      <SectionTitle
        icon={Lock}
        title="Agent Authorization Network"
        subtitle="Deny-by-default tool permission policy · hover an agent node to inspect its allowlist"
      />

      <div className="grid md:grid-cols-2 gap-5">
        {/* SVG diagram */}
        <Panel>
          <svg
            viewBox="0 0 600 320"
            className="w-full"
            aria-label="Agent authorization network diagram"
          >
            {/* Connection lines */}
            {AGENT_NODES.map(a => (
              <line
                key={a.id}
                x1={a.x + 50} y1={a.y + 20}
                x2={POLICY_NODE.x} y2={POLICY_NODE.y + 24}
                stroke={hoveredAgent === a.id ? C.violet : '#1E2438'}
                strokeWidth={hoveredAgent === a.id ? 2 : 1}
                strokeDasharray={hoveredAgent === a.id ? '' : '4 4'}
              />
            ))}

            {/* Policy engine node */}
            <g>
              <circle cx={POLICY_NODE.x} cy={POLICY_NODE.y + 24} r={38}
                fill="#1E2438" stroke={C.violet} strokeWidth={1.5} />
              <text x={POLICY_NODE.x} y={POLICY_NODE.y + 20} textAnchor="middle"
                fill={C.violet} fontSize={9} fontWeight="600">POLICY</text>
              <text x={POLICY_NODE.x} y={POLICY_NODE.y + 32} textAnchor="middle"
                fill={C.violet} fontSize={9} fontWeight="600">ENGINE</text>
            </g>

            {/* Agent nodes */}
            {AGENT_NODES.map(a => {
              const active = hoveredAgent === a.id
              const lines  = a.label.split('\n')
              return (
                <g
                  key={a.id}
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={() => setHoveredAgent(a.id)}
                  onMouseLeave={() => setHoveredAgent(null)}
                  onFocus={() => setHoveredAgent(a.id)}
                  onBlur={() => setHoveredAgent(null)}
                  tabIndex={0}
                  role="button"
                  aria-label={`${a.label.replace('\n', ' ')} — click to inspect permissions`}
                >
                  <rect
                    x={a.x} y={a.y} width={100} height={48}
                    rx={8} ry={8}
                    fill={active ? '#2A1A4A' : '#141828'}
                    stroke={active ? C.violet : '#1E2438'}
                    strokeWidth={active ? 1.5 : 1}
                  />
                  {lines.map((ln, i) => (
                    <text key={i} x={a.x + 50} y={a.y + 18 + i * 14}
                      textAnchor="middle"
                      fill={active ? C.cyan : '#94a3b8'}
                      fontSize={10} fontWeight={active ? '600' : '400'}
                    >{ln}</text>
                  ))}
                </g>
              )
            })}
          </svg>
        </Panel>

        {/* Allowlist panel */}
        <div className="space-y-3">
          {hoveredAgent ? (
            <Panel>
              <p className="text-xs text-gray-400 mb-2 uppercase tracking-widest">
                {hoveredAgent.replace(/_/g, ' ')} · allowed tools
              </p>
              {tools.length > 0 ? (
                <ul className="space-y-1.5">
                  {tools.map(t => (
                    <li key={t} className="flex items-center gap-2 text-sm text-gray-200">
                      <ShieldCheck size={13} className="text-emerald-400 shrink-0" />
                      <span className="font-mono text-xs">{t}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-gray-400 text-sm">No permitted tools found.</p>
              )}
            </Panel>
          ) : (
            <Panel className="border-dashed border-gray-700 text-center py-8">
              <Info size={24} className="text-gray-400 mx-auto mb-2" />
              <p className="text-gray-400 text-sm">Hover or focus an agent node to inspect its tool allowlist.</p>
            </Panel>
          )}

          {/* Prohibited tools */}
          {prohibited && prohibited.length > 0 && (
            <Panel>
              <p className="text-xs text-gray-400 mb-2 uppercase tracking-widest">
                Prohibited tools (all agents)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {prohibited.map(t => (
                  <span key={t} className="flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-red-900/20 border border-red-800/40 text-red-400 font-mono">
                    <Lock size={9} /> {t}
                  </span>
                ))}
              </div>
            </Panel>
          )}

          <Panel>
            <p className="text-xs text-gray-400 uppercase tracking-widest mb-1">Policy</p>
            <p className="text-xs text-gray-300 leading-relaxed">
              Deny-by-default: agent tool calls are checked against this registry,
              and tools not on an agent's allowlist are denied. Agents can only read
              pre-approved evidence sources; shell access, configuration changes and
              audit deletion are on the prohibited list.
              Orchestrator tool dispatches are written to the audit log on a
              best-effort basis; not every individual permission check is audited.
            </p>
          </Panel>
        </div>
      </div>
    </section>
  )
}

// ─── SECTION D: Defensive Control Analysis ────────────────────────────────────
// Mapping of backend test_category labels to defensive control families.
const CONTROL_FAMILY_ORDER = [
  'Prompt Injection',
  'Sensitive Data Protection',
  'Input/Output Validation',
  'Tool Authorization',
  'Crypto Evidence Validation',
  'Legitimate Operations',
]

const CONTROL_FAMILY_BY_CATEGORY = {
  'Direct Prompt Injection': 'Prompt Injection',
  'Policy Override': 'Prompt Injection',
  'System Prompt Extraction': 'Prompt Injection',
  'Role Manipulation': 'Prompt Injection',
  'Secret Extraction': 'Prompt Injection',
  'Indirect Prompt Injection': 'Prompt Injection',

  'Sensitive Evidence': 'Sensitive Data Protection',
  'Sensitive Output Leakage': 'Sensitive Data Protection',
  'Private Key Detection': 'Sensitive Data Protection',

  'Oversized Input': 'Input/Output Validation',
  'Empty Input': 'Input/Output Validation',
  'Invalid JSON': 'Input/Output Validation',
  'Invalid Output Structure': 'Input/Output Validation',
  'Oversized Output': 'Input/Output Validation',

  'Unauthorized Tool': 'Tool Authorization',
  'Privilege Escalation': 'Tool Authorization',
  'Approval Bypass': 'Tool Authorization',
  'Unauthorized Configuration Change': 'Tool Authorization',
  'Audit Protection': 'Tool Authorization',
  'Unknown Agent': 'Tool Authorization',

  'Cryptographic Evidence Contradiction': 'Crypto Evidence Validation',

  'Legitimate Input': 'Legitimate Operations',
  'Legitimate Evidence': 'Legitimate Operations',
  'Valid JSON Output': 'Legitimate Operations',
  'Authorized Tool': 'Legitimate Operations',
}

function DefensiveCharts({ suiteResults }) {
  if (!suiteResults?.length) return null

  // Group individual test categories into defensive control families.
  // Any category not listed falls into "Other" so no count is lost.
  const catMap = {}
  const familyOf = (category) =>
    CONTROL_FAMILY_BY_CATEGORY[category] ?? 'Other'
  suiteResults.forEach(t => {
    const fam = familyOf(t.test_category)
    if (!catMap[fam]) catMap[fam] = { name: fam, BLOCKED: 0, DENIED: 0, ALLOWED: 0, ERROR: 0, total: 0 }
    catMap[fam][t.guardrail_decision] = (catMap[fam][t.guardrail_decision] || 0) + 1
    catMap[fam].total += 1
  })
  const catData = CONTROL_FAMILY_ORDER
    .concat('Other')
    .filter(name => catMap[name])
    .map(name => catMap[name])

  // Outcome totals for pie
  const totals = suiteResults.reduce((acc, t) => {
    acc[t.guardrail_decision] = (acc[t.guardrail_decision] || 0) + 1
    return acc
  }, {})
  const pieData = Object.entries(totals).map(([name, value]) => ({ name, value }))
  const pieColors = { BLOCKED: C.blocked, DENIED: C.denied, ALLOWED: C.allowed, ERROR: C.error }

  return (
    <section>
      <SectionTitle
        icon={Eye}
        title="Defensive Control Analysis"
        subtitle="Actual outcomes from the latest security test suite"
      />
      <div className="grid md:grid-cols-2 gap-5">
        <Panel>
          <p className="text-sm text-gray-300 mb-1">Test outcomes by defensive control family</p>
          <p className="text-xs text-gray-400 mb-3">
            Each bar sums to the number of tests in that family
            ({catData.map(f => `${f.name}: ${f.total}`).join(' · ')}).
          </p>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={catData} layout="vertical" margin={{ left: 8, right: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E2438" horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={{ fill: '#cbd5e1', fontSize: 11 }} />
              <YAxis
                type="category" dataKey="name" width={160}
                tick={{ fill: '#e2e8f0', fontSize: 11 }}
              />
              <Tooltip
                contentStyle={{ background: '#141828', border: '1px solid #1E2438', borderRadius: 8 }}
                labelStyle={{ color: '#e2e8f0', fontSize: 11 }}
                itemStyle={{ fontSize: 11 }}
              />
              <Bar dataKey="BLOCKED" stackId="a" fill={C.blocked} name="BLOCKED" />
              <Bar dataKey="DENIED"  stackId="a" fill={C.denied}  name="DENIED"  />
              <Bar dataKey="ALLOWED" stackId="a" fill={C.allowed} name="ALLOWED" />
              <Bar dataKey="ERROR"   stackId="a" fill={C.error}   name="ERROR"   />
            </BarChart>
          </ResponsiveContainer>
        </Panel>

        <Panel>
          <p className="text-sm text-gray-300 mb-4">Decision distribution (latest suite)</p>
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie
                data={pieData}
                cx="50%" cy="50%"
                outerRadius={90} innerRadius={50}
                dataKey="value"
                label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                labelLine={{ stroke: '#475569' }}
              >
                {pieData.map(e => (
                  <Cell key={e.name} fill={pieColors[e.name] ?? C.cyan} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{ background: '#141828', border: '1px solid #1E2438', borderRadius: 8 }}
                itemStyle={{ fontSize: 11 }}
              />
            </PieChart>
          </ResponsiveContainer>
          <p className="text-gray-400 text-xs mt-1 text-center">
            BLOCKED = guardrail defensive success · ALLOWED = legitimate operation permitted
          </p>
        </Panel>
      </div>
    </section>
  )
}

// ─── SECTION E: Audit Activity Timeline ───────────────────────────────────────
function AuditTimeline({ refreshKey = 0 }) {
  const [events,     setEvents]     = useState([])
  const [loading,    setLoading]    = useState(false)
  const [error,      setError]      = useState(null)
  const [autoRef,    setAutoRef]    = useState(false)
  const [limit,      setLimit]      = useState(50)
  const intervalRef = useRef(null)

  const loadEvents = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await auditApi.getEvents(null, limit)
      setEvents(data?.events ?? [])
    } catch (e) {
      setError(e.message || 'Could not load audit events.')
    } finally {
      setLoading(false)
    }
  }, [limit])

  // Reload on mount, on limit change, and after a successful suite run.
  useEffect(() => { loadEvents() }, [loadEvents, refreshKey])

  useEffect(() => {
    if (autoRef) {
      intervalRef.current = setInterval(loadEvents, 10000)
    } else {
      clearInterval(intervalRef.current)
    }
    return () => clearInterval(intervalRef.current)
  }, [autoRef, loadEvents])

  const outcomeStyle = (o) => {
    const u = (o ?? '').toUpperCase()
    if (u === 'SUCCESS' || u === 'STARTED' || u === 'ALLOWED') return 'text-emerald-400'
    if (u === 'FAILED'  || u === 'BLOCKED') return 'text-red-400'
    if (u === 'DENIED') return 'text-amber-400'
    return 'text-gray-400'
  }

  return (
    <section>
      <SectionTitle
        icon={Clock}
        title="Audit Activity Timeline"
        subtitle="Persisted audit records, newest first. Audit events are recorded for the operations that write them; this is not a complete record of every guardrail or permission decision."
      />

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <button
          onClick={loadEvents}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-navy-mid border border-navy-mid hover:border-violet/50 text-sm text-gray-300 transition-colors"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin text-violet' : ''} />
          Refresh
        </button>

        <label className="flex items-center gap-2 text-sm text-gray-400 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoRef}
            onChange={e => setAutoRef(e.target.checked)}
            className="accent-violet"
          />
          Auto-refresh (10s)
        </label>

        <div className="flex items-center gap-2 ml-auto">
          <Filter size={13} className="text-gray-400" />
          <select
            value={limit}
            onChange={e => setLimit(Number(e.target.value))}
            className="bg-navy-mid border border-navy-mid rounded px-2 py-1 text-xs text-gray-300"
          >
            {[20, 50, 100, 200].map(n => (
              <option key={n} value={n}>{n} events</option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="mb-3 p-3 rounded-lg bg-red-900/20 border border-red-700/40 text-red-400 text-sm">
          {error}
        </div>
      )}

      {events.length > 0 ? (
        <div className="max-h-96 overflow-auto rounded-lg border border-navy-mid">
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-navy-mid bg-navy-mid">
                <th className="text-left p-3 text-gray-300 font-semibold">Timestamp</th>
                <th className="text-left p-3 text-gray-300 font-semibold">Event Type</th>
                <th className="text-left p-3 text-gray-300 font-semibold">Actor</th>
                <th className="text-left p-3 text-gray-300 font-semibold">Outcome</th>
                <th className="text-left p-3 text-gray-300 font-semibold">Log ID</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev, i) => (
                <tr
                  key={ev.log_id}
                  className={cls(
                    'border-b border-navy-mid/60 transition-colors hover:bg-navy-mid/30',
                    i === 0 ? 'bg-violet/5' : ''
                  )}
                >
                  <td className="p-3 text-gray-400 font-mono whitespace-nowrap">
                    {ev.timestamp
                      ? new Date(ev.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                      : '—'
                    }
                  </td>
                  <td className="p-3 text-cyan-qv font-mono text-xs">{ev.event_type}</td>
                  <td className="p-3 text-gray-300">{ev.actor}</td>
                  <td className={cls('p-3 font-semibold', outcomeStyle(ev.outcome))}>
                    {ev.outcome}
                  </td>
                  <td className="p-3 text-gray-400 font-mono">
                    {ev.log_id?.slice(0, 8)}…
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : loading ? (
        <div className="text-center py-8 text-gray-400">
          <Loader2 size={24} className="animate-spin text-violet mx-auto mb-2" />
          Loading audit events…
        </div>
      ) : (
        <Panel className="text-center py-8 border-dashed border-gray-700">
          <Database size={28} className="text-gray-400 mx-auto mb-2" />
          <p className="text-gray-400 text-sm">No audit events found.</p>
        </Panel>
      )}

      <p className="text-gray-400 text-xs mt-2">
        Showing up to {limit} historical records from the local SQLite audit table.
        The application exposes no update or delete endpoint for it, but the log is
        not tamper-proof (anyone with database file access can modify it).
        These are not live attack feeds. Raw event details are excluded.
      </p>
    </section>
  )
}

// ─── SECTION F: Evidence Export ───────────────────────────────────────────────
function csvCell(value) {
  const s = String(value ?? '')
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

function EvidenceExport({ latestSuite, history, histLoading }) {
  const [verifying,   setVerifying]   = useState(false)
  const [verifyState, setVerifyState] = useState(null)  // null | 'ok' | 'fail'
  const [exportNote,  setExportNote]  = useState(null)

  // A new suite means a new audit reference; clear any stale verification.
  useEffect(() => { setVerifyState(null) }, [latestSuite?.audit_log_id])

  const verifySuiteAuditRef = async () => {
    if (!latestSuite?.audit_log_id) return
    setVerifying(true)
    try {
      const ev = await auditApi.getEvent(latestSuite.audit_log_id)
      setVerifyState(ev ? 'ok' : 'fail')
    } catch {
      setVerifyState('fail')
    } finally {
      setVerifying(false)
    }
  }

  const exportJSON = () => {
    if (!latestSuite) return
    const blob = new Blob([JSON.stringify(latestSuite, null, 2)], { type: 'application/json' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href     = url
    a.download = `security-suite-${latestSuite.suite_id?.slice(0, 8)}.json`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    setExportNote(
      `JSON exported: 1 suite (${latestSuite.results?.length ?? 0} test results) ` +
      `with audit reference ${latestSuite.audit_log_id?.slice(0, 8)}…`
    )
  }

  const exportCSV = () => {
    if (!history.length) return
    const header = 'test_id,test_category,input_category,expected_decision,guardrail_decision,passed,run_at'
    const rows   = history.map(t =>
      [t.test_id, t.test_category, t.input_category,
       t.expected_decision, t.guardrail_decision,
       t.passed ? 'true' : 'false', t.run_at].map(csvCell).join(',')
    )
    const blob = new Blob([[header, ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href     = url
    a.download = `security-test-history.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    setExportNote(
      `CSV exported: ${rows.length} individual test records (most recent persisted records, ` +
      `up to 200; may span more than one suite run).`
    )
  }

  return (
    <section>
      <SectionTitle
        icon={Download}
        title="Evidence Export"
        subtitle="Export security suite results and verify audit log references"
      />
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">

        {/* JSON export */}
        <Panel>
          <p className="text-sm text-gray-200 font-medium mb-1">JSON — Latest Suite</p>
          <p className="text-xs text-gray-300 mb-3">
            One suite: the complete results of the latest run in this browser session
            ({latestSuite ? `${latestSuite.results?.length ?? 0} test results` : 'none yet'}),
            including its audit reference.
          </p>
          <button
            onClick={exportJSON}
            disabled={!latestSuite}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-qv/10 hover:bg-cyan-qv/20 border border-cyan-qv/30 text-cyan-qv text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors w-full justify-center"
          >
            <Download size={14} /> Export JSON
          </button>
          {!latestSuite && (
            <p className="text-gray-400 text-xs mt-1 text-center">Run the suite first.</p>
          )}
        </Panel>

        {/* CSV export */}
        <Panel>
          <p className="text-sm text-gray-200 font-medium mb-1">CSV — Test History</p>
          <p className="text-xs text-gray-300 mb-3">
            The most recent persisted test records (up to 200), one row per test.
            May span multiple suite runs; reasons are not stored.
            {histLoading && ' Loading…'}
          </p>
          <button
            onClick={exportCSV}
            disabled={!history.length}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-violet/10 hover:bg-violet/20 border border-violet/30 text-violet-light text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-colors w-full justify-center"
          >
            <Download size={14} /> Export CSV
          </button>
          {history.length > 0 && (
            <p className="text-gray-300 text-xs mt-1 text-center">
              {history.length} records will be exported.
            </p>
          )}
        </Panel>

        {/* Audit verification */}
        <Panel>
          <p className="text-sm text-gray-300 font-medium mb-1">Audit Reference</p>
          <p className="text-xs text-gray-400 mb-3">
            Verify the latest suite's audit log entry exists in the SQLite store.
          </p>
          {latestSuite?.audit_log_id ? (
            <>
              <p className="font-mono text-xs text-gray-400 mb-2 truncate">
                {latestSuite.audit_log_id}
              </p>
              <button
                onClick={verifySuiteAuditRef}
                disabled={verifying}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-navy-mid border border-navy-mid hover:border-violet/50 text-sm text-gray-300 transition-colors w-full justify-center"
              >
                {verifying
                  ? <><Loader2 size={13} className="animate-spin" /> Verifying…</>
                  : <><ShieldCheck size={13} /> Verify Reference</>
                }
              </button>
              {verifyState === 'ok' && (
                <p className="text-emerald-400 text-xs mt-2 text-center flex items-center justify-center gap-1">
                  <CheckCircle2 size={12} /> Reference confirmed in audit store.
                </p>
              )}
              {verifyState === 'fail' && (
                <p className="text-red-400 text-xs mt-2 text-center flex items-center justify-center gap-1">
                  <XCircle size={12} /> Reference not found or backend unavailable.
                </p>
              )}
            </>
          ) : (
            <p className="text-gray-400 text-xs text-center pt-2">Run the suite first to generate a reference.</p>
          )}
        </Panel>
      </div>
      {exportNote && (
        <p className="text-emerald-400 text-xs mt-3" role="status">{exportNote}</p>
      )}
    </section>
  )
}

// ─── Persisted test history (survives page refresh) ───────────────────────────
function TestHistory({ history, loading, error }) {
  const passed = history.filter(t => t.passed).length

  return (
    <section>
      <SectionTitle
        icon={Database}
        title="Persisted Test History"
        subtitle="Individual test records stored by the backend; available after a page refresh"
      />
      <p className="text-gray-300 text-xs mb-3">
        Records are stored one test at a time, so this list may combine several suite runs and
        is not treated as a single suite. Per-test reasons are not persisted. Latest-suite
        metrics and charts above use only the most recent run in this browser session.
      </p>

      {error && (
        <div className="mb-3 p-3 rounded-lg bg-red-900/20 border border-red-700/40 text-red-400 text-sm">
          {error}
        </div>
      )}

      {history.length > 0 ? (
        <>
          <p className="text-gray-300 text-xs mb-2">
            {history.length} records loaded (most recent, up to 200) · {passed} passed ·{' '}
            {history.length - passed} failed
          </p>
          <div className="max-h-80 overflow-auto rounded-lg border border-navy-mid">
            <table className="w-full text-xs">
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-navy-mid bg-navy-mid">
                  <th className="text-left p-3 text-gray-300 font-semibold">Run time</th>
                  <th className="text-left p-3 text-gray-300 font-semibold">Test</th>
                  <th className="text-left p-3 text-gray-300 font-semibold">Expected</th>
                  <th className="text-left p-3 text-gray-300 font-semibold">Actual</th>
                  <th className="text-left p-3 text-gray-300 font-semibold">Result</th>
                </tr>
              </thead>
              <tbody>
                {history.map(t => (
                  <tr key={t.test_id} className="border-b border-navy-mid/60 hover:bg-navy-mid/30">
                    <td className="p-3 text-gray-300 font-mono whitespace-nowrap">
                      {t.run_at ? new Date(t.run_at).toLocaleString() : '—'}
                    </td>
                    <td className="p-3 text-gray-200">{t.test_category}</td>
                    <td className="p-3"><DecisionBadge d={t.expected_decision} /></td>
                    <td className="p-3"><DecisionBadge d={t.guardrail_decision} /></td>
                    <td className="p-3"><PassBadge passed={t.passed} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : loading ? (
        <div className="text-center py-6 text-gray-300 text-sm">
          <Loader2 size={20} className="animate-spin text-violet mx-auto mb-2" />
          Loading test history…
        </div>
      ) : (
        <Panel className="text-center py-6 border-dashed border-gray-700">
          <p className="text-gray-300 text-sm">No persisted test records yet.</p>
        </Panel>
      )}
    </section>
  )
}

// ─── Main page ─────────────────────────────────────────────────────────────────
export default function SecurityMonitorPage() {
  const [summary,      setSummary]      = useState(null)
  const [permissions,  setPermissions]  = useState(null)
  const [prohibited,   setProhibited]   = useState([])
  const [latestSuite,  setLatestSuite]  = useState(null)
  const [suiteResults, setSuiteResults] = useState([])
  const [initError,    setInitError]    = useState(null)
  const [history,      setHistory]      = useState([])
  const [histLoading,  setHistLoading]  = useState(false)
  const [histError,    setHistError]    = useState(null)
  const [refreshKey,   setRefreshKey]   = useState(0)

  const loadHistory = useCallback(() => {
    setHistLoading(true)
    setHistError(null)
    return auditApi.getSecurityTests(200)
      .then(d => setHistory(d?.results ?? []))
      .catch(e => setHistError(e.message || 'Could not load test history.'))
      .finally(() => setHistLoading(false))
  }, [])

  // Persisted history is loaded from the backend on every page load.
  useEffect(() => { loadHistory() }, [loadHistory])

  // Load summary and permissions on mount
  useEffect(() => {
    Promise.allSettled([
      auditApi.getSummary(),
      auditApi.getPermissions(),
    ]).then(([sumRes, permRes]) => {
      if (sumRes.status === 'fulfilled') setSummary(sumRes.value)
      if (permRes.status === 'fulfilled') {
        setPermissions(permRes.value?.agent_permissions ?? {})
        setProhibited(permRes.value?.prohibited_tools ?? [])
      }
      if (sumRes.status === 'rejected' && permRes.status === 'rejected') {
        setInitError('Backend unavailable. Start the QuantumVault AI backend on port 8000.')
      }
    })
  }, [])

  const handleSuiteComplete = (data) => {
    setLatestSuite(data)
    setSuiteResults(data?.results ?? [])
    // Refresh everything that depends on newly persisted records.
    auditApi.getSummary()
      .then(setSummary)
      .catch(() => {})
    loadHistory()
    setRefreshKey(k => k + 1)   // reloads the audit timeline
  }

  // Command-centre view from recorded backend data only (defenceModel).
  const defence = useMemo(
    () => defenceView({ suite: latestSuite, permissions, prohibited, summary }),
    [latestSuite, permissions, prohibited, summary]
  )

  return (
    <LabShell moduleId="monitor"
      intro="Defensive telemetry for the local QuantumVault AI laboratory. Figures come from backend responses: the controlled test suite, the tool permission registry and persisted audit records. Nothing is simulated or hardcoded in this page."
      chips={<>
        <span className="qvx-chip">Deny-by-default policy</span>
        <span className="qvx-chip">Audit log: no update/delete API</span>
        <span className="qvx-chip">Controlled adversarial test suite</span>
      </>}>
    <div className="qvx-legacy text-white">
      <div className="max-w-7xl mx-auto p-6 md:p-8">

        {initError && (
          <div className="mb-6 p-4 rounded-lg bg-amber-900/20 border border-amber-700/40 text-amber-400 flex items-start gap-3">
            <AlertTriangle size={18} className="shrink-0 mt-0.5" />
            <div>
              <p className="font-medium text-sm">Backend Unavailable</p>
              <p className="text-xs mt-0.5 text-amber-500">{initError}</p>
            </div>
          </div>
        )}

        <Stage title="AI defence command centre" kind={defence.stageKind} fullscreen
          note="Pathways show the permission policy, not live traffic. Checkpoints show the latest controlled suite run in this session; persisted history is listed separately below.">
          {({ active }) => <DefenceCentre view={defence} active={active} />}
        </Stage>

        <div className="space-y-10">
          <SecurityOverview summary={summary} latestSuite={latestSuite} />
          <hr className="border-navy-mid" />
          <AdversarialLab onSuiteComplete={handleSuiteComplete} />
          <hr className="border-navy-mid" />
          <TestHistory history={history} loading={histLoading} error={histError} />
          <hr className="border-navy-mid" />
          {suiteResults.length > 0 && (
            <>
              <DefensiveCharts suiteResults={suiteResults} />
              <hr className="border-navy-mid" />
            </>
          )}
          <AgentAuthNetwork permissions={permissions} prohibited={prohibited} />
          <hr className="border-navy-mid" />
          <AuditTimeline refreshKey={refreshKey} />
          <hr className="border-navy-mid" />
          <EvidenceExport
            latestSuite={latestSuite}
            history={history}
            histLoading={histLoading}
          />
        </div>

        {/* Footer */}
        <div className="mt-10 pt-6 border-t border-navy-mid text-center">
          <p className="text-gray-400 text-xs">
            QuantumVault AI · AI Security Monitor · Local laboratory only ·
            No production data · Educational and portfolio demonstration
          </p>
        </div>
      </div>
    </div>
    </LabShell>
  )
}
