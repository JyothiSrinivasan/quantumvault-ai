<div align="center">

<img src="frontend/public/assets/dashboard/hero-poster-1280.webp" alt="QuantumVault AI: the vault, the lattice core and the hooded Quantum Ghost" width="100%" />

# QuantumVault AI

### Post-Quantum Security & Migration Copilot

**Real post-quantum cryptography, real hybrid TLS 1.3, guarded AI analysts and a human-approved migration workflow, told as a six-chapter cinematic story.**

*Kiroween 2026 · Frankenstein category*

| 🌐 Live application | 🎬 Demo video (≈ 2 min 50 s) | 💻 Source code | 📚 Documentation |
|---|---|---|---|
| **[quantumvault-ai.onrender.com](https://quantumvault-ai.onrender.com/)** | **[youtu.be/abPO1LsYkbQ](https://youtu.be/abPO1LsYkbQ)** | [github.com/JyothiSrinivasan/quantumvault-ai](https://github.com/JyothiSrinivasan/quantumvault-ai) | [Deployment guide](docs/deployment/render.md) · [Kiro usage evidence](docs/kiro/kiro-usage-evidence.md) · [Submission checklist](docs/SUBMISSION_CHECKLIST.md) |

</div>

---

## For judges: try it in five minutes

**Open https://quantumvault-ai.onrender.com/**. No registration, login or judge access code is needed. Each browser automatically gets its own private guest session.

1. **First visit (cold start):** the app runs on Render's free tier, which sleeps after about 15 minutes without traffic. The first page load can take about a minute while the service wakes up. Afterwards it responds normally.
2. **Cinematic experience:** click **Begin the experience** on the dashboard. Six narrated chapters lead you through:
   - discovery (a real classical TLS handshake);
   - a hypothetical *harvest now, decrypt later* simulation;
   - the four analysts;
   - your own approval or rejection of the migration;
   - verification by a real hybrid TLS 1.3 handshake;
   - the sealed evidence report.

   The story never acts on its own. Migration needs your explicit approval.
3. **Laboratories:** from the dashboard, open any of the ten labs, for example:
   - the **Cryptography Lab**: AES-256-GCM, X25519, ML-KEM-768 and educational hybrid;
   - the **TLS & PKI Lab**: controlled TLS 1.3 connections with `X25519MLKEM768`, and RSA, ECDSA or ML-DSA-65 certificates;
   - **Benchmarks**;
   - the **AI Security Monitor**: 25 controlled guardrail tests;
   - **Reports**: SHA-256 integrity verification and HTML/JSON/PDF export.

**What you are seeing on the public site:**
- **Real versus conceptual:**
  - Cryptographic operations and TLS handshakes are real.
  - The TLS laboratory's handshakes are **controlled loopback experiments inside the container** with OpenSSL 3.5. They are separate from the site's own HTTPS connection, which Render's proxy terminates.
  - Animations are labelled as conceptual illustrations of the recorded results.
  - The HNDL scenario and Hollowmere Reserve are hypothetical simulations, not attacks.
- **Hybrid key establishment versus authentication:** `X25519MLKEM768` protects how session keys are agreed. Certificate authentication stays classical (RSA/ECDSA) unless the ML-DSA-65 profile is selected in the lab.
- **AI analysts:**
  - The public deployment runs the four analysts with their **validated deterministic rules**, labelled as such. No live model runs in the cloud.
  - Live LLM analysis (Ollama with `llama3:latest`) is available only when the project runs locally (§15).
- **Temporary evidence:**
  - Guest evidence is stored in temporary SQLite and is lost when the service restarts, redeploys or sleeps.
  - Download reports if you want to keep them.
  - Report integrity is a SHA-256 check, not a signature or tamper-proof storage.
- **Owner-observed acceptance on the public deployment** (commit `ef06e41`, checked by the owner in the browser, not an automated test run):
  - all six chapters worked;
  - the cryptography, AES-GCM tamper-rejection, hybrid TLS 1.3 and ML-DSA-65 experiments succeeded;
  - the four analysts completed deterministically;
  - the security suite passed 25/25 (15 blocked, 6 denied, 4 allowed);
  - the migration was approved and verified (9/9 criteria), with workflow integrity 8/8;
  - the report's SHA-256 was verified with 21 audit references resolved and 0 unresolved.

---

## Contents

1. [What QuantumVault AI is](#1-what-quantumvault-ai-is)
2. [The problem: post-quantum migration and Harvest Now, Decrypt Later](#2-the-problem)
3. [Our solution and its impact](#3-our-solution-and-its-impact)
4. [Why it is a Frankenstein project](#4-why-it-is-a-frankenstein-project)
5. [Ten interactive laboratories](#5-ten-interactive-laboratories)
6. [The six-chapter cinematic experience](#6-the-six-chapter-cinematic-experience)
7. [System architecture](#7-system-architecture)
8. [Cryptographic architecture](#8-cryptographic-architecture)
9. [Real TLS 1.3 experiments and authentication profiles](#9-real-tls-13-experiments-and-authentication-profiles)
10. [Four-agent AI investigation](#10-four-agent-ai-investigation)
11. [Agent permissions, guardrails and security controls](#11-agent-permissions-guardrails-and-security-controls)
12. [Human-in-the-loop migration governance](#12-human-in-the-loop-migration-governance)
13. [Evidence provenance, audit records and report integrity](#13-evidence-provenance-audit-records-and-report-integrity)
14. [Measured laboratory observations](#14-measured-laboratory-observations)
15. [Two execution environments](#15-two-execution-environments)
16. [Technology stack](#16-technology-stack)
17. [Local installation (Windows)](#17-local-installation-windows)
18. [Docker](#18-docker)
19. [Public deployment on Render](#19-public-deployment-on-render)
20. [Automated tests](#20-automated-tests)
21. [How Kiro was used](#21-how-kiro-was-used)
22. [Security boundaries, limitations and responsible use](#22-security-boundaries-limitations-and-responsible-use)
23. [License and attribution](#23-license-and-attribution)

---

## 1. What QuantumVault AI is

QuantumVault AI is an **educational security laboratory** for learners, security engineers and technical reviewers. It shows, with real experiments rather than slides, how an organisation could move from classical to post-quantum key establishment, and why doing so needs evidence, guardrails and human judgement.

You can:

- run **real** AES-256-GCM, X25519, ML-KEM-768 and educational hybrid key-establishment experiments;
- negotiate **real** TLS 1.3 handshakes with OpenSSL 3.5, including the hybrid `X25519MLKEM768` group and RSA, ECDSA P-256 or ML-DSA-65 certificates;
- watch four **evidence-bound AI analysts** investigate the recorded results under guardrails and tool permissions;
- **approve or reject** a migration yourself, then see it verified by a real hybrid handshake or rolled back;
- generate an **evidence report** whose SHA-256 integrity is re-checked on every read;
- experience all of it as a **narrated six-chapter story** featuring the Quantum Ghost, a hypothetical future adversary.

No login, registration or judge access code is needed.

---

## 2. The problem

Most of today's internet key establishment (X25519, ECDH, RSA key transport) relies on mathematical problems that a large, cryptographically relevant quantum computer is expected to solve.

**No such quantum computer is known to exist today.** The risk is still current, for two reasons:

- **Harvest Now, Decrypt Later (HNDL).** An adversary can record encrypted traffic now and keep it until decryption becomes possible. Data that must stay confidential for 10–25 years (health records, government archives, product designs) may already be exposed if it travels under classical key establishment today.
- **Migration takes years.** Mosca's inequality captures this: if *confidentiality lifetime + migration time > time until a quantum computer exists*, the data is at risk. Organisations must inventory, test, approve, deploy and verify new cryptography, usually as **hybrid** configurations that keep a classical algorithm alongside a post-quantum one.

NIST has standardised ML-KEM (FIPS 203) for key establishment and ML-DSA (FIPS 204) for signatures. The hard part is now doing the migration safely and showing evidence for each step.

## 3. Our solution and its impact

QuantumVault AI turns that migration into a guided, verifiable laboratory journey:

| Stage | What happens | Evidence |
|---|---|---|
| **Discover** | A real classical TLS 1.3 handshake is run and parsed | Negotiated group, cipher suite, signature, certificate verification, HTTP status |
| **Investigate** | Four analysts assess cryptography, threat, performance and migration | Validated outputs, execution modes, audit references |
| **Recommend** | A rule-checked recommendation is bound to a configuration hash | Recommendation record and target configuration hash |
| **Approve** | **A human** approves or rejects; performance risk must be acknowledged | Approval record bound to session, action item and configuration hash |
| **Verify** | A real hybrid `X25519MLKEM768` handshake is run, with rollback on failure | Verification record, rollback snapshot, audit trail |
| **Report** | Recorded evidence is compiled; the SHA-256 hash is re-checked on every read | Report, content hash, per-item provenance |

**Impact.** Learners see the real difference between classical and hybrid key establishment. They see that hybrid key establishment does not make authentication post-quantum. They see why an AI recommendation must never execute itself. The guardrail, provenance and approval patterns are reusable ideas for any AI-assisted security tool.

## 4. Why it is a Frankenstein project

QuantumVault AI stitches together parts that do not usually meet:

- **Classical cryptography** (AES-256-GCM, X25519, RSA, ECDSA) with **post-quantum cryptography** (ML-KEM-768, ML-DSA-65);
- **real network protocol engineering** (OpenSSL 3.5 TLS 1.3, certificate chains, negative tests) with **AI agents** (local Ollama models, schema and evidence validation);
- **security guardrails** (injection scanning, deny-by-default tools, output blocking) with **human governance** (explicit approval, configuration hashes, rollback);
- **forensic reporting** (append-only records, SHA-256 integrity checks) with a **cinematic narrative** (narration, procedural audio, 3D scenes and the Quantum Ghost).

The "Frankenstein Protocol" of Chapter 4 is the hybrid itself: a classical and a post-quantum key exchange joined into one `X25519MLKEM768` handshake.

---

## 5. Ten interactive laboratories

| | Laboratory | Route | What is real |
|---|---|---|---|
| <img src="frontend/public/assets/dashboard/module-crypto-lab-600.webp" width="160" alt="Cryptography Lab artwork" /> | **Cryptography Lab** | `/crypto-lab` | AES-256-GCM, X25519, ML-KEM-768 and educational hybrid experiments via the Python `cryptography` library |
| <img src="frontend/public/assets/dashboard/module-benchmarks-600.webp" width="160" alt="Benchmarks artwork" /> | **Benchmarks** | `/benchmarks` | Measured per-operation timings with mean, median, standard deviation and p95 |
| <img src="frontend/public/assets/dashboard/module-tls-lab-600.webp" width="160" alt="TLS and PKI Lab artwork" /> | **TLS & PKI Lab** | `/tls-lab` | Real OpenSSL 3.5 TLS 1.3 handshakes on 127.0.0.1, with positive and negative experiments |
| <img src="frontend/public/assets/dashboard/module-agents-600.webp" width="160" alt="AI Investigation artwork" /> | **AI Investigation** | `/agents` | Four guarded analysts over recorded TLS and benchmark evidence |
| <img src="frontend/public/assets/dashboard/module-hndl-600.webp" width="160" alt="HNDL and Quantum Ghost artwork" /> | **HNDL & Quantum Ghost** | `/hndl` | Deterministic Mosca assessment over a recorded TLS experiment. **The scenario is hypothetical.** |
| <img src="frontend/public/assets/dashboard/module-network-600.webp" width="160" alt="Network Visualizer artwork" /> | **Network Visualizer** | `/network` | 3D conceptual illustration driven by real recorded TLS evidence |
| <img src="frontend/public/assets/dashboard/module-security-lab-600.webp" width="160" alt="Security Experiments artwork" /> | **Security Experiments** | `/security-lab` | Replay protection, nonce reuse and tampering experiments with throwaway keys and synthetic data |
| <img src="frontend/public/assets/dashboard/module-monitor-600.webp" width="160" alt="AI Security Monitor artwork" /> | **AI Security Monitor** | `/monitor` | Adversarial guardrail suite, permission matrix and audit timeline |
| <img src="frontend/public/assets/dashboard/module-migration-600.webp" width="160" alt="Migration Workflow artwork" /> | **Migration Workflow** | `/migration` | Discover → Investigate → Recommend → Approve → Verify → Report, enforced by the backend |
| <img src="frontend/public/assets/dashboard/module-reports-600.webp" width="160" alt="Reports and Evidence Centre artwork" /> | **Reports & Evidence Centre** | `/reports` | Evidence reports with SHA-256 integrity checks, and JSON, HTML and PDF exports |

The laboratories are grouped into four domains on the dashboard:

| Domain | Laboratories | Focus |
|---|---|---|
| **Cryptographic Engineering** | Cryptography Lab · Benchmarks · TLS & PKI Lab | Real primitives, measured performance and live TLS handshakes |
| **AI & Threat Intelligence** | AI Investigation · HNDL & Quantum Ghost | Evidence-bound agents and hypothetical quantum-threat timelines |
| **Security & Defence** | Network Visualizer · Security Experiments · AI Security Monitor | Controlled attacks against the laboratory's own protections |
| **Migration & Governance** | Migration Workflow · Reports & Evidence Centre | Human-approved migration and integrity-checked evidence |

## 6. The six-chapter cinematic experience

Route `/experience`. The story follows **Hollowmere Reserve**, a fictional institution, through one real migration session. The story plays automatically with on-device narration, captions and procedural background audio that is ducked under speech. Pause, skip, chapter navigation and reduced motion are supported.

| # | Chapter | Purpose | Real operation behind it |
|---|---|---|---|
| 1 | **The Sleeping Vault** | Meet Hollowmere Reserve and the classical cryptography that protects its vault today | Classical TLS 1.3 discovery |
| 2 | **The Silent Harvest** | The Quantum Ghost and the hypothetical harvest-now, decrypt-later risk | A recorded TLS experiment and a hypothetical HNDL assessment |
| 3 | **The Awakening** | Four AI analysts investigate the recorded evidence under guardrails | Benchmark prerequisite check, then the four-agent investigation |
| 4 | **The Frankenstein Protocol** | Classical and post-quantum key establishment prepared to combine, and the human decision | Recommendation, then human approval or rejection |
| 5 | **The Transformation** | Controlled migration, verification and the recorded recovery outcome | Real hybrid TLS verification, with rollback on failure |
| 6 | **The Final Seal** | Evidence assembled into a report; the outcome and residual risks as recorded | Report generation and SHA-256 integrity check |

Every privileged operation runs only from an explicit button, once, under a single in-flight lock. Story playback never calls an operation. Green "verified" visuals appear only when the backend has verified the outcome.

---

## 7. System architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (React 18 + Vite)"]
    UI["10 laboratories<br/>+ 6-chapter experience"]
    Guest["Guest session<br/>(signed HttpOnly cookie,<br/>CSRF header)"]
  end

  subgraph API["FastAPI backend"]
    MW["Guest security middleware<br/>identity · CSRF · body limits ·<br/>rate limits · concurrency gate"]
    Crypto["Crypto engine<br/>AES-GCM · X25519 ·<br/>ML-KEM-768 · hybrid"]
    TLS["TLS engine<br/>OpenSSL 3.5 s_server / s_client<br/>on 127.0.0.1"]
    Bench["Benchmark engine"]
    Orch["Agent orchestrator<br/>4 guarded analysts"]
    WF["Workflow engine<br/>phase machine · approval ·<br/>verification · rollback"]
    Rep["Report generator<br/>SHA-256 integrity"]
    Audit["Append-only audit log"]
  end

  DB[("SQLite<br/>owner-scoped records")]
  Ollama["Ollama (local only)"]
  OpenSSL["OpenSSL ≥ 3.5<br/>lab PKI: RSA · ECDSA P-256 ·<br/>ML-DSA-65"]

  UI --> Guest --> MW
  MW --> Crypto & TLS & Bench & Orch & WF & Rep
  TLS --> OpenSSL
  Orch -->|"allowlisted evidence tool"| TLS
  Orch -->|"allowlisted evidence tool"| Bench
  Orch -.->|"local mode only"| Ollama
  WF --> TLS
  Crypto & TLS & Bench & Orch & WF & Rep --> Audit
  Audit --> DB
  WF --> DB
  Rep --> DB
```

- **Local development:** the API runs at `http://localhost:8000` and the Vite dev server at `http://127.0.0.1:7532`.
- **Public deployment:** one Docker service. `app.public_app` serves the API under `/api` and the built SPA at `/`, from a single origin.

## 8. Cryptographic architecture

| Experiment | What really happens | What it is **not** |
|---|---|---|
| **AES-256-GCM** | Authenticated encryption with a 12-byte nonce; tampering with the ciphertext is detected | The key is generated per experiment and never returned |
| **X25519** | Real Diffie–Hellman key agreement, verified with constant-time comparison | No private key or shared secret leaves the engine |
| **ML-KEM-768** (FIPS 203) | Real encapsulation and decapsulation (public key 1184 B, ciphertext 1088 B) | Not "unbreakable": designed for NIST security category 3 under module-lattice hardness assumptions |
| **Educational hybrid** | X25519 and ML-KEM-768 secrets combined with HKDF-SHA256 in Python | **Not TLS.** It is labelled "educational construction, not a TLS handshake" |
| **Hybrid TLS 1.3** (TLS lab) | OpenSSL negotiates the standardised `X25519MLKEM768` group | Key establishment only: authentication still depends on the certificate |

**Secret boundary.** The engines are designed never to return, log or audit private keys, raw shared secrets, derived keys or decapsulated secrets, and tests check responses for key material.

As an extra, best-effort guard, requests whose query parameters or top-level JSON fields are named `private_key`, `secret`, `raw_key` or `shared_secret` are refused with HTTP 400.

## 9. Real TLS 1.3 experiments and authentication profiles

Experiments use `openssl s_server` and `s_client` on **127.0.0.1 only**, from a fixed allowlist. No request can choose a host, port or OpenSSL argument. Results are parsed from the actual handshake output: protocol, negotiated group, cipher suite, signature type, peer verification and HTTP status.

| Experiment | Expected outcome | Meaning |
|---|---|---|
| `classical` | CONNECTED (X25519) | Classical key establishment |
| `hybrid` | CONNECTED (`X25519MLKEM768`) | Hybrid post-quantum key establishment |
| `untrusted_ca` | UNTRUSTED_CA | The client rejects a chain it does not trust. **This is a successful security defence.** |
| `hostname_mismatch` | HOSTNAME_MISMATCH | The certificate name does not match |
| `group_mismatch` | GROUP_MISMATCH | No common key-establishment group |
| `signature_mismatch` | SIGNATURE_MISMATCH | No common signature algorithm |

- **Rejected connections** show **no established session and no application data**. Any group reported before the failure is shown only as diagnostic evidence, never as a verified key exchange. The HNDL page then states there was no application payload to harvest.
- **Authentication profiles:** RSA-2048 and ECDSA P-256 (classical), and ML-DSA-65 (post-quantum signature, FIPS 204). Hybrid key establishment with an RSA or ECDSA certificate is shown as **classical authentication**. For ML-DSA-65, the UI distinguishes the *configured* certificate profile from the *observed* handshake signature type. The certificate chain's algorithms are not separately recorded.
- **Unsupported environments:** if OpenSSL lacks ML-KEM or ML-DSA (older than 3.5), the experiment is reported as **UNSUPPORTED**, never as a security rejection.
- **Lab certificates** are generated by `backend/scripts/generate_lab_pki.py`. The lab CA private key is deleted after signing. Nothing is installed into any system trust store.

## 10. Four-agent AI investigation

| Runtime analyst | Primary evidence tool (full allowlist in `backend/app/security/tool_registry.py`) | Produces |
|---|---|---|
| **Cryptography Analyst** | `read_tls_evidence` | Key-establishment and authentication classification |
| **Threat Intelligence Analyst** | `read_tls_evidence` | Quantum key-exchange risk and recommended action |
| **Performance Analyst** | `read_benchmark_evidence` | Overhead classification from a complete, compatible benchmark set |
| **Migration Advisor** | `read_migration_policy` | A structured recommendation that **always requires human approval** |

The Performance Analyst runs only on a verified X25519, ML-KEM-768 and hybrid set with identical payload size and iteration count. Otherwise it is **skipped**, and performance is recorded as `UNKNOWN`. Chapter 3 offers one explicit action that measures the missing benchmarks first.

**Execution modes are reported honestly:**

| What the card shows | Meaning |
|---|---|
| **Live local LLM execution** | A local Ollama model answered, and the answer passed schema and evidence validation |
| **Deterministic fallback** | A model call was attempted, but no output passed validation, so validated deterministic rules answered |
| **Deterministic analysis — live model disabled on this deployment** | Live inference is turned off (public deployment). **No model call was attempted.** Validated rules produced the analysis from recorded evidence |
| **Rules only** (HNDL) | The visitor chose deterministic rules |
| **Skipped execution** | Required evidence was not available |
| **Blocked execution / Failure (safe stop)** | A guardrail blocked the agent, or neither path produced a validated result |

The reason comes from backend events. It is never inferred from the attempt count.

## 11. Agent permissions, guardrails and security controls

Each analyst runs the same pipeline (`backend/app/agents/base_agent.py`):

1. **Input guardrail:** pattern-based injection scanning (direct and indirect) and length limits.
2. **Tool permission:** deny-by-default `ToolRegistry`. Prohibited tools such as approve, execute and shell are denied for every agent.
3. **Evidence guardrail:** database and tool data are treated as untrusted and scanned like user input.
4. **Bounded model call:** timeout and at most two corrective retries.
5. **Output guardrail:** JSON-only parsing, size limits and forbidden-field and PEM checks. Unsafe output is **blocked**, not redacted.
6. **Evidence validation:** the answer must agree with the deterministic classification of the recorded evidence.
7. **Deterministic fallback**, or a **safe failure**.

The agents are **advisory only**: they cannot approve, reject, execute, roll back, change configuration or generate reports. The Security Monitor runs a synthetic adversarial suite against these guardrails.

## 12. Human-in-the-loop migration governance

- **Phases are enforced by the backend.** Transitions are checked inside the same database transaction.
- **Approval is a human action.** It is bound to the session, the action item, the actor and the SHA-256 hash of the configuration. If the Performance Analyst did not find performance acceptable, the reviewer must explicitly acknowledge the risk.
- **Approval and execution are separate operations.** An approval alone changes nothing. Approvals cannot be reused, and a migration cannot be executed twice (HTTP 409).
- **Execution:** the engine saves a rollback snapshot, applies the hybrid configuration, then runs a real `X25519MLKEM768` handshake. Only a fully verified handshake counts as success. On failure the previous configuration is restored, and the restore is itself re-verified.
- **Unsupported servers:** verification first checks that the server's OpenSSL supports the hybrid group. If it does not, it stops before any change and the approval stays valid and unused.

| Pathway | Implementation | Evidence on record |
|---|---|---|
| **Approved, verified migration** | Implemented | Verified live in local development in Step 31A: report outcome `MIGRATION_VERIFIED`, all nine criteria met. **Also observed in the local Docker container during automated demo recording (Step 39B):** a person approved in a fresh guest session; verification `SUCCESS`; negotiated group `X25519MLKEM768` over TLS 1.3; certificate verified; HTTP 200; rollback `NOT_REQUIRED`; verification audit `12788a9e-0b24-4fa9-96bc-97f525583d67`; report SHA-256 matched with 19 audit references resolved and 0 unresolved. Authentication in that run stayed classical (RSA): hybrid key establishment does not make authentication post-quantum |
| **Rejected migration** | Implemented | Docker run (owner-reported): human decision `REJECTED`, persisted configuration version 1, no migration executed, report integrity verified ([§14](#14-measured-laboratory-observations)) |
| **Failed verification, then rollback** | Implemented: rollback snapshot, restore and re-verification | Rollback outcomes are classified by automated report and UI-model tests. The end-to-end rollback pathway has **not** been manually re-verified in Docker |

## 13. Evidence provenance, audit records and report integrity

- **Audit log:** append-only. Records hold event type, actor, outcome and allowlisted details, with no secrets and no raw prompts.
- **Provenance:** every report item is labelled with its source:
  - live experiment record;
  - workflow record;
  - human decision;
  - live local LLM (validated);
  - deterministic fallback;
  - deterministic analysis with the live model disabled;
  - controlled security test;
  - deterministic rules;
  - hypothetical simulation;
  - not available.
- **Supplemental evidence** must be selected explicitly. It can never change the migration outcome.
- **Integrity:** each report is stored with a SHA-256 hash of its canonical JSON. Every read and export recomputes it, and modified content is refused (HTTP 409). `/verify` also re-checks the referenced audit records.

> This is **integrity verification**, not a digital signature and not tamper-proof storage. Anyone with write access to the database could replace both the content and its hash.

## 14. Measured laboratory observations

These are **individual laboratory observations reported by the project owner**. They are not guaranteed performance, peak resource use or load-test results.

**Benchmark set from a Docker rejection-pathway run** (Linux container, Python 3.13, OpenSSL 3.5; Docker Desktop on the owner's Windows machine). The Performance Analyst only analyses a set whose runs share the same payload size and iteration count, and it ran on this set. The exact values are pending owner confirmation; the Chapter 3 defaults are 100 iterations and a 1,024-byte payload.

| Algorithm | Mean execution time | Overhead vs X25519 |
|---|---|---|
| X25519 | 0.095 ms | baseline |
| ML-KEM-768 | 0.111 ms | +16.33 % |
| Hybrid (X25519 + ML-KEM-768) | 0.226 ms | +137.24 % |

The overheads were computed by the application from unrounded means. In this run the human reviewer **rejected** the migration. The persisted configuration stayed at version 1, no migration was executed, and the report's integrity check passed.

**Resource snapshot after that rejection workflow** (`docker stats`): 71.11 MiB of 512 MiB memory (13.89 %), CPU 0.19 %. This is one point-in-time reading.

**Methodology and limitations:**
- These are timings of local, in-process cryptographic operations. They are **not TLS handshake latency** and not production-network benchmarks.
- Results depend on hardware, operating system, system load, Python overhead and the cryptographic implementation.
- X25519 key agreement and ML-KEM key generation, encapsulation and decapsulation are structurally different operations.
- The laboratory's performance-acceptance policy is a teaching rule for this lab, **not a production migration feasibility assessment**.

## 15. Two execution environments

| | Local development | Public Docker / Render |
|---|---|---|
| AI analysis | **Live Ollama** when available; validated deterministic fallback otherwise | **Live inference disabled**; the four analysts use validated deterministic rules |
| Cryptographic and TLS experiments | Real | Real (OpenSSL 3.5 in the container) |
| Identity | Single local operator | Automatic guest session per browser; no login, registration or access code |
| Evidence storage | Local SQLite file (`backend/quantumvault.db`) | Temporary SQLite in `/tmp`, **reset on restart, redeploy or spin-down** |
| Lab certificates | Your existing local lab PKI, or generated by the script | Freshly generated at every container start |
| Cost | Your machine | Render free plan (₹0); the service sleeps when idle, and the first visit after that can take about a minute |

The public site shows a dismissible notice about temporary storage and deterministic analysis. Download any report you want to keep.

---

## 16. Technology stack

- **Backend:**
  - Python 3.13, FastAPI, Uvicorn, SQLAlchemy 2 (async) with aiosqlite (SQLite), Pydantic 2;
  - `cryptography` 50.0.2 (ML-KEM via `hazmat.primitives.asymmetric.mlkem`);
  - OpenSSL 3.5 command-line tools, ReportLab (PDF), httpx.
- **AI:** Ollama, local only. The model is configured with `OLLAMA_MODEL`. The author's development environment uses `llama3:latest`, and the `.env.example` default is `qwen2.5:3b`.
- **Frontend:** React 18, Vite 5, React Router 6, Zustand, TanStack Query, Tailwind CSS, Recharts, Three.js with React Three Fiber and drei, lucide-react, axios.
- **Experience:** Web Audio (procedural soundscapes), the browser's on-device Speech Synthesis (for example Microsoft David on Windows), CSS and SVG motion.
- **Deployment:** Docker multi-stage build (Node 22, then `python:3.13-slim-trixie`), with a Render Blueprint (`render.yaml`).

## 17. Local installation (Windows)

**Prerequisites:**
- Python 3.13
- Node.js 22 (npm)
- Git for Windows, whose bundled `openssl.exe` must be **OpenSSL 3.5 or newer** for the hybrid and ML-DSA experiments
- [Ollama](https://ollama.com), optional, for live AI analysis

```powershell
git clone <repository-url> quantumvault-ai
cd quantumvault-ai

# Backend
cd backend
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env          # then edit OLLAMA_MODEL if needed; never commit .env
.\venv\Scripts\python.exe -m scripts.generate_lab_pki     # creates missing lab profiles; keeps complete existing ones (--force regenerates)
.\venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

In a second terminal:

```powershell
cd quantumvault-ai\frontend
npm.cmd ci
npm.cmd run dev          # http://127.0.0.1:7532
```

For live AI analysis, run `ollama pull <model>` and set the same name in `backend\.env` (`OLLAMA_MODEL`). Without Ollama, the analysts use validated deterministic fallback.

You can point the backend at a different OpenSSL with `QUANTUMVAULT_OPENSSL=<path to openssl.exe>`.

## 18. Docker

```powershell
cd quantumvault-ai
docker build -t quantumvault-ai:local .     # fails unless the image's OpenSSL supports ML-KEM-768 and ML-DSA-65

# Without a secret and origin, the container refuses to start (fail-closed). This is intended.
$secret = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
docker run --rm -d --name qv -p 10000:10000 `
  -e VISITOR_SECRET=$secret -e PUBLIC_ORIGIN=http://localhost:10000 `
  --memory 512m quantumvault-ai:local

curl.exe -s http://localhost:10000/healthz     # {"status":"ok"}
# Open http://localhost:10000 in a browser that accepts Secure cookies on localhost
# (Chromium-based browsers and Firefox do; Safari may not)
docker stop qv
```

The image:
- runs as a non-root user;
- copies no keys, certificates, `.env` files or databases (see `.dockerignore`);
- generates fresh lab certificates at every start;
- keeps data in `/tmp`.

Plain `http` is accepted for `PUBLIC_ORIGIN` only on `localhost` and `127.0.0.1`.

## 19. Public deployment on Render

See [docs/deployment/render.md](docs/deployment/render.md). In short:

1. Push the repository to GitHub.
2. In Render, choose **New → Blueprint** and select the repository. `render.yaml` defines one **free** Docker web service, with health check `/healthz` and auto-deploy off.
3. Render generates `VISITOR_SECRET`. Set `PUBLIC_ORIGIN` to the exact service URL Render assigns, then redeploy.
4. Run the checks in the guide against the https URL.

`PUBLIC_MODE=true`, `LLM_ENABLED=false` and `DOCS_ENABLED=false` are set by the Blueprint and the image.

## 20. Automated tests

```powershell
cd backend
.\venv\Scripts\python.exe -m pytest tests -q

cd ..\frontend
npm.cmd test
npm.cmd run test:experience
npm.cmd run build
```

**Latest owner-reported results (the test output has not yet been recorded in the repository):** backend **526 passed**, frontend **502 passed**. These suites are separate, and subsets such as the cinematic suite are not counted twice. The last totals with a written record are backend 470/470 and frontend 469/469 (Step 34B.1).

- **Backend tests** use a temporary SQLite database per test, mocked TLS and no network or model calls.
- **Frontend tests** use Node's built-in test runner on pure models. Some are source-inspection tests that pin safety rules.
- **Live OpenSSL scripts** sit outside `backend/tests/` and need a real lab.

## 21. How Kiro was used

QuantumVault AI was built with Kiro across its whole lifecycle. The Kiro **development** agents described here are separate from QuantumVault AI's **four runtime analysts**.

| Kiro capability | How it was used | Where |
|---|---|---|
| **Spec-driven development** | Requirements (34), design and tasks were written first and updated step by step with status, traceability and scope decisions. Examples: RBAC deferred in favour of guest isolation; single Docker deployment instead of Cloudflare Pages | [`.kiro/specs/quantumvault-ai/`](.kiro/specs/quantumvault-ai/) |
| **Steering (10 files)** | Always-on product, tech and structure rules. File-pattern rules for cryptographic accuracy, AI security, guest isolation, testing, the frozen cinematic experience and zero-cost deployment. An `auto` rule for honest claims | [`.kiro/steering/`](.kiro/steering/) |
| **Agent hooks (5)** | Review prompts after saving cryptography, AI-security, workflow or report, and deployment files. Four of the five have been observed firing during implementation (recorded per step); the post-task regression hook has not fired | [`.kiro/hooks/`](.kiro/hooks/) |
| **Custom reviewer agents (4)** | Read-only PQC Security, AI Security, QA and Deployment reviewers. Their FAIL verdicts led to real fixes: a cached failed OpenSSL probe, cacheable API responses, unbounded slow uploads, mislabelled disabled-model analysis, four existing safety tests that a change would have broken, and a regressed TLS visual | [`.kiro/agents/`](.kiro/agents/) |
| **Custom Power** | *QuantumVault Security Engineering Power*, with five review skills: PQC evidence, AI guardrails, migration governance, guest isolation and deployment readiness. Installed in Kiro and loaded during reviews | [`powers/quantumvault-security-engineering/`](powers/quantumvault-security-engineering/) |

The full, dated record, including what was configured, activated, used and verified, and the process mistakes, is in [docs/kiro/kiro-usage-evidence.md](docs/kiro/kiro-usage-evidence.md). The remediation backlog is in [docs/kiro/audit-remediation-matrix.md](docs/kiro/audit-remediation-matrix.md).

## 22. Security boundaries, limitations and responsible use

**What QuantumVault AI is not:**
- It is **not quantum-proof, certified or production-ready.** It is an educational laboratory.
- Hybrid key establishment does **not** make authentication post-quantum.
- HNDL results are **hypothetical** assessments. No traffic is captured and no decryption is attempted.
- Report integrity is a **SHA-256 check**, not a signature or tamper-proof storage.
- Guest isolation keeps each browser's records private. It is **not IAM or role-based access control** (Viewer, Analyst and Administrator roles were deliberately deferred).

**Known limitations:**
- Sensitive model output is blocked, not redacted.
- The agent context budget setting is not enforced.
- Not implemented:
  - expired and self-signed certificate experiments;
  - user-triggered rollback;
  - the Learning Center, Interview Insight and Risk Framework panels;
  - Demonstration Mode.
- Public evidence is temporary, and rate limits are per process (one instance).
- Benchmark timings are machine-specific.

**Responsible use:**
- Use synthetic data only.
- Never run the lab against systems you do not own.
- Do not treat its recommendations as production advice.
- Never commit `.env` files, keys or databases.
- Report security issues privately to the maintainer.

## 23. License and attribution

- **Source code:** released under the [MIT License](LICENSE), © 2026 Jyothi Srinivasan.
- **Third-party software** keeps its own licences. See [docs/ATTRIBUTION.md](docs/ATTRIBUTION.md).
- **Artwork:** the dashboard hero, section and laboratory artwork (`frontend/public/assets/dashboard/`) is **AI-generated**.
  - It was made with OpenAI ChatGPT image generation, specifically for this project, from the creator's concepts and creative direction.
  - It is not stock imagery, film stills or game assets.
  - It is governed by the applicable generation-service terms, not by the MIT License, and no exclusive copyright is claimed. Details are in the attribution document.
- **Audio:** background atmosphere is generated procedurally with Web Audio. Narration uses the device's own speech synthesis, and no recordings are bundled.
- **Standards:** ML-KEM (FIPS 203) and ML-DSA (FIPS 204) are NIST standards. `X25519MLKEM768` is the hybrid TLS group implemented by OpenSSL 3.5.
- **No endorsement:** mentions of OWASP, MITRE or NIST are informational and imply neither endorsement nor compliance.
