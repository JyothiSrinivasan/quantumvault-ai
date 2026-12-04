import json

from app.services.tls_engine import TLSEngine


profiles = [
    "rsa",
    "ecdsa_p256",
    "mldsa65",
]

experiments = {
    "hostname_mismatch": "HOSTNAME_MISMATCH",
    "untrusted_ca": "UNTRUSTED_CA",
    "group_mismatch": "GROUP_MISMATCH",
    "signature_mismatch": "SIGNATURE_MISMATCH",
}

results = []

for authentication in profiles:

    print("\n" + "=" * 60)
    print("AUTHENTICATION:", authentication)
    print("=" * 60)

    for experiment, expected in experiments.items():

        try:

            result = TLSEngine.run(
                experiment,
                authentication,
            )

            actual = result["actual_outcome"]

            rejected = (
                result["exit_code"] != 0
                and result["evidence"]["http_status"] is None
            )

            classified = actual == expected

            print(f"\nExperiment: {experiment}")
            print(f"Expected: {expected}")
            print(f"Actual: {actual}")
            print(f"Exit code: {result['exit_code']}")
            print(f"Connection rejected: {rejected}")
            print(f"Correct classification: {classified}")

            results.append({
                "authentication": authentication,
                "experiment": experiment,
                "expected": expected,
                "actual": actual,
                "connection_rejected": rejected,
                "correct_classification": classified,
                "result": result,
            })

        except Exception as exc:

            print(f"\nExperiment: {experiment}")
            print(f"Execution error: {type(exc).__name__}")

            results.append({
                "authentication": authentication,
                "experiment": experiment,
                "connection_rejected": False,
                "correct_classification": False,
                "error_type": type(exc).__name__,
            })


rejected_count = sum(
    item["connection_rejected"]
    for item in results
)

classified_count = sum(
    item["correct_classification"]
    for item in results
)

print("\n" + "=" * 60)
print(f"CONNECTION REJECTIONS: {rejected_count}/{len(results)}")
print(f"CORRECT CLASSIFICATIONS: {classified_count}/{len(results)}")
print("=" * 60)

with open(
    "tls_negative_live_results.json",
    "w",
    encoding="utf-8",
) as file:

    json.dump(results, file, indent=2)

print("Negative security evidence saved.")