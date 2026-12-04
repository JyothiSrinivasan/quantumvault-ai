import json

from app.services.tls_engine import TLSEngine


profiles = {
    "rsa": "rsa_pss_rsae_sha256",
    "ecdsa_p256": "ecdsa_secp256r1_sha256",
    "mldsa65": "mldsa65",
}

results = []

for authentication, expected_signature in profiles.items():

    print("\n" + "=" * 60)
    print("AUTHENTICATION:", authentication)
    print("=" * 60)

    result = TLSEngine.run(
        "hybrid",
        authentication,
    )

    evidence = result["evidence"]

    checks = {
        "experiment_success": (
            result["status"] == "SUCCESS"
        ),
        "connection_established": (
            result["actual_outcome"] == "CONNECTED"
        ),
        "correct_profile": (
            result["authentication_profile"]
            == authentication
        ),
        "correct_signature": (
            evidence["signature_algorithm"]
            == expected_signature
        ),
        "hybrid_group_verified": (
            evidence["negotiated_group"]
            == "X25519MLKEM768"
        ),
        "tls_1_3_verified": (
            evidence["protocol"] == "TLSv1.3"
        ),
        "certificate_verified": (
            evidence["certificate_verified"] is True
        ),
        "http_success": (
            evidence["http_status"] == 200
        ),
        "cipher_verified": (
            evidence["cipher_suite"]
            == "TLS_AES_256_GCM_SHA384"
        ),
        "exit_code_success": (
            result["exit_code"] == 0
        ),
    }

    for name, passed in checks.items():
        print(
            f"{'PASS' if passed else 'FAIL'}: {name}"
        )

    results.append({
        "authentication": authentication,
        "checks": checks,
        "result": result,
    })


total = sum(
    len(item["checks"])
    for item in results
)

passed = sum(
    sum(item["checks"].values())
    for item in results
)

print("\n" + "=" * 60)
print(f"TOTAL CHECKS: {passed}/{total}")
print("=" * 60)

with open(
    "tls_authentication_live_results.json",
    "w",
    encoding="utf-8",
) as file:

    json.dump(results, file, indent=2)

print("Evidence saved successfully.")

if passed != total:
    raise SystemExit(1)