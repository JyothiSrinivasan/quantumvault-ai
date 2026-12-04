
"""
QuantumVault AI - Live benchmark selection verification.

Uses actual SQLite benchmark history and the local LLM.
Does not generate synthetic benchmark measurements.
"""

import asyncio
import json
from pathlib import Path

from app.config import settings
from app.database import engine
from app.services.benchmark_service import BenchmarkService
from app.services.agent_orchestrator import (
    _select_compatible_benchmark_set,
)
from app.agents.performance_analyst import PerformanceAnalyst


async def main():

    print("Configured model:", settings.ollama_model)

    history = await BenchmarkService.get_history(
        limit=200
    )

    print("Available benchmark records:", len(history))

    print("\n" + "=" * 60)
    print("STORED BENCHMARK HISTORY")
    print("=" * 60)

    for run in history:

        print(
            f"{run.get('algorithm_id')} | "
            f"Payload: {run.get('payload_bytes')} bytes | "
            f"Iterations: {run.get('iterations')} | "
            f"Verified: {run.get('verified_iterations')}"
        )

    comparison, error = (
        _select_compatible_benchmark_set(history)
    )

    if error:

        print("\nSELECTION FAILED:", error)
        raise SystemExit(1)

    print("\n" + "=" * 60)
    print("SELECTED COMPATIBLE BENCHMARK SET")
    print("=" * 60)

    print("Payload:", comparison["payload_bytes"], "bytes")
    print("Iterations:", comparison["iterations"])

    history_by_id = {
        run["run_id"]: run
        for run in history
    }

    checks = []

    def check(label, condition):

        checks.append(bool(condition))

        print(
            f"{'PASS' if condition else 'FAIL'}: "
            f"{label}"
        )

    for algorithm in ["x25519", "mlkem", "hybrid"]:

        run_id = comparison[f"{algorithm}_run_id"]

        source = history_by_id.get(run_id)

        print(f"\nAlgorithm: {algorithm}")
        print("Run ID:", run_id)

        print(
            "Mean execution time:",
            comparison[f"{algorithm}_mean_ms"],
            "ms"
        )

        print(
            "Audit reference:",
            comparison[f"{algorithm}_audit_log_id"]
        )

        check(
            f"{algorithm}: source record exists",
            source is not None
        )

        if source is None:
            continue

        check(
            f"{algorithm}: payload matches",
            source["payload_bytes"]
            == comparison["payload_bytes"]
        )

        check(
            f"{algorithm}: iterations match",
            source["iterations"]
            == comparison["iterations"]
        )

        check(
            f"{algorithm}: audit reference preserved",
            bool(source.get("audit_log_id"))
            and source["audit_log_id"]
            == comparison[f"{algorithm}_audit_log_id"]
        )

        check(
            f"{algorithm}: measured mean preserved",
            float(
                source["measurements"]
                ["total_experiment"]["mean_ms"]
            )
            == comparison[f"{algorithm}_mean_ms"]
        )

    print("\n" + "=" * 60)
    print("DETERMINISTIC PERFORMANCE COMPARISON")
    print("=" * 60)

    print(
        "ML-KEM overhead:",
        comparison["mlkem_overhead_vs_x25519_pct"],
        "%"
    )

    print(
        "Hybrid overhead:",
        comparison["hybrid_overhead_vs_x25519_pct"],
        "%"
    )

    print(
        "Fastest algorithm:",
        comparison["fastest_algorithm"]
    )

    print(
        "Slowest algorithm:",
        comparison["slowest_algorithm"]
    )

    print("\n" + "=" * 60)
    print("LIVE PERFORMANCE ANALYST")
    print("=" * 60)

    agent = PerformanceAnalyst()

    response = await agent.run(
        question=(
            "Classify the supplied cryptographic "
            "benchmark performance evidence."
        ),
        evidence=comparison,
        tool="read_benchmark_evidence",
    )

    print(
        json.dumps(
            response,
            indent=2,
            default=str
        )
    )

    check(
        "Agent execution successful",
        response.get("status") == "SUCCESS"
    )

    check(
        "Execution mode correctly identified",
        response.get("mode") in {
            "LIVE_LOCAL_LLM",
            "DETERMINISTIC_FALLBACK"
        }
    )

    output = response.get("output")

    check(
        "Structured agent output returned",
        isinstance(output, dict)
    )

    if isinstance(output, dict):

        decision = agent.validate_response(
            output,
            comparison
        )

        check(
            "Agent classifications match evidence",
            decision.allowed
        )

    summary = {
        "model": settings.ollama_model,
        "history_count": len(history),
        "checks_passed": sum(checks),
        "total_checks": len(checks),
        "comparison": comparison,
        "agent_response": response,
    }

    destination = Path(
        "benchmark_selection_live_results.json"
    )

    destination.write_text(
        json.dumps(summary, indent=2, default=str),
        encoding="utf-8"
    )

    print("\n" + "=" * 60)

    print(
        f"LIVE BENCHMARK CHECKS: "
        f"{sum(checks)}/{len(checks)}"
    )

    print("Execution mode:", response.get("mode"))
    print("Evidence saved:", destination)

    print("=" * 60)

    if not all(checks):
        raise SystemExit(1)


async def run():

    try:
        await main()
    finally:
        await engine.dispose()


if __name__ == "__main__":

    asyncio.run(run())
