# Submission readiness checklist (Kiroween 2026, Frankenstein)

Status as of Step 38, documentation only, updated at final submission (Step 45). Tick items only when the evidence exists.

**Published links (checked Step 45):**
- Live application: https://quantumvault-ai.onrender.com/ (`/healthz` returned `{"status":"ok"}`)
- Demo video: https://youtu.be/abPO1LsYkbQ (YouTube reports the title "QuantumVault AI: Post-Quantum Security & Migration Copilot | Kiroween 2026", channel Jyothi Srinivasan)
- Source code: https://github.com/JyothiSrinivasan/quantumvault-ai

## A. Evidence to confirm before publishing

| Claim | Current evidence | Action |
|---|---|---|
| Backend 526 tests pass | Owner-reported after Step 37. Consistent with the recorded 470 plus the deployment and Step 37 test additions | Paste the pytest summary line into `tasks.md` |
| Frontend 502 tests pass | Owner-reported. Consistent with the recorded 469 plus 6 deployment, 6 header, 11 benchmark-preparation and 10 label tests | Paste the `npm test` summary into `tasks.md` |
| Docker build and `/healthz` | Owner-reported successful | — |
| Docker rejection pathway, benchmark means and resource snapshot | Owner-reported (README §14) | Confirm the iteration count and payload size of those three runs |
| Docker approval pathway (MIGRATION_VERIFIED) | **Observed during automated Docker demo recording (Step 39B):** verification SUCCESS; X25519MLKEM768 over TLS 1.3; certificate verified; HTTP 200; rollback NOT_REQUIRED; audit `12788a9e-0b24-4fa9-96bc-97f525583d67`; report SHA-256 matched (19 references resolved, 0 unresolved). Authentication classical (RSA). Also verified locally in Step 31A | Done. The rollback pathway has not been manually re-verified in Docker |
| Docker rollback pathway | Not manually verified | Optional |
| Artwork origin | **Documented (Step 38A).** AI-generated with OpenAI ChatGPT image generation for this project; owner's concepts; no stock, film or game assets | Done; governed by the generation-service terms, not MIT |
| Narration voice in the public demo video | Microsoft David Desktop (Sample C processing). Microsoft Support stated it cannot provide formal licensing approval | **Unconfirmed, not approved.** Owner decision: published with this voice at the owner's risk. Recorded in `docs/ATTRIBUTION.md` |
| MIT licence and copyright holder | **Approved by the owner (Step 41A).** `LICENSE` is the standard MIT text, "Copyright (c) 2026 Jyothi Srinivasan". It covers the original source code only; dependencies, the AI-generated artwork and any narration keep their own terms | Done |
| Ollama model used locally | **Confirmed by the owner: `llama3:latest`.** `.env.example` keeps `qwen2.5:3b` | Done |

## B. Repository hygiene (owner decisions; nothing was deleted)

| Path | Concern | Suggested action |
|---|---|---|
| `backend/.env`, `frontend/.env.local` | Local secrets and config (gitignored) | Confirm they are not tracked (command L3) |
| `backend/quantumvault.db` | Local evidence database (gitignored) | Confirm it is not tracked |
| `backend/tls_lab/`, `backend/pki_lab/` | Local lab keys and certificates | Confirm no key or certificate is tracked |
| `backend/*_results.json` (18 files), `backend/orchestrator_test_output.txt` | Live-run outputs. The `.txt` file is known to contain personal absolute paths | Review, then delete or move them out of the repository |
| `frontend/tests/*/live-*-results.json` | Live-run outputs | Review |
| `backend/test_*.py` (19 live or legacy scripts outside `tests/`) | Clutter, and could be collected by pytest | Move them to `backend/live_tests/`, or document them |
| `backend/src/pages/MigrationPage.jsx` | Stray duplicate | Delete |
| `backend/Dockerfile` | Stale (the root `Dockerfile` is used) | Delete, or mark it as legacy |
| `environment_check.md` | Generated machine report | Review for personal paths, then delete or keep |
| `.kiro/specs/quantumvault-ai/tasks.md`, `milestone4_audit_progress.md`, `docs/kiro/kiro-setup.md`, `docs/deployment/render.md` | Contained a personal Windows path | **Done (Step 41A.1):** replaced with `<repo>` or `%USERPROFILE%` |
| Live-run outputs, `orchestrator_test_output.txt`, stray files, `backend/Dockerfile`, `environment_check.md`, `.vscode/` | Not needed for publication | **Done (Step 41A.1):** excluded by `.gitignore`; kept locally |
| `.kiro/`, `powers/`, `docs/` | Required for the Kiro evidence | Make sure they are committed; they are **not** ignored |

## C. Remaining submission tasks

1. Confirm the evidence in section A and record it in `tasks.md`.
2. Narration voice: **unconfirmed** (see section A); owner decision recorded. MIT copyright holder: done.
3. Clean up the repository (section B), then run the pre-commit checks (section D). Done before the first push (Step 41A.1).
4. Commit and push to GitHub, with owner approval. Done; the final documentation commit is pending the owner's push.
5. Deploy the Render Blueprint, set `PUBLIC_ORIGIN`, redeploy and verify (`docs/deployment/render.md`). Done (commit `ef06e41`, owner-verified in Step 44).
6. Replace the two "pending publication" cells in the README with the live URL and the video URL. **Done (Step 45).**
7. Record the demo video (about 2 min 50 s). **Done:** 170 s, 1080p 30 fps, narrated with burned-in captions, published at https://youtu.be/abPO1LsYkbQ. The Kiro section is a static summary of recorded Kiro usage, not IDE footage. Planned content:
   - classical versus hybrid TLS;
   - the untrusted-CA rejection as a successful defence, with no application data to harvest;
   - the distinction between TLS rejection and LLM availability;
   - the guarded agents;
   - human approval and verified migration;
   - reports and integrity checks;
   - Kiro development (shown as a static summary slide, not footage);
   - an honest statement of public deterministic analysis versus local live Ollama.
8. Write the Devpost text using only claims from the README. Drafted outside the repository; the owner submits it on Devpost.

## D. Pre-commit checks (PowerShell, run manually)

```powershell
cd "<repo>"
git status --short
# Must print nothing: tracked secrets, keys, certificates or databases
git ls-files | Select-String -Pattern '(^|/)\.env($|\.)|\.key$|\.pem$|\.crt$|\.csr$|\.p12$|\.pfx$|\.db$|\.sqlite|tls_lab/|pki_lab/' | Select-String -NotMatch '\.env\.example$'
# Must NOT list these directories as ignored
git check-ignore -v .kiro .kiro/steering/product.md powers docs README.md LICENSE
# Personal paths in files that will be published
git ls-files | ForEach-Object { if (Select-String -Path $_ -Pattern 'C:\Users\' -SimpleMatch -Quiet -ErrorAction SilentlyContinue) { $_ } }
# Secret-looking strings in tracked text files (review hits by hand)
git ls-files | Select-String -Pattern '\.(py|js|jsx|md|json|yaml|yml|txt|toml|ini)$' | ForEach-Object { Select-String -Path $_.Line -Pattern '(api[_-]?key|secret|token|password)\s*[:=]\s*[''"][^''"]{12,}' -ErrorAction SilentlyContinue }
# Large tracked files (> 5 MB)
git ls-files | ForEach-Object { $f = Get-Item $_ -ErrorAction SilentlyContinue; if ($f -and $f.Length -gt 5MB) { "{0}  {1:N1} MB" -f $_, ($f.Length/1MB) } }
# Backend dependency licences (confirms docs/ATTRIBUTION.md)
cd backend; .\venv\Scripts\python.exe -m pip show fastapi uvicorn cryptography httpx pydantic pydantic-settings sqlalchemy aiosqlite python-jose python-multipart reportlab jinja2 python-dotenv | Select-String '^(Name|License):'
```
