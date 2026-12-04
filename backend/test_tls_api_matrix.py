
import json
import httpx

BASE_URL = "http://127.0.0.1:8000"

PROFILES = {
    "rsa": "rsa_pss_rsae_sha256",
    "ecdsa_p256": "ecdsa_secp256r1_sha256",
    "mldsa65": "mldsa65",
}

EXPERIMENTS = {
    "classical": "CONNECTED",
    "hybrid": "CONNECTED",
    "hostname_mismatch": "HOSTNAME_MISMATCH",
    "untrusted_ca": "UNTRUSTED_CA",
    "group_mismatch": "GROUP_MISMATCH",
    "signature_mismatch": "SIGNATURE_MISMATCH",
}


def main():

    results = []

    with httpx.Client(timeout=30.0) as client:

        for authentication, signature in PROFILES.items():

            print("\n" + "=" * 60)
            print("AUTHENTICATION:", authentication)
            print("=" * 60)

            for experiment, expected in EXPERIMENTS.items():

                try:

                    response = client.post(
                        f"{BASE_URL}/crypto/tls/experiment",
                        json={
                            "experiment": experiment,
                            "authentication": authentication,
                        },
                    )

                    response.raise_for_status()

                    result = response.json()
                    evidence = result["evidence"]

                    checks = {
                        "experiment_success":
                            result["status"] == "SUCCESS",

                        "test_passed":
                            result["test_passed"] is True,

                        "correct_profile":
                            result["authentication_profile"]
                            == authentication,

                        "correct_outcome":
                            result["actual_outcome"]
                            == expected,
                    }

                    if expected == "CONNECTED":

                        expected_group = (
                            "X25519"
                            if experiment == "classical"
                            else "X25519MLKEM768"
                        )

                        checks.update({
                            "correct_group":
                                evidence["negotiated_group"]
                                == expected_group,

                            "correct_signature":
                                evidence["signature_algorithm"]
                                == signature,

                            "certificate_verified":
                                evidence["certificate_verified"]
                                is True,

                            "tls_version":
                                evidence["protocol"] == "TLSv1.3",

                            "correct_cipher":
                                evidence["cipher_suite"]
                                == "TLS_AES_256_GCM_SHA384",

                            "http_success":
                                evidence["http_status"] == 200,

                            "exit_code":
                                result["exit_code"] == 0,
                        })

                    else:

                        checks.update({
                            "connection_rejected":
                                result["exit_code"] != 0,

                            "no_http_exchange":
                                evidence["http_status"] is None,
                        })

                        if experiment == "group_mismatch":

                            checks["diagnostic_verified"] = (
                                "NO_COMPATIBLE_KEY_SHARE"
                                in result["server_diagnostics"]
                            )

                        if experiment == "signature_mismatch":

                            checks["diagnostic_verified"] = (
                                "NO_COMPATIBLE_SIGNATURE"
                                in result["server_diagnostics"]
                            )

                    audit_id = result.get("audit_log_id")

                    checks["audit_id_present"] = bool(audit_id)

                    if audit_id:

                        audit_response = client.get(
                            f"{BASE_URL}/audit/events/{audit_id}"
                        )

                        checks["audit_record_exists"] = (
                            audit_response.status_code == 200
                        )

                        if audit_response.status_code == 200:

                            audit = audit_response.json()["event"]

                            checks["audit_id_matches"] = (
                                audit.get("log_id") == audit_id
                            )

                            checks["audit_event_type"] = (
                                audit.get("event_type")
                                == "TLS_SECURITY_EXPERIMENT"
                            )

                            checks["audit_outcome"] = (
                                audit.get("outcome") == "SUCCESS"
                            )

                    passed = all(checks.values())

                    print(
                        f"{'PASS' if passed else 'FAIL'}: "
                        f"{experiment}"
                    )

                    for name, value in checks.items():

                        if not value:
                            print("  FAILED CHECK:", name)

                    results.append({
                        "authentication": authentication,
                        "experiment": experiment,
                        "passed": passed,
                        "checks": checks,
                        "result": result,
                    })

                except Exception as exc:

                    print(
                        f"ERROR: {experiment}: "
                        f"{type(exc).__name__}"
                    )

                    results.append({
                        "authentication": authentication,
                        "experiment": experiment,
                        "passed": False,
                        "error_type": type(exc).__name__,
                    })

    passed_count = sum(
        item["passed"] for item in results
    )

    total_checks = sum(
        len(item.get("checks", {}))
        for item in results
    )

    passed_checks = sum(
        sum(item.get("checks", {}).values())
        for item in results
    )

    print("\n" + "=" * 60)

    print(
        f"API EXPERIMENTS PASSED: "
        f"{passed_count}/{len(results)}"
    )

    print(
        f"INDIVIDUAL CHECKS PASSED: "
        f"{passed_checks}/{total_checks}"
    )

    print("=" * 60)

    with open(
        "tls_api_matrix_results.json",
        "w",
        encoding="utf-8",
    ) as file:

        json.dump(results, file, indent=2)

    print("API matrix evidence saved.")

    if passed_count != len(results):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
