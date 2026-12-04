# Step 30 — Interactive 3D Network Visualizer: working notes

Companion note to tasks 3.8, 6.3, 6.4 and 8.7 and requirements 6, 9, 30, 31.
The original specification files are unchanged.

## Stage 0 findings (confirmed from code)

- TLS experiment (`POST /crypto/tls/experiment`): the audit reference is the
  top-level field `audit_log_id`, added to the engine result by the router.
  Other fields: `status`, `mode`, `experiment`, `authentication_profile`,
  `authentication_algorithm`, `configured_authentication_type`,
  `server_signature_algorithm`, `client_signature_algorithm`,
  `certificate_sizes_bytes`, `test_passed`, `expected_outcome`,
  `actual_outcome`, `server_group`, `client_group`, `exit_code`,
  `connection_execution_ms`, `evidence` (protocol, negotiated_group,
  cipher_suite, signature_algorithm, verified_peername,
  certificate_verified, http_status).
- Workflow evidence (`GET /workflow/sessions/{id}/evidence`):
  `{ status, session_id, count, evidence: [{ evidence_id, source, phase,
  created_at, output }] }`. Session state: `GET /workflow/sessions/{id}`.
- Current workflow session id is held only in the in-memory Zustand store
  `useWorkflowStore.sessionId`. It survives in-app navigation but not a page
  reload (no localStorage). The visualizer reads it and will need a manual
  session-id fallback.

## Outstanding specification gaps (record for final review)

- Replay protection: not implemented anywhere in the backend. The visualizer
  must not depict it as a feature.
- Nonce-reuse detection and `POST /crypto/nonce-reuse-demo` (task 6.8): not
  implemented. Must not be represented as implemented.
- `POST /crypto/tamper` (task 6.7): not implemented. Tampering is only
  available as the boolean `tampering_detected` returned by the AES, X25519,
  ML-KEM and hybrid experiments.
- HNDL backend endpoint and Threat Analyst HNDL commentary (task 6.1): not
  implemented; planned after Stage 4.
- Specs still reference `qwen2.5:3b`, `three ^0.165` and `framer-motion`;
  the project uses `llama3:latest`, `three ^0.168` and no framer-motion.

## Progress

- Stage 0: complete.
- Stage 1: browser-verified by the project owner (60 FPS, 28 draw calls,
  5,562 triangles, pixel ratio 1; presets, banner and empty evidence panel
  working). Remaining Stage 1 checks (reduced motion, WebGL disabled, tab
  switching, pause/resume, separate 3D chunk in the build, other pages
  unaffected) are listed in the Stage 2 acceptance checklist.
- Stage 2: implemented. Automated checks pass (see "Final acceptance
  status" below). Full browser acceptance is pending the manual checklist.
  - Pure model: `vizModel.js` (validation, evidence derivation, timeline,
    render frames) and `playback.js` (reducer, progress clock).
  - 3D layers: `CryptoLayers.jsx`; scene: `Scene.jsx`.
  - UI: `Panels.jsx`, `usePlayback.js`, `NetworkVisualizerPage.jsx`.
  - Tests: `frontend/tests/networkVisualizer/*.test.js` run with
    `npm.cmd test` (Node built-in runner, no new dependency).
  - Uses the existing `POST /crypto/tls/experiment` and
    `GET /crypto/tls/experiments`; no backend change.
- Stages 3–7 (Quantum Ghost, HNDL and Threat Analyst commentary, migration
  overlay, cinematic intro, sound): not started.

## Stage 2 design decisions

- A success animation exists only for a VERIFIED_CONNECTION (outcome
  CONNECTED, test passed, and protocol, group, signature, certificate,
  peer name, cipher and HTTP 200 all consistent). Unexpected acceptance,
  unexpected rejection and incomplete evidence get warning timelines.
- Key establishment, authentication and application data are separate
  stage kinds on separate scene lanes.
- Rejection visuals only mark the check the backend reported as failed; the
  other checks are shown as "not reported".
- Playback never calls the backend. Only "Run experiment" does.

## Final acceptance status (Step 30)

### Automated results (actually run)

| Check | Result | Who ran it |
|---|---|---|
| `npm.cmd test` (Node built-in runner) | 87/87 pass, 0 fail | Agent and project owner, after the migration wording fix |
| `npm.cmd run test:live` (real backend, all 18 experiment × authentication combinations through the visualizer model, including the component breakdown and the audit lookup) | 18/18 combinations, 296/296 checks | Agent and project owner |
| Backend `tests/test_tls_api_matrix.py`, run from `%TEMP%\qv_matrix_run` so `backend/tls_api_matrix_results.json` is not overwritten | 18/18 experiments, 234/234 checks | Agent and project owner |
| `npm.cmd run build` | Success, 2,875 modules, 5.09 s | Project owner (latest build) |

### Bundle sizes after lazy-loading the Recharts pages

- Main `index` chunk: 804 kB before, 328.98 kB after (gzip 233 to 106 kB).
- Recharts moved to the shared `BarChart-*.js` chunk (about 388 kB), loaded
  only by the Benchmark, TLS Lab and Security Monitor pages.
- Lazy 3D `Scene` chunk: 882.53 kB (gzip about 239 kB), loaded only on
  `/network`. The Vite >500 kB warning for this chunk remains on purpose.
  It is three.js + React Three Fiber + drei and is not suppressed;
  `chunkSizeWarningLimit` is unchanged.

### Defects fixed during acceptance

- Context-loss fallback re-appeared after "Reload 3D view": the
  `webglcontextlost` listener outlived the canvas. Fixed with
  `ContextGuard` in `Scene.jsx`, which removes the listener on unmount.
- Camera framing clipped labels on narrow canvases. The fit distance now
  scales with the canvas aspect ratio until the user moves the camera.
- Rejection timelines showed stages that were never observed
  ("Certificate presented", the certificate token). Removed; rejections
  say "Key establishment not verified — connection rejected."
- Migration panel wording: for an approved session without a report
  (e.g. `d7e05678-…`) the panel claimed "no persisted verification result
  exists", which is false (a verification row exists, but the read-only
  API exposes it only through the report). Now reads "No verification
  report is available for this session" and the row shows
  "No report available".

### Browser acceptance

The agent did not perform browser acceptance (no browser automation, and
terminal use was not authorised). Results below were verified manually by
the project owner.

Owner-verified in the browser (Step 30 close):

- All seven representative TLS scenarios (classical RSA, hybrid RSA,
  hybrid ML-DSA-65, hostname mismatch, untrusted CA, group mismatch,
  signature mismatch).
- Migration panel: initial (no approval), approved-but-unverified and
  successfully verified states.
- Audit reference matching.
- Camera controls, animation and interactive playback.
- Mobile rendering at 400 px width.
- Live rendering: 60 FPS (target 30), 56 draw calls, 39,082 triangles,
  pixel ratio 1, 51 GPU geometries, 0 GPU textures.

NOT yet verified; retained for final quality assurance (checklist items
below): accessibility review (screen reader, keyboard-only, reduced
motion), WebGL context loss and "Reload 3D view", resource cleanup across
remounts, WebGL-disabled fallback, the 820/1440 px layouts, backend-down
handling, and the rejected and rollback (FAILED_RECOVERED) migration
states, for which no persisted session exists.

Step 30 is closed with these items carried forward.

Manual checklist (open `http://localhost:7532/network`, backend on :8000,
DevTools console open; any red console error is a failure):

1. Scenarios. Run each with "Run experiment":
   - Classical + RSA, Hybrid + RSA, Hybrid + ML-DSA-65: banner "Verified
     connection"; evidence shows TLSv1.3, the negotiated group (X25519 for
     classical, X25519MLKEM768 for hybrid), cipher suite, signature
     algorithm, certificate verified, HTTP 200; stage list ends with
     "Encrypted application data"; ML-KEM component "not used" for
     classical; hybrid + RSA posture says "not fully post-quantum".
   - Hostname mismatch, Untrusted CA, Group mismatch, Signature mismatch
     (any authentication): "Rejected as expected" and
     "Key establishment not verified — connection rejected."; no
     "Encrypted application data", no "Certificate presented", no
     "Verified connection"; group mismatch strands labelled "configured
     groups, not an observed exchange".
   - The words "quantum-safe" never appear. Changing a dropdown after a
     run shows the stale-result note and does not change the evidence.
2. Component breakdown: compare each component row with the backend
   response in DevTools > Network > `experiment` > Response
   (`evidence.negotiated_group`, `evidence.signature_algorithm`,
   `authentication_algorithm`, `evidence.cipher_suite`).
3. Audit: the panel shows "Audit record found" with the same id as
   `audit_log_id` in the response. "Verify again" keeps that result.
   Cross-check: `GET /audit/events/{id}` returns event type
   `TLS_SECURITY_EXPERIMENT`.
4. Playback: Pause stops the stage; Play/Resume continues; Previous/Next
   move one stage; "Replay from the first stage" returns to Stage 1;
   speed buttons change pace; stage dots jump to that stage; the
   aria-live text reads "Stage x of N"; after the last stage the button
   reads "Play again". No backend request is made by any playback control
   (Network tab).
5. Camera: drag rotates, wheel and the zoom buttons zoom, each preset
   moves the view, "Reset camera" restores the default, "Toggle cinematic
   camera" starts and stops automatic movement, and the user's manual
   camera position is kept after a window resize.
6. Migration panel (read-only; it must never call verify, approve or
   discover; confirm in the Network tab):
   - `97a4ddc6-6b89-4f9f-ad55-b2e8e8780e79`: expected VERIFIED only if
     its report has final_status MIGRATION_VERIFIED, outcome SUCCESS,
     rollback NOT_REQUIRED and hybrid groups. Otherwise MANUAL_REVIEW.
   - `d7e05678-91f3-449f-86a0-f2ef762f8c98`: APPROVED_UNVERIFIED,
     "No report available", not shown as completed.
   - `eeb1a747-39d2-47a7-9a39-6eeae5b15fd9`: no approval recorded.
   - `not-a-uuid`: "Enter a valid session ID (a UUID)." and no request.
     A random valid UUID: "No workflow session exists with that ID."
   - Rejected and rollback (FAILED_RECOVERED) states: no such persisted
     session exists in the database, so these are covered by unit tests
     only.
7. Responsive: DevTools device toolbar at 390, 820 and 1440 px wide. No
   horizontal page scroll; panels stack on narrow widths; labels in the
   3D view stay readable and inside the canvas.
8. Reduced motion: DevTools > Rendering > "Emulate CSS
   prefers-reduced-motion: reduce", reload, run an experiment. Playback
   does not start by itself; Play and Next still work.
9. WebGL fallback: start Chrome with `--disable-3d-apis` and open
   `/network`. "WebGL is not available" appears; the evidence panel and
   "Run experiment" still work.
10. Context loss: in the console run
    `document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()`.
    "The graphics context was lost" appears. "Reload 3D view" restores
    the scene and the fallback does not re-appear.
11. Resource cleanup: navigate `/network` to the dashboard and back five
    times. With "Toggle measured rendering statistics" on, geometry and
    texture counts return to the same values; DevTools > Performance
    monitor shows no steady growth in DOM nodes or JS heap.
12. Error handling: stop the backend and press "Run experiment"; a clear
    backend-unavailable message appears and no success animation plays.

### Remaining limitations

- The "NOT yet verified" items above are carried forward to final QA.
- No persisted REJECTED or rollback workflow session exists, so those
  migration states are verified by unit tests only.
- The 3D chunk is 882.53 kB and keeps the Vite size warning.
- Headless or software-rendered FPS is not representative of real GPUs.
- Not part of Step 30 and not implemented: Quantum Ghost (task 6.4),
  HNDL simulation, PDF report, opt-in sound, replay protection and
  nonce-reuse detection. The visualizer does not depict any of them.
  (Step 30A below addresses Ghost, HNDL, replay and nonce reuse.)

---

# Step 30A — Quantum Ghost, HNDL and outstanding security experiments

## Requirements traced

- Req 9 / tasks 6.1, 6.2: HNDL timeline, sensitivity and retention,
  Threat Analyst commentary, hypothetical labelling, ML-KEM mitigation.
- Req 12.2–12.5: Threat Analyst HNDL assessment from stated parameters
  only; "insufficient evidence" instead of invented parameters.
- Req 30.1 / tasks 6.3, 6.4: Quantum Ghost threat actor in the 3D scene.
- Req 7 / task 6.7: user-activated tampering scenario.
- Task 2.4 / 6.8: nonce-reuse demonstration (plus detection, agreed).
- Replay protection: agreed in conversation; no requirement text exists.
  Implemented as application-level message protection, explicitly
  separate from TLS record protection.
- Out of scope for 30A: cinematic intro and sound (task 8.7, Req 31.1–
  31.3), Reports, PDF, dashboard redesign.

## Design decisions

- Endpoints differ from the original spec where the spec assumed a
  persistent key store that does not exist (`POST /crypto/tamper` with a
  caller-supplied ciphertext). Each experiment is self-contained in one
  request with throwaway keys and fixed synthetic messages:
  `POST /crypto/replay-demo`, `POST /crypto/nonce-reuse-demo`,
  `POST /crypto/tamper-demo`, `GET /crypto/security-experiments`.
  Audit event type `CRYPTO_SECURITY_EXPERIMENT`; audit details hold
  decisions and booleans only (no ciphertexts, no keys).
- HNDL: `POST /agents/threat-analyst/hndl` and
  `GET /agents/threat-analyst/hndl/profiles`. The client sends a TLS
  audit id; the backend loads the evidence from that audit record, so the
  client cannot supply or alter evidence. Deterministic rules
  (`hndl_engine.py`, Mosca's inequality x + y > z) classify exposure.
  The Threat Analyst (same agent id, new read-only tool
  `read_hndl_scenario`) returns four enum fields through the existing
  BaseAgent guardrail pipeline and is accepted only if it equals the
  rules. The model writes no free text; commentary is generated from the
  validated fields. Modes shown: LIVE_LOCAL_LLM, DETERMINISTIC_FALLBACK,
  SECURITY_BLOCK, SAFE_FAILURE, or RULES_ONLY (LLM not requested).
  Audit event type `HNDL_SIMULATION`.
- The existing `aes_roundtrip` tamper check (flip bit 0 of byte 0 of the
  ciphertext) is unchanged. Review finding: it never tests the tag,
  nonce or associated data and is not user-controlled; the new tamper
  experiment covers those.

## Stages

1. Backend experiments, HNDL rules, Threat Analyst HNDL mode, tests.
   Tests: `tests/test_security_experiments.py`, `tests/test_hndl.py`.
   - Owner-verified live: replay, nonce reuse and tamper demos SUCCESS
     (replay all_checks_matched=True); HNDL classical TLS + RSA, health
     records, z=15, y=3: Mosca 25 + 3 > 15, urgency immediate, Threat
     Analyst mode LIVE_LOCAL_LLM.
   - First full regression: 309 passed, 47 failed, all in
     `test_orchestrator.py` ("There is no current event loop").
     Root cause: the new test files call `asyncio.run()`, which clears
     the current event loop on exit; `test_orchestrator.py` (collected
     later) used `asyncio.get_event_loop()`, which on Python 3.12+
     raises once a loop has been set and cleared. Fix: the orchestrator
     test helpers now use `asyncio.run()` (one loop per test). The
     orchestrator holds no module-level loop-bound objects. No
     production code or assertion changed.
   - Mosca review: today's recorded traffic is exposed if x > z;
     organisational migration risk is x + y > z and concerns traffic
     still sent classically during migration. The commentary now states
     the two scopes separately; for a hybrid session it says Mosca
     applies to systems that are still classical. A timeline point at
     year y + x was added.
   - Owner-run regression after the fix:
     security experiments + HNDL 118 passed (0.95 s); orchestrator 66
     passed (1.77 s); order check `test_hndl.py` then
     `test_orchestrator.py` 156 passed (1.92 s); full suite 361 passed
     (2.18 s), repeated 361 passed (2.05 s). The `get_event_loop` scan
     found only the explanatory comment in `test_orchestrator.py`.
   - Remaining warning: `PytestDeprecationWarning:
     asyncio_default_fixture_loop_scope is unset` (pytest-asyncio).
     Added `backend/pytest.ini` setting it to `function` (one loop per
     fixture, matching the asyncio.run() per-test pattern). No test or
     assertion changed. Confirmation run pending.
   - Owner-verified (Stage 1 acceptance): full regression 361/361;
     normal pytest run 2.14 s and strict run
     (`-W error::pytest.PytestDeprecationWarning`) 2.06 s, no warnings;
     backend startup and Swagger OK; replay 7/7 expected decisions;
     nonce reuse XOR relation, synthetic recovery, detection, enforcement
     and fresh-nonce checks passed; tampering detected, no plaintext;
     HNDL classical RSA EXPOSED_BEFORE_EXPIRY / IMMEDIATE; hybrid
     ML-DSA-65 MITIGATED_BY_HYBRID / LONG_TERM; rejected TLS
     NO_SESSION_ESTABLISHED / INSUFFICIENT_EVIDENCE; classical LLM mode
     LIVE_LOCAL_LLM; hybrid LLM: three contradictory model outputs
     blocked, then DETERMINISTIC_FALLBACK; invalid inputs 5/5 matched
     404/422; six audit lookups succeeded and the seventh (payment
     assessment) was found in audit history. Separate-scopes check
     (payment records, x=7, y=10, z=15): EXPIRES_BEFORE_HORIZON,
     SHORT_TERM, AT_RISK, HIGH, RULES_ONLY.
   - Final Stage 1 correction (after acceptance): a rejected TLS session
     no longer shows "Hypothetical: ciphertext recorded". Its harvest
     point is now kind NOT_APPLICABLE ("Harvest not applicable"). Two
     new backend tests plus one added endpoint assertion. Expected full
     regression: 363 tests. NOT yet run.
   - Final Step 30A audit acceptance (owner): all seven audit IDs
     retrieved via `GET /audit/events/{id}` (fields under `event`), each
     with a matching id, the correct event type and outcome SUCCESS.
     Summary: backend regression 361/361, zero pytest warnings, live
     security experiments 3/3, HNDL scenarios 4/4, invalid requests 5/5,
     audit retrieval 7/7.
   - Status: Stage 1 (Step 30A) ACCEPTED on the code as it stood before
     the rejected-timeline correction. The correction changes
     `hndl_engine.build_timeline` and `tests/test_hndl.py` only, so one
     focused backend rerun (expected 363 passed) is still required.
2. Step 30B frontend (written; NOT yet tested, built or browser-verified;
   the agent may not run terminal commands):
   - `/security-lab`: replay, nonce reuse and tampering laboratories.
   - `/hndl`: real TLS evidence, five profiles, migration and horizon
     sliders with a labelled browser preview, Quantum Ghost 3D scene,
     interactive timeline, separate risk scopes, classical vs hybrid
     comparison, Threat Analyst panel, audit checks.
   - `/network`: optional Quantum Ghost layer, off by default; harvests
     only during the verified connection's application-data stage.
   - Tests: `tests/securityLab/securityModel.test.js`,
     `tests/quantumGhost/hndlModel.test.js`; live check
     `npm.cmd run test:live:30b`.
3. Integration, build, browser acceptance: partly verified by the owner.
   - Owner browser-verified: tampering detected for ciphertext, AAD,
     nonce and tag at multiple byte indices; the original message
     decrypts; modified messages rejected with InvalidTag; audit
     references found. HNDL page: classical RSA and hybrid ML-DSA-65
     evidence, hypothetical timeline, Quantum Ghost rendering, live LLM
     assessment, evidence-contradiction blocking and deterministic
     fallback.
   - Owner-reported defects, then corrected (Step 30B refinement):
     1. Retry accounting: 3 attempts were shown as 3 retries (BaseAgent
        logs CORRECTIVE_RETRY after every failed validation, including
        the last). Retries performed are now attempts - 1 in the
        orchestrator summary (`_safe_security_events_summary`, counted
        from LLM_EXECUTION STARTED markers), the Agents page and the HNDL
        Threat Analyst panel (`src/components/agentMetrics.js`). The final
        CORRECTIVE_RETRY of an exhausted run is labelled "retry limit
        reached". MAX_RETRIES (2) and BaseAgent events are unchanged.
        Older persisted records keep their stored retry_count.
     2. Duplicated HNDL disclaimer removed (backend text shown once).
     3. Tamper strip: four labelled, wrapping region blocks with larger
        cells and higher contrast; tag visible without horizontal scroll.
     4. Label overlap: `LabelArbiter` + `labelLayout.resolveOverlaps`
        fade lower-priority labels that would overlap, with hysteresis,
        on `/hndl` and `/network`.
     5. Provenance: "recorded" now means only the real TLS session;
        hypothetical copies are "harvested"; captions carry a tag
        (recorded evidence / hypothetical harvesting / hypothetical
        future outcome) with a scene legend; assessed results are badged
        "backend-assessed · hypothetical", not "recorded evidence".
     6. Boundary x = z: stated as "confidentiality ends as the horizon is
        reached, treated as not exposed"; display label "Expires by the
        horizon" (enum unchanged); no "before/less than" wording at x = z.
     7. Rejected sessions: "today" marker reads "Today: lab TLS
        connection rejected"; Network Ghost decision moved to the tested
        pure function `networkGhost` (never harvests unless the verdict is
        VERIFIED_CONNECTION and the stage is application data).
   - Backend wording changes (hndl_engine timeline/commentary text only;
     rules unchanged) and the retry-summary change require a backend
     rerun. Expected: backend 368 tests, frontend `npm.cmd test` 140.
     NOT yet run.
   - Still to verify in the browser: label arbitration during the
     cinematic orbit, the tamper strip at 400 px, the corrected retry
     counts, the rejected-session HNDL view, reduced motion, WebGL
     fallback, FPS with the Ghost enabled.
