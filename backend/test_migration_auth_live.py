import asyncio
import json

from pathlib import Path
from collections import Counter

from app.agents.migration_advisor import (
    MigrationAdvisor,
    build_migration_plan,
)

from app.config import settings


ROOT = Path(__file__).resolve().parent

CRYPTO_SOURCE = ROOT / "crypto_auth_live_results.json"
THREAT_SOURCE = ROOT / "threat_auth_live_results.json"

DESTINATION = ROOT / "migration_auth_live_results.json"

PROFILES = [
    "rsa",
    "ecdsa_p256",
    "mldsa65",
]

EXPERIMENTS = [
    "classical",
    "hybrid",
    "hostname_mismatch",
    "untrusted_ca",
    "group_mismatch",
    "signature_mismatch",
]


def load_results(path):

    data = json.loads(
        path.read_text(encoding="utf-8")
    )

    indexed = {}

    for item in data["results"]:

        key = (
            item["authentication_profile"],
            item["experiment"],
        )

        assert key not in indexed, (
            f"Duplicate evidence: {key}"
        )

        assert item["passed"] is True

        indexed[key] = item

    return indexed


def expected_policy(profile, experiment):

    verified = experiment in (
        "classical",
        "hybrid",
    )

    if not verified:

        return {
            "primary_action": "CANNOT_DETERMINE",
            "migration_recommended": False,
            "auth_risk_acknowledged": False,
            "migration_urgency": "UNKNOWN",
            "performance_acceptable": "UNKNOWN",
            "requires_human_approval": True,
        }

    classical = experiment == "classical"

    return {
        "primary_action": (
            "MIGRATE_TO_HYBRID"
            if classical
            else "ALREADY_HYBRID"
        ),
        "migration_recommended": classical,
        "auth_risk_acknowledged": (
            profile != "mldsa65"
        ),
        "migration_urgency": (
            "HIGH" if classical else "MEDIUM"
        ),
        "performance_acceptable": "UNKNOWN",
        "requires_human_approval": True,
    }


async def main():

    crypto_results = load_results(CRYPTO_SOURCE)
    threat_results = load_results(THREAT_SOURCE)

    agent = MigrationAdvisor()

    expected_keys = {
        (profile, experiment)
        for profile in PROFILES
        for experiment in EXPERIMENTS
    }

    assert set(crypto_results) == expected_keys
    assert set(threat_results) == expected_keys

    results = []

    print("=" * 70)
    print("QUANTUMVAULT AI - MIGRATION ADVISOR")
    print("LIVE LLM / SAVED TLS EVIDENCE MATRIX")
    print("Model:", settings.ollama_model)
    print("=" * 70)

    for profile in PROFILES:

        for experiment in EXPERIMENTS:

            key = (profile, experiment)

            crypto_item = crypto_results[key]
            threat_item = threat_results[key]

            crypto_response = crypto_item["agent_response"]
            threat_response = threat_item["agent_response"]

            assert crypto_response["status"] == "SUCCESS"
            assert threat_response["status"] == "SUCCESS"

            source_audit_id = crypto_item[
                "source_audit_log_id"
            ]

            assert source_audit_id

            assert source_audit_id == threat_item[
                "source_audit_log_id"
            ], f"Evidence mismatch: {key}"

            crypto = {
                **crypto_response["output"],
                "audit_log_id": source_audit_id,
                "execution_id": crypto_response[
                    "execution_id"
                ],
            }

            threat = {
                **threat_response["output"],
                "audit_log_id": source_audit_id,
                "execution_id": threat_response[
                    "execution_id"
                ],
            }

            evidence = {
                "crypto_findings": crypto,
                "threat_findings": threat,
                "performance_findings": None,
            }

            plan = build_migration_plan(evidence)

            evidence["migration_plan"] = plan

            response = await agent.run(
                question=(
                    "Classify migration readiness using "
                    "the supplied verified evidence."
                ),
                evidence=evidence,
                tool="read_migration_policy",
            )

            expected = expected_policy(
                profile,
                experiment,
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
                "correct_policy": all(
                    type(output.get(field)) is type(value)
                    and output.get(field) == value
                    for field, value in expected.items()
                ),
                "approved_summary": (
                    output.get("migration_summary")
                    == plan["approved_summary"]
                ),
                "audit_reference_preserved": (
                    source_audit_id
                    in plan["prerequisite_audit_refs"]
                ),
                "human_approval_required": (
                    output.get("requires_human_approval")
                    is True
                ),
            }

            passed = all(checks.values())

            results.append({
                "authentication_profile": profile,
                "experiment": experiment,
                "source_audit_log_id": source_audit_id,
                "expected": expected,
                "checks": checks,
                "passed": passed,
                "migration_plan": plan,
                "agent_response": response,
            })

            print(
                f"{'PASS' if passed else 'FAIL'} | "
                f"{profile:12} | "
                f"{experiment:20} | "
                f"{response.get('mode')}"
            )

            print(
                "  Action:",
                output.get("primary_action"),
            )

            print(
                "  Attempts:",
                response.get("attempts"),
            )

            print(
                "  Execution ms:",
                response.get("execution_ms"),
            )

            if not passed:

                print("  Failed checks:")

                for name, value in checks.items():

                    if not value:
                        print("   -", name)

    passed_count = sum(
        item["passed"] for item in results
    )

    modes = Counter(
        item["agent_response"].get("mode")
        for item in results
    )

    total_checks = sum(
        len(item["checks"]) for item in results
    )

    passed_checks = sum(
        sum(item["checks"].values())
        for item in results
    )

    summary = {
        "model": settings.ollama_model,
        "total_experiments": len(results),
        "passed": passed_count,
        "failed": len(results) - passed_count,
        "total_checks": total_checks,
        "passed_checks": passed_checks,
        "execution_modes": dict(modes),
        "results": results,
    }

    DESTINATION.write_text(
        json.dumps(
            summary,
            indent=2,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    print("=" * 70)

    print(
        f"Experiments passed: "
        f"{passed_count}/{len(results)}"
    )

    print(
        f"Checks passed: "
        f"{passed_checks}/{total_checks}"
    )

    print("Execution modes:", dict(modes))
    print("Saved evidence:", DESTINATION.name)

    assert passed_count == len(results)


if __name__ == "__main__":
    asyncio.run(main())