---
inclusion: always
---

# Repository structure

- `backend/app/main.py` — local FastAPI app, middleware, router registration.
- `backend/app/public_app.py` — public single-origin composition (Step 34B.1).
- `backend/app/routers/` — `crypto`, `security_lab` (both `/crypto`), `agents`, `workflow`, `reports`, `audit`, `visitor`.
- `backend/app/services/` — `crypto_engine`, `benchmark_engine`, `benchmark_service`, `tls_engine`, `security_experiments`, `hndl_engine`, `agent_orchestrator`, `workflow_engine`, `report_generator`, `report_render`, `audit_service`, `ollama_status`.
- `backend/app/agents/` — `base_agent` and the four analysts (+ HNDL threat analyst).
- `backend/app/security/` — `guardrails`, `tool_registry`, guest access (`public_config`, `visitor`, `ownership`, `guest_middleware`).
- `backend/tests/` — pytest; each test builds its own temporary SQLite database.
- `backend/tls_lab/`, `backend/pki_lab/` — local lab certificates and keys (gitignored, never read or printed).
- `frontend/src/pages/` — one page per laboratory plus `ExperiencePage.jsx`.
- `frontend/src/components/<Lab>/` — lab components and pure models (`*Model.js`).
- `frontend/src/experience/` — cinematic engine, chapters, narration, audio (frozen).
- `frontend/tests/<area>/*.test.js` — node test runner suites.
- `.kiro/specs/quantumvault-ai/` — requirements, design, tasks (source of traceability).
- `.kiro/steering/`, `.kiro/hooks/`, `.kiro/agents/` — Kiro development configuration.
- `powers/quantumvault-security-engineering/` — the project's custom Kiro Power (review skills).
- `docs/kiro/` — remediation matrix, Kiro usage evidence, Kiro setup notes.
