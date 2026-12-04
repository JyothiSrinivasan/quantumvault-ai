# syntax=docker/dockerfile:1
#
# QuantumVault AI - single-container public deployment (Step 35A).
#
#   Stage 1 (frontend): npm ci + Vite build with the API at same-origin /api.
#   Stage 2 (runtime):  Python 3.13 on Debian 13 "trixie", whose OpenSSL 3.5
#                       provides ML-KEM-768 / X25519MLKEM768 and ML-DSA-65.
#                       FastAPI serves the API under /api and the built SPA at /.
#
# No private key, certificate, database or .env is copied (see .dockerignore).
# Fresh lab keys and certificates are generated at every container start.
#
# Base images are pinned by tag. For a byte-for-byte reproducible build, pin
# the digests after the first successful build (docs/deployment/render.md).

ARG NODE_IMAGE=node:22-bookworm-slim
ARG PYTHON_IMAGE=python:3.13-slim-trixie

# ── Stage 1: frontend build ──────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS frontend

WORKDIR /build/frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY frontend/ ./

# Same-origin API base for the public build (local dev keeps localhost:8000).
ENV VITE_BACKEND_URL=/api
RUN npm run build

# ── Stage 2: runtime ─────────────────────────────────────────────────────────
FROM ${PYTHON_IMAGE} AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# OpenSSL command-line tool for the TLS laboratory (Debian trixie: 3.5.x).
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl \
 && rm -rf /var/lib/apt/lists/*

# Unprivileged runtime user.
RUN useradd --system --uid 10001 --user-group --create-home \
        --home-dir /home/quantumvault --shell /usr/sbin/nologin quantumvault

WORKDIR /app/backend

COPY backend/requirements-runtime.txt ./
RUN pip install --no-cache-dir -r requirements-runtime.txt

COPY backend/app ./app
COPY backend/scripts ./scripts
COPY --from=frontend /build/frontend/dist /app/frontend/dist

# Build checks (each fails the build):
#  1. this image's OpenSSL really supports ML-KEM-768 and ML-DSA-65;
#  2. every application module imports with the runtime dependencies;
#  3. the lab PKI generator works for all three profiles. The smoke-test
#     keys are created and deleted inside this one RUN, so no key is ever
#     stored in an image layer.
RUN python -m app.services.openssl_capabilities --require-pqc \
 && python -c "import app.main, app.security.guest_middleware, scripts.start_public" \
 && QUANTUMVAULT_TLS_LAB_DIR=/tmp/pki-smoke/tls_lab \
    QUANTUMVAULT_PKI_LAB_DIR=/tmp/pki-smoke/pki_lab \
    python -m scripts.generate_lab_pki --force --days 1 \
 && rm -rf /tmp/pki-smoke

# Public, fail-closed defaults. VISITOR_SECRET and PUBLIC_ORIGIN are NOT set
# here: they come from the hosting dashboard, and the service refuses to
# start without them.
ENV PUBLIC_MODE=true \
    LLM_ENABLED=false \
    DOCS_ENABLED=false \
    TRUSTED_PROXY_HOPS=1 \
    QUANTUMVAULT_OPENSSL=/usr/bin/openssl \
    QV_DATA_DIR=/tmp/quantumvault \
    QUANTUMVAULT_TLS_LAB_DIR=/tmp/quantumvault/tls_lab \
    QUANTUMVAULT_PKI_LAB_DIR=/tmp/quantumvault/pki_lab \
    DATABASE_URL=sqlite+aiosqlite:////tmp/quantumvault/quantumvault.db \
    FRONTEND_DIST=/app/frontend/dist \
    PORT=10000

USER quantumvault

EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.environ.get('PORT', '10000') + '/healthz', timeout=4)"

CMD ["python", "-m", "scripts.start_public"]
