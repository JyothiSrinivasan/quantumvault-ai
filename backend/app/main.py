"""
QuantumVault AI — FastAPI application entry point.
"""
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import sys
import ssl as ssl_module

from app.config import settings
from app.database import init_db, AsyncSessionLocal
from app.services.audit_service import AuditService
from app.services.ollama_status import get_probe as get_ollama_probe
import app.services.audit_service as _audit_module
from app.security.guest_middleware import GuestSecurityMiddleware
from app.security.public_config import get_config, validate as validate_public_config

# --- Import routers ---
from app.routers import crypto, agents, workflow, reports, audit, security_lab, visitor


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup. Step 34B.1: public mode refuses to start without its
    # required security configuration (the middleware also fails closed).
    validate_public_config(get_config())
    await init_db()
    # Initialise the audit service singleton
    _audit_module.audit_service = AuditService(AsyncSessionLocal)
    # Probe Ollama once at startup (warms the cached Step 32 probe).
    # Step 35A: skipped entirely when the live model is disabled (public
    # deployment), so no network call is attempted.
    if get_config().llm_enabled:
        startup = await get_ollama_probe().status(force=True)
        app.state.ollama_available = startup["reachable"]
    else:
        app.state.ollama_available = False
    yield
    # Shutdown (nothing to tear down for SQLite)


app = FastAPI(
    title="QuantumVault AI",
    description="Post-Quantum Security & Migration Copilot — educational security laboratory",
    version="0.1.0",
    lifespan=lifespan,
    # Step 34B.1: interactive docs are off in public mode unless DOCS_ENABLED=true.
    docs_url="/docs" if get_config().docs_enabled else None,
    redoc_url="/redoc" if get_config().docs_enabled else None,
    openapi_url="/openapi.json" if get_config().docs_enabled else None,
)

# Security middleware: reject requests with forbidden parameter names
FORBIDDEN_PARAMS = {"private_key", "secret", "raw_key", "shared_secret"}


@app.middleware("http")
async def block_key_material_requests(request: Request, call_next):
    """Return 400 if any query param or JSON body field uses a forbidden key name."""
    # Check query params
    for param in request.query_params:
        if param.lower() in FORBIDDEN_PARAMS:
            return JSONResponse(
                status_code=400,
                content={
                    "error": f"Security boundary: parameter '{param}' is not permitted. "
                    "Private keys and secrets are never exposed through the API."
                },
            )
    # Check JSON body field names (best-effort — only for JSON content)
    if request.headers.get("content-type", "").startswith("application/json"):
        try:
            body = await request.json()
            if isinstance(body, dict):
                for key in body:
                    if key.lower() in FORBIDDEN_PARAMS:
                        return JSONResponse(
                            status_code=400,
                            content={
                                "error": f"Security boundary: field '{key}' is not permitted. "
                                "Private keys and secrets are never exposed through the API."
                            },
                        )
        except Exception:
            pass  # Let FastAPI handle malformed JSON
    response = await call_next(request)
    return response


# Step 34B.1 middleware order (outermost first):
#   CORS -> GuestSecurityMiddleware -> block_key_material_requests -> routes.
# The guest middleware enforces the body size limit before the key-material
# check reads the body, and CORS stays outermost so browsers can read the
# friendly 403/413/429/503 responses.
app.add_middleware(GuestSecurityMiddleware)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Register routers
app.include_router(crypto.router, prefix="/crypto", tags=["Cryptography"])
app.include_router(security_lab.router, prefix="/crypto", tags=["Security Experiments"])
app.include_router(agents.router, prefix="/agents", tags=["AI Agents"])
app.include_router(workflow.router, prefix="/workflow", tags=["Migration Workflow"])
app.include_router(reports.router, prefix="/reports", tags=["Reports"])
app.include_router(audit.router, prefix="/audit", tags=["Audit"])
app.include_router(visitor.router, prefix="/visitor", tags=["Guest Session"])


LLM_DISABLED_STATUS = {
    "state": "DISABLED",
    "reachable": False,
    "model": None,
    "model_available": None,
    "inference_verified": False,
    "checked_at": None,
    "error": "LIVE_MODEL_DISABLED",
    "cached": False,
    "cache_age_seconds": 0.0,
    "cache_ttl_seconds": 0.0,
}


@app.get("/health", tags=["System"])
async def health(request: Request):
    """
    System health check. Returns runtime version information and Ollama availability.
    Never returns key material, stack traces, or internal paths.

    `ollama_available` (bool) is kept for existing clients and now reflects
    the cached probe. `ollama` (Step 32) separates connectivity from model
    readiness; the probe makes at most one short request per cache window.
    """
    import cryptography

    # Step 35A: with LLM_ENABLED=false nothing is probed; the status says
    # plainly that the live model is disabled on this deployment.
    ollama = (
        await get_ollama_probe().status()
        if get_config().llm_enabled
        else LLM_DISABLED_STATUS
    )
    request.app.state.ollama_available = ollama["reachable"]

    # Step 34B.1: public mode reports only the Python release, not the build string.
    python_version = (
        ".".join(str(part) for part in sys.version_info[:3])
        if get_config().public_mode
        else sys.version
    )

    return {
        "status": "ok",
        "python_version": python_version,
        "cryptography_version": cryptography.__version__,
        "openssl_version": ssl_module.OPENSSL_VERSION,
        "ollama_available": ollama["reachable"],
        "ollama": ollama,
    }


async def _probe_ollama(host: str) -> bool:
    """Non-blocking check: is Ollama reachable?"""
    try:
        import httpx

        async with httpx.AsyncClient(timeout=3.0) as client:
            r = await client.get(f"{host}/api/tags")
            return r.status_code == 200
    except Exception:
        return False
