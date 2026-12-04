"""
Step 37 - Performance Analyst prerequisite, honest execution modes and
report provenance.

Run from the backend directory:
    .\\venv\\Scripts\\python.exe -m pytest tests/test_step37_corrections.py -v

Each database test uses its own temporary SQLite file. TLS is mocked, no
model is called (LLM_ENABLED=false in every test configuration).
"""

import asyncio
import json
import sys
from contextlib import ExitStack, contextmanager
from dataclasses import replace
from unittest.mock import patch
from uuid import uuid4

import httpx
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

import app.database as database
import app.services.audit_service as audit_module
from app.database import Base
from app.main import app as api_app
from app.models.db_models import BenchmarkRun
from app.security import public_config
from app.security import visitor as v
from app.services import agent_orchestrator as orch
from app.services import report_generator as rg
from app.services.audit_service import AuditService
from app.services.tls_engine import TLSEngine


SECRET = "qv-step37-test-secret-0123456789-abcdefghij"
ORIGIN = "https://quantumvault.example"

TLS_CONNECTED = {
    "status": "SUCCESS", "mode": "LIVE_LOCAL_TLS_EXPERIMENT", "experiment": "classical",
    "authentication_profile": "rsa", "authentication_algorithm": "RSA-2048",
    "configured_authentication_type": "CLASSICAL",
    "server_signature_algorithm": "rsa_pss_rsae_sha256", "client_signature_algorithm": "rsa_pss_rsae_sha256",
    "certificate_sizes_bytes": {"root_ca_pem": 1000, "server_certificate_pem": 1000},
    "test_passed": True, "expected_outcome": "CONNECTED", "actual_outcome": "CONNECTED",
    "server_group": "X25519", "client_group": "X25519", "expected_hostname": "localhost",
    "trusted_ca_configured": True, "exit_code": 0, "connection_execution_ms": 12.5,
    "server_diagnostics": [], "created_at": "2026-01-01T00:00:00+00:00",
    "measurement_note": "test", "security_note": "test",
    "evidence": {
        "protocol": "TLSv1.3", "negotiated_group": "X25519", "cipher_suite": "TLS_AES_256_GCM_SHA384",
        "signature_algorithm": "rsa_pss_rsae_sha256", "verified_peername": "localhost",
        "certificate_verified": True, "http_status": 200,
    },
}


def local_cfg(**overrides):
    return replace(public_config.PublicConfig(visitor_secret=SECRET, llm_enabled=False), **overrides)


def public_cfg(**overrides):
    return replace(public_config.PublicConfig(
        public_mode=True, visitor_secret=SECRET, public_origin=ORIGIN, isolation_enabled=True,
        csrf_token_required=True, limits_enabled=True, docs_enabled=False, llm_enabled=False,
    ), **overrides)


@contextmanager
def configured(cfg):
    previous = public_config.get_config()
    public_config.set_config(cfg)
    try:
        yield
    finally:
        public_config.set_config(previous)


def with_db(tmp_path, scenario, cfg=None):
    async def go():
        engine = create_async_engine(f"sqlite+aiosqlite:///{(tmp_path / 's37.db').as_posix()}")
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
                return await scenario(maker, httpx.ASGITransport(app=api_app))
        finally:
            await engine.dispose()

    return asyncio.run(go())


def run_record(algorithm, mean, payload=1024, iterations=100, verified=None, status="SUCCESS"):
    verified = iterations if verified is None else verified
    return {
        "run_id": f"run-{algorithm}-{uuid4().hex[:6]}", "audit_log_id": str(uuid4()),
        "algorithm_id": algorithm, "algorithm": algorithm, "payload_bytes": payload,
        "iterations": iterations, "verified_iterations": verified, "status": status,
        "measurement_note": "test",
        "measurements": {"total_experiment": {
            "mean_ms": mean, "median_ms": mean, "std_ms": 0.1, "p95_ms": mean + 0.2,
            "min_ms": mean - 0.05, "max_ms": mean + 0.3, "iterations": iterations,
        }},
    }


def complete_set(**kwargs):
    return [run_record("x25519", 1.0, **kwargs), run_record("mlkem", 3.0, **kwargs), run_record("hybrid", 4.0, **kwargs)]


async def seed_runs(maker, runs, owner=None):
    async with maker() as db:
        for i, r in enumerate(runs):
            db.add(BenchmarkRun(
                run_id=r["run_id"], algorithm=r["algorithm_id"], iterations=r["iterations"],
                payload_bytes=r["payload_bytes"], verified_iterations=r["verified_iterations"],
                result_json=json.dumps(r), audit_log_id=r["audit_log_id"],
                created_at=f"2026-01-01T00:00:{i:02d}+00:00", owner_id=owner,
            ))
        await db.commit()


# ─── Readiness: the Performance Analyst's own selection policy ───────────────

def test_first_time_visitor_has_no_benchmark_evidence():
    view = orch.benchmark_readiness([])
    assert view["ready"] is False and view["runs"] == [] and view["parameters"] is None
    assert view["missing_at_default"] == ["hybrid", "mlkem", "x25519"]
    assert "No complete compatible benchmark set" in view["reason"]


def test_complete_compatible_set_is_ready_with_evidence_references():
    runs = complete_set()
    view = orch.benchmark_readiness(runs)
    assert view["ready"] is True
    assert view["parameters"] == {"payload_bytes": 1024, "iterations": 100}
    by_alg = {r["algorithm"]: r for r in view["runs"]}
    assert set(by_alg) == {"x25519", "mlkem", "hybrid"}
    assert by_alg["mlkem"]["run_id"] == runs[1]["run_id"]
    assert by_alg["hybrid"]["audit_log_id"] == runs[2]["audit_log_id"]
    assert by_alg["x25519"]["verification_rate_pct"] == 100.0
    # Same answer as the orchestrator itself.
    comparison, error = orch._select_compatible_benchmark_set(runs)
    assert error is None and comparison["mlkem_run_id"] == runs[1]["run_id"]


def test_incomplete_or_mismatched_or_failed_sets_are_not_ready():
    x, m, h = complete_set()
    cases = {
        "incomplete": [x, m],
        "aes_is_no_substitute": [x, m, run_record("aes", 0.5)],
        "payload_mismatch": [x, m, run_record("hybrid", 4.0, payload=2048)],
        "iteration_mismatch": [x, m, run_record("hybrid", 4.0, iterations=200)],
        "unverified_run": [x, m, run_record("hybrid", 4.0, status="FAILURE")],
    }
    for name, runs in cases.items():
        view = orch.benchmark_readiness(runs)
        assert view["ready"] is False, name
    # Retry after a partial failure measures only what is missing.
    assert orch.benchmark_readiness([x, m])["missing_at_default"] == ["hybrid"]
    assert orch.benchmark_readiness([x, m, run_record("hybrid", 4.0, status="FAILURE")])["missing_at_default"] == ["hybrid"]


def test_readiness_endpoint_is_owner_scoped(tmp_path):
    async def scenario(maker, transport):
        async with httpx.AsyncClient(transport=transport, base_url="https://testserver") as a, \
                httpx.AsyncClient(transport=transport, base_url="https://testserver") as b:
            await a.get("/visitor/session")
            await b.get("/visitor/session")
            a_id = v.decode(SECRET, a.cookies.get(v.VISITOR_COOKIE), 86400).visitor_id
            await seed_runs(maker, complete_set(), owner=a_id)
            await seed_runs(maker, complete_set(), owner=None)  # legacy local rows: never visible publicly
            ra = (await a.get("/crypto/benchmark/readiness")).json()
            rb = (await b.get("/crypto/benchmark/readiness")).json()
            assert ra["ready"] is True
            assert rb["ready"] is False and rb["runs"] == []
            assert rb["missing_at_default"] == ["hybrid", "mlkem", "x25519"]
            assert rb["present_at_default"] == []

    with_db(tmp_path, scenario, cfg=public_cfg())


def test_readiness_endpoint_is_read_only_and_not_rate_counted_as_expensive():
    from app.security import guest_middleware as gm
    assert not gm.is_expensive("/crypto/benchmark/readiness")
    assert gm.is_expensive("/crypto/benchmark")


# ─── Investigation with measured evidence ────────────────────────────────────

def investigate(tmp_path, runs):
    async def scenario(maker, transport):
        await seed_runs(maker, runs)
        async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as c:
            with patch.object(TLSEngine, "run", return_value=TLS_CONNECTED):
                r = await c.post("/agents/investigate", json={"tls_experiment": "classical", "timeout_seconds": 60})
        return r.status_code, r.json()

    return with_db(tmp_path, scenario)


def test_performance_analyst_reports_actual_measured_high_overhead(tmp_path):
    runs = complete_set()
    status, body = investigate(tmp_path, runs)
    assert status == 200, body
    perf = body["agent_results"]["performance_analyst"]
    assert perf["status"] == "SUCCESS"
    assert perf["mode"] == "DETERMINISTIC_FALLBACK"
    assert perf["security_events_summary"]["model_inference"] == orch.MODEL_INFERENCE_DISABLED
    # Measured: ML-KEM 200 % and hybrid 300 % slower than X25519 in this data set.
    assert perf["output"]["overhead_classification"] == "HIGH"
    benchmarks = {b["algorithm"]: b for b in body["evidence_provenance"]["benchmarks"]}
    assert benchmarks["mlkem"]["run_id"] == runs[1]["run_id"]
    # Successful analysis does not force acceptable performance.
    assert body["migration_recommendation"]["performance_acceptable"] == "NO"
    assert body["requires_human_approval"] is True


def test_performance_analyst_skipped_without_compatible_evidence(tmp_path):
    x, m, _ = complete_set()
    status, body = investigate(tmp_path, [x, m, run_record("hybrid", 4.0, payload=2048)])
    assert status == 200, body
    perf = body["agent_results"]["performance_analyst"]
    assert perf["status"] == "SKIPPED" and perf["mode"] == "INSUFFICIENT_EVIDENCE"
    assert perf["attempts"] == 0
    # The other agents ran deterministically because live inference is disabled.
    for agent in ("crypto_analyst", "threat_analyst", "migration_advisor"):
        assert body["agent_results"][agent]["security_events_summary"]["model_inference"] == orch.MODEL_INFERENCE_DISABLED


# ─── Execution-mode metadata ─────────────────────────────────────────────────

def test_model_inference_comes_from_backend_events_not_attempt_counts():
    disabled = [{"stage": "LLM_EXECUTION", "decision": "SKIPPED"}, {"stage": "FALLBACK", "decision": "STARTED"}]
    attempted = [{"stage": "LLM_EXECUTION", "decision": "STARTED"}, {"stage": "LLM_EXECUTION", "decision": "FAILED"},
                 {"stage": "FALLBACK", "decision": "STARTED"}]
    blocked = [{"stage": "INPUT_GUARDRAIL", "decision": "BLOCKED"}]
    assert orch.model_inference(disabled) == "DISABLED_BY_DEPLOYMENT"
    assert orch.model_inference(attempted) == "ATTEMPTED"
    assert orch.model_inference(blocked) == "NOT_ATTEMPTED"
    assert orch.model_inference([]) == "NOT_ATTEMPTED"
    assert orch._safe_security_events_summary(disabled)["model_inference"] == "DISABLED_BY_DEPLOYMENT"
    assert "model_inference" in orch._SAFE_DETAIL_KEYS


def test_report_provenance_distinguishes_disabled_from_failed_model():
    bundle = {
        "outputs": {("INVESTIGATE", "agent_orchestrator"): {
            "output_id": "out-1", "created_at": "2026-01-01T00:00:00+00:00",
            "data": {"agent_results": {
                "crypto_analyst": {"status": "SUCCESS", "mode": "DETERMINISTIC_FALLBACK",
                                   "security_events_summary": {"model_inference": "DISABLED_BY_DEPLOYMENT"}},
                "threat_analyst": {"status": "SUCCESS", "mode": "DETERMINISTIC_FALLBACK",
                                   "security_events_summary": {"model_inference": "ATTEMPTED"}},
                "migration_advisor": {"status": "SUCCESS", "mode": "DETERMINISTIC_FALLBACK"},
                "performance_analyst": {"status": "SUCCESS", "mode": "LIVE_LOCAL_LLM"},
            }},
        }},
        "investigation_audit_missing": [],
        "investigation_audit_out_of_scope": [],
    }
    agents = {a["agent_id"]: a for a in rg._investigation(bundle)["agents"]}
    assert agents["crypto_analyst"]["provenance"] == rg.AI_DISABLED
    assert agents["crypto_analyst"]["model_inference"] == "DISABLED_BY_DEPLOYMENT"
    assert agents["threat_analyst"]["provenance"] == rg.AI_FALLBACK
    assert agents["migration_advisor"]["provenance"] == rg.AI_FALLBACK   # historical record: unchanged
    assert agents["performance_analyst"]["provenance"] == rg.AI_LIVE
    assert rg.AI_DISABLED in rg.PROVENANCE_DESCRIPTIONS
    assert "no model call was attempted" in rg.PROVENANCE_DESCRIPTIONS[rg.AI_DISABLED]


def test_hndl_analyst_reports_disabled_or_not_requested(tmp_path):
    async def scenario(maker, transport):
        async with httpx.AsyncClient(transport=transport, base_url="http://localhost:8000") as c:
            with patch.object(TLSEngine, "run", return_value=TLS_CONNECTED):
                tls = (await c.post("/crypto/tls/experiment", json={"experiment": "classical"})).json()
            base = {"tls_audit_log_id": tls["audit_log_id"], "data_profile": "payment_records"}
            llm = (await c.post("/agents/threat-analyst/hndl", json={**base, "analyst": "llm"})).json()
            rules = (await c.post("/agents/threat-analyst/hndl", json={**base, "analyst": "rules"})).json()
            # The report's HNDL row must not call a disabled model a failed one.
            report = (await c.post("/reports/generate", json={
                "supplemental_audit_ids": [llm["audit_log_id"], rules["audit_log_id"]]})).json()
        return llm, rules, report

    llm, rules, report = with_db(tmp_path, scenario)
    rows = {r["analyst_mode"]: r for r in report["report"]["hndl_assessment"]["assessments"]}
    assert rows["DETERMINISTIC_FALLBACK"]["analyst_provenance"] == rg.AI_DISABLED
    assert rows["DETERMINISTIC_FALLBACK"]["analyst_model_inference"] == "DISABLED_BY_DEPLOYMENT"
    assert rows["RULES_ONLY"]["analyst_provenance"] == "DETERMINISTIC_RULES"
    assert llm["threat_analyst"]["mode"] == "DETERMINISTIC_FALLBACK"
    assert llm["threat_analyst"]["model_inference"] == "DISABLED_BY_DEPLOYMENT"
    assert llm["threat_analyst"]["attempts"] == 0
    assert rules["threat_analyst"]["mode"] == "RULES_ONLY"
    assert rules["threat_analyst"]["model_inference"] == "NOT_REQUESTED"
    # The deterministic classification is identical either way.
    assert llm["classification"] == rules["classification"]


def test_mldsa_security_note_does_not_claim_an_observed_pq_chain():
    import inspect
    source = inspect.getsource(TLSEngine.run)
    assert "Configured certificate profile: ML-DSA-65" in source
    assert "are not separately recorded" in source
    assert '"ML-DSA-65 is a post-quantum "' not in source
