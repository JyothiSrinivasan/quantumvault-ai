
import asyncio
import json

from pathlib import Path
from collections import Counter

from app.agents.threat_analyst import ThreatAnalyst
from app.config import settings

from test_crypto_auth_live import extract_experiments


SOURCE = Path("tls_api_matrix_results.json")
DESTINATION = Path("threat_auth_live_results.json")


async def main():

    if not SOURCE.exists():
        raise SystemExit("TLS evidence file not found.")

    data = json.loads(
        SOURCE.read_text(encoding="utf-8-sig")
    )

    experiments = {
        (
            result["authentication_profile"],
            result["experiment"],
        ): result
        for result in extract_experiments(data)
    }

    profiles = {
        "rsa": "CLASSICAL_AUTHENTICATION",
        "ecdsa_p256": "CLASSICAL_AUTHENTICATION",
        "mldsa65": "PQ_AUTHENTICATION",
    }

    test_cases = [
        "classical",
        "hybrid",
        "hostname_mismatch",
        "untrusted_ca",
        "group_mismatch",
        "signature_mismatch",
    ]

    agent = ThreatAnalyst()

    results = []
    modes = Counter()

    print("Configured model:", settings.ollama_model)
    print("Available TLS experiments:", len(experiments))

    for profile, auth_risk in profiles.items():

        print("\n" + "=" * 60)
        print("AUTHENTICATION:", profile)
        print("=" * 60)

        for experiment in test_cases:

            key = (profile, experiment)

            if key not in experiments:
                raise SystemExit(
                    f"Missing TLS evidence: {key}"
                )

            source = experiments[key]

            if (
                source.get("status") != "SUCCESS"
                or source.get("test_passed") is not True
            ):
                raise SystemExit(
                    f"Unverified source experiment: {key}"
                )

            facts = source["evidence"]

            evidence = {
                "actual_outcome": source["actual_outcome"],
                "authentication_profile": profile,
                "evidence": {
                    "negotiated_group": facts.get(
                        "negotiated_group"
                    ),
                    "signature_algorithm": facts.get(
                        "signature_algorithm"
                    ),
                    "certificate_verified": facts.get(
                        "certificate_verified"
                    ),
                    "http_status": facts.get(
                        "http_status"
                    ),
                },
            }

            if experiment in {"classical", "hybrid"}:

                if experiment == "classical":

                    quantum_risk = "CLASSICAL_EXPOSURE"
                    action = "PLAN_HYBRID_MIGRATION"

                else:

                    quantum_risk = "HYBRID_MITIGATION"

                    action = (
                        "MONITOR_PQ_CONFIGURATION"
                        if profile == "mldsa65"
                        else "REVIEW_PQ_AUTHENTICATION"
                    )

                expected = {
                    "connection_status": "VERIFIED",
                    "quantum_key_exchange_risk": quantum_risk,
                    "authentication_risk": auth_risk,
                    "certificate_status": "VERIFIED",
                    "recommended_action": action,
                }

            else:

                expected = {
                    "connection_status": "NOT_VERIFIED",
                    "quantum_key_exchange_risk": "UNKNOWN",
                    "authentication_risk": "NOT_VERIFIED",
                    "certificate_status": "NOT_VERIFIED",
                    "recommended_action": (
                        "INVESTIGATE_CONNECTION"
                    ),
                }

            response = await agent.run(
                question=(
                    "Assess the quantum-related security "
                    "risks using the supplied TLS evidence."
                ),
                evidence=evidence,
                tool="read_tls_evidence",
            )

            passed = (
                response["status"] == "SUCCESS"
                and response["output"] == expected
                and response["mode"] in {
                    "LIVE_LOCAL_LLM",
                    "DETERMINISTIC_FALLBACK",
                }
            )

            modes[response["mode"]] += 1

            results.append({
                "authentication_profile": profile,
                "experiment": experiment,
                "source_audit_log_id": source.get(
                    "audit_log_id"
                ),
                "expected": expected,
                "passed": passed,
                "agent_response": response,
            })

            print(
                f"{'PASS' if passed else 'FAIL'}: "
                f"{experiment} | "
                f"{response['mode']} | "
                f"Attempts: {response['attempts']} | "
                f"{response['execution_ms']} ms"
            )

            if not passed:
                print("Expected:", expected)
                print("Actual:", response["output"])

    passed_count = sum(
        item["passed"] for item in results
    )

    summary = {
        "model": settings.ollama_model,
        "total_experiments": len(results),
        "passed": passed_count,
        "execution_modes": dict(modes),
        "results": results,
    }

    DESTINATION.write_text(
        json.dumps(summary, indent=2),
        encoding="utf-8",
    )

    print("\n" + "=" * 60)

    print(
        f"THREAT AI AUTHENTICATION TESTS: "
        f"{passed_count}/{len(results)}"
    )

    print(
        "LIVE LLM:",
        modes["LIVE_LOCAL_LLM"],
    )

    print(
        "VALIDATED FALLBACK:",
        modes["DETERMINISTIC_FALLBACK"],
    )

    print(
        "OTHER EXECUTION MODES:",
        len(results)
        - modes["LIVE_LOCAL_LLM"]
        - modes["DETERMINISTIC_FALLBACK"],
    )

    print("=" * 60)
    print("Evidence saved:", DESTINATION)

    if passed_count != len(results):
        raise SystemExit(1)


if __name__ == "__main__":
    asyncio.run(main())
