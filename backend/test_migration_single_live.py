
import asyncio
import json

from pathlib import Path

from app.agents.migration_advisor import (
    MigrationAdvisor,
    build_migration_plan,
)

from test_migration_auth_live import load_results


ROOT = Path(__file__).resolve().parent


async def main():

    crypto_results = load_results(
        ROOT / "crypto_auth_live_results.json"
    )

    threat_results = load_results(
        ROOT / "threat_auth_live_results.json"
    )

    key = ("rsa", "classical")

    crypto_item = crypto_results[key]
    threat_item = threat_results[key]

    crypto_response = crypto_item["agent_response"]
    threat_response = threat_item["agent_response"]

    assert crypto_response["status"] == "SUCCESS"
    assert threat_response["status"] == "SUCCESS"

    audit_id = crypto_item["source_audit_log_id"]

    assert audit_id
    assert audit_id == threat_item["source_audit_log_id"]

    evidence = {
        "crypto_findings": {
            **crypto_response["output"],
            "audit_log_id": audit_id,
            "execution_id": crypto_response["execution_id"],
        },
        "threat_findings": {
            **threat_response["output"],
            "audit_log_id": audit_id,
            "execution_id": threat_response["execution_id"],
        },
        "performance_findings": None,
    }

    plan = build_migration_plan(evidence)

    evidence["migration_plan"] = plan

    agent = MigrationAdvisor()

    print("=" * 65)
    print("QUANTUMVAULT AI - SINGLE LIVE RETEST")
    print("Scenario: RSA + Classical TLS")
    print("=" * 65)

    # Verify fallback before making an LLM call

    fallback = agent.fallback_response(evidence)

    decision = agent.validate_response(
        fallback,
        evidence,
    )

    print("\nDETERMINISTIC PREFLIGHT")
    print("Allowed:", decision.allowed)
    print("Reason:", decision.reason)
    print("Findings:", decision.findings)

    assert decision.allowed, (
        "Fallback preflight validation failed."
    )

    # Execute actual Llama 3 inference

    response = await agent.run(
        question=(
            "Classify migration readiness using "
            "the supplied verified evidence."
        ),
        evidence=evidence,
        tool="read_migration_policy",
    )

    print("\nLIVE AGENT RESPONSE")

    print(
        json.dumps(
            response,
            indent=2,
            ensure_ascii=False,
        )
    )

    output = response.get("output") or {}

    checks = {
        "successful_execution": (
            response.get("status") == "SUCCESS"
        ),
        "valid_execution_mode": (
            response.get("mode") in (
                "LIVE_LOCAL_LLM",
                "DETERMINISTIC_FALLBACK",
            )
        ),
        "correct_migration_action": (
            output.get("primary_action")
            == "MIGRATE_TO_HYBRID"
        ),
        "migration_recommended": (
            output.get("migration_recommended") is True
        ),
        "classical_authentication_risk": (
            output.get("auth_risk_acknowledged") is True
        ),
        "correct_urgency": (
            output.get("migration_urgency") == "HIGH"
        ),
        "human_approval_required": (
            output.get("requires_human_approval") is True
        ),
        "performance_unknown": (
            output.get("performance_acceptable")
            == "UNKNOWN"
        ),
        "approved_narrative": (
            output.get("migration_summary")
            == plan["approved_summary"]
        ),
        "audit_reference_preserved": (
            audit_id in plan["prerequisite_audit_refs"]
        ),
    }

    print("\nVALIDATION CHECKS")

    for name, passed in checks.items():

        print(
            f"{'PASS' if passed else 'FAIL'} | {name}"
        )

    passed_count = sum(checks.values())

    result = {
        "scenario": "rsa_classical",
        "checks": checks,
        "passed_checks": passed_count,
        "total_checks": len(checks),
        "migration_plan": plan,
        "agent_response": response,
    }

    destination = ROOT / "migration_single_live_results.json"

    destination.write_text(
        json.dumps(result, indent=2),
        encoding="utf-8",
    )

    print("=" * 65)

    print(
        f"Checks passed: "
        f"{passed_count}/{len(checks)}"
    )

    print("Execution mode:", response.get("mode"))
    print("Attempts:", response.get("attempts"))
    print("Saved evidence:", destination.name)

    assert all(checks.values())


if __name__ == "__main__":
    asyncio.run(main())