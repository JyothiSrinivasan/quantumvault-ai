
import asyncio
import json

from pathlib import Path
from collections import Counter

from app.agents.crypto_analyst import CryptoAnalyst
from app.config import settings


SOURCE = Path("tls_api_matrix_results.json")
DESTINATION = Path("crypto_auth_live_results.json")


def extract_experiments(value):

    if isinstance(value, dict):

        required = {
            "authentication_profile",
            "experiment",
            "actual_outcome",
            "evidence",
        }

        if required.issubset(value):
            yield value

        else:
            for item in value.values():
                yield from extract_experiments(item)

    elif isinstance(value, list):

        for item in value:
            yield from extract_experiments(item)


async def main():

    if not SOURCE.exists():
        raise SystemExit("TLS evidence file not found.")

    data = json.loads(
        SOURCE.read_text(encoding="utf-8-sig")
    )

    experiments = {}

    for result in extract_experiments(data):

        key = (
            result["authentication_profile"],
            result["experiment"],
        )

        experiments[key] = result

    profiles = {
        "rsa": "CLASSICAL",
        "ecdsa_p256": "CLASSICAL",
        "mldsa65": "POST_QUANTUM",
    }

    test_cases = [
        "classical",
        "hybrid",
        "hostname_mismatch",
        "untrusted_ca",
        "group_mismatch",
        "signature_mismatch",
    ]

    agent = CryptoAnalyst()

    results = []
    modes = Counter()

    print("Configured model:", settings.ollama_model)
    print("Available TLS experiments:", len(experiments))

    for profile, authentication in profiles.items():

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
                },
            }

            if experiment in {"classical", "hybrid"}:

                expected = {
                    "key_establishment": (
                        "CLASSICAL"
                        if experiment == "classical"
                        else "HYBRID"
                    ),
                    "negotiated_group": (
                        "X25519"
                        if experiment == "classical"
                        else "X25519MLKEM768"
                    ),
                    "authentication": authentication,
                    "certificate_verified": True,
                }

            else:

                expected = {
                    "key_establishment": "NOT_VERIFIED",
                    "negotiated_group": None,
                    "authentication": "NOT_VERIFIED",
                    "certificate_verified": False,
                }

            response = await agent.run(
                question=(
                    "Classify the supplied TLS evidence "
                    "using the required JSON fields."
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
        f"AI AUTHENTICATION TESTS: "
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
