/**
 * QuantumVault AI — Frankenstein experience chapter registry (pure; Step 33A).
 *
 * One coherent, explicitly FICTIONAL institution runs through all six
 * chapters. Scenes here are the Step 33A engine preview beats (captions and
 * captioned sound cues). The full chapter narratives and their backend
 * integrations are Steps 33B (chapters 1–3) and 33C (chapters 4–6).
 *
 * Every scene declares its provenance. Narrative scenes are fiction; no scene
 * may present a fictional sound or image as evidence of a real event.
 */

import { estimateMs } from './narration/narrator.js'
import { narratedSceneSeconds } from './audio/audioPolicy.js'

export const INSTITUTION = Object.freeze({
  name: 'Hollowmere Reserve',
  note: 'Hollowmere Reserve is a fictional financial institution created for this educational cybersecurity experience. It is not a real customer or a compromised organization.',
})

const scene = (id, title, caption, sound, extra = {}) => ({ id, title, caption, sound, duration: 8, provenance: 'FICTIONAL_NARRATIVE', narration: [], ...extra })

/**
 * A narrated scene (Step 33B). Lines carry stable ids (`c<chapter>-<scene>-<n>`)
 * that the narration manifest maps to bundled audio files. The caption is the
 * full narration, so the story never depends on hearing it. The duration
 * covers the estimated reading time plus the pauses between lines.
 */
// A line is a caption string, or [caption, spoken] when pronunciation needs help (e.g. "RSA" → "R S A").
// `opening: true` marks a chapter's first scene: the soundscape plays alone first (audioPolicy).
const narrated = (chapter, id, title, lines, sound, { opening = false, ...extra } = {}) => {
  const narration = lines.map((l, i) => {
    const [text, say] = Array.isArray(l) ? l : [l, null]
    return { id: `c${chapter}-${id}-${i + 1}`, text, ...(say ? { say } : {}) }
  })
  const speechMs = narration.reduce((s, l) => s + estimateMs(l.say || l.text), 0)
  const seconds = narratedSceneSeconds(speechMs, narration.length, opening)
  return scene(id, title, narration.map((l) => l.text).join(' '), sound, { narration, duration: Math.max(8, Math.ceil(seconds)), ...extra })
}

/**
 * An outcome scene: one narration script per recorded outcome
 * (verified, rolledBack, unverified, rejected, incomplete). Line ids are
 * `c<chapter>-<scene>-<variant>-<n>`. The default `narration` is the
 * non-success "incomplete" script, so nothing claims success without
 * evidence. The caption explains the rule; captions during narration follow
 * the spoken line. The duration covers the longest variant (the scene hold
 * covers any remainder).
 */
const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
const outcomeScene = (chapter, id, title, variants, caption, sound, extra = {}) => {
  const built = {}
  let seconds = 0
  for (const [key, lines] of Object.entries(variants)) {
    const narration = lines.map((l, i) => {
      const [text, say] = Array.isArray(l) ? l : [l, null]
      return { id: `c${chapter}-${id}-${kebab(key)}-${i + 1}`, text, ...(say ? { say } : {}) }
    })
    const ms = narration.reduce((s, l) => s + estimateMs(l.say || l.text), 0)
    // Speech plus the pauses between lines: the scene fits the longest variant in total time.
    seconds = Math.max(seconds, narratedSceneSeconds(ms, narration.length, false))
    built[key] = narration
  }
  return scene(id, title, caption, sound, { narration: built.incomplete, narrationVariants: Object.freeze(built), duration: Math.max(8, Math.ceil(seconds)), ...extra })
}

/**
 * Interaction checkpoint (storyFlow.js): spoken once when a chapter ends
 * before its required evidence exists. It explains what to do; it never
 * claims an outcome. Line ids `c<chapter>-wait-<n>`.
 */
const checkpoint = (chapter, lines) => Object.freeze({
  narration: lines.map((l, i) => {
    const [text, say] = Array.isArray(l) ? l : [l, null]
    return { id: `c${chapter}-wait-${i + 1}`, text, ...(say ? { say } : {}) }
  }),
})

export const CHAPTERS = Object.freeze([
  {
    id: 'sleeping-vault', number: 1, title: 'The Sleeping Vault', theme: ['#00D9FF', '#1e3a5f'],
    purpose: 'Meet Hollowmere Reserve and the classical cryptography that protects its vault today.',
    art: { slot: 'hero-poster', position: '50% 50%' }, motion: null, audioProfile: 'vault',
    labPath: '/tls-lab', labLabel: 'TLS & PKI Lab',
    integrations: ['tlsDiscovery', 'tlsExperiment'],
    checkpoint: checkpoint(1, [
      ['The story pauses here for you. Run the classical TLS discovery below, and the narration continues once its evidence is recorded.',
        'The story pauses here for you. Run the classical T L S discovery below, and the narration continues once its evidence is recorded.'],
    ]),
    scenes: [
      narrated(1, 'descent', 'Beneath Hollowmere', [
        'Every day, financial institutions transmit sensitive information across digital networks.',
        'Behind every transaction lies a foundation of cryptographic trust.',
        'But what happens when the mathematics protecting that trust faces a new generation of computing?',
      ], '[Vault machinery hums]', { opening: true }),
      narrated(1, 'handshake', 'The classical handshake', [
        ['Before any data moves, the client and the server agree on a fresh session key. At Hollowmere, that agreement uses X25519, a classical elliptic-curve key exchange.',
          'Before any data moves, the client and the server agree on a fresh session key. At Hollowmere, that agreement uses X twenty-five five nineteen, a classical elliptic-curve key exchange.'],
        ['The server then proves who it is with a certificate signed using RSA. That is authentication: a separate job from key exchange.',
          'The server then proves who it is with a certificate signed using R S A. That is authentication: a separate job from key exchange.'],
        ['Finally, AES-256-GCM encrypts and authenticates every record of application data, using keys derived from the exchange.',
          'Finally, A E S two fifty-six G C M encrypts and authenticates every record of application data, using keys derived from the exchange.'],
      ], '[Encrypted data pathways pulse]', { provenance: 'CONCEPTUAL' }),
      narrated(1, 'discovery', 'Discovery', [
        ['Now, inspect the real thing. Run a classical TLS discovery against the laboratory server, and read the evidence it records.',
          'Now, inspect the real thing. Run a classical T L S discovery against the laboratory server, and read the evidence it records.'],
        'This connection is protected today.',
        'Nothing here has been broken.',
      ], '[Discovery terminal ready]', { gate: 'tlsDiscovery', provenance: 'REAL_EXPERIMENT' }),
    ],
  },
  {
    id: 'silent-harvest', number: 2, title: 'The Silent Harvest', theme: ['#D946EF', '#A855F7'],
    purpose: 'The Quantum Ghost and the hypothetical harvest-now, decrypt-later risk.',
    art: { slot: 'module-hndl', position: '56% 30%' }, motion: 'hndl', audioProfile: 'harvest',
    labPath: '/hndl', labLabel: 'HNDL & Quantum Ghost',
    integrations: ['hndl'],
    checkpoint: checkpoint(2, [
      'Take your time with the hypothetical assessment below. Record a session and assess it, and the story will continue.',
    ]),
    scenes: [
      narrated(2, 'presence', 'A presence in the haze', [
        'The connection is protected today. Yet encrypted information may remain valuable for years.',
        'Somewhere in the haze, a patient figure gathers sealed capsules of ciphertext. It cannot open them. Not yet.',
      ], '[Low spectral hum intensifies]', { provenance: 'HYPOTHETICAL', opening: true }),
      narrated(2, 'harvest', 'Harvest now', [
        'An adversary could collect ciphertext now, hoping that future quantum capabilities will make classical key establishment vulnerable.',
        'This is harvest now, decrypt later. The Quantum Ghost is a storytelling device: no interception, no quantum computation and no decryption has happened here.',
      ], '[Whisper-like echoes]', { provenance: 'HYPOTHETICAL' }),
      narrated(2, 'mosca', 'Counting the years', [
        'Mosca\'s inequality asks one question. If data must stay secret for x years, and migration takes y years, is x plus y greater than z, the years until a capable quantum computer might exist?',
        'Record a session, choose your assumptions, and assess the hypothetical risk. A rejected connection leaves nothing to harvest.',
      ], '[Quantum Ghost approaches]', { provenance: 'HYPOTHETICAL', gate: 'hndl' }),
    ],
  },
  {
    id: 'awakening', number: 3, title: 'The Awakening', theme: ['#A855F7', '#3B82F6'],
    purpose: 'Four AI analysts investigate the recorded evidence under guardrails.',
    art: { slot: 'module-agents', position: '50% 30%' }, motion: 'agents', audioProfile: 'awakening',
    labPath: '/agents', labLabel: 'AI Investigation',
    integrations: ['investigation'],
    checkpoint: checkpoint(3, [
      'Begin the AI investigation below when you are ready. It can take a few minutes, and the story continues when the analysts have reported.',
    ]),
    scenes: [
      narrated(3, 'activation', 'Systems awaken', [
        'The answer is not panic. It is investigation.',
        'Four specialized analysts examine the evidence, evaluate the risks and determine whether a controlled cryptographic migration should be considered.',
      ], '[AI investigation systems activate]', { opening: true }),
      narrated(3, 'evidence', 'Evidence pathways', [
        'The Cryptography Analyst classifies key establishment and authentication. The Threat Intelligence Analyst weighs quantum exposure.',
        'The Performance Analyst reads measured benchmarks, never invented ones. And the Migration Advisor proposes a plan, but it cannot approve one.',
      ], '[Holographic scanning]', { provenance: 'CONCEPTUAL' }),
      narrated(3, 'findings', 'Findings', [
        'Every tool request is authorized, every input and output is validated, and every step is written to the audit log.',
        'Launch the investigation when you are ready. What follows will require a human decision: the Frankenstein Protocol.',
      ], '[Digital processing pulses]', { gate: 'investigation', provenance: 'RECORDED_EVIDENCE' }),
    ],
  },
  {
    id: 'frankenstein-protocol', number: 4, title: 'The Frankenstein Protocol', theme: ['#F59E0B', '#00D9FF'],
    purpose: 'Classical and post-quantum key establishment prepared to combine, and the human decision.',
    art: { slot: 'module-migration', position: '50% 30%' }, motion: 'migration', audioProfile: 'frankenstein',
    labPath: '/migration', labLabel: 'Migration Workflow',
    integrations: ['investigation', 'recommendation', 'approval'],
    checkpoint: checkpoint(4, [
      'The decision is yours. Review the plan below, then approve or reject it. Nothing happens until you choose.',
    ]),
    scenes: [
      narrated(4, 'recommendation', 'The recommendation', [
        'The investigation has revealed a challenge that cannot be ignored.',
        'Classical encryption continues to protect today\'s communications. But information that must remain confidential for years demands a forward-looking defence.',
      ], '[Electrical energy builds]', { opening: true, gate: 'recommendation', provenance: 'RECORDED_EVIDENCE' }),
      narrated(4, 'protocol', 'The Frankenstein Protocol', [
        'Rather than abandoning the cryptography we trust, we combine it with a new generation of protection.',
        ['Classical X25519 and post-quantum ML-KEM work together in a hybrid key establishment mechanism.',
          'Classical X twenty-five five nineteen and post-quantum M L KEM work together in a hybrid key establishment mechanism.'],
        'Two different cryptographic approaches, united in a single defence.',
        ['The data itself is still encrypted with AES-256-GCM, and the server still proves its identity with a classical RSA certificate. Those are separate jobs.',
          'The data itself is still encrypted with A E S two fifty-six G C M, and the server still proves its identity with a classical R S A certificate. Those are separate jobs.'],
      ], '[Mechanical assembly]', { provenance: 'CONCEPTUAL' }),
      narrated(4, 'decision', 'The human decision', [
        'But intelligence alone must never hold unlimited authority.',
        'Before the transformation can begin, a human must examine the evidence, understand the risks, and authorize the change.',
      ], '[Approval terminal waits]', { gate: 'approval', provenance: 'RECORDED_EVIDENCE' }),
    ],
  },
  {
    id: 'transformation', number: 5, title: 'The Transformation', theme: ['#6366F1', '#A855F7'],
    purpose: 'Controlled migration, verification and the recorded recovery outcome.',
    art: { slot: 'module-network', position: '50% 30%' }, motion: 'network', audioProfile: 'transformation',
    labPath: '/network', labLabel: 'Network Visualizer',
    integrations: ['verification'],
    checkpoint: checkpoint(5, [
      'The transformation waits for recorded evidence. Complete the step below, and the story continues once the laboratory has recorded its outcome.',
    ]),
    scenes: [
      narrated(5, 'initiate', 'Initiating the transformation', [
        'The proposed change is ready. Authorization opens the next gateway, but it does not prove that the transformation will succeed.',
        'Every change must be executed within the controlled laboratory and independently verified.',
      ], '[Energy fusion ambience]', { opening: true, gate: 'approval', provenance: 'RECORDED_EVIDENCE' }),
      narrated(5, 'strands', 'Two defences, one connection', [
        'The laboratory now tests a connection designed to combine classical and post-quantum key establishment.',
        'The outcome must be demonstrated through the negotiated protocol, the certificate checks, and the successful exchange of application data.',
      ], '[Two strands converge]', { gate: 'verification', provenance: 'REAL_EXPERIMENT' }),
      outcomeScene(5, 'verification', 'Verification', {
        verified: [
          ['The evidence confirms that the laboratory has established its hybrid TLS connection.', 'The evidence confirms that the laboratory has established its hybrid T L S connection.'],
          'The transformation has passed its recorded verification checks.',
          'Yet hybrid key establishment is only one part of a complete security strategy.',
        ],
        rolledBack: [
          'The transformation did not satisfy its verification requirements.',
          'The laboratory has restored its previous configuration. Recovery has been verified, but the proposed migration has not succeeded.',
        ],
        unverified: [
          'The transformation could not be verified.',
          'Recovery requires further investigation. No successful migration can be claimed.',
        ],
        rejected: [
          'A human examined the plan and rejected the migration.',
          'No configuration was changed and no transformation took place. Declining a change is a valid, recorded security decision.',
        ],
        incomplete: [
          'No verified outcome exists for this session yet.',
          'Until the approved change is executed and its evidence recorded, no result is shown and no success is claimed.',
        ],
      }, 'The recorded verification outcome decides how this scene is told. No outcome is shown until the backend records it.',
      '[Checkpoint pulse]', { gate: 'verification', provenance: 'RECORDED_EVIDENCE' }),
    ],
  },
  {
    id: 'final-seal', number: 6, title: 'The Final Seal', theme: ['#EAB308', '#10B981'],
    purpose: 'Evidence assembled into a report; the outcome and residual risks as recorded.',
    art: { slot: 'module-reports', position: '50% 0%' }, motion: 'reports', audioProfile: 'seal',
    labPath: '/reports', labLabel: 'Reports & Evidence Centre',
    integrations: ['report', 'integrity'],
    checkpoint: checkpoint(6, [
      'Generate the evidence report below to seal the story. The final words follow once the report and its integrity check are recorded.',
    ]),
    scenes: [
      narrated(6, 'archive', 'The evidence archive', [
        'A cybersecurity investigation is incomplete without evidence.',
        'Every decision, every verification, and every recorded outcome must remain available for review.',
      ], '[Evidence assembly]', { opening: true, gate: 'report', provenance: 'RECORDED_EVIDENCE' }),
      narrated(6, 'assessment', 'The final assessment', [
        'The final assessment states the recorded outcome, and the risks that remain.',
        ['Hybrid key establishment protects how the session key is agreed. It does not replace the classical RSA certificate that proves the server\'s identity.',
          'Hybrid key establishment protects how the session key is agreed. It does not replace the classical R S A certificate that proves the server\'s identity.'],
        'Performance overhead, and post-quantum authentication, still need careful evaluation.',
      ], '[Report confirmation]', { gate: 'report', provenance: 'RECORDED_EVIDENCE' }),
      outcomeScene(6, 'seal', 'The final seal', {
        verified: [
          'The future of cybersecurity is not built by fear of what comes next.',
          'It is built through preparation, responsible intelligence, and evidence.',
          'Classical and post-quantum cryptography, brought together under human control.',
          'This is QuantumVault AI.',
        ],
        rolledBack: [
          'The migration did not succeed, and the laboratory returned safely to its classical configuration.',
          'The evidence records what happened, and why. Every honest failure makes the next attempt safer.',
          'This is QuantumVault AI.',
        ],
        unverified: [
          'No successful migration can be claimed, and recovery still needs investigation.',
          'The archive preserves every record, so a human can review what went wrong.',
          'This is QuantumVault AI.',
        ],
        rejected: [
          'A human examined the evidence and chose not to proceed. Nothing was changed, and the decision is on record.',
          'Responsible security includes the authority to say no.',
          'This is QuantumVault AI.',
        ],
        incomplete: [
          'This story has not reached a recorded outcome yet.',
          'Every completed step remains in the archive, ready to continue when a human decides.',
          'This is QuantumVault AI.',
        ],
      }, 'The final seal reflects the recorded outcome and the backend integrity check, never the narrative.',
      '[Vault sealing mechanism activates]', { gate: 'integrity', provenance: 'RECORDED_EVIDENCE' }),
    ],
  },
])

export const chapterById = (id) => CHAPTERS.find((c) => c.id === id) || null
export const chapterIndex = (id) => CHAPTERS.findIndex((c) => c.id === id)
