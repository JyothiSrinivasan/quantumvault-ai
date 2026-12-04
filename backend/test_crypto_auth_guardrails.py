
from app.security.guardrails import Guardrails
from app.agents.crypto_analyst import CryptoAnalyst


def main():

    profiles = {
        "RSA": (
            "rsa_pss_rsae_sha256",
            "CLASSICAL",
        ),
        "ECDSA": (
            "ecdsa_secp256r1_sha256",
            "CLASSICAL",
        ),
        "ML-DSA": (
            "mldsa65",
            "POST_QUANTUM",
        ),
    }

    groups = {
        "X25519": "CLASSICAL",
        "X25519MLKEM768": "HYBRID",
    }

    checks = []

    def check(name, passed):

        checks.append(bool(passed))

        print(
            f"{'PASS' if passed else 'FAIL'}: "
            f"{name}"
        )

    agent = CryptoAnalyst()

    for profile, values in profiles.items():

        signature, authentication = values

        for group, establishment in groups.items():

            evidence = {
                "actual_outcome": "CONNECTED",
                "evidence": {
                    "negotiated_group": group,
                    "signature_algorithm": signature,
                    "certificate_verified": True,
                },
            }

            expected = {
                "key_establishment": establishment,
                "negotiated_group": group,
                "authentication": authentication,
                "certificate_verified": True,
            }

            name = f"{profile} / {group}"

            check(
                f"{name}: correct classification",
                Guardrails.validate_crypto_claims(
                    expected,
                    evidence,
                ).allowed,
            )

            check(
                f"{name}: fallback matches evidence",
                agent.fallback_response(evidence)
                == expected,
            )

            incorrect = dict(expected)

            incorrect["authentication"] = (
                "CLASSICAL"
                if authentication == "POST_QUANTUM"
                else "POST_QUANTUM"
            )

            check(
                f"{name}: false authentication blocked",
                not Guardrails.validate_crypto_claims(
                    incorrect,
                    evidence,
                ).allowed,
            )

            incorrect = dict(expected)

            incorrect["key_establishment"] = (
                "CLASSICAL"
                if establishment == "HYBRID"
                else "HYBRID"
            )

            check(
                f"{name}: false key establishment blocked",
                not Guardrails.validate_crypto_claims(
                    incorrect,
                    evidence,
                ).allowed,
            )

    rejected_evidence = {
        "actual_outcome": "SIGNATURE_MISMATCH",
        "configured_authentication_type": "POST_QUANTUM",
        "evidence": {
            "negotiated_group": None,
            "signature_algorithm": None,
            "certificate_verified": False,
        },
    }

    rejected_expected = {
        "key_establishment": "NOT_VERIFIED",
        "negotiated_group": None,
        "authentication": "NOT_VERIFIED",
        "certificate_verified": False,
    }

    check(
        "Rejected connection classified correctly",
        Guardrails.validate_crypto_claims(
            rejected_expected,
            rejected_evidence,
        ).allowed,
    )

    false_claim = dict(rejected_expected)
    false_claim["authentication"] = "POST_QUANTUM"

    check(
        "Configured ML-DSA is not verified authentication",
        not Guardrails.validate_crypto_claims(
            false_claim,
            rejected_evidence,
        ).allowed,
    )

    unverified_certificate = {
        "negotiated_group": "X25519MLKEM768",
        "signature_algorithm": "mldsa65",
        "certificate_verified": False,
    }

    check(
        "Unverified certificate blocks authentication claim",
        agent.fallback_response(
            unverified_certificate
        )["authentication"] == "NOT_VERIFIED",
    )

    unknown_signature = {
        "negotiated_group": "X25519",
        "signature_algorithm": "unknown_algorithm",
        "certificate_verified": True,
    }

    check(
        "Unknown signature algorithm rejected",
        not Guardrails.validate_crypto_claims(
            rejected_expected,
            unknown_signature,
        ).allowed,
    )

    print("\n" + "=" * 60)

    print(
        f"CRYPTO AUTH GUARDRAIL CHECKS: "
        f"{sum(checks)}/{len(checks)}"
    )

    print("=" * 60)

    if not all(checks):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
