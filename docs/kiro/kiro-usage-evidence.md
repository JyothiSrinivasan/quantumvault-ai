# Kiro usage evidence

Every claim about Kiro in the README, Devpost text, blog or video must trace to a row here.

**States:**
- **Configured:** the file exists.
- **Activated:** Kiro shows it loaded.
- **Used:** an invocation happened.
- **Verified:** the owner checked the result.

A configuration file on its own proves only "configured".

| # | Kiro feature | Problem addressed | Configuration / reference | Invocation evidence | Result | State | Limitations |
|---|---|---|---|---|---|---|---|
| 1 | Spec-driven development | Requirements, design and task traceability for the whole project | `.kiro/specs/quantumvault-ai/{requirements,design,tasks}.md` | Used in every step from Milestone 1 to Step 34B.1. Task statuses and owner-run results are recorded in `tasks.md`. | Traceability and scope decisions (for example Req 23, 31.3) | Used, partly verified (owner-run results recorded per step) | Many tasks are "implemented, not run" |
| 2 | Steering (10 files: 3 always, 6 fileMatch, 1 auto) | Keep agent behaviour consistent: approved constraints, crypto accuracy, AI security, guest isolation, testing, cinematic freeze, deployment, honest claims | `.kiro/steering/*.md` | Step 34A.2: right after the files were written, Kiro injected `product`, `tech`, `structure` (always) and `crypto-accuracy`, `ai-security`, `testing-standards`, `guest-access-security`, `cinematic-experience` (scoped to file patterns), and `zero-cost-deployment` into the agent's context as workspace rules. The `submission-integrity` steering appeared in the agent's resource catalogue as an `auto` item. | Rules applied while writing the Power, reviewers and matrix | Activated and used; owner to confirm in the Kiro Steering panel | fileMatch scoping is behavior-verified only from Kiro's inclusion in this session |
| 3 | Custom agents (4 read-only reviewers) | Independent security, QA and deployment reviews without write or shell access | `.kiro/agents/{pqc-security-reviewer,ai-security-reviewer,qa-reviewer,deployment-reviewer}.md` | Step 34A.2: Kiro listed all four as available sub-agents. **AI Security Reviewer** ran a guest-isolation review of Step 34B.1 and returned 8 findings (G-1…G-9 in the matrix). **PQC Security Reviewer** ran a gap audit of the cryptography against Req 1–5, 7, 8, 10 and 16.7 and returned 9 findings (P-1…P-9). Both reported "verified by reading" versus "requires run". | Real gaps found: no UNSUPPORTED outcome, no expired or self-signed certificate scenario, no Hypothesis tests, exception text exposed in `failure_reason`, PDF rendering on the event loop | Used; findings not yet confirmed by tests | QA and Deployment reviewers not yet used; reviews are read-only reasoning, not test runs |
| 4 | Custom Power: QuantumVault Security Engineering Power (5 skills, no MCP) | Reusable review procedures that the reviewers and the main agent follow | `powers/quantumvault-security-engineering/plugin.json`, `skills/*/SKILL.md`, `dev.kiro/INSTRUCTIONS.md` | Step 34A.2: the `guest-isolation-review` and `pqc-evidence-review` skill files were followed by the two reviewers (loaded as agent resources); their outputs use the skills' formats and summary lines | See row 3 | Configured; skills used as files; **not yet installed as a Power** | Owner must import the folder (Powers panel → Add Custom Power → Import power from a folder). Activation by keyword not yet observed. |
| 4a | Custom Power: installed and activated (Kiro IDE 1.5.49, Agent 0.66.123-hotfix.2, Windows x64) | Review `tls_engine.py` with a packaged, reusable procedure | Installed by the owner via Powers panel → Add Custom Power → Import power from a folder (after the license field was removed from `plugin.json`) | Step 34A.2 follow-up: Kiro's resource catalogue listed the Plugin `quantumvault-security-engineering` with its five skills as `plugin::quantumvault-security-engineering::skill::<name>`. The agent loaded `plugin::quantumvault-security-engineering::skill::pqc-evidence-review` through Kiro's resource loader, which returned the skill's checklist and output format. The agent then applied that checklist to `backend/app/services/tls_engine.py`. | 9 findings (T-1…T-9 in the audit-remediation matrix) | **Installed, activated (skill loaded through the Power), used.** Findings verified by reading only | Kiro exposes plugins without an overview step, so loading `dev.kiro/INSTRUCTIONS.md` was **not observed**. Activation was explicit (the request named the Power), not by keyword. |
| 5 | Agent hooks (5, agent-prompt actions, no commands) | Automatic review prompts after crypto, AI security, workflow and deployment edits, and after spec tasks | `.kiro/hooks/*.json` (v1 format: `PostFileSave` and `PostTaskExec`) | Step 34B.1 corrections: Kiro injected three hook instructions (`PostFileSave`, session `sess_04d8d94a…`). **ai-security-review** fired after `backend/app/services/agent_orchestrator.py` was saved. **migration-governance-review** fired after `backend/app/routers/reports.py` and after `backend/app/services/workflow_engine.py`. Each instruction carried the hook name, trigger and file path. The agent ran the requested checklist on its own change and edited nothing because of the hook. | Each change passed its checklist: tool permission check unchanged; rendering still after hash verification; only `owner_id` added to inserts | **Activated and used** (3 executions observed) | crypto-safety, deployment-readiness and regression hooks not yet triggered: no matching file was edited and no spec task was run |
| 5a | Power skills in Step 34B.1 | Guest-isolation and AI-guardrail review procedures for the corrections | `plugin::quantumvault-security-engineering::skill::guest-isolation-review`, `…::ai-guardrail-review` | Both loaded through Kiro's resource loader at the start of the corrections, and their checklists were applied | Defined the scope of the G-1 related-endpoint check and the G-3 slot analysis | Used | — |
| 5b | Reviewers in Step 34B.1 | Independent review of the corrections | `ai-security-reviewer`, `qa-reviewer` | **AI Security Reviewer re-review:** PASS, with one LOW item (release the slot before the context reset), which was then applied. **AI Security Reviewer, first review:** verdict FAIL with 4 must-fix items: (1) body read held an expensive slot with no timeout; (2) Content-Length over 4300 digits gave 500; (3) G-8 tests did not discriminate because the flush hook masked the fix; (4) missing edge-case tests. **QA Reviewer:** INCOMPLETE, 5 unverified claims and stale status text. All must-fix items and the status text were then corrected (see the matrix, G-3/G-4/G-8). | Real defects found and fixed before the owner run | Used; corrections not yet re-run | Reviews are reading-based; QA was not re-run after the fixes |
| 6 | Sub-agent validation | Devil's-advocate check of the Step 34B.1 change | Built-in `validation` sub-agent | Step 34B.1: verdict PASS, with the limitation that only part of the test file was read | Confirmed owner scoping on all read paths by reading | Used | Not a test run |
| 7 | Kiro documentation lookup (`introspect`) | Use the officially supported formats instead of guessing | kiro.dev docs (steering, hooks, powers, skills, custom agents, permissions, kiroignore) | Step 34A.2: two lookups. Results: hooks v1 JSON in `.kiro/hooks/`, no new manual hooks in IDE 1.x, Powers via `plugin.json`, agents in `.kiro/agents/*.md`, `.kiroignore` and `permissions.yaml` cannot be written by the agent | Formats used in this step | Used | Installed Kiro version could not be read from inside the IDE |

## Step 34B.1 acceptance (owner-run)
Guest security 42/42 passed. Backend 470/470 passed (including those 42). Frontend 469/469 passed (including experience 111/111). Build OK. That is 939 distinct tests with zero failures. These are the first owner-run results for code written under the hook, reviewer and Power workflow above.

## Step 35A Part 1: deployment foundation

| # | Kiro feature | Evidence | Result | State |
|---|---|---|---|---|
| 8 | Power skills | Loaded `plugin::quantumvault-security-engineering::skill::deployment-readiness-review` through Kiro's resource loader at the start of the step. `guest-isolation-review` and `ai-guardrail-review` were applied by the AI Security Reviewer. | Defined the Dockerfile, PKI and routing checklist | Used |
| 9 | Agent hooks | 17 `PostFileSave` executions were observed in this session, each naming the saved file: crypto-safety-review ×5 (`tls_engine.py` ×3, `generate_lab_pki.py` ×2), ai-security-review ×1 (`agent_orchestrator.py`), migration-governance-review ×2 (`workflow_engine.py`, `routers/workflow.py`), deployment-readiness-review ×9 (`Dockerfile` ×2, `.dockerignore`, `render.yaml`, `public_app.py` ×2, `.env.example`, `docs/deployment/render.md` ×2). The agent ran each checklist on its own change and edited nothing because of a hook. | Self-review found one real bug: Starlette passes `"."` for `/`, which would have cached `index.html` | Activated and used |
| 10 | Deployment Reviewer (first use) | Verdict **FAIL (conditional)**. HIGH: PKI commands never exercised before Render, and a possible duplicate-extension clash with Debian's `openssl.cnf`. MEDIUM: cryptography pin unconfirmed; `PUBLIC_ORIGIN` must be checked against the URL Render assigns. LOW: non-cryptographic local secret generation; Safari and `Secure` cookies on localhost; source citation; `dist` check. | Corrections: build-time PKI smoke test, self-contained `lab.cnf`, pin-check and redeploy steps, CSPRNG secret, Safari note, citation, `dist` check | Used; corrections not re-reviewed by it |
| 11 | AI Security Reviewer | Verdict **FAIL**. Must-fix: a failed capability probe was cached forever. Should-fix: API responses cacheable; no approval-preserved test; userinfo accepted in `PUBLIC_ORIGIN`. | All four corrected, with tests | Used |
| 12 | QA Reviewer | Verdict **INCOMPLETE** (5 claims unverifiable without a run). Confirmed every must-fix resolved and no existing test likely to break. New MEDIUM: a partial probe (version answered, algorithm lists timed out) would still be cached. | Corrected with `is_conclusive()` and a test | Used |
| 13 | Steering | `zero-cost-deployment`, `guest-access-security`, `crypto-accuracy`, `testing-standards` and `tech` were in context as workspace rules throughout | Free plan only, fallback-only AI, no keys in the image, temporary storage disclosed, `backend\venv` commands | Used |

## Step 35A.1: targeted deployment regression correction

| # | Kiro feature | Evidence | Result | State |
|---|---|---|---|---|
| 14 | Power skill `deployment-readiness-review` | Kiro's resource loader answered "Already loaded: the same text is in your context above". The agent applied checklist item 6 (routing and asset caching) from that loaded text. | Root cause found in `public_app.py` | Used (already in context; not reloaded) |
| 15 | Agent hook | deployment-readiness-review fired once after `backend/app/public_app.py` was saved. The agent checked its own change and edited nothing because of the hook. | No secret, cost or claim change; behaviour unchanged on Linux | Activated and used |

The owner's run that found the failure: deployment tests 42 passed, 1 failed (`test_spa_routes_api_routes_and_assets_do_not_collide`), in 3.05 s on Windows. The correction has not been run yet.

## Step 37: final submission corrections

| # | Kiro feature | Evidence | Result | State |
|---|---|---|---|---|
| 16 | Agent hooks | Observed in this session:<br>- ai-security-review ×1 (`agent_orchestrator.py`)<br>- migration-governance-review ×2 (`report_generator.py` ×2)<br>- crypto-safety-review ×1 (`tls_engine.py`)<br>Each checklist was applied to the change only. | No pipeline, permission, report-integrity or secret-boundary change | Activated and used |
| 17 | QA Reviewer | Verdict **FAIL (4)**:<br>- 4 existing `engine.test.js` assertions would break (stale `PROVENANCE` key list; the "no `cryptoApi` in the experience" rule; a duplicated `advance`/`investigate` call outside the listed handlers; the transition count);<br>- the rejected-TLS strand visual regressed. | Benchmark preparation folded into the existing locked `onInvestigate` handler (`prepare === true`), restoring a single INVESTIGATE transition. The `cryptoApi` rule narrowed to the owner-authorised benchmark calls inside that handler, with stricter assertions. Strands restored via `strandKind`. | Used; corrections not re-reviewed |
| 18 | AI Security Reviewer | Verdict **FAIL**:<br>- HNDL report provenance still called a disabled model a fallback (must-fix);<br>- the 429 `VISITOR_BUSY` text was misleading;<br>- the readiness computation sat outside the `try`. | All three corrected, with tests | Used |
| 19 | Steering | `cinematic-experience` was injected when the experience files were edited | The Step 37 changes were treated as an owner-approved defect fix | Used |

## Step 37 results and Step 38 documentation

- **Owner-reported after Step 37:** backend 526 passed and frontend 502 passed. Docker build OK. A Docker rejection-pathway run completed (figures in the README, §14). No pasted test output has been recorded yet.
- **Step 38 evidence:**
  - The Deployment Reviewer gathered verified repository facts for the README: artwork paths, laboratory domains, chapter titles, dependency licences from the lockfile, recorded test totals and sensitive paths.
  - The deployment-readiness-review hook fired on `README.md` (×2) and `LICENSE`. The self-check narrowed one rollback claim.

## Step 41A: release security inspection (read-only)

| # | Kiro feature | Evidence | Result | State |
|---|---|---|---|---|
| 20 | Power skills | `deployment-readiness-review` was reloaded through Kiro's resource loader after a context summary. `guest-isolation-review` was loaded at the start of this step. Only checklist items about configuration and fail-closed secrets were applied. No guest-isolation code was changed or re-reviewed. | Inspection checklist | Used |
| 21 | Deployment Reviewer | Read-only review of the Dockerfile, `.dockerignore`, `.gitignore`, `render.yaml`, the startup and PKI scripts, the OpenSSL capability probe, `public_app.py`, `public_config.py`, the env examples, the README and the deployment documentation. Verdict **READY WITH MINOR CORRECTIONS**: 3 MEDIUM, 7 LOW, no blocker. | Findings are in `docs/release/publication-readiness.md` | Used |
| 22 | Agent hook (Steps 39C–39D) | deployment-readiness-review fired twice, on README saves in the separate video workspace. The self-check found no issue. | No change caused by the hook | Activated and used |
| 23 | Steering | `submission-integrity`, `zero-cost-deployment`, `testing-standards`, `product`, `tech` and `structure` were in context | Claims kept to the recorded evidence; no tests re-run | Used |

## Step 41A.1: approved release corrections

| # | Kiro feature | Evidence | Result | State |
|---|---|---|---|---|
| 24 | Agent hook | deployment-readiness-review fired after the saves of `.dockerignore`, `docs/deployment/render.md` (×2), `README.md` and `frontend/.env.example`. The self-check covered only the change: no secret, OpenSSL path unchanged, ephemeral data still disclosed, no cloud-LLM claim, free tier unchanged, claims matched to the Step 39B record. | No issue; no edit caused by the hook | Activated and used |
| 25 | Steering | `submission-integrity`, `zero-cost-deployment` and `testing-standards` were in context | Docker evidence worded as "observed during automated demo recording"; rollback not claimed; tests not re-run | Used |

## Pending evidence to collect
- A screenshot of the Agent Hooks panel listing the five hooks, then one real hook trigger (for example the AI-security hook when `base_agent.py` is next edited in Step 34B.2). Record the date and the review output.
- Power: installation and explicit skill loading are recorded (row 4a). Still pending: a screenshot of the Powers panel "Installed" entry, and one activation by keyword alone, without naming the Power.
- QA Reviewer and Deployment Reviewer runs in Step 34C.
- The owner's Kiro version (Help → About in the IDE).
