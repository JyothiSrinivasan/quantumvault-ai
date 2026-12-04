/**
 * QuantumVault AI — laboratory module registry (Step 32).
 *
 * All ten functional modules, grouped by domain. Every `path` must be a
 * route declared in src/main.jsx (checked by tests/dashboard).
 */

export const DOMAINS = Object.freeze([
  { id: 'crypto', title: 'Cryptographic Engineering', accent: 'cyan',
    blurb: 'Real primitives, measured performance and live TLS handshakes.' },
  { id: 'ai', title: 'AI & Threat Intelligence', accent: 'violet',
    blurb: 'Evidence-bound agents and hypothetical quantum-threat timelines.' },
  { id: 'defence', title: 'Security & Defence', accent: 'green',
    blurb: 'Controlled attacks against the laboratory’s own protections.' },
  { id: 'governance', title: 'Migration & Governance', accent: 'amber',
    blurb: 'Human-approved migration and integrity-checked evidence.' },
])

/**
 * Individual identity colours (cards, borders, motion layer). Domain bars
 * keep the domain accent. Red is reserved for real failures and warnings,
 * so no module identity uses it.
 */
export const MODULE_HUES = Object.freeze({
  'crypto-lab': '#00D9FF', // cyan: encryption rings, key particles
  benchmarks: '#3B82F6', // electric blue: measurement waves
  'tls-lab': '#14B8A6', // teal: certificate handshake
  agents: '#A855F7', // violet: neural pulses
  hndl: '#D946EF', // purple-magenta: spectral effects
  network: '#6366F1', // indigo: nodes and packets
  'security-lab': '#F97316', // orange: containment
  monitor: '#10B981', // emerald: radar sweep
  migration: '#F59E0B', // amber: sequential gates
  reports: '#EAB308', // gold: evidence scanning
})

export const MODULES = Object.freeze([
  { id: 'crypto-lab', domain: 'crypto', emblem: 'crypto', path: '/crypto-lab', title: 'Cryptography Lab',
    desc: 'AES-256-GCM, X25519, ML-KEM-768 and hybrid key establishment, run by the backend.',
    cta: 'Open Cryptography Lab' },
  { id: 'benchmarks', domain: 'crypto', emblem: 'benchmarks', path: '/benchmarks', title: 'Benchmarks',
    desc: 'Measured cryptographic timings with statistics and verified iterations.',
    cta: 'Open Benchmarks' },
  { id: 'tls-lab', domain: 'crypto', emblem: 'tls', path: '/tls-lab', title: 'TLS & PKI Lab',
    desc: 'Real OpenSSL TLS 1.3 connections, classical and hybrid groups, certificate checks.',
    cta: 'Open TLS & PKI Lab' },
  { id: 'agents', domain: 'ai', emblem: 'ai', path: '/agents', title: 'AI Investigation',
    desc: 'Four agents analyse recorded evidence through allowlisted tools and guardrails.',
    cta: 'Open AI Investigation' },
  { id: 'hndl', domain: 'ai', emblem: 'ghost', path: '/hndl', title: 'HNDL & Quantum Ghost',
    desc: 'Harvest-now-decrypt-later timeline and Mosca’s inequality. Hypothetical scenario.',
    cta: 'Open HNDL Simulation' },
  { id: 'network', domain: 'defence', emblem: 'network', path: '/network', title: 'Network Visualizer',
    desc: '3D client–server topology replaying recorded handshakes. Conceptual visualization.',
    cta: 'Open Network Visualizer' },
  { id: 'security-lab', domain: 'defence', emblem: 'experiments', path: '/security-lab', title: 'Security Experiments',
    desc: 'Replay protection, nonce reuse and tampering experiments on synthetic data.',
    cta: 'Open Security Experiments' },
  { id: 'monitor', domain: 'defence', emblem: 'monitor', path: '/monitor', title: 'AI Security Monitor',
    desc: 'Guardrail decisions, tool permissions and the adversarial test suite.',
    cta: 'Open Security Monitor' },
  { id: 'migration', domain: 'governance', emblem: 'migration', path: '/migration', title: 'Migration Workflow',
    desc: 'Discover → Investigate → Recommend → Approve → Verify → Report.',
    cta: 'Open Migration Workflow' },
  { id: 'reports', domain: 'governance', emblem: 'reports', path: '/reports', title: 'Reports & Evidence Centre',
    desc: 'Deterministic reports with provenance and SHA-256 integrity checks.',
    cta: 'Open Evidence Centre' },
])

export function modulesByDomain() {
  return DOMAINS.map((d) => ({ ...d, modules: MODULES.filter((m) => m.domain === d.id) }))
}
