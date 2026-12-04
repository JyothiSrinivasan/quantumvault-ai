---
inclusion: fileMatch
fileMatchPattern: ["backend/tests/**", "frontend/tests/**", "**/pytest.ini", "**/pyproject.toml", "**/conftest.py", "frontend/package.json"]
---

# Testing and verification standards

- Never weaken, skip or delete an existing test to make a change pass. If a test is wrong, explain why and get owner approval.
- Backend tests: each test uses its own temporary SQLite database (`tmp_path`) and patches `AsyncSessionLocal`; never open `backend/quantumvault.db`. Use `httpx.ASGITransport` (not the deprecated TestClient shortcut). No real network, no Ollama, no TLS subprocess unless the test is explicitly marked as a live-lab test.
- Frontend tests: `node --test` on pure modules; source-text assertions only when behaviour cannot be exercised, and they must match exact declarations, not prefixes.
- Assert the requirement's own values (status codes, outcome labels, sizes, ownership), not just "no exception".
- Cover failure paths: rejected approval, failed verification with rollback, concurrent or duplicate execution, cross-visitor access, guardrail blocks, fallback.
- Report results only as the owner ran them: "N/M passed, owner-run on <date>". Until then say "written, not run".
- Owner commands (PowerShell):
  - `cd backend; .\venv\Scripts\python.exe -m pytest tests -q`
  - `cd frontend; npm.cmd test; npm.cmd run test:experience; npm.cmd run build`
