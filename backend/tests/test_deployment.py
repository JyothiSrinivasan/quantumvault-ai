"""
Step 35A - deployment foundation: OpenSSL discovery and capabilities,
UNSUPPORTED handling, lab PKI generation, container start, same-origin
routing, lifecycle, health and the deployment files themselves.

Run from the backend directory:
    .\\venv\\Scripts\\python.exe -m pytest tests/test_deployment.py -v

No real OpenSSL, network, Ollama or TLS subprocess is used: every
subprocess call is replaced by a fake, and each database test uses its own
temporary SQLite file.
"""

import asyncio
import importlib
import json
import re
import subprocess
import sys
from contextlib import ExitStack, contextmanager
from dataclasses import replace
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

import app.database as database
import app.services.audit_service as audit_module
from app.database import Base
from app.main import app as api_app
from app.models.db_models import AuditLog, RollbackConfiguration, Session, VerificationResult
from app.security import public_config
from app.security import visitor as v
from app.services import agent_orchestrator as orchestrator
from app.services import openssl_capabilities as ossl
from app.services.audit_service import AuditService
from app.services.tls_engine import TLSEngine, TLSUnsupportedError
from app.services.workflow_engine import LabUnsupportedError, WorkflowEngine
from scripts import generate_lab_pki as pki
from scripts import start_public


REPO = Path(__file__).resolve().parents[2]
SECRET = "qv-deploy-test-secret-0123456789-abcdefghijk"
ORIGIN = "https://quantumvault.example"

OLD_OPENSSL = ossl.evaluate("OpenSSL 3.0.13 30 Jan 2024", "", "", "/usr/bin/openssl")
PQC_OPENSSL = ossl.evaluate(
    "OpenSSL 3.5.1 1 Jul 2025",
    "{ 2.16.840.1.101.3.4.4.2, id-alg-ml-kem-768, ML-KEM-768, MLKEM768 } @ default\n X25519MLKEM768 @ default",
    "{ 2.16.840.1.101.3.4.3.18, id-ml-dsa-65, ML-DSA-65, MLDSA65 } @ default",
    "/usr/bin/openssl",
)


def public_cfg(**overrides):
    return replace(public_config.PublicConfig(
        public_mode=True, visitor_secret=SECRET, public_origin=ORIGIN,
        isolation_enabled=True, csrf_token_required=True, limits_enabled=True,
        docs_enabled=False, llm_enabled=False,
    ), **overrides)


def local_cfg(**overrides):
    return replace(public_config.PublicConfig(visitor_secret=SECRET), **overrides)


@contextmanager
def configured(cfg):
    previous = public_config.get_config()
    public_config.set_config(cfg)
    try:
        yield
    finally:
        public_config.set_config(previous)


@contextmanager
def capabilities(value):
    previous = TLSEngine._capabilities
    TLSEngine._capabilities = dict(value)
    try:
        yield
    finally:
        TLSEngine._capabilities = previous


def with_db(tmp_path, scenario, cfg=None, asgi_app=None):
    async def go():
        engine = create_async_engine(f"sqlite+aiosqlite:///{(tmp_path / 'deploy.db').as_posix()}")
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
                stack.enter_context(configured(cfg or local_cfg()))
                transport = httpx.ASGITransport(app=asgi_app or api_app)
                return await scenario(maker, transport)
        finally:
            await engine.dispose()

    return asyncio.run(go())


def completed(stdout, code=0):
    return subprocess.CompletedProcess(args=[], returncode=code, stdout=stdout.encode(), stderr=b"")


# ─── OpenSSL discovery ───────────────────────────────────────────────────────

def test_explicit_openssl_path_wins_everywhere():
    found = ossl.discover_openssl(
        env={"QUANTUMVAULT_OPENSSL": " /opt/openssl/bin/openssl "}, platform="linux",
        is_file=lambda p: False, which=lambda name: "/usr/bin/openssl",
    )
    assert found == "/opt/openssl/bin/openssl"


def test_windows_keeps_git_for_windows_openssl():
    found = ossl.discover_openssl(
        env={}, platform="win32",
        is_file=lambda p: p == ossl.WINDOWS_GIT_OPENSSL, which=lambda name: r"C:\other\openssl.exe",
    )
    assert found == ossl.WINDOWS_GIT_OPENSSL


def test_linux_uses_openssl_on_path_and_reports_missing():
    assert ossl.discover_openssl(env={}, platform="linux", is_file=lambda p: False,
                                 which=lambda name: "/usr/bin/openssl") == "/usr/bin/openssl"
    assert ossl.discover_openssl(env={}, platform="linux", is_file=lambda p: False,
                                 which=lambda name: None) == ""
    # Windows without Git's OpenSSL falls back to PATH.
    assert ossl.discover_openssl(env={}, platform="win32", is_file=lambda p: False,
                                 which=lambda name: r"C:\tools\openssl.exe") == r"C:\tools\openssl.exe"


# ─── Capability evaluation ───────────────────────────────────────────────────

def test_version_parsing_accepts_openssl_only():
    assert ossl.parse_version("OpenSSL 3.5.1 1 Jul 2025 (Library: OpenSSL 3.5.1 1 Jul 2025)") == (3, 5, 1)
    assert ossl.parse_version("OpenSSL 1.1.1w  11 Sep 2023") == (1, 1, 1)
    assert ossl.parse_version("LibreSSL 3.8.2") is None
    assert ossl.parse_version("") is None


def test_pqc_capabilities_require_version_and_listed_algorithms():
    assert PQC_OPENSSL["available"] and PQC_OPENSSL["version"] == "3.5.1"
    assert PQC_OPENSSL["tls13"] and PQC_OPENSSL["mlkem768"]
    assert PQC_OPENSSL["x25519mlkem768"] and PQC_OPENSSL["mldsa65"]

    assert OLD_OPENSSL["available"] and OLD_OPENSSL["tls13"]
    assert not OLD_OPENSSL["mlkem768"] and not OLD_OPENSSL["x25519mlkem768"] and not OLD_OPENSSL["mldsa65"]

    # A 3.5 build whose provider lacks ML-DSA is not treated as capable.
    no_mldsa = ossl.evaluate("OpenSSL 3.5.0 8 Apr 2025", "ML-KEM-768", "RSA ECDSA")
    assert no_mldsa["x25519mlkem768"] and not no_mldsa["mldsa65"]
    # Algorithm names on an older version are not trusted.
    assert not ossl.evaluate("OpenSSL 3.4.1 11 Feb 2025", "ML-KEM-768", "ML-DSA-65")["mlkem768"]


def test_probe_runs_fixed_read_only_commands_and_never_raises():
    calls = []

    def fake_run(command, **kwargs):
        calls.append((command, kwargs))
        if command[1] == "version":
            return completed("OpenSSL 3.5.1 1 Jul 2025")
        if command[2] == "-kem-algorithms":
            return completed("ML-KEM-768 @ default")
        return completed("ML-DSA-65 @ default")

    result = ossl.probe("/usr/bin/openssl", run=fake_run, is_file=lambda p: True)
    assert result["mldsa65"] and result["x25519mlkem768"]
    assert [c[0][1:] for c in calls] == [["version"], ["list", "-kem-algorithms"], ["list", "-signature-algorithms"]]
    assert all(c[1]["shell"] is False and c[1]["timeout"] == ossl.PROBE_TIMEOUT_SECONDS for c in calls)

    def broken(command, **kwargs):
        raise OSError("exec format error")

    assert ossl.probe("/usr/bin/openssl", run=broken, is_file=lambda p: True)["available"] is False
    assert ossl.probe("", run=fake_run)["available"] is False
    assert ossl.probe("/missing", run=fake_run, is_file=lambda p: False)["available"] is False


def test_requirement_gap_messages_are_fixed_and_specific():
    assert ossl.requirement_gap(PQC_OPENSSL, True, True) is None
    assert ossl.requirement_gap(OLD_OPENSSL) is None
    assert ossl.requirement_gap(OLD_OPENSSL, needs_hybrid=True) == ossl.NO_HYBRID
    assert ossl.requirement_gap(OLD_OPENSSL, needs_mldsa=True) == ossl.NO_MLDSA
    assert ossl.requirement_gap(ossl.evaluate("", "", "")) == ossl.UNAVAILABLE
    assert ossl.requirement_gap(ossl.evaluate("OpenSSL 1.1.0l 10 Sep 2019", "", "")) == ossl.NO_TLS13
    assert {ossl.NO_HYBRID, ossl.NO_MLDSA, ossl.UNAVAILABLE, ossl.NO_TLS13} == set(ossl.SAFE_MESSAGES)


def test_capability_cli_fails_the_build_without_pqc(capsys):
    with patch.object(ossl, "discover_openssl", return_value="/usr/bin/openssl"), \
            patch.object(ossl, "probe", return_value=OLD_OPENSSL):
        assert ossl.main(["--require-pqc"]) == 1
    with patch.object(ossl, "discover_openssl", return_value="/usr/bin/openssl"), \
            patch.object(ossl, "probe", return_value=PQC_OPENSSL):
        assert ossl.main(["--require-pqc"]) == 0
    assert '"mldsa65": true' in capsys.readouterr().out


# ─── UNSUPPORTED is never a security rejection ───────────────────────────────

def test_engine_marks_pqc_experiments_unsupported_on_old_openssl():
    with capabilities(OLD_OPENSSL):
        for experiment in ("hybrid", "hostname_mismatch", "untrusted_ca", "group_mismatch", "signature_mismatch"):
            assert TLSEngine.unsupported_reason(experiment, "rsa") == ossl.NO_HYBRID, experiment
        assert TLSEngine.unsupported_reason("classical", "rsa") is None
        assert TLSEngine.unsupported_reason("classical", "ecdsa_p256") is None
        assert TLSEngine.unsupported_reason("classical", "mldsa65") == ossl.NO_MLDSA
    with capabilities(PQC_OPENSSL):
        for experiment in TLSEngine.EXPERIMENTS:
            for profile in TLSEngine.AUTHENTICATION_PROFILES:
                assert TLSEngine.unsupported_reason(experiment, profile) is None


def test_engine_refuses_before_any_subprocess_and_releases_the_lock():
    with capabilities(OLD_OPENSSL), \
            patch("app.services.tls_engine.subprocess.Popen", side_effect=AssertionError("started")), \
            patch("app.services.tls_engine.subprocess.run", side_effect=AssertionError("started")):
        with pytest.raises(TLSUnsupportedError) as raised:
            TLSEngine.run("group_mismatch", "rsa")
    assert str(raised.value) == ossl.NO_HYBRID
    assert isinstance(raised.value, RuntimeError)
    assert TLSEngine.LOCK.acquire(blocking=False)
    TLSEngine.LOCK.release()


def test_failed_capability_probe_is_not_cached():
    failed = ossl.evaluate("", "", "")
    previous = TLSEngine._capabilities
    TLSEngine._capabilities = None
    try:
        with patch.object(ossl, "probe", side_effect=[failed, PQC_OPENSSL]) as probed:
            assert TLSEngine.unsupported_reason("hybrid") == ossl.UNAVAILABLE
            # A transient failure is retried on the next request...
            assert TLSEngine.unsupported_reason("hybrid") is None
            # ...and a successful probe is cached.
            assert TLSEngine.unsupported_reason("hybrid") is None
        assert probed.call_count == 2
    finally:
        TLSEngine._capabilities = previous


def test_partial_probe_on_a_pqc_version_is_rechecked_not_cached():
    # `openssl version` answered 3.5, but the algorithm lists timed out (empty).
    partial = ossl.evaluate("OpenSSL 3.5.1 1 Jul 2025", "", "")
    assert ossl.is_conclusive(partial) is False
    assert ossl.is_conclusive(PQC_OPENSSL) is True
    assert ossl.is_conclusive(OLD_OPENSSL) is True            # genuinely pre-3.5: stable answer
    assert ossl.is_conclusive(ossl.evaluate("", "", "")) is False

    previous = TLSEngine._capabilities
    TLSEngine._capabilities = None
    try:
        with patch.object(ossl, "probe", side_effect=[partial, PQC_OPENSSL]) as probed:
            assert TLSEngine.unsupported_reason("hybrid") == ossl.NO_HYBRID
            assert TLSEngine.unsupported_reason("hybrid") is None
            assert TLSEngine.unsupported_reason("hybrid") is None
        assert probed.call_count == 2
    finally:
        TLSEngine._capabilities = previous


def test_tls_endpoint_reports_unsupported_and_records_nothing(tmp_path):
    async def scenario(maker, transport):
        async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as c:
            with capabilities(OLD_OPENSSL):
                r = await c.post("/crypto/tls/experiment", json={"experiment": "group_mismatch"})
            assert r.status_code == 503
            detail = r.json()["detail"]
            assert detail["outcome"] == "UNSUPPORTED"
            assert detail["reason"] == ossl.NO_HYBRID
            assert "GROUP_MISMATCH" not in r.text and "test_passed" not in r.text
        async with maker() as db:
            count = await db.scalar(
                select(func.count()).select_from(AuditLog).where(AuditLog.event_type == "TLS_SECURITY_EXPERIMENT")
            )
        assert count == 0

    with_db(tmp_path, scenario)


def test_migration_preflight_stops_before_any_state_change(tmp_path):
    async def scenario(maker, transport):
        async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as c:
            sid = (await c.post("/workflow/sessions")).json()["session_id"]
            with capabilities(OLD_OPENSSL):
                r = await c.post(f"/workflow/sessions/{sid}/verify")
            assert r.status_code == 503
            detail = r.json()["detail"]
            assert detail["outcome"] == "UNSUPPORTED" and detail["migration_executed"] is False
            assert detail["reason"] == ossl.NO_HYBRID
        async with maker() as db:
            assert (await db.get(Session, sid)).current_phase == "DISCOVER"
            assert (await db.execute(select(RollbackConfiguration))).scalars().all() == []
            assert (await db.execute(select(VerificationResult))).scalars().all() == []
            types = {row.event_type for row in (await db.execute(select(AuditLog))).scalars().all()}
            assert types == {"WORKFLOW_SESSION_CREATED"}

    with_db(tmp_path, scenario)


def test_unsupported_server_keeps_a_recorded_approval_valid_and_unused(tmp_path):
    from app.models.db_models import ApprovalRecord, LabConfiguration

    async def scenario(maker, transport):
        sid, approval_id = "11111111-1111-4111-8111-111111111111", "approval-1"
        async with maker() as db:
            db.add(Session(session_id=sid, actor="local_lab_operator", current_phase="APPROVE",
                           created_at="2026-01-01T00:00:00+00:00"))
            await db.flush()
            db.add(LabConfiguration(session_id=sid, updated_at="2026-01-01T00:00:00+00:00"))
            db.add(ApprovalRecord(approval_id=approval_id, session_id=sid, action_item_id="migrate-to-hybrid",
                                  actor="local_lab_operator", decision="APPROVED",
                                  config_state_hash="a" * 64, timestamp="2026-01-01T00:00:01+00:00"))
            await db.commit()

        async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as c:
            with capabilities(OLD_OPENSSL):
                r = await c.post(f"/workflow/sessions/{sid}/verify")
            assert r.status_code == 503 and r.json()["detail"]["migration_executed"] is False

        async with maker() as db:
            approval = await db.get(ApprovalRecord, approval_id)
            assert approval.decision == "APPROVED" and approval.config_state_hash == "a" * 64
            assert (await db.get(Session, sid)).current_phase == "APPROVE"
            assert (await db.execute(select(RollbackConfiguration))).scalars().all() == []
            assert (await db.execute(select(VerificationResult))).scalars().all() == []
            assert (await db.execute(select(AuditLog))).scalars().all() == []

    with_db(tmp_path, scenario)


def test_migration_preflight_raises_typed_error():
    with capabilities(OLD_OPENSSL):
        with pytest.raises(LabUnsupportedError):
            asyncio.run(WorkflowEngine.execute_migration("00000000-0000-0000-0000-000000000000"))


def test_unsupported_reasons_pass_through_agent_tool_errors():
    assert orchestrator._safe_tool_error("read_tls_evidence", TLSUnsupportedError(ossl.NO_HYBRID)) == \
        f"Tool 'read_tls_evidence' execution failed: {ossl.NO_HYBRID}"


# ─── Lab PKI generation ──────────────────────────────────────────────────────

def test_pki_commands_per_profile(tmp_path):
    for profile_id in pki.PROFILES:
        ca, csr, sign, verify = pki.build_commands("openssl", profile_id, tmp_path, days=30, serial="0x01")
        for command in (ca, csr, sign, verify):
            assert isinstance(command, list) and all(isinstance(part, str) for part in command)
        assert ca[1:3] == ["req", "-x509"] and "local test only" in " ".join(ca)
        # Self-contained config: the system openssl.cnf is never consulted.
        assert ca[ca.index("-config") + 1] == str(tmp_path / "lab.cnf")
        assert ca[ca.index("-extensions") + 1] == "lab_ca"
        assert csr[csr.index("-config") + 1] == str(tmp_path / "lab.cnf")
        assert "-addext" not in ca
        assert csr[csr.index("-subj") + 1] == "/CN=localhost"
        assert sign[1:3] == ["x509", "-req"] and sign[sign.index("-set_serial") + 1] == "0x01"
        assert verify[1] == "verify"

    rsa = pki.build_commands("openssl", "rsa", tmp_path)
    assert "rsa:2048" in rsa[0] and "-sha256" in rsa[0] and "-sha256" in rsa[2]
    ecdsa = pki.build_commands("openssl", "ecdsa_p256", tmp_path)
    assert "ec_paramgen_curve:P-256" in ecdsa[0] and "-sha256" in ecdsa[2]
    mldsa = pki.build_commands("openssl", "mldsa65", tmp_path)
    assert "ML-DSA-65" in mldsa[0] and "-sha256" not in mldsa[0] + mldsa[2]

    assert "[lab_ca]" in pki.LAB_OPENSSL_CONFIG
    assert "basicConstraints = critical,CA:TRUE" in pki.LAB_OPENSSL_CONFIG
    assert "keyUsage = critical,keyCertSign,cRLSign" in pki.LAB_OPENSSL_CONFIG
    assert "subjectAltName=DNS:localhost" in pki.SERVER_EXTENSIONS
    assert "CA:FALSE" in pki.SERVER_EXTENSIONS and "serverAuth" in pki.SERVER_EXTENSIONS


def fake_openssl(calls):
    """Writes placeholder files where OpenSSL would; never creates key material."""
    def run(command):
        calls.append(command)
        for flag in ("-keyout", "-out"):
            if flag in command:
                Path(command[command.index(flag) + 1]).write_text(f"placeholder {flag}", encoding="ascii")
    return run


def pki_env(tmp_path):
    return {
        "QUANTUMVAULT_TLS_LAB_DIR": str(tmp_path / "tls_lab"),
        "QUANTUMVAULT_PKI_LAB_DIR": str(tmp_path / "pki_lab"),
    }


def test_pki_generation_writes_only_lab_files_and_discards_the_ca_key(tmp_path):
    calls = []
    results = pki.generate(force=True, env=pki_env(tmp_path), openssl="openssl",
                           capabilities=PQC_OPENSSL, run=fake_openssl(calls), out=lambda *_: None)
    assert set(results) == {"rsa", "ecdsa_p256", "mldsa65"}
    assert all(status.startswith("GENERATED") for status in results.values())
    for target in (tmp_path / "tls_lab", tmp_path / "pki_lab" / "ecdsa_p256", tmp_path / "pki_lab" / "mldsa65"):
        assert sorted(p.name for p in target.iterdir()) == ["ca.crt", "server.crt", "server.key"]
    assert len(calls) == 12
    # No trust-store installation anywhere.
    source = Path(pki.__file__).read_text(encoding="utf-8")
    for forbidden in ("update-ca-certificates", "certutil", "trust anchor", "/etc/ssl", "security add-trusted-cert"):
        assert forbidden not in source


def test_pki_generation_keeps_existing_files_without_force(tmp_path):
    env = pki_env(tmp_path)
    existing = tmp_path / "tls_lab"
    existing.mkdir()
    for name in pki.LAB_FILES:
        (existing / name).write_text("owner's existing lab file", encoding="ascii")
    calls = []
    results = pki.generate(env=env, openssl="openssl", capabilities=PQC_OPENSSL,
                           run=fake_openssl(calls), out=lambda *_: None)
    assert results["rsa"].startswith("KEPT")
    assert (existing / "server.key").read_text(encoding="ascii") == "owner's existing lab file"
    assert all(str(existing) not in " ".join(command) for command in calls)


def test_pki_generation_skips_mldsa_without_support_and_fails_without_openssl(tmp_path):
    calls = []
    results = pki.generate(force=True, env=pki_env(tmp_path), openssl="openssl",
                           capabilities=OLD_OPENSSL, run=fake_openssl(calls), out=lambda *_: None)
    assert results["mldsa65"].startswith("UNSUPPORTED")
    assert not (tmp_path / "pki_lab" / "mldsa65" / "server.key").exists()
    with pytest.raises(pki.PKIError):
        pki.generate(env=pki_env(tmp_path), openssl="", capabilities=ossl.evaluate("", "", ""),
                     run=fake_openssl([]), out=lambda *_: None)


def test_pki_failure_removes_temporary_ca_key(tmp_path):
    def failing(command):
        fake_openssl([])(command)
        if command[1] == "x509":
            raise pki.PKIError("OpenSSL 'x509' failed: test")

    target = tmp_path / "tls_lab"
    with pytest.raises(pki.PKIError):
        pki.generate_profile("openssl", "rsa", target, run=failing)
    assert list(target.iterdir()) == []


# ─── Container start ─────────────────────────────────────────────────────────

def start_env(monkeypatch, tmp_path, **values):
    base = {"PUBLIC_MODE": "true", "VISITOR_SECRET": SECRET, "PUBLIC_ORIGIN": ORIGIN,
            "QV_DATA_DIR": str(tmp_path / "data"), "PORT": "10000"}
    base.update(values)
    # prepare() sets an owner-only umask for the container; keep the test
    # process's umask unchanged.
    monkeypatch.setattr(start_public.os, "umask", lambda mask: 0)
    for key, value in base.items():
        if value is None:
            monkeypatch.delenv(key, raising=False)
        else:
            monkeypatch.setenv(key, value)


def test_start_public_builds_a_single_worker_uvicorn_command(monkeypatch, tmp_path):
    start_env(monkeypatch, tmp_path)
    with patch.object(ossl, "probe", return_value=PQC_OPENSSL), \
            patch.object(pki, "generate", return_value={}) as generated:
        command = start_public.prepare(out=lambda *_: None)
    assert generated.call_args.kwargs["force"] is True
    assert command[1:4] == ["-m", "uvicorn", "app.public_app:app"]
    assert command[command.index("--port") + 1] == "10000"
    assert command[command.index("--workers") + 1] == "1"
    assert "--proxy-headers" in command and "--no-server-header" in command
    assert (tmp_path / "data").is_dir()


@pytest.mark.parametrize("values", [
    {"VISITOR_SECRET": None},
    {"PUBLIC_ORIGIN": "http://insecure.example"},
    {"PUBLIC_MODE": "false"},
    {"PORT": "not-a-port"},
])
def test_start_public_fails_closed_on_bad_configuration(monkeypatch, tmp_path, values):
    start_env(monkeypatch, tmp_path, **values)
    with patch.object(ossl, "probe", return_value=PQC_OPENSSL), patch.object(pki, "generate", return_value={}):
        with pytest.raises(SystemExit):
            start_public.prepare(out=lambda *_: None)


def test_start_public_refuses_without_pqc_openssl(monkeypatch, tmp_path):
    start_env(monkeypatch, tmp_path)
    with patch.object(ossl, "probe", return_value=OLD_OPENSSL), \
            patch.object(pki, "generate", side_effect=AssertionError("must not generate")):
        with pytest.raises(SystemExit) as stopped:
            start_public.prepare(out=lambda *_: None)
    assert "OpenSSL 3.5" in str(stopped.value)


# ─── Same-origin composition, lifecycle and health ───────────────────────────

@pytest.fixture
def public_app_module(monkeypatch, tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets" / "dashboard").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><div id=root></div>", encoding="utf-8")
    (dist / "assets" / "index-AbCd1234.js").write_text("console.log(1)", encoding="utf-8")
    (dist / "assets" / "dashboard" / "hero.webp").write_bytes(b"RIFF")
    monkeypatch.setenv("FRONTEND_DIST", str(dist))
    sys.modules.pop("app.public_app", None)
    with configured(public_cfg()):
        module = importlib.import_module("app.public_app")
    yield module
    sys.modules.pop("app.public_app", None)


def test_spa_routes_api_routes_and_assets_do_not_collide(tmp_path, public_app_module):
    async def scenario(maker, transport):
        async with httpx.AsyncClient(transport=transport, base_url="https://testserver",
                                     headers={"Origin": ORIGIN}) as c:
            for page in ("/", "/reports", "/agents", "/experience", "/migration", "/tls-lab", "/hndl"):
                r = await c.get(page)
                assert r.status_code == 200 and "id=root" in r.text, page
                assert r.headers["cache-control"] == "no-cache", page
                assert r.headers["x-content-type-options"] == "nosniff"

            reports = await c.get("/api/reports")
            assert reports.status_code == 200 and reports.json()["status"] == "SUCCESS"
            agents = await c.get("/api/agents/experiments")
            assert agents.status_code == 200 and "experiments" in agents.json()

            missing_api = await c.get("/api/does-not-exist")
            assert missing_api.status_code == 404 and "id=root" not in missing_api.text

            bundle = await c.get("/assets/index-AbCd1234.js")
            assert bundle.status_code == 200 and "immutable" in bundle.headers["cache-control"]
            art = await c.get("/assets/dashboard/hero.webp")
            assert art.status_code == 200 and art.headers["cache-control"] == "public, max-age=3600"
            assert (await c.get("/assets/missing.js")).status_code == 404

            # The outer composition exposes no docs of its own (the SPA owns "/docs").
            assert (await c.get("/openapi.json")).status_code == 404

    with_db(tmp_path, scenario, cfg=public_cfg(), asgi_app=public_app_module.app)


def test_public_api_responses_are_never_cacheable(tmp_path, public_app_module):
    async def scenario(maker, transport):
        async with httpx.AsyncClient(transport=transport, base_url="https://testserver",
                                     headers={"Origin": ORIGIN}) as c:
            for path in ("/api/reports", "/api/audit/summary", "/api/visitor/session", "/api/agents/experiments"):
                r = await c.get(path)
                assert r.status_code == 200, path
                assert r.headers["cache-control"] == "no-store", path
                assert "cookie" in r.headers.get("vary", "").lower(), path
            # Exactly one Cache-Control header (routes that set their own are not duplicated).
            r = await c.get("/api/reports")
            assert r.headers.get_list("cache-control") == ["no-store"]

    with_db(tmp_path, scenario, cfg=public_cfg(), asgi_app=public_app_module.app)


def test_local_api_cache_behaviour_is_unchanged(tmp_path):
    async def scenario(maker, transport):
        async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as c:
            r = await c.get("/audit/summary")
        assert "vary" not in r.headers or "cookie" not in r.headers["vary"].lower()
        assert r.headers.get("cache-control") != "no-store"

    with_db(tmp_path, scenario, cfg=local_cfg())


def test_healthz_is_minimal(tmp_path, public_app_module):
    async def scenario(maker, transport):
        async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as c:
            r = await c.get("/healthz")
            assert r.status_code == 200 and r.json() == {"status": "ok"}
            assert "set-cookie" not in r.headers

    with_db(tmp_path, scenario, cfg=public_cfg(), asgi_app=public_app_module.app)


def test_public_lifespan_initialises_and_shuts_down_without_ollama(tmp_path, public_app_module):
    async def go():
        engine = create_async_engine(f"sqlite+aiosqlite:///{(tmp_path / 'life.db').as_posix()}")
        previous_service = audit_module.audit_service
        try:
            with configured(public_cfg()), \
                    patch.object(database, "engine", engine), \
                    patch("app.main.get_ollama_probe", side_effect=AssertionError("Ollama probed")):
                app = public_app_module.app
                async with app.router.lifespan_context(app):
                    assert audit_module.audit_service is not None
                    async with engine.connect() as conn:
                        tables = await conn.run_sync(lambda c: set(c.dialect.get_table_names(c)))
                    assert {"sessions", "audit_log", "security_reports"} <= tables
                    assert api_app.state.ollama_available is False
        finally:
            audit_module.audit_service = previous_service
            await engine.dispose()

    asyncio.run(go())


def test_lifespan_refuses_invalid_public_configuration(public_app_module):
    async def go():
        with configured(public_cfg(visitor_secret="short")):
            app = public_app_module.app
            async with app.router.lifespan_context(app):
                pass

    with pytest.raises(public_config.PublicConfigError):
        asyncio.run(go())


def test_health_reports_disabled_model_without_probing(tmp_path):
    async def scenario(maker, transport):
        async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as c:
            with patch("app.main.get_ollama_probe", side_effect=AssertionError("Ollama probed")):
                r = await c.get("/health")
        body = r.json()
        assert r.status_code == 200 and body["status"] == "ok"
        assert body["ollama"]["state"] == "DISABLED"
        assert body["ollama"]["reachable"] is False and body["ollama_available"] is False
        assert body["ollama"]["inference_verified"] is False

    with_db(tmp_path, scenario, cfg=public_cfg())


def test_local_health_still_probes_ollama(tmp_path):
    probe = AsyncMock()
    probe.status.return_value = {"reachable": True, "model": "llama3:latest", "model_available": True,
                                 "state": "MODEL_INSTALLED", "inference_verified": False}

    async def scenario(maker, transport):
        async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as c:
            with patch("app.main.get_ollama_probe", return_value=probe):
                r = await c.get("/health")
        assert r.json()["ollama"]["state"] == "MODEL_INSTALLED"
        probe.status.assert_awaited()

    with_db(tmp_path, scenario, cfg=local_cfg())


def test_guest_session_discloses_temporary_public_storage(tmp_path):
    async def scenario(maker, transport):
        async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as c:
            return (await c.get("/visitor/session")).json()

    public = with_db(tmp_path, scenario, cfg=public_cfg())
    assert public["public_deployment"] is True and public["evidence_may_reset"] is True
    assert public["live_model_enabled"] is False
    local = with_db(tmp_path, scenario, cfg=local_cfg())
    assert local["public_deployment"] is False and local["evidence_may_reset"] is False


def test_plain_http_origin_only_for_loopback_docker_tests():
    for origin in ("http://localhost:10000", "http://127.0.0.1:10000", "https://quantumvault-ai.onrender.com"):
        assert public_config.config_error(public_cfg(public_origin=origin)) is None, origin
    for origin in ("http://quantumvault-ai.onrender.com", "http://localhost.evil.example",
                   "http://192.168.1.5:10000", "http://localhost:10000/app", "ftp://localhost",
                   "http://localhost@evil.example", "http://evil@localhost:10000",
                   "https://user:pass@quantumvault.example", "http://localhost.:10000",
                   "http://[::1]:10000", "http://localhost:notaport", "https://quantumvault.example/"):
        assert public_config.config_error(public_cfg(public_origin=origin)), origin


# ─── Deployment files ────────────────────────────────────────────────────────

def read(path):
    return (REPO / path).read_text(encoding="utf-8")


def test_dockerfile_is_multi_stage_non_root_and_pqc_checked():
    dockerfile = read("Dockerfile")
    assert "npm ci" in dockerfile and "ENV VITE_BACKEND_URL=/api" in dockerfile
    assert "slim-trixie" in dockerfile
    assert "python -m app.services.openssl_capabilities --require-pqc" in dockerfile
    assert re.search(r"^USER quantumvault$", dockerfile, re.M)
    assert dockerfile.index("USER quantumvault") < dockerfile.index('CMD ["python", "-m", "scripts.start_public"]')
    assert "HEALTHCHECK" in dockerfile and "/healthz" in dockerfile
    # Build-time smoke tests: imports and PKI generation, keys removed in the same RUN.
    assert 'python -c "import app.main' in dockerfile
    smoke = dockerfile[dockerfile.index("python -m scripts.generate_lab_pki --force"):]
    assert "rm -rf /tmp/pki-smoke" in smoke.split("\n\n")[0]
    assert len(re.findall(r"^FROM ", dockerfile, re.M)) == 2
    # Never copies the whole tree, lab PKI, tests or secrets.
    copies = [line for line in dockerfile.splitlines() if line.startswith("COPY ")]
    assert copies, "expected COPY instructions"
    for line in copies:
        for forbidden in ("COPY . ", "tls_lab", "pki_lab", "tests", ".env", ".db", ".key"):
            assert forbidden not in line, (forbidden, line)
    assert not re.search(r"VISITOR_SECRET\s*=", dockerfile)
    assert not re.search(r"PUBLIC_ORIGIN\s*=", dockerfile)


def test_dockerignore_excludes_secrets_keys_databases_and_dependencies():
    lines = [line.strip() for line in read(".dockerignore").splitlines()
             if line.strip() and not line.strip().startswith("#")]
    assert lines[0] == "**"
    required = ["**/.env", "**/.env.*", "**/*.key", "**/*.pem", "**/*.crt", "**/tls_lab", "**/pki_lab",
                "**/*.db", "**/*.sqlite", "**/node_modules", "**/venv", "**/.venv", "**/__pycache__",
                "backend/tests"]
    last_include = max(i for i, line in enumerate(lines) if line.startswith("!"))
    for pattern in required:
        assert pattern in lines, pattern
        assert lines.index(pattern) > last_include, f"{pattern} must come after the includes"


def test_render_blueprint_is_free_manual_and_fallback_only():
    blueprint = read("render.yaml")
    assert "plan: free" in blueprint and not re.search(r"plan:\s*(starter|standard|pro)", blueprint)
    assert "runtime: docker" in blueprint and "autoDeploy: false" in blueprint
    assert "healthCheckPath: /healthz" in blueprint
    assert re.search(r"key: LLM_ENABLED\s+value: \"false\"", blueprint)
    assert re.search(r"key: PUBLIC_MODE\s+value: \"true\"", blueprint)
    assert re.search(r"key: VISITOR_SECRET\s+generateValue: true", blueprint)
    assert re.search(r"key: PUBLIC_ORIGIN\s+sync: false", blueprint)
    assert "databases:" not in blueprint and "disk:" not in blueprint


def test_runtime_requirements_exclude_test_tools_and_pin_cryptography():
    requirements = read("backend/requirements-runtime.txt")
    assert "cryptography==50.0.2" in requirements
    for tool in ("pytest", "hypothesis", "pytest-cov"):
        assert not re.search(rf"^{tool}\b", requirements, re.M), tool
    for line in requirements.splitlines():
        if line and not line.startswith("#") and "==" not in line:
            assert "<" in line, f"unbounded dependency: {line}"


def test_cache_control_accepts_os_normalised_paths_from_staticfiles(public_app_module):
    # Regression (Step 35A.1): StaticFiles passes os.path.normpath() output,
    # which uses backslashes on Windows; the rules must still apply.
    cache_control = public_app_module.cache_control
    assert cache_control("assets\\index-AbCd1234.js") == "public, max-age=31536000, immutable"
    assert cache_control("assets\\dashboard\\hero-poster-2560.avif") == "public, max-age=3600"
    assert cache_control("assets\\dashboard\\hero-abcdefgh.webp") == "public, max-age=3600"
    assert cache_control("reports") == "no-cache"


def test_cache_control_matches_real_vite_hashed_names_only(public_app_module):
    cache_control = public_app_module.cache_control
    immutable = "public, max-age=31536000, immutable"
    # Vite: assets/[name]-[hash].ext, hash in base64url (mixed case, digits, '-' and '_').
    for name in ("assets/index-AbCd1234.js", "assets/vendor-three-D8xK_1aZ.js",
                 "assets/index-B3_x-9Qa.css", "assets/ExperiencePage-Zq9_Tt0P.js",
                 "assets/chunk-0123abcd.mjs"):
        assert cache_control(name) == immutable, name
    # Not versioned: public/ artwork in subdirectories, unhashed or short-suffix names.
    for name in ("assets/dashboard/hero-poster-2560.avif", "assets/dashboard/section-agents-2400.webp",
                 "assets/dashboard/hero-abcdefgh.webp", "assets/dashboard/manifest.json",
                 "assets/index.js", "assets/app-1234567.js", "assets/narration/README.md",
                 "_redirects.txt", "favicon.ico"):
        assert cache_control(name) == "public, max-age=3600", name


def test_cache_control_rules(public_app_module):
    cache_control = public_app_module.cache_control
    assert cache_control("") == "no-cache" and cache_control(".") == "no-cache"
    assert cache_control("index.html") == "no-cache" and cache_control("reports") == "no-cache"
    assert cache_control("assets/index-AbCd1234.js") == "public, max-age=31536000, immutable"
    assert cache_control("assets/dashboard/hero-poster-2560.avif") == "public, max-age=3600"
