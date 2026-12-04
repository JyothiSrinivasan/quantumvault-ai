# QuantumVault AI — consolidated audit-remediation matrix (Step 34A.2)

## Sources and how to read this

The matrix reconciles four sources:
- **Specs:** `.kiro/specs/quantumvault-ai/requirements.md`, `design.md` and `tasks.md`.
- **Step 34A competition audit:** delivered in chat. Only its recorded summary was available when this matrix was written (findings A-1…A-9 below). Paste the full report into the chat to refine those rows.
- **Zero-cost deployment feasibility audit:** delivered in chat. Its blockers B1–B8 are summarised as D-1…D-8.
- **Step 34A.2 independent reviews:** two read-only reviews run by Kiro custom agents using the QuantumVault Security Engineering Power skills during Step 34A.2 (the owner should fill in the date). Their findings are P-x (PQC Security Reviewer, `pqc-evidence-review`) and G-x (AI Security Reviewer, `guest-isolation-review`).

**Status columns.** *Impl* means the code exists. *Runtime* means the owner ran it or checked it in the browser. Writing code never makes an item complete.

**Severity:**
- **C** (critical): breaks security or the public demo.
- **H** (high): a missing P0/P1 requirement or a false claim.
- **M** (medium): a partial requirement or a missing test.
- **L** (low): polish.

**Competition contribution:**
- **I** Impact
- **T** Technological implementation and Kiro usage
- **D** Design
- **N** Innovation
- **P** Presentation

---

## Step 34B.1 — Public security (owner-run: all tests passed)

**Owner-run results, recorded after the G-1…G-8 corrections:**
- `tests/test_guest_security.py`: **42/42 passed** in 5.30 s.
- Full backend regression: **470/470 passed** in 13.30 s. This run includes the 42 guest-security tests.
- Full frontend regression: **469/469 passed**. This run includes the 111 cinematic-experience tests.
- Cinematic experience suite on its own: **111/111 passed**.
- Production build: successful in 5.89 s. The Three.js vendor-chunk warning is non-blocking.
- **Distinct automated tests: 939** (470 backend + 469 frontend). The 42 and 111 are subsets and are not counted twice. Zero failures.
- Not yet verified: the public deployment and a browser check of guest mode. Local mode was covered by the suites.

| ID | Req | Existing implementation | Gap | Sev | Correction | Acceptance criteria | Tests | Impl | Runtime | Limitations | Comp. |
|---|---|---|---|---|---|---|---|---|---|---|---|
| S-1 | 19, 23 scope, 25 | Signed guest cookie, owner isolation, CSRF, abuse limits, fail-closed public mode, `public_app` | None known beyond G-1…G-9 | C | Done in 34B.1 | `test_guest_security.py` passes; local suites unchanged | `backend/tests/test_guest_security.py` (base + corrections section) and `frontend/tests/api/guestSession.test.js` | Yes | **Owner-run: 42/42 and the full suites passed** | Not browser-verified in public mode; single process; per-browser identity | I T |
| G-1 | 24.3 | `agent_orchestrator._dispatch_tool` put `{type}: {exc}` into `failure_reason` / `step_log`, which the 422 returned | Internal exception text could reach visitors | M | `_safe_tool_error`: only an allowlist of fixed TLSEngine messages is passed on; all other text goes to the server log | Forced `OSError` with a path gives the fixed string "Tool '…' execution failed."; the 422 body has no path or exception name | 2 tests (`test_g1_*`) | **Implemented, tests passed (owner-run)** | Passed in suite | Audit-helper messages (`Required audit write failed: …`) still interpolate fixed internal messages; acceptable, noted for 34B.2 | T |
| G-2 | — | `render_pdf` / `render_html` ran on the event loop; related: `/audit/security-tests/run` suite also inline | One PDF blocked every visitor | M | `run_in_threadpool` for HTML, PDF and the security suite | Rendering runs on a worker thread; another visitor is served while a PDF renders | 2 tests (`test_g2_*`) | **Implemented, tests passed (owner-run)** | Passed in suite | Crypto lab demos stay inline (millisecond scale) | T |
| G-3 | — | Understated Content-Length ended with `http.disconnect`; the inner middleware swallowed it | 422/500 instead of 413; slow uploads unbounded | M | Guest middleware reads the body in full, bounded and within 10 s (408 on timeout), **before** taking an expensive-operation slot, then replays it to the app | Understated, chunked and oversized bodies get 413 before the app runs; a disconnect gets no reply; slow uploads get 408 and hold no slot; normal and empty bodies reach the app intact | 9 tests (`test_g3_*`) | **Implemented, tests passed (owner-run)** (revised after AI Security Reviewer FAIL) | Passed in suite | Up to 1 MiB buffered per in-flight request | T |
| G-4 | — | `Content-Length` checked with `isdigit()` | Non-ASCII or >4300-digit values caused a 500 | L | ASCII digits only, at most 12 digits | Returns 413 | 2 tests (`test_g4_*`, part of `test_g3_content_length_with_too_many_digits_is_413`) | **Implemented, tests passed (owner-run)** | Passed in suite | — | T |
| G-5 | — | Expensive-GET rule applies to every pattern | A GET to a POST route takes a gate slot | L | Restrict the GET rule to `/pdf` | Classification test | Extend | No | — | — | T |
| G-6 | 24.3 | `/health` returns cryptography, OpenSSL and Ollama details in public mode | Fingerprinting | L | Trim in public mode | Public `/health` has only status and Python release | Extend | No | — | — | T |
| G-7 | — | CORS keeps localhost credentialed origins in public mode | Unneeded on a single origin | L | Empty CORS list in public mode | Cross-origin preflight is refused | New test | No | — | — | T |
| G-8 | — | Owner stamping relied only on the `before_flush` hook reading a context variable | Investigation audit ownership untested; single layer | M | Explicit `owner_id=current_visitor.get()` in `AuditService.record`, `add_audit` and `create_session`; hook kept as a second layer | Every audit row of an investigation carries the visitor's `owner_id` (also with the hook removed); other visitors see 0 events and a 0 summary | 3 tests (`test_g8_*`) | **Implemented, tests passed (owner-run)** | Passed in suite | NULL owner still fails closed (record invisible) | T |
| G-9 | — | Cookie name `qv_visitor` | No `__Host-` prefix (cookie tossing) | L | `__Host-qv_visitor` in public mode | Cookie attributes test | Extend | No | — | — | T |

## Step 34B.2 — Technical and AI security corrections

| ID | Req | Existing implementation | Gap | Sev | Correction | Acceptance criteria | Tests | Impl | Runtime | Limitations | Comp. |
|---|---|---|---|---|---|---|---|---|---|---|---|
| P-1 | 1.2, 1.3 | `/crypto/aes` encrypts, decrypts and tampers in one call with a throwaway key | No separate decryption step; tag not returned separately | H | Keep the single call and return ciphertext, nonce and tag (Base64) as separate fields, plus a "decrypt" step result. Do not add a key-handling endpoint (the key never leaves the server). Record this as a scope decision. | Response has distinct nonce (12 B), tag (16 B) and ciphertext; decryption verified; no key | Unit + Hypothesis | No | — | Decryption with user-held keys deliberately not offered | T P |
| P-2 | 8.1, 8.3 | `untrusted_ca` drops the trust store only | No expired or self-signed certificate scenario | H | Add `expired_certificate` and `self_signed` experiments with script-generated lab certificates; classify "certificate has expired" and "self-signed" | Each returns its own outcome label from handshake output | Classifier unit tests + live script | No | — | Needs the certificate script (D-3) | T I |
| P-3 | 5.5, 16.7 | **Engine and API part implemented in Step 35A (see D-2); tests written, not run.** Remaining: distinct UNSUPPORTED label in the TLS lab and migration UI | Before 35A: OpenSSL missing or old gave a generic 503 or `UNEXPECTED_FAILURE` | H | Probe `openssl version` and group support once; return `UNSUPPORTED` with reason; UI shows distinct label | Mocked 3.0 → UNSUPPORTED, never FAILURE | Unit (mocked) | No | — | Docker fallback in 5.5 replaced by the Docker deployment itself | T |
| P-4 | 10.8 | `connection_execution_ms` only in audit details | TLS timing not stored as a labelled benchmark point | M | Persist as a "TLS measurement (includes process start-up)" record; never mix it with primitive benchmarks | Separate label in history and report | Unit | No | — | Not isolated handshake latency | T |
| P-5 | 2.4, 3.2, 3.7, 10.7 | Sizes partly returned; no Base64 X25519 public keys; no key identifier | Display evidence incomplete | M | Add public keys (Base64), key identifier and all sizes, including ML-KEM private key 64 B (seed form) | Sizes exact; no private or shared material | Unit + Hypothesis | No | — | — | T P |
| P-6 | 10.1, 10.2 | Per-operation timings with mean and pstdev | No test of field shape or bounds | M | Tests only | Keys, iterations 10–500, mean/std present | Unit | Code yes | — | — | T |
| P-7 | 1.6, 3.6, 7 | No Hypothesis tests (dependency listed) | Property tests from tasks.md missing | M | See Q-1 | — | — | No | — | — | T |
| P-8 | 5 | Outcome classification only covered by live scripts | No unit tests of `extract_evidence` / `classify_outcome` | M | Fixture-based tests from recorded `s_client` output (synthetic) | All six outcomes classified | Unit | No | — | — | T |
| P-9 | — | Busy detection compares the exception string | Fragile | L | Typed `LabBusyError` | Busy test | Unit | No | — | — | T |
**Reconciliation of T-1…T-5 (PQC Evidence Review of `tls_engine.py`).**
- T-1 to T-4 are new and stay scheduled for Step 34B.2.
- T-5 duplicates P-3 (UNSUPPORTED outcome) and D-2 (Linux OpenSSL ≥ 3.5). It is kept as a cross-reference and will be implemented once, under P-3 and D-2.
- P-2 (expired and self-signed certificates) depends on D-3 (certificate script). T-3 (certificate validity in evidence) is implemented together with P-2.
- None of these are part of Step 34B.1.

| T-1 | 19.2, 24.3 | `run()` joins client stderr and stdout. The `-www` status page likely prints session data such as "Master-Key" or "Resumption PSK" lines. Only allowlisted fields are returned. | Session secret material is held and regex-parsed in memory with no boundary assertion | M | Read only the HTTP status line from stdout, parse the evidence from client stderr only, and drop the raw output; add a test that no returned field contains `Master-Key` or `PSK` | Returned dict and audit details contain no session-secret line | Unit with synthetic output | No | — | Needs one live check of the `-www` output | T |
| T-2 | 5.2, 29 | `mldsa65` profile `security_note`: "ML-DSA-65 is a post-quantum authentication algorithm" | Only the handshake signature is observed; the certificate chain's signature algorithm is never recorded | M | Record the leaf and CA signature algorithms from the certificates (script metadata or `x509` parse), and word the note around what was observed | Evidence shows the chain signature algorithms | Unit | No | — | — | T P |
| T-3 | 5.2 | Evidence has group, cipher, signature and peer | No certificate validity period or key type in the evidence | L | Add `not_after` and key type from the certificate (needed by P-2 for the expired case) | — | Unit | No | — | — | T |
| T-4 | 18 / 34B.1 | Global non-blocking `LOCK` returns "busy", mapped to 409 | Under public load the busy reply is a 409 without `Retry-After`, unlike the guest middleware's 503 | L | Map the lab-busy case to 503 with `Retry-After` and the friendly message | Busy test | Unit | No | — | — | T |
| T-5 | 5.4 | `OPENSSL` defaults to a Windows Git path | Linux needs the env var; a missing executable surfaces as a generic 503 | M | Covered by D-2 and P-3 (startup probe and UNSUPPORTED) | — | — | No | — | — | T |
| A-2 | 18.2 | `max_input_tokens` setting unused | Context budget not enforced | M | Enforce a length budget on question and evidence before the model call; record truncation | Oversized evidence is truncated or rejected and logged | Unit | No | — | Character budget approximates tokens | T |
| A-3 | 18.10, 24 | Output guardrail and sensitive-field scan | Verify redaction events and PII patterns against the spec | M | Review with the AI Security Reviewer; add missing patterns only | Redaction logged without content | Unit | Partial | — | — | T |
| A-4 | 18.13, 13.6 | Evidence validation per agent | Check that findings cite benchmark or record ids | M | Require evidence references in the schemas where missing | Finding without a reference → retry | Unit | Partial | — | — | T |
| A-5 | 16, 28 | Verification details live only in the audit; lost after reload (33C limitation) | Persisted verification evidence incomplete | M | Store protocol, signature, certificate verification and HTTP status with the verification result | Reload shows the same details | Unit | No | — | The cipher suite was not recorded by the workflow | T P |
| A-6 | 28.2 | Automatic rollback on failed verification | No user-triggered rollback of a verified step | M | Owner decision: add "Roll back" for a verified migration (same approval, snapshot, re-verify, audit) **or** record a scope decision | One of the two recorded | Unit if built | No | — | — | T I |
| A-7 | 25.2 | Actor strings are constants (`local_lab_operator`, `local_lab_user`) | Actor does not identify the guest | L | Keep the constants; owner_id already ties records to the visitor. Document this. | Doc note | — | — | — | No personal data by design | P |

## Step 34B.3 — Educational completeness

| ID | Req | Existing implementation | Gap | Sev | Correction | Acceptance criteria | Tests | Impl | Runtime | Limitations | Comp. |
|---|---|---|---|---|---|---|---|---|---|---|---|
| E-1 | 32.1–32.5, 20.2 | Lab annotations only | No Learning Center or Interview Insights | H | `/learn` page reusing LabShell and Fact components; ordered sections (key → AEAD → DH/X25519 → KEM/ML-KEM → hybrid → TLS 1.3 → HNDL → agents → Ollama → guardrails → OWASP / ATLAS); "Try it now" links; Interview Insight callouts | All Req 32 topics present; links route correctly; reachable from navigation | Model tests | No | — | Content review by owner | I D P |
| E-2 | 29.1–29.4 | AI Security Monitor shows the controls | No Risk Framework panel | H | Mapping table (OWASP LLM Top 10 2025 IDs, MITRE ATLAS techniques, NIST AI RMF functions, FIPS 203/204) with links to controls and an informational-only disclaimer | Disclaimer visible; each row links | Model tests | No | — | Verify current OWASP numbering before writing | I P |
| E-3 | 31.4, UX | Chapters link to labs only via the dashboard | No chapter → lab hand-off with return | M | "Explore this in the lab" and "Return to chapter N" links; no change to chapter content | Return resumes the chapter | Navigation tests | No | — | Frozen experience: links only | D P |

## Step 34B.4 — Testing and quality

| ID | Req | Existing implementation | Gap | Sev | Correction | Acceptance criteria | Tests | Impl | Runtime | Limitations | Comp. |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Q-1 | tasks.md properties 1–7 | None | Hypothesis tests missing | H | `tests/test_crypto_properties.py`, `tests/test_guardrail_properties.py` | Seven properties pass with bounded examples | Hypothesis | No | — | Runtime limits on examples | T |
| Q-2 | 15, 16, 18.18, 28 | Partial unit tests | Behavioural tests for rejected migration, failed verification and rollback, concurrent execution | M | Tests with mocked TLS engine | Each outcome asserted exactly | Unit | No | — | — | T |
| Q-3 | — | `backend/test_tls_*_live.py` scripts sit outside `tests/`; `conftest.py` is a TODO stub | Running `pytest` from `backend/` would collect live scripts | M | `pytest.ini` with `testpaths = tests` and a `live` marker; real shared fixtures | `pytest` from `backend/` collects only `tests/` | Config | No | — | — | T |
| Q-4 | 31.2, a11y | Captions and reduced motion done | Keyboard, focus and error-recovery gaps noted in 32B/33 pending QA | M | Targeted fixes without redesign | Keyboard path and focus visible on key controls | Owner browser check | No | — | — | D |

## Step 34C — Final acceptance

| ID | Req | Existing implementation | Gap | Sev | Correction | Acceptance criteria | Tests | Impl | Runtime | Limitations | Comp. |
|---|---|---|---|---|---|---|---|---|---|---|---|
| F-1 | all | Reviewers configured | Independent final reviews not run | H | Run all four Kiro reviewers on the final diff | Verdicts recorded in the usage evidence | — | — | — | — | T P |
| F-2 | all | Partial owner-run results | Full regression and E2E (successful and rejected or failed workflow) | H | Owner runs the commands in testing-standards | Results recorded in tasks.md | All | — | — | — | T |

## Step 35 — Deployment and reproducibility

| ID | Req | Existing implementation | Gap | Sev | Correction | Acceptance criteria | Tests | Impl | Runtime | Limitations | Comp. |
|---|---|---|---|---|---|---|---|---|---|---|---|
**Step 35A Part 1 (deployment foundation):** implemented, with tests written in `backend/tests/test_deployment.py` and `frontend/tests/api/deployment.test.js`. **Nothing has been run, no Docker image has been built and nothing is deployed.**

| ID | Req | Existing implementation | Gap | Sev | Correction | Acceptance criteria | Tests | Impl | Runtime | Limitations | Comp. |
|---|---|---|---|---|---|---|---|---|---|---|---|
| D-1 | 34.3 | Root `Dockerfile` (two stages, non-root uid 10001, HEALTHCHECK, build-time PQC/import/PKI smoke tests), allow-list `.dockerignore`, `render.yaml`, `scripts/start_public.py` | Image never built | C | Done in 35A | Image builds; `/api/visitor/session` 200 locally in Docker | Static file tests + start tests | **Implemented, tests written** | **Not built** | Base images pinned by tag, not digest; Python deps bounded, not frozen | T |
| D-2 | 5.4, 5.5, 16.7 | `openssl_capabilities` (discovery: env → Git for Windows → PATH; probe; `--require-pqc`); `TLSUnsupportedError` and migration pre-flight `LabUnsupportedError` → 503 `UNSUPPORTED`, nothing executed or audited; `python:3.13-slim-trixie` | Real OpenSSL 3.5 behaviour unverified | C | Done in 35A (also covers P-3 and T-5 at engine and API level) | Image check prints `mlkem768: true, mldsa65: true`; hybrid CONNECTED, group_mismatch GROUP_MISMATCH | 14 unit/API tests | **Implemented, tests written** | **Not run** | A dedicated UNSUPPORTED badge in the TLS lab UI is still 34B.2 (the error text already says "unsupported on this server") | T |
| D-3 | 5, 8 | `backend/scripts/generate_lab_pki.py` (RSA-2048, ECDSA P-256, ML-DSA-65; self-contained `lab.cnf`; CA key discarded; no trust store; `--force`; run at every container start and as a build smoke test) | Expired and self-signed profiles for P-2 not yet added | C | Done in 35A except P-2 | Fresh container generates all three; no key in the repo or image layers | 6 tests (fake OpenSSL) | **Implemented, tests written** | **Not run** | P-2 profiles in 34B.2 | T |
| D-4 | 34.2 | `apiConfig.resolveBackendUrl`; Dockerfile `ENV VITE_BACKEND_URL=/api`; reports downloads share the base | — | M | Done | SPA calls `/api/*`; deep links `/reports`, `/agents` are pages | Frontend + public_app routing tests | **Implemented, tests written** | **Not run** | — | T |
| D-5 | config | `.env.example` now lists 7532 CORS origins and the Step 35A variables | — | M | Done | Example matches the local setup | — | **Implemented** | — | — | P |
| D-6 | 34.6, 34.7 | None | Demonstration_Mode not built | M | Owner decision: the live public deployment replaces Demonstration_Mode, **or** commit real recorded results with "Demo — Pre-recorded" labels | Decision recorded; no fabricated data | — | No | — | — | P |
| D-7 | 34.8, 34.9 | `docs/deployment/render.md` (architecture, owner commands, expected results, Render steps including PUBLIC_ORIGIN verification, free-tier facts versus estimates, reproducibility, rollback) | Requirement 34.8 asks for two free hosts; only Render is documented (the Step 34A.D audit compared others) | H | Done for Render; add a short comparison paragraph in Step 35B | Reviewed by the Deployment Reviewer (Step 35A) | — | **Implemented** | — | Measurements pending | P |
| D-8 | submission | None | README, LICENSE, asset provenance, Kiro usage section | H | Write them from evidence only | Deployment Reviewer PASS | — | No | — | — | P |
| D-9 | 18.7 | `LLM_ENABLED=false`: no Ollama probe at start or in `/health` (`ollama.state = DISABLED`); dashboard shows "Live model disabled on this deployment · agents use deterministic rules"; public notice states it | — | M | Done | UI shows the disabled state, not an outage | Backend + frontend tests | **Implemented, tests written** | **Not run** | No live cloud inference (by design) | I P |
| D-10 | — | `/visitor/session` reports `evidence_may_reset`; dismissible `DeploymentNotice` (hidden on `/experience`) | — | M | Done | Notice visible in public mode only | Frontend tests | **Implemented, tests written** | **Not run** | Not browser-verified | P |
| D-11 | — | API responses in public mode get `Cache-Control: no-store` and `Vary: Cookie`; SPA `index.html` no-cache, hashed bundles immutable. 35A.1: StaticFiles' OS-normalised paths (backslashes on Windows) are converted to URL form before the cache rules | Owner run 1 on Windows: 42 passed, 1 failed (hashed bundle got the one-hour rule) | M | Done (35A.1) | No visitor-specific response is cacheable; only Vite-hashed root bundles are immutable | 5 tests | **Implemented, tests written** | **Run 1: 1 failure; correction not run** | Immutability assumes Vite's `[name]-[hash]` output at `assets/` root (`public/` art lives in subdirectories) | T |
| D-12 | 34.8 | Render free tier | Memory, image size and cold start never measured | H | Owner: `docker stats`, `docker image ls`, Render Metrics | Values recorded here | — | — | **Not measured** | Estimates only in render.md §5 | T |

## Step 37 — Final submission corrections (implemented, tests written, not run)

| ID | Req | Change | Tests | Impl | Runtime |
|---|---|---|---|---|---|
| S37-A | 10, 13, 31 | **Chapter 3 Performance Analyst prerequisite.** Root cause: a first-time visitor has no benchmark runs, and owner-scoped history is correctly empty in public mode. The orchestrator then (correctly) skips the analyst. Added `GET /crypto/benchmark/readiness`, built on the orchestrator's own selection policy. Chapter 3 shows the readiness. When the set is incomplete, one explicit action, "Run required benchmarks & investigate", measures only the missing X25519 / ML-KEM-768 / hybrid runs (100 iterations, 1,024 B), sequentially, under the existing lock. It then re-verifies and starts the existing investigation. Failures stop safely with no automatic retry. Investigating without benchmarks stays available as a labelled choice. Recorded skipped investigations get a recovery note only (no re-run, no overwrite). | backend `test_step37_corrections.py`; frontend `benchmarkPrep.test.js` | Yes | **Not run** |
| S37-B | 18.7, 11–14 | **Honest execution modes.** Backend `model_inference` (`DISABLED_BY_DEPLOYMENT`, `ATTEMPTED`, `NOT_ATTEMPTED`, `NOT_REQUESTED`) comes from BaseAgent's own events. It is used by the AI Investigation lab, Chapter 3, HNDL, the Migration page, report provenance (`AI_DETERMINISTIC_LIVE_MODEL_DISABLED`, including the HNDL row), the experience provenance and the public notice. Historical records with no stated reason use neutral wording. | both suites | Yes | **Not run** |
| S37-C | 9, 18.7 | **Public-mode HNDL selector.** Rules-only is the default and the live-LLM option is disabled when the deployment disables inference (lab and Chapter 2). Recorded provenance is preserved. | `step37Labels.test.js` | Yes | **Not run** |
| S37-D | 5, 8 | **Rejected TLS wording.** The TLS tunnel reports key establishment only for a verified connection. A reported group is kept as labelled diagnostic evidence. Playback strands still depict the key-share step. | `step37Labels.test.js` | Yes | **Not run** |
| S37-E | 10.9 | **Benchmark methodology disclosure** on the Benchmarks page. The stale "Performance Analyst … next milestone" text is removed. | `step37Labels.test.js` | Yes | **Not run** |
| S37-F | 5, T-2 | **ML-DSA wording.** `security_note` separates the configured ML-DSA-65 profile from the observed handshake signature, and claims nothing about the chain. | backend test | Yes | **Not run** |
| S37-G | 5.5, 16.7, P-3 | **UNSUPPORTED state** shown in its own words in the TLS lab and Migration page ("not a security rejection"; approval unchanged). | `step37Labels.test.js` | Yes | **Not run** |

**Claim boundaries (unchanged requirements, recorded so nothing overclaims):**
- **Req 18.10 / 24.1–24.2:** sensitive output is **blocked**, not redacted. Redaction is not implemented and must not be claimed.
- **Req 8:** expired and self-signed certificate experiments are **not implemented** (P-2). The untrusted-CA, hostname, group and signature rejections exist.
- **Req 20.2, 29, 32:** Interview Insight, Risk Framework and Learning Center are **not implemented**; owner scope decision pending.
- **Req 28.2:** user-triggered rollback is **not implemented** (A-6); owner decision pending.
- **Req 34.6:** Demonstration_Mode is undecided (D-6).

## Kiro usage items (Step 34A.2)

| ID | Item | Impl | Activated | Used | Verified |
|---|---|---|---|---|---|
| K-1 | Steering (10 files) | Yes | Yes: Kiro injected the always and fileMatch files into the agent context during this step | Yes | Partial (owner to confirm in the Steering panel) |
| K-2 | Hooks (5) | Yes | Yes | 34B.1: 3 executions. 35A: 17 executions (crypto-safety-review ×5, ai-security-review ×1, migration-governance-review ×2, deployment-readiness-review ×9). regression-review has not fired (no spec task run). | Agent reviewed each change; owner may confirm in the Agent Hooks panel |
| K-3 | Custom Power (5 skills) | Yes | Yes (installed by the owner) | `pqc-evidence-review`, `guest-isolation-review` and `ai-guardrail-review` loaded through the Power | Findings recorded |
| K-4 | Custom reviewer agents (4) | Yes | Yes: listed as available sub-agents | 2 of 4 used (see the usage evidence) | Findings recorded; owner review pending |
| K-5 | `.kiroignore` / `permissions.yaml` | The agent cannot write these by design | Owner action | — | — |

---

## Prioritised sequence (deadline-aware)

1. **34B.1 close-out (½ day).** Owner runs tests; fix G-1…G-4 and G-8; leave G-5…G-7 and G-9 if time is short.
2. **35 core: D-1, D-2, D-3, D-4 (1–1.5 days).** Without these the public demo does not exist. Highest impact on Impact and Technological Implementation.
3. **34B.2 essentials: P-3, P-2, A-5, A-2 (1 day).** Honest outcomes and evidence; P-2 shares the certificate script with D-3.
4. **34B.4: Q-3, Q-1, Q-2, P-8 (1 day).** Testing credibility.
5. **34B.3: E-1, E-2 (1 day), E-3 (time-box 2 h).** Presentation and education value.
6. **35 docs: D-7, D-8, D-5, D-6, D-9, D-10 (½–1 day).**
7. **34C final reviews and owner E2E (½ day).** Then deploy with owner approval.

Optional, time-boxed and dropped first: P-1 display additions, P-4, P-5, A-6 (unless the owner chooses to build user rollback), G-5…G-7, G-9, Q-4 beyond keyboard basics.
