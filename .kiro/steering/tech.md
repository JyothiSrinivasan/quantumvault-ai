---
inclusion: always
---

# Technology stack and architecture

## Backend (`backend/`)
- Python 3.13, FastAPI, SQLAlchemy 2 async + aiosqlite (SQLite), pydantic-settings, `cryptography` (ML-KEM via `hazmat.primitives.asymmetric.mlkem`), ReportLab for PDF.
- Entry points: `app.main:app` (local, API at `/`), `app.public_app:app` (public composition: API under `/api`, built SPA at `/`).
- Layers: `routers/` (HTTP, validation, error mapping) → `services/` (engines, workflow, reports, audit) → `models/` (ORM + schemas). Security code in `app/security/`.
- Audit log is append-only (`AuditService.record`, `add_audit`). Reports are append-only with a SHA-256 content hash.
- TLS lab: `services/tls_engine.py` runs `openssl s_server` / `s_client` on 127.0.0.1 only. Executable from `QUANTUMVAULT_OPENSSL` (Windows default: Git's `openssl.exe`). Needs OpenSSL ≥ 3.5 for X25519MLKEM768 and ML-DSA.
- Agents: `app/agents/base_agent.py` (guardrails → tool permission → evidence scan → bounded Ollama call → validation → deterministic fallback). Model: local Ollama (`llama3:latest` in the owner's `.env`). `LLM_ENABLED=false` forces the labelled fallback.

## Frontend (`frontend/`)
- React 18 + Vite 5, React Router 6, Zustand, TanStack Query, Tailwind, Recharts, Three.js / React Three Fiber, axios (`src/api/index.js`).
- Backend URL from `VITE_BACKEND_URL` (local default `http://localhost:8000`; public build `/api`).
- Tests: plain `node --test` on pure modules (`frontend/tests/**`). Keep logic testable in pure `.js` modules.

## Local environment (Windows)
- Backend venv: `backend\venv\Scripts\python.exe`. Frontend dev server: `127.0.0.1:7532`. Backend: `:8000`.
- Use PowerShell syntax and `npm.cmd` in instructions for the owner.
