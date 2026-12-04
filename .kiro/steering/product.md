---
inclusion: always
---

# QuantumVault AI — product and working rules

## Purpose and audience
QuantumVault AI (Post-Quantum Security & Migration Copilot) is an educational security laboratory and a Kiroween 2026 "Frankenstein" submission. It combines real cryptography (AES-256-GCM, X25519, ML-KEM-768, hybrid TLS 1.3 via OpenSSL 3.5), four guarded AI agents, a human-approved migration workflow, evidence-backed reports and a six-chapter narrated cinematic experience.

Audience: hackathon judges and learners. The owner is learning these technologies, so explain changes plainly and give verification steps.

## Approved product constraints (override earlier spec text where they conflict)
- Open access: no login, logout, registration, passwords, judge access codes or role UI. No personal data.
- Automatic signed guest sessions with backend-enforced visitor isolation (Step 34B.1).
- Judges can explore all ten laboratories, four agents and six chapters. No quotas, feature locks or tiers; only abuse and resource protection.
- Migration execution always requires an explicit human approval. Agents never approve or execute.
- Approved artwork, animation, narration, audio and automatic cinematic progression are frozen (Step 33). The story never triggers privileged operations.
- Full Viewer/Analyst/Admin RBAC (Req 23.1–23.3) is deferred by owner decision; never claim it is implemented.
- Target: one Docker service on a free tier serving React and FastAPI from one URL. Extra spending must stay ₹0.
- Keep the local Windows setup and live local Ollama working.

## Working rules for the Kiro agent
- Do not run terminal commands, install packages, add integrations, deploy, commit or push without the owner's explicit permission in the current request. Give the owner the exact commands to run instead.
- Do not add features that were not requested. Recommend them separately.
- Never write secrets, credentials, private keys or real `.env` values into code, docs, steering or chat.
- Status vocabulary: implemented → tests written → owner-run → browser/ear-verified → accepted. Never report a later state than the evidence shows.
- Specs live in `.kiro/specs/quantumvault-ai/` (requirements, design, tasks). The remediation backlog is `docs/kiro/audit-remediation-matrix.md`.
