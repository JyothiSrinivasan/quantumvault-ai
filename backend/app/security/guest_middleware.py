"""
QuantumVault AI - Step 34B.1 guest security middleware (pure ASGI).

Per HTTP request, in order:
  1. Fail closed (503) when public mode is misconfigured.
  2. Request body size limit: declared Content-Length checked first (413;
     411 for unsized bodies when limits are on), then the body is read in
     full, bounded, before the application runs (step 5b), so an understated
     length or an unsized body also gets 413.
  3. Guest identity: validate the signed cookie, otherwise issue a new one.
  4. CSRF for state-changing methods: Origin allowlist everywhere; in public
     mode also Sec-Fetch-Site and the double-submit X-CSRF-Token.
  5. Abuse limits (public mode): global, per-IP and per-visitor token
     buckets, plus bounded concurrency for expensive operations.
  6. Run the request with the visitor id in a context variable.

Errors are JSON {"detail": <friendly message>, "code": <CODE>} and never
include internal details.
"""

import asyncio
import json
import re
import time
from collections import OrderedDict
from http.cookies import CookieError, SimpleCookie

from app.config import settings
from app.security import visitor as v
from app.security.public_config import config_error, get_config


SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

# A request body must arrive completely within this time (slow-upload guard).
BODY_READ_TIMEOUT_SECONDS = 10.0
MAX_LENGTH_DIGITS = 12

# Operations that start subprocesses, call the model, run benchmarks or
# render documents. Paths are relative to the API root.
EXPENSIVE_PATHS = tuple(
    re.compile(pattern)
    for pattern in (
        r"^/agents/investigate$",
        r"^/agents/threat-analyst/hndl$",
        r"^/workflow/sessions/[^/]+/(discover|investigate|recommend|advance|verify)$",
        r"^/crypto/benchmark$",
        r"^/crypto/tls/experiment$",
        r"^/reports/generate$",
        r"^/reports/[^/]+/generate$",
        r"^/reports/[^/]+/pdf$",
        r"^/audit/security-tests/run$",
    )
)

MESSAGES = {
    "SERVICE_MISCONFIGURED": "This deployment is not fully configured yet. Please try again later.",
    "BODY_TOO_LARGE": "The request is larger than this lab accepts.",
    "LENGTH_REQUIRED": "The request must declare its size.",
    "BODY_TIMEOUT": "The request took too long to arrive. Please try again.",
    "ORIGIN_REJECTED": "Requests from other websites are not accepted by this lab.",
    "GUEST_SESSION_REFRESHED": (
        "Your guest session was new or had expired, so this action was not performed. "
        "Please try it again."
    ),
    "CSRF_FAILED": (
        "This request could not be verified as coming from the QuantumVault page. "
        "Reload the page and try again."
    ),
    "NEW_SESSIONS_LIMITED": (
        "Too many new guest sessions were started from your network. "
        "Please wait a few minutes and try again."
    ),
    "RATE_LIMITED": "You're moving faster than the lab can keep up. Please wait a moment and try again.",
    "VISITOR_BUSY": "Your previous experiment is still running. Please wait for it to finish.",
    "SERVER_BUSY": (
        "The lab is busy with other visitors' experiments right now. "
        "Please try again in a few seconds."
    ),
}


def route_path(scope):
    """Path relative to the API root (works when mounted under /api)."""
    path = scope.get("path", "") or "/"
    root = scope.get("root_path", "") or ""
    if root and path.startswith(root):
        path = path[len(root):] or "/"
    return path


def is_expensive(path):
    return any(pattern.match(path) for pattern in EXPENSIVE_PATHS)


class TokenBuckets:
    """In-process token buckets keyed by string, with bounded memory (LRU)."""

    def __init__(self, capacity, per_seconds, max_keys):
        self.capacity = float(capacity)
        self.rate = float(capacity) / float(per_seconds)
        self.max_keys = max_keys
        self._buckets = OrderedDict()

    def take(self, key, now=None):
        """Consume one token. Returns 0 if allowed, else seconds to wait."""
        now = time.monotonic() if now is None else now
        tokens, updated = self._buckets.pop(key, (self.capacity, now))
        tokens = min(self.capacity, tokens + (now - updated) * self.rate)
        if tokens >= 1.0:
            self._buckets[key] = (tokens - 1.0, now)
            allowed = 0
        else:
            self._buckets[key] = (tokens, now)
            allowed = max(1, int((1.0 - tokens) / self.rate) + 1)
        while len(self._buckets) > self.max_keys:
            self._buckets.popitem(last=False)
        return allowed


class ExpensiveGate:
    """Bounded concurrency: one in-flight expensive operation per visitor and
    at most `limit` overall. Single event loop, so no lock is needed."""

    def __init__(self, limit):
        self.limit = limit
        self.active = 0
        self.visitors = set()

    def try_enter(self, visitor_id):
        if visitor_id in self.visitors:
            return "VISITOR_BUSY"
        if self.active >= self.limit:
            return "SERVER_BUSY"
        self.active += 1
        self.visitors.add(visitor_id)
        return None

    def leave(self, visitor_id):
        if visitor_id in self.visitors:
            self.visitors.discard(visitor_id)
            self.active = max(0, self.active - 1)


class Limits:
    def __init__(self, config):
        k = config.max_tracked_keys
        self.global_requests = TokenBuckets(config.global_requests_per_minute, 60, 1)
        self.ip_requests = TokenBuckets(config.ip_requests_per_minute, 60, k)
        self.ip_mutations = TokenBuckets(config.ip_mutations_per_minute, 60, k)
        self.visitor_requests = TokenBuckets(config.visitor_requests_per_minute, 60, k)
        self.visitor_mutations = TokenBuckets(config.visitor_mutations_per_minute, 60, k)
        self.visitor_expensive = TokenBuckets(config.visitor_expensive_per_10_minutes, 600, k)
        self.ip_expensive = TokenBuckets(config.ip_expensive_per_10_minutes, 600, k)
        self.ip_new_visitors = TokenBuckets(config.ip_new_visitors_per_10_minutes, 600, k)
        self.gate = ExpensiveGate(config.max_concurrent_expensive)


def _cookies(headers):
    jar = {}
    for name, value in headers:
        if name == b"cookie":
            try:
                parsed = SimpleCookie()
                parsed.load(value.decode("latin-1"))
            except CookieError:
                continue
            for key, morsel in parsed.items():
                jar.setdefault(key, morsel.value)
    return jar


def _header(headers, wanted):
    for name, value in headers:
        if name == wanted:
            return value.decode("latin-1")
    return None


def client_ip(scope, headers, trusted_hops):
    if trusted_hops > 0:
        forwarded = _header(headers, b"x-forwarded-for")
        if forwarded:
            hops = [part.strip() for part in forwarded.split(",") if part.strip()]
            if len(hops) >= trusted_hops:
                return hops[-trusted_hops]
    client = scope.get("client")
    return client[0] if client else "unknown"


def _cookie_header(name, value, max_age, secure, http_only):
    parts = [f"{name}={value}", "Path=/", f"Max-Age={max_age}", "SameSite=Strict"]
    if http_only:
        parts.append("HttpOnly")
    if secure:
        parts.append("Secure")
    return "; ".join(parts).encode("latin-1")


class GuestSecurityMiddleware:

    def __init__(self, app):
        self.app = app
        self._limits = None
        self._limits_config = None

    def limits(self, config):
        # Rebuilt only when the active configuration object is replaced.
        if self._limits is None or self._limits_config is not config:
            self._limits = Limits(config)
            self._limits_config = config
        return self._limits

    async def _reply(self, send, status, code, extra_headers=(), retry_after=None):
        body = json.dumps({"detail": MESSAGES[code], "code": code}).encode("utf-8")
        headers = [
            (b"content-type", b"application/json"),
            (b"content-length", str(len(body)).encode("ascii")),
            (b"cache-control", b"no-store"),
            (b"x-content-type-options", b"nosniff"),
            *extra_headers,
        ]
        if retry_after:
            headers.append((b"retry-after", str(int(retry_after)).encode("ascii")))
        await send({"type": "http.response.start", "status": status, "headers": headers})
        await send({"type": "http.response.body", "body": body})

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        config = get_config()
        headers = scope.get("headers") or []
        method = scope.get("method", "GET").upper()
        mutation = method not in SAFE_METHODS
        path = route_path(scope)

        # 1. Fail closed.
        if config_error(config):
            await self._reply(send, 503, "SERVICE_MISCONFIGURED")
            return

        # 2. Body size.
        length = _header(headers, b"content-length")
        transfer_encoding = _header(headers, b"transfer-encoding")
        if length is not None:
            length = length.strip()
            # G-4: ASCII digits only ("²".isdigit() is True but int() fails),
            # and at most 12 digits (int() refuses > 4300 digits on 3.11+).
            if (
                not (length.isascii() and length.isdigit())
                or len(length) > MAX_LENGTH_DIGITS
                or int(length) > config.max_body_bytes
            ):
                await self._reply(send, 413, "BODY_TOO_LARGE")
                return
        elif mutation and config.limits_enabled and transfer_encoding:
            await self._reply(send, 411, "LENGTH_REQUIRED")
            return

        # G-3: a body is read here, in full and bounded, before the
        # application sees it. An understated Content-Length (or an unsized
        # body in local mode) therefore gets a clean 413 instead of a
        # truncated stream reaching the route.
        has_body = transfer_encoding is not None or (length is not None and int(length) > 0)

        async def read_bounded_body():
            chunks, total = [], 0
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return None
                if message["type"] != "http.request":
                    continue
                chunk = message.get("body", b"")
                total += len(chunk)
                if total > config.max_body_bytes:
                    return False
                chunks.append(chunk)
                if not message.get("more_body", False):
                    return b"".join(chunks)

        # 3. Guest identity (cookie only; never from body or custom headers).
        cookies = _cookies(headers)
        secret = config.visitor_secret
        token = v.decode(secret, cookies.get(v.VISITOR_COOKIE), config.visitor_ttl_seconds)
        issued_value = None
        ip = client_ip(scope, headers, config.trusted_proxy_hops)
        limits = self.limits(config) if config.limits_enabled else None

        if token is None:
            if limits is not None:
                wait = limits.ip_new_visitors.take(ip)
                if wait:
                    await self._reply(send, 429, "NEW_SESSIONS_LIMITED", retry_after=wait)
                    return
            token, issued_value = v.issue(secret, config.visitor_ttl_seconds)

        visitor_id = token.visitor_id
        max_age = max(0, token.expires_at - int(time.time()))
        csrf_value = v.csrf_token(secret, visitor_id)

        cookie_headers = []
        if issued_value is not None:
            cookie_headers.append((b"set-cookie", _cookie_header(
                v.VISITOR_COOKIE, issued_value, max_age, config.public_mode, True)))
        if issued_value is not None or cookies.get(v.CSRF_COOKIE) != csrf_value:
            cookie_headers.append((b"set-cookie", _cookie_header(
                v.CSRF_COOKIE, csrf_value, max_age, config.public_mode, False)))

        # 4. CSRF for state-changing requests.
        if mutation:
            origin = _header(headers, b"origin")
            allowed = {config.public_origin} if config.public_mode else set(settings.cors_origins)
            if origin is not None and origin.rstrip("/") not in allowed:
                await self._reply(send, 403, "ORIGIN_REJECTED", cookie_headers)
                return
            if config.public_mode:
                fetch_site = _header(headers, b"sec-fetch-site")
                if fetch_site is not None and fetch_site not in ("same-origin", "none"):
                    await self._reply(send, 403, "ORIGIN_REJECTED", cookie_headers)
                    return
            if config.csrf_token_required:
                if issued_value is not None:
                    await self._reply(send, 403, "GUEST_SESSION_REFRESHED", cookie_headers)
                    return
                if not v.csrf_valid(secret, visitor_id, _header(headers, v.CSRF_HEADER.encode("ascii"))):
                    await self._reply(send, 403, "CSRF_FAILED", cookie_headers)
                    return

        # 5. Abuse limits.
        # Expensive: listed mutations, plus PDF rendering (a GET).
        expensive = is_expensive(path) and (mutation or method == "GET")
        entered = False
        if limits is not None and method != "OPTIONS":
            wait = limits.global_requests.take("all")
            if wait:
                await self._reply(send, 503, "SERVER_BUSY", cookie_headers, retry_after=wait)
                return
            checks = [(limits.ip_requests, ip), (limits.visitor_requests, visitor_id)]
            if mutation:
                checks += [(limits.ip_mutations, ip), (limits.visitor_mutations, visitor_id)]
            if expensive:
                checks += [(limits.ip_expensive, ip), (limits.visitor_expensive, visitor_id)]
            for buckets, key in checks:
                wait = buckets.take(key)
                if wait:
                    await self._reply(send, 429, "RATE_LIMITED", cookie_headers, retry_after=wait)
                    return

        # 5b. Bounded, time-limited body read (G-3). It runs after the cheap
        # refusals above and BEFORE an expensive-operation slot is taken, so
        # a slow or oversized upload can never hold a concurrency slot.
        body = b""
        if has_body:
            try:
                body = await asyncio.wait_for(read_bounded_body(), timeout=BODY_READ_TIMEOUT_SECONDS)
            except asyncio.TimeoutError:
                await self._reply(send, 408, "BODY_TIMEOUT", cookie_headers)
                return
            if body is False:
                await self._reply(send, 413, "BODY_TOO_LARGE", cookie_headers)
                return
            if body is None:
                # The client disconnected; there is nobody to answer.
                return

        # 5c. Bounded concurrency for expensive operations.
        if limits is not None and method != "OPTIONS" and expensive:
            busy = limits.gate.try_enter(visitor_id)
            if busy == "VISITOR_BUSY":
                await self._reply(send, 429, busy, cookie_headers, retry_after=5)
                return
            if busy == "SERVER_BUSY":
                await self._reply(send, 503, busy, cookie_headers, retry_after=10)
                return
            entered = True

        body_delivered = False

        async def replay_receive():
            nonlocal body_delivered
            if not body_delivered:
                body_delivered = True
                return {"type": "http.request", "body": body, "more_body": False}
            # After the body: pass through (e.g. http.disconnect).
            return await receive()

        # 6. Run with the visitor in context.
        scope.setdefault("state", {})
        scope["state"]["visitor_expires_at"] = token.expires_at

        # Step 35A: in public mode every API response is visitor-specific
        # (owner-scoped records, cookies), so no shared cache may keep it.
        private_headers = []
        if config.public_mode:
            private_headers = [(b"vary", b"Cookie")]

        async def send_with_cookies(message):
            if message["type"] == "http.response.start":
                headers = [*message.get("headers", []), *cookie_headers, *private_headers]
                if config.public_mode and not any(name.lower() == b"cache-control" for name, _ in headers):
                    headers.append((b"cache-control", b"no-store"))
                message = {**message, "headers": headers}
            await send(message)

        context = v.current_visitor.set(visitor_id)
        try:
            await self.app(scope, replay_receive, send_with_cookies)
        finally:
            try:
                if entered:
                    limits.gate.leave(visitor_id)
            finally:
                v.current_visitor.reset(context)
