"""
QuantumVault AI - Step 34B.1 public single-origin composition.

    uvicorn app.public_app:app --host 0.0.0.0 --port $PORT --proxy-headers

  - /api/*   the unchanged API application (app.main:app)
  - /healthz minimal liveness probe for the hosting platform
  - /*       the built frontend (frontend/dist), with SPA fallback to index.html

The page and API share one origin, so the guest cookies are first-party and
the page routes /reports and /agents no longer collide with API routes.
Local development keeps using app.main:app directly.

Importing this module fails closed: it raises PublicConfigError unless
PUBLIC_MODE=true and VISITOR_SECRET / PUBLIC_ORIGIN are valid.
"""

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.security.public_config import PublicConfigError, get_config, validate


_config = get_config()
if not _config.public_mode:
    raise PublicConfigError("app.public_app requires PUBLIC_MODE=true.")
validate(_config)

from app.main import app as api_app  # noqa: E402  (after the configuration check)


DIST_DIR = Path(
    os.getenv("FRONTEND_DIST", Path(__file__).resolve().parents[2] / "frontend" / "dist")
)

STATIC_HEADERS = (
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"same-origin"),
)


import re

# Vite's content-hashed build output, e.g. assets/index-BX3k9aQe.js.
HASHED_ASSET = re.compile(r"^assets/[^/]+-[A-Za-z0-9_-]{8,}\.(?:js|css|mjs)$")


def url_path(path):
    """StaticFiles hands get_response an OS-normalised path
    (os.path.normpath), so on Windows "assets/x.js" arrives as
    "assets\\x.js". Cache and fallback rules are written for URL paths."""
    return path.replace("\\", "/")


def cache_control(path):
    """index.html is always revalidated (new deploys show immediately);
    content-hashed bundles are immutable; other static files are cached
    for an hour."""
    path = url_path(path)
    # Starlette passes "" or "." for "/", and deep links have no extension.
    if path in ("", ".", "index.html") or "." not in path.rsplit("/", 1)[-1]:
        return "no-cache"
    if HASHED_ASSET.match(path):
        return "public, max-age=31536000, immutable"
    return "public, max-age=3600"


class SPAStaticFiles(StaticFiles):
    """Serve built assets; unknown non-file paths fall back to index.html."""

    async def get_response(self, path, scope):
        response = await self._resolve(path, scope)
        if response.status_code < 400:
            response.headers.setdefault("Cache-Control", cache_control(path))
        return response

    async def _resolve(self, path, scope):
        last = url_path(path).rsplit("/", 1)[-1]
        try:
            response = await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            if exc.status_code != 404 or "." in last:
                raise
            return await super().get_response("index.html", scope)
        if response.status_code == 404 and "." not in last:
            return await super().get_response("index.html", scope)
        return response


class StaticSecurityHeaders:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                names = {name.lower() for name, _ in message.get("headers", [])}
                extra = [(n, val) for n, val in STATIC_HEADERS if n not in names]
                message = {**message, "headers": [*message.get("headers", []), *extra]}
            await send(message)

        await self.app(scope, receive, send_with_headers)


@asynccontextmanager
async def lifespan(_app):
    # Mounted applications do not receive lifespan events; run the API's.
    async with api_app.router.lifespan_context(api_app):
        yield


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
app.add_middleware(StaticSecurityHeaders)


@app.get("/healthz", include_in_schema=False)
async def healthz():
    return {"status": "ok"}


app.mount("/api", api_app)
app.mount("/", SPAStaticFiles(directory=DIST_DIR, html=True, check_dir=False), name="frontend")
