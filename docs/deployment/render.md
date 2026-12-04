# QuantumVault AI: public deployment (single Docker service, Render free tier)

Status (Step 41A.1):
- **Local Docker:** the image was built and run locally. The owner reported the build, `/healthz` and the rejection pathway after Step 37. A successful approval pathway was observed during the Step 39B automated demo recording (see README §12).
- **Render:** not deployed yet. The Render steps below have not been run.

## 1. Architecture

```
Browser ── https://<service>.onrender.com ── Render proxy (TLS) ── container :$PORT
                                                                    │
                                    python -m scripts.start_public  │ (PID 1, non-root)
                                      1. data dir /tmp/quantumvault (owner-only)
                                      2. fail closed: PUBLIC_MODE / VISITOR_SECRET / PUBLIC_ORIGIN
                                      3. fail closed: OpenSSL ≥ 3.5 with ML-KEM-768 + ML-DSA-65
                                      4. fresh lab PKI (RSA, ECDSA P-256, ML-DSA-65)
                                      5. exec uvicorn app.public_app:app (1 worker)
                                                                    │
                    app.public_app ─┬─ /healthz      {"status":"ok"} only
                                    ├─ /api/*        unchanged FastAPI API (guest cookie, CSRF,
                                    │                 isolation, abuse limits, approval gates)
                                    └─ /*            built React SPA (deep links → index.html)
```

- **One origin.** The page and the API share one origin, so the guest cookies are first-party and the `/reports` and `/agents` pages no longer collide with API routes.
- **Two-stage image.** The first stage runs `npm ci` and `vite build` with `VITE_BACKEND_URL=/api`. The second stage is `python:3.13-slim-trixie` (Debian 13, whose OpenSSL 3.5 package provides ML-KEM and ML-DSA), with `openssl` installed and the build's `dist/` copied in.
- **Build check.** The build fails if `python -m app.services.openssl_capabilities --require-pqc` does not confirm ML-KEM-768 and ML-DSA-65.
- **Lab keys.** Keys are created fresh at every start under `/tmp/quantumvault`. They are never copied into the image (see `.dockerignore`), and the lab CA's private key is deleted right after it signs the server certificate. Nothing is added to any trust store.
- **AI.** `LLM_ENABLED=false`, so no live model runs. The four agents run their validated deterministic rules, labelled `DETERMINISTIC_FALLBACK`, and the dashboard shows "Live model disabled on this deployment".
- **Data.** SQLite at `/tmp/quantumvault/quantumvault.db`. It is **temporary**: it is lost when the service restarts, redeploys or spins down. The page shows a dismissible notice about this, and reports can be downloaded as JSON, HTML or PDF.
- **Local development is unchanged.** Run `uvicorn app.main:app` on port 8000 and Vite on 127.0.0.1:7532, with live Ollama and the existing lab certificates.

## 2. Build and verify locally (owner commands, PowerShell)

Requires Docker Desktop. Nothing here contacts Render.

```powershell
cd "<repo>"   # <repo> = the folder where you cloned this repository

# 1. Regression first (backend\venv is the project's Python environment)
cd backend; .\venv\Scripts\python.exe -m pytest tests -q; cd ..
cd frontend; npm.cmd test; npm.cmd run test:experience; npm.cmd run build; cd ..

# 2. Build the image (the build stops if OpenSSL lacks ML-KEM / ML-DSA)
docker build -t quantumvault-ai:local .

# 3. Inspect the image
docker run --rm --entrypoint openssl quantumvault-ai:local version
docker run --rm --entrypoint python quantumvault-ai:local -m app.services.openssl_capabilities --require-pqc
docker run --rm --entrypoint id quantumvault-ai:local
docker run --rm --entrypoint sh quantumvault-ai:local -c "ls -la /app/backend; find / -name '*.key' -not -path '/proc/*' 2>/dev/null | head"
docker image ls quantumvault-ai:local

# 4. Fail-closed start (expected: "Refusing to start ..." and exit code 1)
docker run --rm quantumvault-ai:local

# 4b. The built SPA is present
docker run --rm --entrypoint ls quantumvault-ai:local -la /app/frontend/dist/index.html

# 5. Run like Render does (a random local secret from the OS CSPRNG; never reuse it)
$secret = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(48))
docker run --rm -d --name qv -p 10000:10000 `
  -e VISITOR_SECRET=$secret -e PUBLIC_ORIGIN=http://localhost:10000 `
  --memory 512m quantumvault-ai:local
docker logs qv
docker stats qv --no-stream

# 6. Endpoints
curl.exe -s http://localhost:10000/healthz
curl.exe -s -i http://localhost:10000/api/visitor/session
curl.exe -s -o NUL -w "%{http_code} %{content_type}\n" http://localhost:10000/reports
curl.exe -s -o NUL -w "%{http_code} %{content_type}\n" http://localhost:10000/api/reports
curl.exe -s http://localhost:10000/api/health

# 7. Browser: open http://localhost:10000 (a fresh profile or private window),
#    run the TLS lab "hybrid" and "group_mismatch", an investigation, a migration
#    through approval and verification, and download a PDF report.

docker stop qv
```

`PUBLIC_ORIGIN=http://localhost:10000` is accepted **only** because the host is loopback (`localhost` or `127.0.0.1`, with no user information). Every non-loopback origin must be https. Chrome, Edge and Firefox accept the `Secure` guest cookies on `http://localhost`. Safari may not, so use one of the other three for the local container test.

## 3. Expected results

| Check | Expected |
|---|---|
| `openssl version` | `OpenSSL 3.5.x …` |
| capability check | JSON with `"mlkem768": true` and `"mldsa65": true`, exit code 0 |
| `id` | `uid=10001(quantumvault)` |
| `.key` search before start | nothing under `/app` (keys exist only in `/tmp/quantumvault` after start) |
| start without secrets | `Refusing to start: VISITOR_SECRET must be …`, exit code 1 |
| `docker logs qv` | the OpenSSL line, `rsa: GENERATED`, `ecdsa_p256: GENERATED`, `mldsa65: GENERATED`, then the uvicorn start line |
| `/healthz` | `{"status":"ok"}` |
| `/api/visitor/session` | 200, two `Set-Cookie` headers (`qv_visitor` HttpOnly, `qv_csrf`), both `Secure; SameSite=Strict`; `evidence_may_reset: true`, `live_model_enabled: false` |
| `/reports` | `200 text/html` (the SPA page) |
| `/api/reports` | `200 application/json` |
| `/api/health` | `ollama.state` is `DISABLED`; no Ollama call |
| TLS hybrid and group_mismatch | CONNECTED with X25519MLKEM768, and GROUP_MISMATCH, from real OpenSSL 3.5 handshakes |
| Agents | each shows deterministic fallback mode, never live LLM |
| Dashboard AI tile | "Live model disabled on this deployment · agents use deterministic rules" |
| Notice | bottom-left "About this public demo", dismissible, not shown on `/experience` |

If any row differs, stop and report the output before deploying.

## 4. Deploy to Render (only after owner approval)

1. Push the repository to GitHub. This needs the owner's approval (submission step).
2. Open the Render dashboard, choose **New → Blueprint**, and select the repository. Render reads `render.yaml`: one **free** web service, Docker runtime, health check `/healthz`, auto-deploy off.
3. When prompted, set `PUBLIC_ORIGIN` to the exact service URL, for example `https://quantumvault-ai.onrender.com`, with no trailing slash. Render generates `VISITOR_SECRET` itself.
4. Choose **Deploy**.
5. **Check the assigned URL.** Render may add a suffix if the name is taken, for example `quantumvault-ai-ab12.onrender.com`.
   - Copy the exact URL from the service page into `PUBLIC_ORIGIN` and choose **Save, rebuild and deploy**.
   - A wrong value fails closed: the start-up refuses, or every action returns "Requests from other websites are not accepted".
6. Repeat the section 3 checks against the public https URL.
7. Record the URL, the build time, the cold-start time and the memory shown on the Render Metrics page in `docs/kiro/audit-remediation-matrix.md`.

No database, disk or paid add-on is configured. Do not accept any prompt that adds a payment method.

## 5. Free-tier facts and estimates

- **Documented limits.** Source: https://render.com/docs/free, read during the Step 34A deployment feasibility audit. Re-check before deploying, because free-tier terms change.
  - 512 MB RAM and a share of the CPU.
  - Spins down after 15 minutes without traffic; the next visit waits about a minute.
  - The filesystem is ephemeral.
  - 750 instance hours per month.
- **Estimates, not measurements** (confirm with `docker stats` and Render Metrics):
  - Idle memory: about 120–200 MB (Python 3.13, FastAPI, SQLAlchemy, ReportLab, one worker).
  - During a TLS experiment: plus one `openssl s_server` and one `s_client` process, about 10–20 MB each, for less than 2 s.
  - During PDF rendering: about 20–60 MB more.
  - Image size: about 250–400 MB (slim Python, the dependencies, OpenSSL and the built SPA with its artwork).
  - Start-up: key generation for three profiles takes about 1–3 s, plus the import time.
- **Concurrency:** expensive operations are limited to 2 at a time, and to 1 per visitor, by `MAX_CONCURRENT_EXPENSIVE`.

## 6. Reproducibility improvements (owner steps)

- **Pin base-image digests.** After the first successful build, run `docker buildx imagetools inspect python:3.13-slim-trixie` and the same for `node:22-bookworm-slim`. Then replace the `ARG` tags with `name@sha256:…`.
- **Confirm the cryptography pin.** Run `backend\venv\Scripts\python.exe -m pip show cryptography` and check that it reports `50.0.2`, the version the local regression used. If it differs, change `backend/requirements-runtime.txt` to the reported version.
- **Freeze the verified Python versions.** Run `backend\venv\Scripts\python.exe -m pip freeze > backend\constraints.txt`, review the file, and add `-c constraints.txt` to the Dockerfile's `pip install`. The current runtime file has bounded ranges plus an exact `cryptography==50.0.2`.

## 7. Rollback and switch-off

- Render keeps recent deploys: **Events → previous deploy → Rollback**.
- **Suspend Service** in Render stops all public access immediately.
- Removing `VISITOR_SECRET` or `PUBLIC_ORIGIN` makes the service refuse to start. It fails closed, it does not open up.
