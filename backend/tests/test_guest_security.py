"""
Step 34B.1 - frictionless guest access and public deployment security.

Run from the backend directory:
    python -m pytest tests/test_guest_security.py -v

Each test uses its own temporary SQLite database (tmp_path) and an
in-process ASGI transport. The real laboratory database is never opened,
no TLS subprocess is started and no model is called.
"""

import asyncio
import importlib
import json
import sys
import time
from contextlib import ExitStack, asynccontextmanager, contextmanager
from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

import app.database as database
import app.services.audit_service as audit_module
from app.agents import base_agent
from app.database import Base
from app.main import app as api_app
from app.config import settings
from app.models.db_models import AuditLog, BenchmarkRun, LabConfiguration, Session
from app.security import guest_middleware as gm
from app.security import public_config
from app.security import visitor as v
from app.services.audit_service import AuditService
from app.services.tls_engine import TLSEngine


SECRET = "qv-test-visitor-secret-0123456789-abcdefghij"
ORIGIN = "https://quantumvault.example"
TTL = 3600


def public_cfg(**overrides):
    base = public_config.PublicConfig(
        public_mode=True,
        visitor_secret=SECRET,
        public_origin=ORIGIN,
        visitor_ttl_seconds=TTL,
        isolation_enabled=True,
        csrf_token_required=True,
        limits_enabled=True,
        docs_enabled=False,
        llm_enabled=False,
    )
    return replace(base, **overrides)


def local_cfg(**overrides):
    return replace(public_config.PublicConfig(visitor_secret=SECRET, visitor_ttl_seconds=TTL), **overrides)


@contextmanager
def configured(cfg):
    previous = public_config.get_config()
    public_config.set_config(cfg)
    try:
        yield
    finally:
        public_config.set_config(previous)


def run(tmp_path, scenario, cfg=None, asgi_app=None):
    """Run `scenario(maker, transport)` against a fresh temporary database."""
    cfg = cfg or public_cfg()

    async def go():
        engine = create_async_engine(f"sqlite+aiosqlite:///{(tmp_path / 'guest.db').as_posix()}")
        maker = async_sessionmaker(engine, expire_on_commit=False)
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        original = database.AsyncSessionLocal
        try:
            with ExitStack() as stack:
                for module in list(sys.modules.values()):
                    name = getattr(module, "__name__", "")
                    if (name == "app" or name.startswith("app.")) and \
                            getattr(module, "AsyncSessionLocal", None) is original:
                        stack.enter_context(patch.object(module, "AsyncSessionLocal", maker))
                stack.enter_context(patch.object(audit_module, "audit_service", AuditService(maker)))
                stack.enter_context(configured(cfg))
                transport = httpx.ASGITransport(app=asgi_app or api_app)
                return await scenario(maker, transport)
        finally:
            await engine.dispose()

    return asyncio.run(go())


def client(transport, **headers):
    return httpx.AsyncClient(
        transport=transport,
        base_url="https://testserver",
        headers={"Origin": ORIGIN, **headers},
    )


@asynccontextmanager
async def guest(transport):
    """A browser-like visitor that has loaded the page once."""
    async with client(transport) as c:
        r = await c.get("/visitor/session")
        assert r.status_code == 200
        yield c


def csrf(c):
    return {"X-CSRF-Token": c.cookies.get(v.CSRF_COOKIE)}


def visitor_id(c):
    token = v.decode(SECRET, c.cookies.get(v.VISITOR_COOKIE), TTL)
    assert token is not None
    return token.visitor_id


def set_cookies(response, name):
    return [h for h in response.headers.get_list("set-cookie") if h.startswith(name + "=")]


async def new_session(c):
    r = await c.post("/workflow/sessions", headers=csrf(c))
    assert r.status_code == 201, r.text
    return r.json()["session_id"]


# ─── Guest identity ──────────────────────────────────────────────────────────

def test_guest_session_is_established_automatically(tmp_path):
    async def scenario(maker, transport):
        async with client(transport) as c:
            r = await c.get("/visitor/session")
            assert r.status_code == 200
            body = r.json()
            assert body["access"] == "GUEST"
            assert body["records_private_to_this_browser"] is True
            assert body["expires_at"]

            [visitor_cookie] = set_cookies(r, v.VISITOR_COOKIE)
            assert "HttpOnly" in visitor_cookie
            assert "SameSite=Strict" in visitor_cookie
            assert "Secure" in visitor_cookie
            assert "Max-Age=" in visitor_cookie and "Path=/" in visitor_cookie

            [csrf_cookie] = set_cookies(r, v.CSRF_COOKIE)
            assert "HttpOnly" not in csrf_cookie
            assert "SameSite=Strict" in csrf_cookie and "Secure" in csrf_cookie

            # The visitor id itself is never echoed in a response body.
            assert visitor_id(c) not in r.text

            # A valid cookie is kept: no new identity on the next request.
            again = await c.get("/visitor/session")
            assert set_cookies(again, v.VISITOR_COOKIE) == []

    run(tmp_path, scenario)


def test_token_signing_rejects_tampering_forgery_and_expiry():
    token, value = v.issue(SECRET, TTL)
    assert v.decode(SECRET, value, TTL) == token

    version, vid, iat, exp, sig = value.split(".")
    flipped = sig[:-1] + ("A" if sig[-1] != "A" else "B")
    other_id = v.new_visitor_id()
    cases = [
        f"{version}.{vid}.{iat}.{exp}.{flipped}",               # signature altered
        f"{version}.{other_id}.{iat}.{exp}.{sig}",              # identity swapped
        f"{version}.{vid}.{iat}.{int(exp) + 999}.{sig}",        # expiry extended
        f"v2.{vid}.{iat}.{exp}.{sig}",                          # unknown version
        value + "x" * 300,                                      # oversized
        "", None, "garbage", "a.b.c.d.e",
    ]
    for bad in cases:
        assert v.decode(SECRET, bad, TTL) is None

    # Signed with a different secret.
    _, forged = v.issue("another-secret-0123456789-abcdefghijklmnop", TTL)
    assert v.decode(SECRET, forged, TTL) is None

    # Expired, from the future, or with a lifetime longer than the TTL.
    _, expired = v.issue(SECRET, TTL, now=time.time() - TTL - 10)
    assert v.decode(SECRET, expired, TTL) is None
    _, future = v.issue(SECRET, TTL, now=time.time() + 3 * v.CLOCK_SKEW_SECONDS)
    assert v.decode(SECRET, future, TTL) is None
    _, long_lived = v.issue(SECRET, TTL * 10)
    assert v.decode(SECRET, long_lived, TTL) is None

    # CSRF tokens are bound to the visitor.
    assert v.csrf_valid(SECRET, vid, v.csrf_token(SECRET, vid))
    assert not v.csrf_valid(SECRET, other_id, v.csrf_token(SECRET, vid))
    assert not v.csrf_valid(SECRET, vid, None)


def test_invalid_or_expired_cookie_gets_a_new_identity_never_the_old_one(tmp_path):
    async def scenario(maker, transport):
        async with guest(transport) as a:
            sid = await new_session(a)
            original = a.cookies.get(v.VISITOR_COOKIE)
            version, vid, iat, exp, sig = original.split(".")

        tampered = f"{version}.{vid}.{iat}.{int(exp) + 60}.{sig}"
        _, expired = v.issue(SECRET, TTL, now=time.time() - TTL - 5)

        for bad in (tampered, expired, original[:-2]):
            async with client(transport, Cookie=f"{v.VISITOR_COOKIE}={bad}") as c:
                r = await c.get(f"/workflow/sessions/{sid}")
                assert r.status_code == 404
                [issued] = set_cookies(r, v.VISITOR_COOKIE)
                new_value = issued.split(";", 1)[0].split("=", 1)[1]
                new_token = v.decode(SECRET, new_value, TTL)
                assert new_token is not None and new_token.visitor_id != vid

                # A mutation with an invalid cookie is refused and not performed.
                r = await c.post(f"/workflow/sessions/{sid}/reject",
                                 json={"action_item_id": "migrate-to-hybrid", "rejection_reason": "x"})
                assert r.status_code == 403
                assert r.json()["code"] == "GUEST_SESSION_REFRESHED"

    run(tmp_path, scenario)


def test_identity_is_never_taken_from_body_query_or_headers(tmp_path):
    async def scenario(maker, transport):
        async with guest(transport) as a, guest(transport) as b:
            sid = await new_session(a)
            a_id = visitor_id(a)
            spoof = {"X-Visitor-Id": a_id, "X-Owner-Id": a_id, "X-Forwarded-User": a_id}

            r = await b.get(f"/workflow/sessions/{sid}", headers=spoof, params={"owner_id": a_id})
            assert r.status_code == 404

            r = await b.post(
                f"/workflow/sessions/{sid}/reject",
                headers={**csrf(b), **spoof},
                json={"action_item_id": "migrate-to-hybrid", "rejection_reason": "x", "owner_id": a_id},
            )
            assert r.status_code in (404, 422)

            r = await b.post(f"/workflow/sessions/{sid}/reject", headers={**csrf(b), **spoof},
                             json={"action_item_id": "migrate-to-hybrid", "rejection_reason": "x"})
            assert r.status_code == 404

            # Untouched for its owner.
            r = await a.get(f"/workflow/sessions/{sid}")
            assert r.status_code == 200 and r.json()["approvals"] == []

    run(tmp_path, scenario)


# ─── Isolation ───────────────────────────────────────────────────────────────

def test_new_rows_are_owned_by_the_creating_visitor(tmp_path):
    async def scenario(maker, transport):
        async with guest(transport) as a:
            sid = await new_session(a)
            a_id = visitor_id(a)
        async with maker() as db:
            session = await db.get(Session, sid)
            audits = (await db.execute(select(AuditLog).where(AuditLog.session_id == sid))).scalars().all()
        assert session.owner_id == a_id
        assert audits and all(row.owner_id == a_id for row in audits)

    run(tmp_path, scenario)


def test_cross_visitor_workflow_access_and_modification_are_refused(tmp_path):
    async def scenario(maker, transport):
        async with guest(transport) as a, guest(transport) as b:
            sid = await new_session(a)
            h = csrf(b)

            assert (await b.get(f"/workflow/sessions/{sid}")).status_code == 404
            assert (await b.get(f"/workflow/sessions/{sid}/evidence")).status_code == 404
            assert (await b.get(f"/workflow/sessions/{sid}/report")).status_code == 404

            mutations = [
                ("discover", None),
                ("investigate", None),
                ("recommend", None),
                ("verify", None),
                ("advance", {"target_phase": "INVESTIGATE"}),
                ("approve", {"action_item_id": "migrate-to-hybrid", "acknowledge_performance_risk": True}),
                ("reject", {"action_item_id": "migrate-to-hybrid", "rejection_reason": "not mine"}),
            ]
            for action, body in mutations:
                r = await b.post(f"/workflow/sessions/{sid}/{action}", headers=h, json=body)
                assert r.status_code == 404, (action, r.status_code)
                assert r.json()["detail"] == "Workflow session not found."

            r = await b.get(f"/audit/sessions/{sid}")
            assert r.status_code == 200 and r.json()["count"] == 0

            # The owner's session is unchanged.
            mine = (await a.get(f"/workflow/sessions/{sid}")).json()
            assert mine["current_phase"] == "DISCOVER" and mine["approvals"] == []
            assert (await a.get(f"/audit/sessions/{sid}")).json()["count"] >= 1

    run(tmp_path, scenario)


def test_approval_gate_still_enforced_for_the_owner(tmp_path):
    async def scenario(maker, transport):
        async with guest(transport) as a:
            sid = await new_session(a)
            r = await a.post(f"/workflow/sessions/{sid}/approve", headers=csrf(a),
                             json={"action_item_id": "migrate-to-hybrid", "acknowledge_performance_risk": True})
            assert r.status_code in (403, 409, 422)
            r = await a.post(f"/workflow/sessions/{sid}/advance", headers=csrf(a),
                             json={"target_phase": "REPORT"})
            assert r.status_code in (403, 409, 422)
            assert (await a.get(f"/workflow/sessions/{sid}")).json()["current_phase"] == "DISCOVER"

    run(tmp_path, scenario)


def test_reports_audit_and_evidence_are_isolated(tmp_path):
    async def scenario(maker, transport):
        async with guest(transport) as a, guest(transport) as b:
            r = await a.post("/crypto/replay-demo", headers=csrf(a))
            assert r.status_code == 200, r.text
            evidence_id = r.json()["audit_log_id"]

            r = await a.post("/reports/generate", headers=csrf(a),
                             json={"supplemental_audit_ids": [evidence_id]})
            assert r.status_code == 201, r.text
            report_id = r.json()["report_id"]

            # Owner sees and verifies its report.
            listed = (await a.get("/reports")).json()
            assert [x["report_id"] for x in listed["reports"]] == [report_id]
            assert (await a.get(f"/reports/{report_id}/verify")).json()["verified"] is True

            # Another visitor sees nothing and cannot reach it by id.
            assert (await b.get("/reports")).json()["count"] == 0
            for suffix in ("", "/json", "/html", "/pdf", "/verify"):
                assert (await b.get(f"/reports/{report_id}{suffix}")).status_code == 404, suffix

            r = await b.post("/reports/generate", headers=csrf(b),
                             json={"supplemental_audit_ids": [evidence_id]})
            assert r.status_code == 404

            # Audit listings, lookups and aggregate counts.
            a_events = {e["log_id"] for e in (await a.get("/audit/events")).json()["events"]}
            assert evidence_id in a_events
            b_events = (await b.get("/audit/events")).json()
            assert b_events["count"] == 0
            assert (await b.get(f"/audit/events/{evidence_id}")).status_code == 404
            assert (await a.get(f"/audit/events/{evidence_id}")).status_code == 200
            assert (await b.get("/audit/summary")).json()["total_events"] == 0
            assert (await a.get("/audit/summary")).json()["total_events"] >= 2

            # HNDL evidence references: another visitor's record is "not found";
            # the owner passes the ownership check (then fails on record type).
            hndl = {"tls_audit_log_id": evidence_id, "data_profile": "payment_records", "analyst": "rules"}
            assert (await b.post("/agents/threat-analyst/hndl", headers=csrf(b), json=hndl)).status_code == 404
            assert (await a.post("/agents/threat-analyst/hndl", headers=csrf(a), json=hndl)).status_code == 422

    run(tmp_path, scenario)


def test_benchmark_and_security_test_records_are_isolated(tmp_path):
    async def scenario(maker, transport):
        async with guest(transport) as a, guest(transport) as b:
            a_id = visitor_id(a)
            async with maker() as db:
                for owner in (a_id, None, "someone-else"):
                    db.add(BenchmarkRun(
                        run_id=str(uuid4()), algorithm="aes", iterations=10, payload_bytes=16,
                        verified_iterations=10, result_json=json.dumps({"algorithm_id": "aes"}),
                        audit_log_id=str(uuid4()), created_at="2026-01-01T00:00:00+00:00",
                        owner_id=owner,
                    ))
                await db.commit()

            assert (await a.get("/crypto/benchmark/history")).json()["count"] == 1
            assert (await b.get("/crypto/benchmark/history")).json()["count"] == 0

            r = await a.post("/audit/security-tests/run", headers=csrf(a))
            assert r.status_code == 200, r.text
            assert (await a.get("/audit/security-tests")).json()["count"] > 0
            assert (await b.get("/audit/security-tests")).json()["count"] == 0

    run(tmp_path, scenario)


def test_legacy_local_records_are_never_assigned_to_public_visitors(tmp_path):
    async def scenario(maker, transport):
        legacy_session, legacy_log = str(uuid4()), str(uuid4())
        async with maker() as db:
            db.add(Session(session_id=legacy_session, actor="local_lab_operator",
                           current_phase="DISCOVER", created_at="2026-01-01T00:00:00+00:00"))
            db.add(AuditLog(log_id=legacy_log, timestamp="2026-01-01T00:00:00+00:00",
                            event_type="CRYPTO_SECURITY_EXPERIMENT", actor="local_lab_user",
                            outcome="SUCCESS", details_json="{}"))
            await db.commit()

        async with guest(transport) as a:
            assert (await a.get(f"/workflow/sessions/{legacy_session}")).status_code == 404
            assert (await a.get(f"/audit/events/{legacy_log}")).status_code == 404
            assert (await a.get("/audit/events")).json()["count"] == 0
            r = await a.post("/reports/generate", headers=csrf(a),
                             json={"supplemental_audit_ids": [legacy_log]})
            assert r.status_code == 404

        async with maker() as db:
            assert (await db.get(Session, legacy_session)).owner_id is None
            assert (await db.get(AuditLog, legacy_log)).owner_id is None

    run(tmp_path, scenario)


# ─── CSRF ────────────────────────────────────────────────────────────────────

def test_csrf_protection_for_cookie_authenticated_mutations(tmp_path):
    async def scenario(maker, transport):
        async with guest(transport) as a:
            r = await a.post("/workflow/sessions")
            assert r.status_code == 403 and r.json()["code"] == "CSRF_FAILED"

            r = await a.post("/workflow/sessions", headers={"X-CSRF-Token": "forged"})
            assert r.status_code == 403 and r.json()["code"] == "CSRF_FAILED"

            r = await a.post("/workflow/sessions", headers={**csrf(a), "Origin": "https://evil.example"})
            assert r.status_code == 403 and r.json()["code"] == "ORIGIN_REJECTED"

            r = await a.post("/workflow/sessions", headers={**csrf(a), "Sec-Fetch-Site": "cross-site"})
            assert r.status_code == 403 and r.json()["code"] == "ORIGIN_REJECTED"

            # Another visitor's token does not work.
            async with guest(transport) as b:
                r = await a.post("/workflow/sessions", headers=csrf(b))
                assert r.status_code == 403

            async with maker() as db:
                assert (await db.execute(select(Session))).scalars().all() == []

            r = await a.post("/workflow/sessions", headers={**csrf(a), "Sec-Fetch-Site": "same-origin"})
            assert r.status_code == 201

        # First request of a brand-new browser is a mutation: refused, cookies set,
        # and the user's own next attempt succeeds (nothing is retried for them).
        async with client(transport) as fresh:
            r = await fresh.post("/workflow/sessions")
            assert r.status_code == 403 and r.json()["code"] == "GUEST_SESSION_REFRESHED"
            assert set_cookies(r, v.VISITOR_COOKIE)
            r = await fresh.post("/workflow/sessions", headers=csrf(fresh))
            assert r.status_code == 201

    run(tmp_path, scenario)


# ─── Fail-closed public configuration ────────────────────────────────────────

def test_public_mode_fails_closed_without_security_configuration(tmp_path):
    broken = [
        public_cfg(visitor_secret=""),
        public_cfg(visitor_secret="change-me-in-production"),
        public_cfg(visitor_secret="short"),
        public_cfg(visitor_secret="a" * 40),
        public_cfg(public_origin=""),
        public_cfg(public_origin="http://quantumvault.example"),
        public_cfg(public_origin="https://quantumvault.example/app"),
        public_cfg(isolation_enabled=False),
        public_cfg(csrf_token_required=False),
        public_cfg(limits_enabled=False),
    ]
    for cfg in broken:
        assert public_config.config_error(cfg)
        with pytest.raises(public_config.PublicConfigError):
            public_config.validate(cfg)

        async def scenario(maker, transport):
            async with client(transport) as c:
                r = await c.get("/visitor/session")
                assert r.status_code == 503 and r.json()["code"] == "SERVICE_MISCONFIGURED"
                assert set_cookies(r, v.VISITOR_COOKIE) == []
                r = await c.post("/workflow/sessions")
                assert r.status_code == 503

        run(tmp_path, scenario, cfg=cfg)

    assert public_config.config_error(public_cfg()) is None
    assert public_config.config_error(local_cfg(visitor_secret="")) is None


def test_public_app_refuses_to_load_without_public_configuration():
    sys.modules.pop("app.public_app", None)
    try:
        for cfg in (local_cfg(), public_cfg(visitor_secret="")):
            with configured(cfg), pytest.raises(public_config.PublicConfigError):
                importlib.import_module("app.public_app")
            sys.modules.pop("app.public_app", None)
    finally:
        sys.modules.pop("app.public_app", None)


def test_public_app_serves_api_under_api_prefix(tmp_path):
    sys.modules.pop("app.public_app", None)
    try:
        with configured(public_cfg()):
            public_app = importlib.import_module("app.public_app")

        async def scenario(maker, transport):
            async with client(transport) as c:
                assert (await c.get("/healthz")).json() == {"status": "ok"}
                r = await c.get("/api/visitor/session")
                assert r.status_code == 200 and r.json()["access"] == "GUEST"
                sid = (await c.post("/api/workflow/sessions", headers=csrf(c))).json()["session_id"]
                assert (await c.get(f"/api/workflow/sessions/{sid}")).status_code == 200

        run(tmp_path, scenario, asgi_app=public_app.app)
    finally:
        sys.modules.pop("app.public_app", None)

    assert gm.route_path({"path": "/api/crypto/benchmark", "root_path": "/api"}) == "/crypto/benchmark"
    assert gm.route_path({"path": "/crypto/benchmark", "root_path": "/api"}) == "/crypto/benchmark"
    assert gm.route_path({"path": "/crypto/benchmark", "root_path": ""}) == "/crypto/benchmark"


# ─── Abuse protection ────────────────────────────────────────────────────────

def test_per_visitor_rate_limit_returns_friendly_retry_message(tmp_path):
    async def scenario(maker, transport):
        async with guest(transport) as a, guest(transport) as b:
            for _ in range(3):
                assert (await a.post("/workflow/sessions", headers=csrf(a))).status_code == 201
            r = await a.post("/workflow/sessions", headers=csrf(a))
            assert r.status_code == 429
            assert r.json()["code"] == "RATE_LIMITED"
            assert "try again" in r.json()["detail"].lower()
            assert int(r.headers["retry-after"]) >= 1
            # Other visitors are unaffected; reads still work for the limited one.
            assert (await b.post("/workflow/sessions", headers=csrf(b))).status_code == 201
            assert (await a.get("/visitor/session")).status_code == 200

    run(tmp_path, scenario, cfg=public_cfg(visitor_mutations_per_minute=3))


def test_global_flood_returns_busy_message(tmp_path):
    async def scenario(maker, transport):
        async with client(transport) as c:
            assert (await c.get("/visitor/session")).status_code == 200
            assert (await c.get("/visitor/session")).status_code == 200
            r = await c.get("/visitor/session")
            assert r.status_code == 503 and r.json()["code"] == "SERVER_BUSY"
            assert "try again" in r.json()["detail"].lower()

    run(tmp_path, scenario, cfg=public_cfg(global_requests_per_minute=2))


def test_guest_session_creation_abuse_is_limited_per_network(tmp_path):
    async def scenario(maker, transport):
        for _ in range(2):
            async with client(transport) as c:
                assert (await c.get("/visitor/session")).status_code == 200
        async with client(transport) as c:
            r = await c.get("/visitor/session")
            assert r.status_code == 429 and r.json()["code"] == "NEW_SESSIONS_LIMITED"
        # Existing visitors keep working.
        async with client(transport, Cookie=f"{v.VISITOR_COOKIE}={v.issue(SECRET, TTL)[1]}") as c:
            assert (await c.get("/visitor/session")).status_code == 200

    run(tmp_path, scenario, cfg=public_cfg(ip_new_visitors_per_10_minutes=2))


def test_request_body_size_limit(tmp_path):
    async def scenario(maker, transport):
        async with guest(transport) as a:
            big = {"message": "x" * 4000}
            r = await a.post("/crypto/aes", headers=csrf(a), json=big)
            assert r.status_code == 413 and r.json()["code"] == "BODY_TOO_LARGE"
            r = await a.post("/crypto/aes", headers=csrf(a), json={"message": "ok"})
            assert r.status_code == 200

    run(tmp_path, scenario, cfg=public_cfg(max_body_bytes=2048))


def gated_app(release):
    """Middleware around a slow stand-in for an expensive endpoint."""
    async def slow(scope, receive, send):
        await release.wait()
        await send({"type": "http.response.start", "status": 200,
                    "headers": [(b"content-type", b"application/json")]})
        await send({"type": "http.response.body", "body": b'{"status":"SUCCESS"}'})
    return gm.GuestSecurityMiddleware(slow)


def signed_headers():
    token, value = v.issue(SECRET, TTL)
    return {
        "Origin": ORIGIN,
        "Cookie": f"{v.VISITOR_COOKIE}={value}; {v.CSRF_COOKIE}={v.csrf_token(SECRET, token.visitor_id)}",
        "X-CSRF-Token": v.csrf_token(SECRET, token.visitor_id),
    }


def test_duplicate_and_concurrent_expensive_operations_are_bounded():
    async def go():
        release = asyncio.Event()
        app = gated_app(release)
        transport = httpx.ASGITransport(app=app)
        a, b, c = signed_headers(), signed_headers(), signed_headers()

        async def post(headers, path="/workflow/sessions/x/verify"):
            async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as http:
                return await http.post(path, headers=headers)

        first = asyncio.create_task(post(a))
        await asyncio.sleep(0.05)

        # Same visitor, duplicate execution while the first is in flight.
        duplicate = await post(a)
        assert duplicate.status_code == 429 and duplicate.json()["code"] == "VISITOR_BUSY"

        # Global bound reached (limit 2).
        second = asyncio.create_task(post(b, "/crypto/tls/experiment"))
        await asyncio.sleep(0.05)
        busy = await post(c, "/agents/investigate")
        assert busy.status_code == 503 and busy.json()["code"] == "SERVER_BUSY"
        assert "try again" in busy.json()["detail"].lower()

        release.set()
        assert (await first).status_code == 200
        assert (await second).status_code == 200

        # Slots are released after completion.
        assert (await post(c, "/agents/investigate")).status_code == 200
        assert app._limits.gate.active == 0

    with configured(public_cfg(max_concurrent_expensive=2)):
        asyncio.run(go())


def test_expensive_operation_classification():
    for path in ("/agents/investigate", "/agents/threat-analyst/hndl", "/crypto/benchmark",
                 "/crypto/tls/experiment", "/reports/generate", "/reports/abc/generate",
                 "/reports/abc/pdf", "/audit/security-tests/run",
                 "/workflow/sessions/abc/verify", "/workflow/sessions/abc/investigate"):
        assert gm.is_expensive(path), path
    for path in ("/visitor/session", "/workflow/sessions", "/workflow/sessions/abc/approve",
                 "/crypto/aes", "/reports", "/audit/events"):
        assert not gm.is_expensive(path), path


def test_token_bucket_memory_is_bounded():
    buckets = gm.TokenBuckets(capacity=1, per_seconds=60, max_keys=50)
    for i in range(500):
        buckets.take(f"k{i}", now=0.0)
    assert len(buckets._buckets) == 50
    assert buckets.take("k499", now=0.0) > 0
    assert buckets.take("k499", now=61.0) == 0


# ─── Lab boundaries preserved ────────────────────────────────────────────────

def test_tls_lab_is_loopback_only_and_has_no_target_inputs():
    from app.models.schemas import TLSExperimentRequest

    assert TLSEngine.HOST == "127.0.0.1"
    assert set(TLSExperimentRequest.model_fields) == {"experiment", "authentication"}
    assert TLSEngine.TIMEOUT > 0


def test_llm_disabled_uses_deterministic_rules_without_calling_the_model():
    class ProbeAgent(base_agent.BaseAgent):
        agent_id = "probe_agent"
        agent_name = "Probe Agent"

        def system_prompt(self):
            return "probe"

        def validate_response(self, output, evidence):
            return SimpleNamespace(allowed=True, decision="ALLOWED", reason="ok", category=None)

        def fallback_response(self, evidence):
            return {"summary": "deterministic"}

    allow = SimpleNamespace(allowed=True, decision="ALLOWED", reason="test", category=None)
    agent = ProbeAgent()
    with configured(public_cfg(llm_enabled=False)), \
            patch.object(base_agent.ToolRegistry, "check_permission", return_value=allow), \
            patch.object(base_agent.Guardrails, "scan_input", return_value=allow), \
            patch.object(base_agent.Guardrails, "scan_evidence", return_value=allow), \
            patch.object(ProbeAgent, "call_ollama", new=AsyncMock(side_effect=AssertionError)) as model:
        result = asyncio.run(agent.run(
            question="Summarise the recorded TLS evidence.",
            evidence={"protocol": "TLSv1.3"},
            tool="read_tls_evidence",
        ))

    model.assert_not_awaited()
    assert result["mode"] != "LIVE_LOCAL_LLM"
    assert result["attempts"] == 0
    assert any(e["stage"] == "LLM_EXECUTION" and e["decision"] == "SKIPPED" for e in result["security_events"])


# ─── Local development unchanged ─────────────────────────────────────────────

def test_local_mode_keeps_open_single_operator_behaviour(tmp_path):
    async def scenario(maker, transport):
        legacy = str(uuid4())
        async with maker() as db:
            db.add(Session(session_id=legacy, actor="local_lab_operator",
                           current_phase="DISCOVER", created_at="2026-01-01T00:00:00+00:00"))
            await db.flush()
            db.add(LabConfiguration(session_id=legacy, updated_at="2026-01-01T00:00:00+00:00"))
            await db.commit()

        async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as one, \
                httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as two:
            # No cookie, no CSRF header, no Origin: works as before.
            r = await one.post("/workflow/sessions")
            assert r.status_code == 201
            sid = r.json()["session_id"]
            [cookie] = set_cookies(r, v.VISITOR_COOKIE)
            assert "Secure" not in cookie and "HttpOnly" in cookie

            # No isolation locally: any client sees the session and legacy rows.
            assert (await two.get(f"/workflow/sessions/{sid}")).status_code == 200
            assert (await two.get(f"/workflow/sessions/{legacy}")).status_code == 200

            # The local frontend origin is accepted; a foreign origin is not.
            ok = await two.post("/workflow/sessions", headers={"Origin": settings.cors_origins[0]})
            assert ok.status_code == 201
            bad = await two.post("/workflow/sessions", headers={"Origin": "https://evil.example"})
            assert bad.status_code == 403

            # Abuse limits are off locally.
            for _ in range(40):
                assert (await one.get("/visitor/session")).status_code == 200

    run(tmp_path, scenario, cfg=local_cfg())


# ═════════════════════════════════════════════════════════════════════════════
# Step 34B.1 security corrections (G-1, G-2, G-3/G-4, G-8)
# ═════════════════════════════════════════════════════════════════════════════

import threading

from app.services import agent_orchestrator as orchestrator
from app.services import report_render


SECRET_PATH = r"C:\Users\someone\private\openssl.exe"

TLS_CONNECTED = {
    "status": "SUCCESS",
    "mode": "LIVE_LOCAL_TLS_EXPERIMENT",
    "experiment": "classical",
    "authentication_profile": "rsa",
    "test_passed": True,
    "expected_outcome": "CONNECTED",
    "actual_outcome": "CONNECTED",
    "evidence": {
        "protocol": "TLSv1.3",
        "negotiated_group": "X25519",
        "cipher_suite": "TLS_AES_256_GCM_SHA384",
        "signature_algorithm": "rsa_pss_rsae_sha256",
        "verified_peername": "localhost",
        "certificate_verified": True,
        "http_status": 200,
    },
}


# ─── G-1: internal exception text never reaches visitors ─────────────────────

def test_g1_tool_errors_hide_internal_exception_text():
    async def go(exc):
        with patch.object(TLSEngine, "run", side_effect=exc):
            return await orchestrator._dispatch_tool(
                "crypto_analyst", "read_tls_evidence", "s1",
                experiment="classical", authentication="rsa",
            )

    with patch.object(audit_module, "audit_service", None):
        result, err = asyncio.run(go(OSError(f"[WinError 2] {SECRET_PATH} not found")))
        assert result is None
        assert err == "Tool 'read_tls_evidence' execution failed."
        assert "WinError" not in err and SECRET_PATH not in err and "OSError" not in err

        # Fixed, user-meaningful engine messages are kept.
        _, err = asyncio.run(go(RuntimeError("TLS laboratory is busy.")))
        assert err == "Tool 'read_tls_evidence' execution failed: TLS laboratory is busy."

        # A RuntimeError with arbitrary text is not trusted.
        _, err = asyncio.run(go(RuntimeError(f"cannot open {SECRET_PATH}")))
        assert err == "Tool 'read_tls_evidence' execution failed."


def test_g1_investigation_failure_response_contains_no_internal_details(tmp_path):
    async def scenario(maker, transport):
        async with guest(transport) as a:
            with patch.object(TLSEngine, "run", side_effect=PermissionError(f"Access denied: {SECRET_PATH}")):
                r = await a.post("/agents/investigate", headers=csrf(a),
                                 json={"tls_experiment": "classical", "timeout_seconds": 30})
            assert r.status_code == 422
            text = r.text
            assert SECRET_PATH.replace("\\", "\\\\") not in text and "someone" not in text
            assert "PermissionError" not in text and "Access denied" not in text
            assert "execution failed" in r.json()["detail"]["reason"]

    run(tmp_path, scenario)


# ─── G-2: report rendering does not run on the event loop ────────────────────

def test_g2_pdf_and_html_rendering_run_in_worker_threads(tmp_path):
    threads = {}

    def fake_pdf(report, digest):
        threads["pdf"] = threading.get_ident()
        return b"%PDF-1.4 test"

    def fake_html(report, digest):
        threads["html"] = threading.get_ident()
        return "<html></html>"

    async def scenario(maker, transport):
        loop_thread = threading.get_ident()
        async with guest(transport) as a:
            evidence = (await a.post("/crypto/replay-demo", headers=csrf(a))).json()["audit_log_id"]
            report_id = (await a.post("/reports/generate", headers=csrf(a),
                                      json={"supplemental_audit_ids": [evidence]})).json()["report_id"]
            with patch.object(report_render, "render_pdf", side_effect=fake_pdf), \
                    patch.object(report_render, "render_html", side_effect=fake_html):
                pdf = await a.get(f"/reports/{report_id}/pdf")
                html = await a.get(f"/reports/{report_id}/html")
            assert pdf.status_code == 200 and pdf.content == b"%PDF-1.4 test"
            assert html.status_code == 200
        return loop_thread

    loop_thread = run(tmp_path, scenario)
    assert threads["pdf"] != loop_thread
    assert threads["html"] != loop_thread


def test_g2_pdf_rendering_does_not_block_other_visitors(tmp_path):
    started, release = threading.Event(), threading.Event()

    def slow_pdf(report, digest):
        started.set()
        release.wait(timeout=5)
        return b"%PDF-1.4 slow"

    async def scenario(maker, transport):
        async with guest(transport) as a, guest(transport) as b:
            evidence = (await a.post("/crypto/replay-demo", headers=csrf(a))).json()["audit_log_id"]
            report_id = (await a.post("/reports/generate", headers=csrf(a),
                                      json={"supplemental_audit_ids": [evidence]})).json()["report_id"]
            with patch.object(report_render, "render_pdf", side_effect=slow_pdf):
                pdf_task = asyncio.create_task(a.get(f"/reports/{report_id}/pdf"))
                for _ in range(500):
                    if started.is_set():
                        break
                    await asyncio.sleep(0.01)
                assert started.is_set(), "PDF rendering never started"
                # The PDF is still rendering; another visitor is served meanwhile.
                other = await asyncio.wait_for(b.get("/visitor/session"), timeout=2)
                assert other.status_code == 200
                assert not pdf_task.done()
                release.set()
                assert (await pdf_task).status_code == 200

    run(tmp_path, scenario)


# ─── G-3 / G-4: request-size enforcement on the real byte stream ─────────────

def raw_asgi(app, headers, chunks, method="POST", path="/crypto/aes", custom_receive=None):
    """Drive an ASGI app directly so Content-Length can lie about the body."""
    async def go():
        messages = [
            {"type": "http.request", "body": c, "more_body": i < len(chunks) - 1}
            for i, c in enumerate(chunks)
        ] or [{"type": "http.request", "body": b"", "more_body": False}]
        queue = iter(messages)
        sent = []

        async def receive():
            return next(queue, {"type": "http.disconnect"})

        async def send(message):
            sent.append(message)

        scope = {
            "type": "http", "method": method, "path": path, "root_path": "",
            "query_string": b"", "client": ("127.0.0.1", 50000),
            "headers": [(k.lower().encode("latin-1"), val.encode("latin-1")) for k, val in headers.items()],
        }
        await app(scope, custom_receive or receive, send)
        start = next((m for m in sent if m["type"] == "http.response.start"), None)
        body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
        return (start["status"] if start else None), body

    return asyncio.run(go())


def echo_app():
    seen = []

    async def app(scope, receive, send):
        body = b""
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                break
            body += message.get("body", b"")
            if not message.get("more_body"):
                break
        seen.append(body)
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": str(len(body)).encode()})

    return app, seen


def test_g3_understated_content_length_is_refused_before_the_app():
    inner, seen = echo_app()
    app = gm.GuestSecurityMiddleware(inner)
    with configured(local_cfg(max_body_bytes=2048)):
        status, body = raw_asgi(app, {"Content-Length": "10"}, [b"a" * 1500, b"b" * 1500])
    assert status == 413 and json.loads(body)["code"] == "BODY_TOO_LARGE"
    assert seen == []


def test_g3_unsized_chunked_body_over_limit_is_refused():
    inner, seen = echo_app()
    app = gm.GuestSecurityMiddleware(inner)
    with configured(local_cfg(max_body_bytes=2048)):
        status, _ = raw_asgi(app, {"Transfer-Encoding": "chunked"}, [b"x" * 1024] * 3)
    assert status == 413
    assert seen == []


def test_g3_bodies_within_the_limit_reach_the_app_intact():
    inner, seen = echo_app()
    app = gm.GuestSecurityMiddleware(inner)
    with configured(local_cfg(max_body_bytes=2048)):
        status, body = raw_asgi(app, {"Content-Length": "2000"}, [b"a" * 1000, b"b" * 1000])
    assert status == 200 and body == b"2000"
    assert seen == [b"a" * 1000 + b"b" * 1000]


def test_g3_public_mode_understated_length_returns_413_through_the_full_api(tmp_path):
    async def scenario(maker, transport):
        async with guest(transport) as a:
            cookies = "; ".join(f"{k}={val}" for k, val in a.cookies.items())
            headers = {"Origin": ORIGIN, "Cookie": cookies, "X-CSRF-Token": a.cookies.get(v.CSRF_COOKIE),
                       "Content-Type": "application/json", "Content-Length": "16"}
            return headers

    headers = run(tmp_path, scenario)
    with configured(public_cfg(max_body_bytes=2048)):
        status, body = raw_asgi(api_app, headers, [b'{"message": "', b"x" * 4000, b'"}'])
    assert status == 413 and json.loads(body)["code"] == "BODY_TOO_LARGE"


def test_g4_non_ascii_content_length_is_413_not_500():
    inner, seen = echo_app()
    app = gm.GuestSecurityMiddleware(inner)
    with configured(local_cfg()):
        for value in ("\u00b2", "1\u00b2", "-1", "12a", ""):
            status, _ = raw_asgi(app, {"Content-Length": value}, [b"x"])
            assert status == 413, value
    assert seen == []


def test_g3_content_length_with_too_many_digits_is_413():
    inner, seen = echo_app()
    app = gm.GuestSecurityMiddleware(inner)
    with configured(local_cfg()):
        status, _ = raw_asgi(app, {"Content-Length": "9" * 5000}, [b"x"])
        assert status == 413
        status, _ = raw_asgi(app, {"Content-Length": "0" * 13}, [b""])
        assert status == 413
    assert seen == []


def test_g3_empty_body_reaches_the_app():
    inner, seen = echo_app()
    app = gm.GuestSecurityMiddleware(inner)
    with configured(local_cfg()):
        status, body = raw_asgi(app, {"Content-Length": "0"}, [b""])
        assert status == 200 and body == b"0"
        status, body = raw_asgi(app, {}, [])
        assert status == 200 and body == b"0"
    assert seen == [b"", b""]


def test_g3_unsized_mutation_in_public_mode_is_411():
    inner, seen = echo_app()
    app = gm.GuestSecurityMiddleware(inner)
    with configured(public_cfg()):
        status, body = raw_asgi(app, {**signed_headers(), "Transfer-Encoding": "chunked"}, [b"{}"])
    assert status == 411 and json.loads(body)["code"] == "LENGTH_REQUIRED"
    assert seen == []


def test_g3_client_disconnect_during_body_read_gets_no_reply_and_holds_nothing():
    inner, seen = echo_app()
    app = gm.GuestSecurityMiddleware(inner)
    messages = iter([
        {"type": "http.request", "body": b"x" * 100, "more_body": True},
        {"type": "http.disconnect"},
    ])

    async def receive():
        return next(messages)

    with configured(public_cfg()):
        status, _ = raw_asgi(app, {**signed_headers(), "Content-Length": "1000"}, [],
                             path="/crypto/benchmark", custom_receive=receive)
        assert status is None
        assert seen == []
        assert app._limits.gate.active == 0 and not app._limits.gate.visitors


def test_g3_slow_upload_times_out_without_holding_a_concurrency_slot():
    inner, seen = echo_app()
    app = gm.GuestSecurityMiddleware(inner)

    async def stalled_receive():
        await asyncio.sleep(3600)

    with configured(public_cfg(max_concurrent_expensive=1)), \
            patch.object(gm, "BODY_READ_TIMEOUT_SECONDS", 0.1):
        status, body = raw_asgi(app, {**signed_headers(), "Content-Length": "500"}, [],
                                path="/crypto/benchmark", custom_receive=stalled_receive)
        assert status == 408 and json.loads(body)["code"] == "BODY_TIMEOUT"
        assert app._limits.gate.active == 0
        # The single slot is free for the next (well-behaved) visitor.
        status, _ = raw_asgi(app, {**signed_headers(), "Content-Length": "2"}, [b"{}"],
                             path="/crypto/benchmark")
        assert status == 200
    assert seen == [b"{}"]


def test_g3_oversized_body_on_expensive_route_never_takes_a_slot():
    inner, seen = echo_app()
    app = gm.GuestSecurityMiddleware(inner)
    headers = signed_headers()
    with configured(public_cfg(max_body_bytes=2048, max_concurrent_expensive=1)):
        status, _ = raw_asgi(app, {**headers, "Content-Length": "10"}, [b"a" * 3000],
                             path="/crypto/benchmark")
        assert status == 413
        assert app._limits.gate.active == 0
        # The same visitor is not left "busy".
        status, _ = raw_asgi(app, {**headers, "Content-Length": "2"}, [b"{}"], path="/crypto/benchmark")
        assert status == 200


# ─── G-8: investigation audit rows belong to the visitor who ran it ──────────

@contextmanager
def without_flush_hook():
    """Remove the before_flush ownership hook so only the explicit stamp in
    AuditService / add_audit can set owner_id (makes the G-8 tests fail if
    the explicit stamping is removed)."""
    from sqlalchemy import event
    from sqlalchemy.orm import Session as OrmSession
    from app.security.ownership import tag_new_rows

    event.remove(OrmSession, "before_flush", tag_new_rows)
    try:
        yield
    finally:
        event.listen(OrmSession, "before_flush", tag_new_rows)


def test_g8_investigation_audit_rows_are_owned_by_the_visitor(tmp_path):
    with without_flush_hook():
        _investigation_ownership_scenario(tmp_path)


def test_g8_investigation_audit_rows_are_owned_with_the_flush_hook_too(tmp_path):
    _investigation_ownership_scenario(tmp_path)


def _investigation_ownership_scenario(tmp_path):
    async def scenario(maker, transport):
        async with guest(transport) as a, guest(transport) as b:
            with patch.object(TLSEngine, "run", return_value=TLS_CONNECTED):
                r = await a.post("/agents/investigate", headers=csrf(a),
                                 json={"tls_experiment": "classical", "timeout_seconds": 60})
            assert r.status_code in (200, 422), r.text
            a_id = visitor_id(a)

            async with maker() as db:
                rows = (await db.execute(select(AuditLog))).scalars().all()
            types = {row.event_type for row in rows}
            assert {"INVESTIGATION_START", "TOOL_DISPATCH", "TLS_EVIDENCE_RECORDED"} <= types
            assert all(row.owner_id == a_id for row in rows), {
                row.event_type: row.owner_id for row in rows if row.owner_id != a_id
            }

            # Visible to the investigator, invisible to anyone else.
            mine = (await a.get("/audit/events", params={"limit": 200})).json()
            assert mine["count"] == len(rows)
            assert (await b.get("/audit/events")).json()["count"] == 0
            assert (await b.get("/audit/summary")).json()["total_events"] == 0

    run(tmp_path, scenario)


def test_g8_audit_service_stamps_the_current_visitor_explicitly(tmp_path):
    async def go():
        engine = create_async_engine(f"sqlite+aiosqlite:///{(tmp_path / 'stamp.db').as_posix()}")
        maker = async_sessionmaker(engine, expire_on_commit=False)
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        service = AuditService(maker)
        try:
            # Explicit stamp only (the flush hook is removed by the caller).
            token = v.current_visitor.set("visitor-explicit-0123456789abcdefghijklmn")
            try:
                inside = await service.record("TEST_EVENT", "tester", None, "SUCCESS")
            finally:
                v.current_visitor.reset(token)
            outside = await service.record("TEST_EVENT", "tester", None, "SUCCESS")
            async with maker() as db:
                return (await db.get(AuditLog, inside)).owner_id, (await db.get(AuditLog, outside)).owner_id
        finally:
            await engine.dispose()

    with without_flush_hook():
        inside_owner, outside_owner = asyncio.run(go())
    assert inside_owner == "visitor-explicit-0123456789abcdefghijklmn"
    assert outside_owner is None
