"""
QuantumVault AI - Step 34B.1 guest session endpoint. Mounted at /visitor.

The page calls GET /visitor/session once on load. The guest middleware has
already issued or validated the signed cookie; this endpoint only reports
the session state. It never returns the visitor id (the cookie is HttpOnly)
and accepts no input.
"""

from datetime import datetime, timezone

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from app.security.public_config import get_config
from app.security.visitor import CSRF_COOKIE


router = APIRouter()


@router.get("/session")
async def guest_session(request: Request):
    config = get_config()
    expires_at = (request.scope.get("state") or {}).get("visitor_expires_at")
    body = {
        "status": "SUCCESS",
        "access": "GUEST",
        "records_private_to_this_browser": config.isolation_enabled,
        "expires_at": (
            datetime.fromtimestamp(expires_at, timezone.utc).isoformat() if expires_at else None
        ),
        "csrf_cookie": CSRF_COOKIE,
        "csrf_header": "X-CSRF-Token",
        "live_model_enabled": config.llm_enabled,
        # Step 35A: the public deployment keeps evidence in temporary
        # storage (SQLite under /tmp on a free instance).
        "public_deployment": config.public_mode,
        "evidence_may_reset": config.public_mode,
    }
    return JSONResponse(body, headers={"Cache-Control": "no-store"})
