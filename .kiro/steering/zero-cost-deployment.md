---
inclusion: fileMatch
fileMatchPattern: ["Dockerfile", "**/Dockerfile", ".dockerignore", "render.yaml", "backend/requirements.txt", "backend/.env.example", "frontend/vite.config.js", "backend/app/public_app.py", "backend/app/security/public_config.py", "scripts/**", "README.md", "docs/deployment/**"]
---

# Zero-cost deployment rules (Step 35 target)

- One Docker service (Render free web service): `uvicorn app.public_app:app --proxy-headers`, API under `/api`, built frontend at `/`, frontend built with `VITE_BACKEND_URL=/api`.
- The Linux image must provide OpenSSL ≥ 3.5 for X25519MLKEM768 and ML-DSA (e.g. Debian trixie base or a pinned source build) and point `QUANTUMVAULT_OPENSSL` at it.
- Lab certificates are generated at build or start time by a committed script; private keys are never committed or baked from the developer machine.
- Required env (set in the host dashboard, never in the repo): `PUBLIC_MODE=true`, `VISITOR_SECRET`, `PUBLIC_ORIGIN`, `LLM_ENABLED=false`. These are read from real environment variables, not from `.env`.
- AI in the cloud is the labelled deterministic fallback. Never claim live cloud LLM inference unless it is implemented and verified.
- SQLite in `/tmp` is ephemeral (lost on restart or spin-down after ~15 min idle; cold start ~1 min). Disclose this in the UI and README.
- Free-tier limits: 512 MB RAM, single instance. No paid add-ons, no card-required services, ₹0 total.
- Deployment, pushing and dashboard changes need explicit owner approval.
