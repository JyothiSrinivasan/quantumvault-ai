"""
QuantumVault AI - Step 34B.1 anonymous guest identity.

A visitor is identified only by a random, server-generated id carried in a
signed cookie. There are no accounts, passwords or personal data.

Cookie value:  v1.<visitor_id>.<issued_at>.<expires_at>.<signature>
signature   =  base64url(HMAC-SHA256(VISITOR_SECRET, "visitor|" + payload))

The id is never read from request bodies, query parameters or custom
headers. A missing, tampered, malformed or expired cookie is never adopted:
the middleware issues a brand-new identity instead.

CSRF token (double submit): base64url(HMAC-SHA256(secret, "csrf|" + id)),
delivered in a readable cookie and echoed by the page in X-CSRF-Token.
"""

import base64
import hashlib
import hmac
import re
import secrets
import time
from contextvars import ContextVar
from dataclasses import dataclass


VISITOR_COOKIE = "qv_visitor"
CSRF_COOKIE = "qv_csrf"
CSRF_HEADER = "x-csrf-token"

TOKEN_VERSION = "v1"
MAX_COOKIE_LENGTH = 256
CLOCK_SKEW_SECONDS = 300

_ID_RE = re.compile(r"^[A-Za-z0-9_-]{32,64}$", re.ASCII)
_TS_RE = re.compile(r"^[0-9]{1,12}$", re.ASCII)

# Visitor id of the request being handled (None outside a request).
current_visitor: ContextVar[str | None] = ContextVar("qv_current_visitor", default=None)


@dataclass(frozen=True)
class VisitorToken:
    visitor_id: str
    issued_at: int
    expires_at: int


def _b64(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _mac(secret, message):
    return _b64(hmac.new(secret.encode("utf-8"), message.encode("utf-8"), hashlib.sha256).digest())


def new_visitor_id():
    # 32 bytes of randomness -> 43 url-safe characters.
    return secrets.token_urlsafe(32)


def encode(secret, token):
    payload = f"{TOKEN_VERSION}.{token.visitor_id}.{token.issued_at}.{token.expires_at}"
    return f"{payload}.{_mac(secret, 'visitor|' + payload)}"


def issue(secret, ttl_seconds, now=None):
    now = int(time.time() if now is None else now)
    token = VisitorToken(new_visitor_id(), now, now + int(ttl_seconds))
    return token, encode(secret, token)


def decode(secret, value, ttl_seconds, now=None):
    """Return the VisitorToken for a valid, unexpired cookie, otherwise None."""
    if not value or not isinstance(value, str) or len(value) > MAX_COOKIE_LENGTH:
        return None

    parts = value.split(".")
    if len(parts) != 5 or parts[0] != TOKEN_VERSION:
        return None

    _, visitor_id, issued_s, expires_s, signature = parts
    if not _ID_RE.match(visitor_id) or not _TS_RE.match(issued_s) or not _TS_RE.match(expires_s):
        return None

    expected = _mac(secret, "visitor|" + ".".join(parts[:4]))
    if not hmac.compare_digest(signature.encode("ascii", "replace"), expected.encode("ascii")):
        return None

    issued_at, expires_at = int(issued_s), int(expires_s)
    now = int(time.time() if now is None else now)

    if expires_at <= now:
        return None
    if issued_at > now + CLOCK_SKEW_SECONDS:
        return None
    if expires_at - issued_at > int(ttl_seconds) or expires_at <= issued_at:
        return None

    return VisitorToken(visitor_id, issued_at, expires_at)


def csrf_token(secret, visitor_id):
    return _mac(secret, "csrf|" + visitor_id)


def csrf_valid(secret, visitor_id, presented):
    if not presented or len(presented) > 128:
        return False
    return hmac.compare_digest(
        presented.encode("ascii", "replace"),
        csrf_token(secret, visitor_id).encode("ascii"),
    )
