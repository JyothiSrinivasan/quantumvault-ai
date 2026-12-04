
from app.agents.threat_analyst import ThreatAnalyst


def main():

    agent = ThreatAnalyst()

    profiles = {
        "RSA": (
            "rsa_pss_rsae_sha256",
            "CLASSICAL_AUTHENTICATION",
        ),
        "ECDSA": (
            "ecdsa_secp256r1_sha256",
            "CLASSICAL_AUTHENTICATION",
        ),
        "ML-DSA": (
            "mldsa65",
            "PQ_AUTHENTICATION",
        ),
    }

    groups = {
        "X25519": "CLASSICAL_EXPOSURE",
        "X25519MLKEM768": "HYBRID_MITIGATION",
    }

    checks = []

    def check(name, passed):

        checks.append(bool(passed))

        print(
            f"{'PASS' if passed else 'FAIL'}: {name}"
        )

    for profile, values in profiles.items():

        signature, auth_risk = values

        for group, quantum_risk in groups.items():

            evidence = {
                "actual_outcome": "CONNECTED",
                "evidence": {
                    "negotiated_group": group,
                    "signature_algorithm": signature,
                    "certificate_verified": True,
                    "http_status": 200,
                },
            }

            if group == "X25519":

                action = "PLAN_HYBRID_MIGRATION"

            elif profile == "ML-DSA":

                action = "MONITOR_PQ_CONFIGURATION"

            else:

                action = "REVIEW_PQ_AUTHENTICATION"

            expected = {
                "connection_status": "VERIFIED",
                "quantum_key_exchange_risk": quantum_risk,
                "authentication_risk": auth_risk,
                "certificate_status": "VERIFIED",
                "recommended_action": action,
            }

            name = f"{profile} / {group}"

            check(
                f"{name}: correct classification",
                agent.validate_response(
                    expected, evidence
                ).allowed,
            )

            check(
                f"{name}: deterministic fallback",
                agent.fallback_response(evidence)
                == expected,
            )

            incorrect = dict(expected)

            incorrect["authentication_risk"] = (
                "CLASSICAL_AUTHENTICATION"
                if profile == "ML-DSA"
                else "PQ_AUTHENTICATION"
            )

            check(
                f"{name}: false authentication blocked",
                not agent.validate_response(
                    incorrect, evidence
                ).allowed,
            )

            incorrect = dict(expected)

            incorrect["quantum_key_exchange_risk"] = (
                "CLASSICAL_EXPOSURE"
                if group == "X25519MLKEM768"
                else "HYBRID_MITIGATION"
            )

            check(
                f"{name}: false quantum risk blocked",
                not agent.validate_response(
                    incorrect, evidence
                ).allowed,
            )

            incorrect = dict(expected)

            incorrect["recommended_action"] = (
                "INVESTIGATE_CONNECTION"
            )

            check(
                f"{name}: incorrect action blocked",
                not agent.validate_response(
                    incorrect, evidence
                ).allowed,
            )

    rejected_expected = {
        "connection_status": "NOT_VERIFIED",
        "quantum_key_exchange_risk": "UNKNOWN",
        "authentication_risk": "NOT_VERIFIED",
        "certificate_status": "NOT_VERIFIED",
        "recommended_action": "INVESTIGATE_CONNECTION",
    }

    for outcome in [
        "HOSTNAME_MISMATCH",
        "UNTRUSTED_CA",
        "GROUP_MISMATCH",
        "SIGNATURE_MISMATCH",
    ]:

        evidence = {
            "actual_outcome": outcome,
            "evidence": {
                "negotiated_group": None,
                "signature_algorithm": None,
                "certificate_verified": False,
                "http_status": None,
            },
        }

        check(
            f"{outcome}: correct rejection classification",
            agent.validate_response(
                rejected_expected, evidence
            ).allowed,
        )

        incorrect = dict(rejected_expected)

        incorrect["authentication_risk"] = (
            "PQ_AUTHENTICATION"
        )

        check(
            f"{outcome}: false PQ claim blocked",
            not agent.validate_response(
                incorrect, evidence
            ).allowed,
        )

    print("\n" + "=" * 60)

    print(
        f"THREAT AUTH GUARDRAIL CHECKS: "
        f"{sum(checks)}/{len(checks)}"
    )

    print("=" * 60)

    if not all(checks):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
