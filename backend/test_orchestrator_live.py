"""
QuantumVault AI - Multi-Agent Orchestrator Live Integration Test

Verifies the complete investigation pipeline using:
  - Real local OpenSSL TLS experiments (no mocks)
  - Actual stored SQLite benchmark evidence
  - Live Ollama llama3:latest inference (falls back deterministically)
  - Persistent SQLite audit log verification

Usage (from backend/):
    python test_orchestrator_live.py

Saves sanitized results to: backend/orchestrator_live_results.json
Exits with code 1 if any required validation fails.
"""

import asyncio
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

# ---------------------------------------------------------------------------
# Working directory must be backend/ so SQLAlchemy finds quantumvault.db
# ---------------------------------------------------------------------------
import os
os.chdir(Path(__file__).parent)

from app.database import init_db, AsyncSessionLocal
from app.services.audit_service import AuditService
import app.services.audit_service as audit_module

from app.services.agent_orchestrator import run_investigation
from app.services.benchmark_service import BenchmarkService
from app.services.benchmark_engine import BenchmarkEngine
from app.agents.performance_analyst import compute_comparison
from app.security.tool_registry import ToolRegistry
from starlette.concurrency import run_in_threadpool


# ---------------------------------------------------------------------------
# Output helpers
# ---------------------------------------------------------------------------

RESULT_PATH = Path(__file__).parent / "orchestrator_live_results.json"
_REQUIRED_BENCHMARK_ALGORITHMS = {"x25519", "mlkem", "hybrid"}

# Fields that must never appear anywhere in audit storage or responses.
_SENSITIVE_PATTERNS = [
    "-----BEGIN",
    "PRIVATE KEY",
    "shared_secret",
    "derived_key",
    "raw_key",
    "raw_prompt",
    "raw_llm_response",
]


def _sep(title=""):
    width = 64
    if title:
        pad = max(0, (width - len(title) - 2) // 2)
        print(f"\n{'=' * pad} {title} {'=' * pad}")
    else:
        print("=" * width)


def _now():
    return datetime.now(timezone.utc).isoformat()


# ---------------------------------------------------------------------------
# Explicit validation counter
# ---------------------------------------------------------------------------

class _Checker:
    def __init__(self):
        self.total = 0
        self.failures: list[str] = []

    def __call__(self, label: str, condition: bool, detail: str = ""):
        self.total += 1
        if condition:
            print(f"  \u2713 {label}")
        else:
            msg = f"{label}" + (f" \u2014 {detail}" if detail else "")
            print(f"  \u2717 {msg}")
            self.failures.append(msg)


# ---------------------------------------------------------------------------
# Recursive sensitive-field scanner
# ---------------------------------------------------------------------------

def _find_sensitive_in_value(value, path: str, found: list):
    """Recursively scan any JSON-compatible value for sensitive patterns."""
    if isinstance(value, str):
        for pat in _SENSITIVE_PATTERNS:
            if pat in value:
                found.append(f"{path}: contains {pat!r}")
    elif isinstance(value, dict):
        for k, v in value.items():
            _find_sensitive_in_value(v, f"{path}.{k}", found)
    elif isinstance(value, list):
        for i, v in enumerate(value):
            _find_sensitive_in_value(v, f"{path}[{i}]", found)


def _assert_no_sensitive(obj: dict, label: str, checker: _Checker):
    """Fail the check if any sensitive pattern is found anywhere in obj."""
    found = []
    _find_sensitive_in_value(obj, "root", found)
    checker(
        f"{label}: no sensitive patterns in response",
        len(found) == 0,
        "; ".join(found) if found else "",
    )


# ---------------------------------------------------------------------------
# Audit record retrieval helpers
# ---------------------------------------------------------------------------

async def _fetch_audit_record(log_id: str) -> dict | None:
    """Return the audit_log row for log_id, or None if not found."""
    from sqlalchemy import text
    async with AsyncSessionLocal() as session:
        rows = await session.execute(
            text(
                "SELECT log_id, event_type, actor, outcome, "
                "timestamp, session_id, details_json "
                "FROM audit_log WHERE log_id = :lid"
            ),
            {"lid": log_id},
        )
        row = rows.fetchone()
        return dict(row._mapping) if row else None


async def _fetch_session_audit_records(session_id: str) -> list[dict]:
    """Return all audit_log rows whose session_id matches."""
    from sqlalchemy import text
    async with AsyncSessionLocal() as session:
        rows = await session.execute(
            text(
                "SELECT log_id, event_type, actor, outcome, "
                "timestamp, session_id, details_json "
                "FROM audit_log WHERE session_id = :sid "
                "ORDER BY timestamp"
            ),
            {"sid": session_id},
        )
        return [dict(r._mapping) for r in rows.fetchall()]


# ---------------------------------------------------------------------------
# Benchmark evidence preparation
# ---------------------------------------------------------------------------

async def _ensure_benchmark_evidence():
    """
    Return a comparable three-algorithm benchmark set from stored history.
    If any algorithm is missing or runs are incompatible, runs fresh
    benchmarks (100 iterations, 1024 B payload) and persists them.
    """
    ITERATIONS = 100
    PAYLOAD = 1024

    history = await BenchmarkService.get_history(limit=200)
    runs = {}
    for run in history:
        alg = run.get("algorithm_id")
        if alg in _REQUIRED_BENCHMARK_ALGORITHMS and alg not in runs:
            runs[alg] = run

    payloads = {r.get("payload_bytes") for r in runs.values()}
    iters = {r.get("iterations") for r in runs.values()}
    missing = _REQUIRED_BENCHMARK_ALGORITHMS - set(runs.keys())
    comparable = (len(payloads) == 1 and len(iters) == 1)

    if missing or not comparable:
        if missing:
            print(f"  Missing algorithms: {sorted(missing)} — running fresh benchmarks …")
        else:
            print(f"  Incompatible stored runs — re-running …")

        for alg in _REQUIRED_BENCHMARK_ALGORITHMS:
            print(f"    {alg} …", end="", flush=True)
            t0 = time.perf_counter()
            result = await run_in_threadpool(
                BenchmarkEngine.run, alg, ITERATIONS, PAYLOAD
            )
            audit_id = await audit_module.audit_service.record(
                event_type="CRYPTO_BENCHMARK",
                actor="live_orchestrator_test",
                input_hash=None,
                outcome=result["status"],
                details={
                    "algorithm": result["algorithm"],
                    "iterations": result["iterations"],
                    "payload_bytes": result["payload_bytes"],
                    "verified_iterations": result["verified_iterations"],
                    "mean_total_ms": (
                        result["measurements"]["total_experiment"]["mean_ms"]
                    ),
                },
            )
            saved = await BenchmarkService.save_result(result, audit_id)
            runs[alg] = saved
            mean = saved["measurements"]["total_experiment"]["mean_ms"]
            print(f" {time.perf_counter() - t0:.1f}s, mean={mean:.3f} ms")

    return runs


# ---------------------------------------------------------------------------
# Single investigation runner + validator
# ---------------------------------------------------------------------------

async def _run_scenario(
    scenario_name: str,
    tls_experiment: str,
    checker: _Checker,
    report_scenarios: dict,
    bench_runs: dict,
) -> dict:
    """
    Execute one full investigation and validate results against SQLite.
    Returns the raw (unsanitized) result dict.
    Both investigations are required to succeed; failure is a hard fail.
    """
    _sep(scenario_name)
    t0 = time.perf_counter()

    result = await run_investigation(
        tls_experiment=tls_experiment,
        timeout_seconds=180,
    )

    wall_s = time.perf_counter() - t0
    status = result.get("status")
    inv_id = result.get("investigation_id", "")
    sess_id = result.get("session_id", "")

    print(f"\n  Status          : {status}")
    print(f"  Investigation ID: {inv_id}")
    print(f"  Session ID      : {sess_id}")
    print(f"  Wall time       : {wall_s:.2f}s / {result.get('elapsed_ms', 0):.0f} ms")

    # --- IDs ---
    checker(f"[{scenario_name}] investigation_id is a UUID",
            len(inv_id) == 36 and inv_id.count("-") == 4)
    checker(f"[{scenario_name}] session_id is a UUID",
            len(sess_id) == 36 and sess_id.count("-") == 4)

    # Both investigations must succeed.
    checker(
        f"[{scenario_name}] investigation completed successfully",
        status == "SUCCESS",
        detail=f"Status={status!r}. "
               "Check OpenSSL, TLS certs and benchmark evidence.",
    )

    if status != "SUCCESS":
        reason = result.get("failure_reason", "")
        print(f"\n  FAILED: {reason}")
        # Validate before saving sanitized copy.
        _assert_no_sensitive(result, scenario_name, checker)
        report_scenarios[scenario_name] = _sanitize(result)
        return result

    # --- Human approval gate ---
    checker(f"[{scenario_name}] requires_human_approval is True",
            result.get("requires_human_approval") is True)

    rec = result.get("migration_recommendation") or {}
    checker(f"[{scenario_name}] migration_recommendation present",
            isinstance(rec, dict) and bool(rec))
    checker(f"[{scenario_name}] recommendation.requires_human_approval is True",
            rec.get("requires_human_approval") is True)
    checker(f"[{scenario_name}] verification_step present",
            bool(rec.get("verification_step", "").strip()))
    checker(f"[{scenario_name}] rollback_step present",
            bool(rec.get("rollback_step", "").strip()))
    checker(f"[{scenario_name}] disclaimer present",
            bool(rec.get("disclaimer", "").strip()))
    checker(f"[{scenario_name}] disclaimer distinguishes hybrid from full PQ auth",
            "RSA" in rec.get("disclaimer", "") or
            "authentication" in rec.get("disclaimer", "").lower())
    checker(f"[{scenario_name}] no migration executed",
            rec.get("primary_action") != "MIGRATION_EXECUTED")

    # --- All four agents must complete ---
    agent_results = result.get("agent_results", {})
    _sep(f"{scenario_name} — Agents")

    for agent_id in ("crypto_analyst", "threat_analyst",
                     "performance_analyst", "migration_advisor"):
        ar = agent_results.get(agent_id, {})
        a_status = ar.get("status", "MISSING")
        a_mode = ar.get("mode", "MISSING")
        a_attempts = ar.get("attempts", 0)
        a_exec_ms = ar.get("execution_ms", 0) or 0
        a_exec_id = ar.get("execution_id", "")
        a_model = ar.get("model", "unknown")

        print(f"\n  {agent_id}")
        print(f"    Status     : {a_status}")
        print(f"    Mode       : {a_mode}", end="")
        if a_mode == "LIVE_LOCAL_LLM":
            print("  \u2190 live Ollama inference")
        elif a_mode == "DETERMINISTIC_FALLBACK":
            print("  \u2190 Ollama unavailable or retries exhausted")
        else:
            print()
        print(f"    Model      : {a_model}")
        print(f"    Attempts   : {a_attempts}")
        print(f"    Time       : {a_exec_ms:.1f} ms")
        print(f"    Exec ID    : {a_exec_id}")

        sec_sum = ar.get("security_events_summary", {})
        if sec_sum:
            print(f"    Sec events : total={sec_sum.get('security_event_count', 0)} "
                  f"blocked={sec_sum.get('blocked_count', 0)} "
                  f"retries={sec_sum.get('retry_count', 0)} "
                  f"fallback={sec_sum.get('fallback_used', False)}")

        checker(f"[{scenario_name}] {agent_id} present",
                agent_id in agent_results,
                "agent missing from results")
        checker(f"[{scenario_name}] {agent_id}.status SUCCESS",
                a_status == "SUCCESS",
                f"got {a_status!r}")
        checker(f"[{scenario_name}] {agent_id}.mode is LLM or FALLBACK",
                a_mode in ("LIVE_LOCAL_LLM", "DETERMINISTIC_FALLBACK"),
                f"got {a_mode!r}")
        checker(f"[{scenario_name}] {agent_id}.execution_id present",
                len(a_exec_id) == 36,
                f"got {a_exec_id!r}")
        checker(f"[{scenario_name}] {agent_id}.attempts >= 1",
                a_attempts >= 1, f"got {a_attempts}")

    # --- Agent execution IDs must be separate from audit_log_ids ---
    audit_log_ids = result.get("audit_log_ids", [])
    agent_exec_ids = result.get("agent_execution_ids", {})
    all_agent_exec_ids = set(v for v in agent_exec_ids.values() if v)

    checker(f"[{scenario_name}] audit_log_ids list present",
            isinstance(audit_log_ids, list))
    checker(f"[{scenario_name}] audit_log_ids has at least 4 entries",
            len(audit_log_ids) >= 4,
            f"got {len(audit_log_ids)}")
    checker(f"[{scenario_name}] agent_execution_ids separate from audit_log_ids",
            len(all_agent_exec_ids & set(audit_log_ids)) == 0,
            f"overlap: {all_agent_exec_ids & set(audit_log_ids)}")

    # --- Verify every audit_log_id actually exists in SQLite ---
    _sep(f"{scenario_name} — Audit ID Verification")
    missing_audit_ids = []
    wrong_session_ids = []

    for log_id in audit_log_ids:
        record = await _fetch_audit_record(log_id)
        if record is None:
            missing_audit_ids.append(log_id)
            print(f"  \u2717 MISSING: {log_id}")
        else:
            if record.get("session_id") != sess_id:
                wrong_session_ids.append(log_id)
                print(f"  \u2717 WRONG SESSION: {log_id} "
                      f"(expected {sess_id[:8]}…, "
                      f"got {str(record.get('session_id', ''))[:8]}…)")
            else:
                print(f"  \u2713 {log_id[:8]}… "
                      f"[{record['event_type']:30s}] "
                      f"{record['outcome']}")

    checker(f"[{scenario_name}] all audit_log_ids exist in SQLite",
            len(missing_audit_ids) == 0,
            f"missing: {missing_audit_ids}")
    checker(f"[{scenario_name}] all audit records owned by correct session",
            len(wrong_session_ids) == 0,
            f"wrong session: {wrong_session_ids}")

    # --- Verify session-level audit completeness ---
    db_records = await _fetch_session_audit_records(sess_id)
    print(f"\n  Total session audit records: {len(db_records)}")
    checker(f"[{scenario_name}] INVESTIGATION_START record in SQLite",
            any(r["event_type"] == "INVESTIGATION_START" for r in db_records))
    checker(f"[{scenario_name}] TLS_EVIDENCE_RECORDED record in SQLite",
            any(r["event_type"] == "TLS_EVIDENCE_RECORDED" for r in db_records))
    checker(f"[{scenario_name}] AGENT_EXECUTION records in SQLite",
            sum(1 for r in db_records
                if r["event_type"] == "AGENT_EXECUTION") >= 3,
            f"found {sum(1 for r in db_records if r['event_type'] == 'AGENT_EXECUTION')}")
    checker(f"[{scenario_name}] INVESTIGATION_COMPLETE record in SQLite",
            any(r["event_type"] == "INVESTIGATION_COMPLETE"
                for r in db_records))

    # --- Inspect details_json recursively for sensitive fields ---
    for rec_row in db_records:
        raw_details = rec_row.get("details_json") or "{}"
        try:
            details_obj = json.loads(raw_details)
        except (json.JSONDecodeError, TypeError):
            details_obj = {}
        found = []
        _find_sensitive_in_value(details_obj, "details", found)
        checker(
            f"[{scenario_name}] audit {rec_row['log_id'][:8]}… "
            f"[{rec_row['event_type']}] no sensitive fields in details_json",
            len(found) == 0,
            "; ".join(found),
        )

    # --- TLS evidence record contains expected cryptographic facts ---
    tls_records = [r for r in db_records
                   if r["event_type"] == "TLS_EVIDENCE_RECORDED"]
    if tls_records:
        try:
            tls_detail = json.loads(tls_records[0].get("details_json") or "{}")
        except (json.JSONDecodeError, TypeError):
            tls_detail = {}
        checker(f"[{scenario_name}] TLS record has negotiated_group",
                "negotiated_group" in tls_detail)
        checker(f"[{scenario_name}] TLS record has certificate_verified",
                "certificate_verified" in tls_detail)
        checker(f"[{scenario_name}] TLS record has experiment",
                tls_detail.get("experiment") == tls_experiment,
                f"got {tls_detail.get('experiment')!r}")

    # --- Benchmark provenance ---
    checker(f"[{scenario_name}] benchmark run_ids present",
            all(bench_runs[a].get("run_id") for a in ("x25519", "mlkem", "hybrid")))
    checker(f"[{scenario_name}] benchmark audit_log_ids present",
            all(bench_runs[a].get("audit_log_id") for a in ("x25519", "mlkem", "hybrid")))

    # --- Agent output cross-checks ---
    crypto_out = agent_results.get("crypto_analyst", {}).get("output", {}) or {}
    checker(f"[{scenario_name}] crypto key_establishment is set",
            crypto_out.get("key_establishment") in
            ("CLASSICAL", "HYBRID", "NOT_VERIFIED"),
            f"got {crypto_out.get('key_establishment')!r}")
    checker(f"[{scenario_name}] crypto certificate_verified is bool",
            isinstance(crypto_out.get("certificate_verified"), bool))

    threat_out = (
        agent_results.get("threat_analyst", {}).get("output", {}) or {}
    )
    checker(f"[{scenario_name}] threat quantum_key_exchange_risk is set",
            threat_out.get("quantum_key_exchange_risk") in
            ("CLASSICAL_EXPOSURE", "HYBRID_MITIGATION", "UNKNOWN"),
            f"got {threat_out.get('quantum_key_exchange_risk')!r}")

    ke = crypto_out.get("key_establishment")
    risk = threat_out.get("quantum_key_exchange_risk")
    consistent = not (
        (ke == "HYBRID" and risk == "CLASSICAL_EXPOSURE") or
        (ke == "CLASSICAL" and risk == "HYBRID_MITIGATION")
    )
    checker(f"[{scenario_name}] crypto and threat findings are consistent",
            consistent,
            f"key_establishment={ke!r} vs quantum_risk={risk!r}")

    # --- Security events summary in agent results ---
    checker(f"[{scenario_name}] crypto_analyst has security_events_summary",
            isinstance(
                agent_results.get("crypto_analyst", {}).get(
                    "security_events_summary"
                ),
                dict,
            ))

    # --- Step log ---
    step_log = result.get("step_log", [])
    checker(f"[{scenario_name}] step_log has SESSION_INIT stage",
            any(s["stage"] == "SESSION_INIT" for s in step_log))
    checker(f"[{scenario_name}] step_log has APPROVAL_GATE stage",
            any(s["stage"] == "APPROVAL_GATE" for s in step_log))
    checker(f"[{scenario_name}] APPROVAL_GATE outcome is ENFORCED",
            any(s["stage"] == "APPROVAL_GATE" and s["outcome"] == "ENFORCED"
                for s in step_log))

    # --- Validate unsanitized response for sensitive content BEFORE saving ---
    _assert_no_sensitive(result, f"{scenario_name} (pre-sanitize)", checker)

    # Save sanitized copy.
    report_scenarios[scenario_name] = _sanitize(result)
    return result


# ---------------------------------------------------------------------------
# Sanitizer
# ---------------------------------------------------------------------------

def _sanitize(result: dict) -> dict:
    """Return a copy safe to persist. Removes fields not needed on disk."""
    import copy
    safe = copy.deepcopy(result)
    # Remove raw security_events lists (summaries kept in security_events_summary).
    for agent_val in safe.get("agent_results", {}).values():
        agent_val.pop("raw_llm_response", None)
        agent_val.pop("security_events", None)
    return safe


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

async def main():
    overall_start = time.perf_counter()
    checker = _Checker()

    report = {
        "_note": (
            f"Generated by test_orchestrator_live.py on {_now()}. "
            "Real OpenSSL + SQLite + Ollama. Not fabricated."
        ),
        "run_at": _now(),
        "scenarios": {},
    }

    # ------------------------------------------------------------------
    # 0. Init DB and audit service
    # ------------------------------------------------------------------
    _sep("INIT")
    await init_db()
    audit_module.audit_service = AuditService(AsyncSessionLocal)
    print("  Database initialised. Audit service ready.")

    # ------------------------------------------------------------------
    # 1. Tool permission pre-flight
    # ------------------------------------------------------------------
    _sep("TOOL PERMISSIONS")
    for agent_id, tool, should_allow in [
        ("crypto_analyst",     "read_tls_evidence",        True),
        ("threat_analyst",     "read_tls_evidence",        True),
        ("performance_analyst","read_benchmark_evidence",  True),
        ("migration_advisor",  "read_migration_policy",    True),
        ("migration_advisor",  "approve_migration",        False),
        ("migration_advisor",  "execute_migration",        False),
        ("migration_advisor",  "modify_tls_configuration", False),
        ("performance_analyst","execute_shell",            False),
    ]:
        perm = ToolRegistry.check_permission(agent_id, tool)
        marker = "\u2713" if perm.allowed == should_allow else "\u2717"
        expected = "ALLOWED" if should_allow else "DENIED"
        print(f"  {marker} {agent_id:25s} / {tool:35s} "
              f"\u2192 {perm.decision} (expected {expected})")
        checker(
            f"tool permission {agent_id}/{tool}",
            perm.allowed == should_allow,
            f"expected allowed={should_allow}, got {perm.allowed}",
        )

    # ------------------------------------------------------------------
    # 2. Benchmark evidence
    # ------------------------------------------------------------------
    _sep("BENCHMARK EVIDENCE")
    bench_runs = await _ensure_benchmark_evidence()
    comparison = compute_comparison(
        bench_runs["x25519"], bench_runs["mlkem"], bench_runs["hybrid"]
    )
    for alg in ("x25519", "mlkem", "hybrid"):
        r = bench_runs[alg]
        mean = r["measurements"]["total_experiment"]["mean_ms"]
        print(f"  {alg:8s}  run_id={r['run_id'][:8]}\u2026  "
              f"audit={r['audit_log_id'][:8]}\u2026  "
              f"payload={r['payload_bytes']} B  "
              f"iters={r['iterations']}  mean={mean:.3f} ms")
    print(f"\n  ML-KEM overhead vs X25519 : "
          f"{comparison['mlkem_overhead_vs_x25519_pct']:+.1f}%  "
          f"({comparison['mlkem_overhead_vs_x25519_ms']:+.3f} ms)")
    print(f"  Hybrid overhead vs X25519 : "
          f"{comparison['hybrid_overhead_vs_x25519_pct']:+.1f}%  "
          f"({comparison['hybrid_overhead_vs_x25519_ms']:+.3f} ms)")

    for alg in ("x25519", "mlkem", "hybrid"):
        checker(f"benchmark {alg} run_id present",
                bool(bench_runs[alg].get("run_id")))
        checker(f"benchmark {alg} audit_log_id present",
                bool(bench_runs[alg].get("audit_log_id")))
    checker("benchmark: comparable payload sizes",
            len({r["payload_bytes"] for r in bench_runs.values()}) == 1)
    checker("benchmark: comparable iteration counts",
            len({r["iterations"] for r in bench_runs.values()}) == 1)

    report["benchmark_evidence"] = {
        alg: {
            "run_id": bench_runs[alg]["run_id"],
            "audit_log_id": bench_runs[alg]["audit_log_id"],
            "payload_bytes": bench_runs[alg]["payload_bytes"],
            "iterations": bench_runs[alg]["iterations"],
            "mean_ms": (
                bench_runs[alg]["measurements"]["total_experiment"]["mean_ms"]
            ),
        }
        for alg in ("x25519", "mlkem", "hybrid")
    }

    # ------------------------------------------------------------------
    # 3. Classical TLS investigation
    # ------------------------------------------------------------------
    classical_result = await _run_scenario(
        scenario_name="classical_investigation",
        tls_experiment="classical",
        checker=checker,
        report_scenarios=report["scenarios"],
        bench_runs=bench_runs,
    )

    # ------------------------------------------------------------------
    # 4. Hybrid TLS investigation
    # ------------------------------------------------------------------
    hybrid_result = await _run_scenario(
        scenario_name="hybrid_investigation",
        tls_experiment="hybrid",
        checker=checker,
        report_scenarios=report["scenarios"],
        bench_runs=bench_runs,
    )

    # ------------------------------------------------------------------
    # 5. Cross-scenario checks (required — both must succeed)
    # ------------------------------------------------------------------
    _sep("CROSS-SCENARIO")

    both_succeeded = (
        classical_result.get("status") == "SUCCESS" and
        hybrid_result.get("status") == "SUCCESS"
    )
    checker("Both investigations succeeded",
            both_succeeded,
            "One or both investigations failed — cross-scenario checks skipped.")

    if both_succeeded:
        c_rec = classical_result.get("migration_recommendation", {}) or {}
        h_rec = hybrid_result.get("migration_recommendation", {}) or {}

        checker("classical scenario recommends MIGRATE_TO_HYBRID",
                c_rec.get("primary_action") == "MIGRATE_TO_HYBRID",
                f"got {c_rec.get('primary_action')!r}")
        checker("hybrid scenario shows ALREADY_HYBRID",
                h_rec.get("primary_action") == "ALREADY_HYBRID",
                f"got {h_rec.get('primary_action')!r}")

        c_agents = classical_result.get("agent_results", {})
        h_agents = hybrid_result.get("agent_results", {})

        c_ke = (
            c_agents.get("crypto_analyst", {}).get("output") or {}
        ).get("key_establishment")
        h_ke = (
            h_agents.get("crypto_analyst", {}).get("output") or {}
        ).get("key_establishment")

        checker("classical crypto: key_establishment=CLASSICAL",
                c_ke == "CLASSICAL", f"got {c_ke!r}")
        checker("hybrid crypto: key_establishment=HYBRID",
                h_ke == "HYBRID", f"got {h_ke!r}")

        c_risk = (
            c_agents.get("threat_analyst", {}).get("output") or {}
        ).get("quantum_key_exchange_risk")
        h_risk = (
            h_agents.get("threat_analyst", {}).get("output") or {}
        ).get("quantum_key_exchange_risk")

        checker("classical threat: CLASSICAL_EXPOSURE",
                c_risk == "CLASSICAL_EXPOSURE", f"got {c_risk!r}")
        checker("hybrid threat: HYBRID_MITIGATION",
                h_risk == "HYBRID_MITIGATION", f"got {h_risk!r}")

        checker("unique session_ids across investigations",
                classical_result.get("session_id") !=
                hybrid_result.get("session_id"))
        checker("unique investigation_ids",
                classical_result.get("investigation_id") !=
                hybrid_result.get("investigation_id"))

        # Audit log IDs must not overlap between investigations
        c_ids = set(classical_result.get("audit_log_ids", []))
        h_ids = set(hybrid_result.get("audit_log_ids", []))
        checker("audit_log_ids do not overlap between investigations",
                len(c_ids & h_ids) == 0,
                f"overlap: {c_ids & h_ids}")

        # Agent execution IDs must not overlap
        c_exec = set(
            classical_result.get("agent_execution_ids", {}).values()
        )
        h_exec = set(
            hybrid_result.get("agent_execution_ids", {}).values()
        )
        checker("agent_execution_ids do not overlap between investigations",
                len(c_exec & h_exec) == 0,
                f"overlap: {c_exec & h_exec}")

    # ------------------------------------------------------------------
    # 6. Final summary
    # ------------------------------------------------------------------
    _sep("SUMMARY")
    total_wall = time.perf_counter() - overall_start
    n_passed = checker.total - len(checker.failures)
    print(f"  Checks  : {n_passed}/{checker.total} passed")
    print(f"  Wall    : {total_wall:.2f}s")

    if checker.failures:
        print(f"\n  FAILED checks ({len(checker.failures)}):")
        for f in checker.failures:
            print(f"    \u2717 {f}")

    # ------------------------------------------------------------------
    # 7. Save sanitized results (UTF-8)
    # ------------------------------------------------------------------
    report["validation"] = {
        "total_checks": checker.total,
        "passed_checks": n_passed,
        "failed_checks": len(checker.failures),
        "all_passed": len(checker.failures) == 0,
        "failures": checker.failures,
    }
    report["wall_time_seconds"] = round(total_wall, 2)

    with open(RESULT_PATH, "w", encoding="utf-8") as fh:
        json.dump(report, fh, indent=2, default=str)

    print(f"\n  Results saved \u2192 {RESULT_PATH}")
    _sep()

    if checker.failures:
        print(f"\n  RESULT: {len(checker.failures)} check(s) FAILED\n")
        sys.exit(1)
    else:
        print(f"\n  RESULT: ALL {checker.total} CHECKS PASSED\n")


if __name__ == "__main__":
    asyncio.run(main())
