"""
QuantumVault AI - Harvest-Now-Decrypt-Later (HNDL) educational simulation.

EDUCATIONAL SIMULATION OF A HYPOTHETICAL FUTURE SCENARIO.

What is real here:
  - The key establishment classification comes from a real, previously
    recorded TLS experiment (its audit record), not from the request.

What is hypothetical:
  - The adversary that harvests traffic, and the year a cryptographically
    relevant quantum computer (CRQC) might exist. The horizon is a
    parameter the user chooses; it is not a prediction.
  - No traffic is captured and no quantum or classical decryption is
    attempted. The model only compares time periods.

Terminology: "recorded" refers only to the real lab TLS session and its
audit record; "harvested" refers to the adversary's hypothetical copies.

Deterministic rules (also used to validate the Threat Analyst's output):
  - Mosca's inequality: data is at risk if  x + y > z, where
    x = confidentiality period, y = migration time, z = CRQC horizon.
  - Traffic harvested today with classical key establishment (X25519) is
    exposed in this model only if it must stay confidential beyond z
    (x > z). At the boundary x = z the requirement ends as the horizon is
    reached, which the model treats as not exposed.
  - Traffic harvested today with hybrid key establishment (X25519MLKEM768)
    additionally requires breaking ML-KEM-768, which is designed to resist
    known quantum attacks under current assumptions. This is a mitigation,
    not a guarantee.
"""

import json

from app.security.guardrails import Guardrails


DISCLAIMER = (
    "Educational simulation of a hypothetical future scenario. No quantum "
    "computer capable of breaking X25519 is known to exist. No traffic was "
    "captured and no decryption was attempted."
)

SENSITIVITY_LEVELS = ("LOW", "MODERATE", "HIGH", "CRITICAL")

# Illustrative synthetic profiles. Confidentiality periods are teaching
# values, not legal or regulatory retention guidance.
DATA_PROFILES = {
    "session_telemetry": {
        "label": "Synthetic session telemetry",
        "sensitivity": "LOW",
        "confidentiality_years": 0,
        "example": "Short-lived metrics whose value expires within days.",
    },
    "payment_records": {
        "label": "Synthetic payment records",
        "sensitivity": "HIGH",
        "confidentiality_years": 7,
        "example": "Transaction history that must stay private for years.",
    },
    "product_designs": {
        "label": "Synthetic product designs",
        "sensitivity": "HIGH",
        "confidentiality_years": 15,
        "example": "Intellectual property with a long commercial value.",
    },
    "health_records": {
        "label": "Synthetic health records",
        "sensitivity": "CRITICAL",
        "confidentiality_years": 25,
        "example": "Medical history that stays sensitive for decades.",
    },
    "government_archive": {
        "label": "Synthetic classified archive",
        "sensitivity": "CRITICAL",
        "confidentiality_years": 50,
        "example": "Long-term state records with the longest secrecy needs.",
    },
}

HORIZON_RANGE = (5, 40)
MIGRATION_RANGE = (0, 15)

HARVEST_EXPOSURE = (
    "EXPOSED_BEFORE_EXPIRY",
    "EXPIRES_BEFORE_HORIZON",
    "MITIGATED_BY_HYBRID",
    "NO_SESSION_ESTABLISHED",
)
MIGRATION_URGENCY = ("IMMEDIATE", "SHORT_TERM", "LONG_TERM", "INSUFFICIENT_EVIDENCE")
MOSCA_CONDITION = ("AT_RISK", "NOT_AT_RISK")


class HndlEvidenceError(ValueError):
    """The referenced audit record is not usable TLS evidence."""


def tls_evidence_from_audit(event_type: str, details_json: str | None) -> dict:
    """
    Extract and classify TLS evidence from a TLS_SECURITY_EXPERIMENT audit
    record. Only allowlisted fields are kept; everything else is ignored.
    """
    if event_type != "TLS_SECURITY_EXPERIMENT":
        raise HndlEvidenceError("The audit record is not a TLS experiment.")
    try:
        details = json.loads(details_json or "")
    except (TypeError, ValueError):
        raise HndlEvidenceError("The audit record has no readable evidence.")
    if not isinstance(details, dict) or not isinstance(details.get("evidence"), dict):
        raise HndlEvidenceError("The audit record has no TLS evidence.")

    facts = details["evidence"]
    evidence = {
        "actual_outcome": details.get("actual_outcome"),
        "evidence": {
            "negotiated_group": facts.get("negotiated_group"),
            "signature_algorithm": facts.get("signature_algorithm"),
            "certificate_verified": facts.get("certificate_verified"),
            "http_status": facts.get("http_status"),
        },
    }

    if evidence["actual_outcome"] != "CONNECTED":
        # Rejected connections carry no usable key establishment evidence.
        crypto = {
            "key_establishment": "NOT_VERIFIED",
            "negotiated_group": None,
            "authentication": "NOT_VERIFIED",
            "certificate_verified": False,
        }
    else:
        try:
            crypto = Guardrails.classify_crypto_evidence(evidence)
        except ValueError:
            raise HndlEvidenceError("The recorded TLS evidence could not be classified.")

    connected = (
        evidence["actual_outcome"] == "CONNECTED"
        and facts.get("http_status") == 200
        and crypto["certificate_verified"] is True
        and crypto["key_establishment"] in ("CLASSICAL", "HYBRID")
    )

    return {
        "experiment": details.get("experiment"),
        "authentication_profile": details.get("authentication_profile"),
        "actual_outcome": evidence["actual_outcome"],
        "test_passed": details.get("test_passed") is True,
        "negotiated_group": crypto["negotiated_group"] if connected else None,
        "signature_algorithm": facts.get("signature_algorithm") if connected else None,
        "key_establishment": crypto["key_establishment"] if connected else "NOT_VERIFIED",
        "authentication": crypto["authentication"] if connected else "NOT_VERIFIED",
        "session_established": connected,
    }


def assess(key_establishment: str, profile_id: str, horizon_years: int, migration_years: int) -> dict:
    """Deterministic HNDL classification. Raises ValueError on bad input."""
    if profile_id not in DATA_PROFILES:
        raise ValueError("Unknown data profile.")
    if type(horizon_years) is not int or not HORIZON_RANGE[0] <= horizon_years <= HORIZON_RANGE[1]:
        raise ValueError("Quantum horizon is out of range.")
    if type(migration_years) is not int or not MIGRATION_RANGE[0] <= migration_years <= MIGRATION_RANGE[1]:
        raise ValueError("Migration time is out of range.")
    if key_establishment not in ("CLASSICAL", "HYBRID", "NOT_VERIFIED"):
        raise ValueError("Unknown key establishment.")

    profile = DATA_PROFILES[profile_id]
    x = profile["confidentiality_years"]
    mosca = "AT_RISK" if x + migration_years > horizon_years else "NOT_AT_RISK"

    if key_establishment == "NOT_VERIFIED":
        exposure, urgency = "NO_SESSION_ESTABLISHED", "INSUFFICIENT_EVIDENCE"
    elif key_establishment == "HYBRID":
        exposure, urgency = "MITIGATED_BY_HYBRID", "LONG_TERM"
    elif x > horizon_years:
        exposure = "EXPOSED_BEFORE_EXPIRY"
        urgency = "IMMEDIATE" if profile["sensitivity"] in ("HIGH", "CRITICAL") else "SHORT_TERM"
    else:
        exposure = "EXPIRES_BEFORE_HORIZON"
        urgency = "SHORT_TERM" if mosca == "AT_RISK" else "LONG_TERM"

    return {
        "harvest_exposure": exposure,
        "migration_urgency": urgency,
        "mosca_condition": mosca,
        "sensitivity": profile["sensitivity"],
    }


def build_timeline(key_establishment: str, profile_id: str, horizon_years: int,
                   migration_years: int, classification: dict) -> list[dict]:
    """Points on the present-to-future timeline, in years from today."""
    x = DATA_PROFILES[profile_id]["confidentiality_years"]
    points = [
        {
            "id": "today_session",
            "year": 0,
            "label": (
                "Today: lab TLS session"
                if key_establishment != "NOT_VERIFIED"
                else "Today: lab TLS connection rejected"
            ),
            "kind": "EVIDENCE",
            "detail": (
                f"Recorded experiment evidence: key establishment {key_establishment}."
                if key_establishment != "NOT_VERIFIED"
                else "Recorded experiment evidence: the connection was rejected, so no application data was exchanged."
            ),
        },
        (
            {
                "id": "harvest",
                "year": 0,
                "label": "Hypothetical: ciphertext harvested",
                "kind": "HYPOTHETICAL",
                "detail": (
                    "An adversary stores copies of the encrypted traffic to attack later. "
                    "Simulated; nothing was captured."
                ),
            }
            if key_establishment != "NOT_VERIFIED"
            else {
                # A rejected connection exchanged no application data, so
                # there is no application ciphertext to harvest.
                "id": "harvest",
                "year": 0,
                "label": "Harvest not applicable",
                "kind": "NOT_APPLICABLE",
                "detail": (
                    "The connection was rejected before any application data was sent, "
                    "so there is no application ciphertext to record."
                ),
            }
        ),
        {
            "id": "migration_done",
            "year": migration_years,
            "label": "Migration complete (your assumption)",
            "kind": "PARAMETER",
            "detail": (
                f"Systems that still use classical key establishment keep sending "
                f"classically protected traffic until year {migration_years}."
            ),
        },
        {
            "id": "migration_window_expires",
            "year": migration_years + x,
            "label": "Last classical traffic stops being confidential",
            "kind": "PARAMETER",
            "detail": (
                f"Traffic sent at the end of migration (year {migration_years}) stays "
                f"confidential until year {migration_years + x}. Mosca's inequality "
                f"compares this year with the assumed horizon."
            ),
        },
        {
            "id": "confidentiality_ends",
            "year": x,
            "label": "Confidentiality period ends",
            "kind": "PARAMETER",
            "detail": f"After {x} years the data no longer needs to stay secret.",
        },
        {
            "id": "crqc",
            "year": horizon_years,
            "label": "Hypothetical CRQC available",
            "kind": "HYPOTHETICAL",
            "detail": f"Assumed horizon of {horizon_years} years. A choice for this simulation, not a prediction.",
        },
    ]

    exposure = classification["harvest_exposure"]
    outcome_detail = {
        "EXPOSED_BEFORE_EXPIRY": (
            "Hypothetical future outcome: the harvested X25519 key exchange could become "
            "breakable while the data is still confidential. No decryption was performed."
        ),
        "EXPIRES_BEFORE_HORIZON": (
            "The data stops needing confidentiality no later than the assumed horizon "
            "(x <= z), so harvesting it today gains the adversary little in this model."
        ),
        "MITIGATED_BY_HYBRID": (
            "Hypothetical future outcome: the recorded session also used ML-KEM-768, so "
            "breaking harvested copies would additionally require defeating ML-KEM-768, "
            "which is designed to resist known quantum attacks under current assumptions. "
            "A mitigation, not a guarantee."
        ),
        "NO_SESSION_ESTABLISHED": (
            "No session was established in this experiment, so there is no application "
            "traffic to harvest."
        ),
    }[exposure]

    points.append({
        "id": "outcome",
        "year": horizon_years,
        "label": "Simulated outcome",
        "kind": "HYPOTHETICAL",
        "detail": outcome_detail,
    })

    return sorted(points, key=lambda p: (p["year"], _ORDER[p["id"]]))


_ORDER = {
    "today_session": 0,
    "harvest": 1,
    "migration_done": 2,
    "confidentiality_ends": 3,
    "migration_window_expires": 4,
    "crqc": 5,
    "outcome": 6,
}


def commentary(classification: dict, profile_id: str, horizon_years: int,
               migration_years: int, authentication: str) -> list[str]:
    """
    Plain-language commentary generated ONLY from the validated
    classification and the simulation parameters. No free model text.
    """
    profile = DATA_PROFILES[profile_id]
    x = profile["confidentiality_years"]
    lines = [
        f"Data profile: {profile['label']} ({profile['sensitivity'].lower()} sensitivity, "
        f"confidential for {x} years in this simulation).",
    ]

    exposure = classification["harvest_exposure"]
    # Terminology: "recorded" refers only to the real lab TLS session;
    # the adversary's copies are "harvested" and always hypothetical.
    if exposure == "EXPOSED_BEFORE_EXPIRY":
        lines.append(
            f"Today's recorded session used classical key establishment. The data must stay "
            f"confidential for {x} years, longer than the assumed {horizon_years}-year horizon "
            f"({x} > {horizon_years}), so traffic harvested today would be exposed in this "
            "hypothetical scenario."
        )
    elif exposure == "EXPIRES_BEFORE_HORIZON":
        if x == horizon_years:
            lines.append(
                f"Today's recorded session used classical key establishment. The data must stay "
                f"confidential for exactly {x} years, so its confidentiality requirement ends "
                f"when the assumed {horizon_years}-year horizon is reached (x = z). This model "
                "treats that boundary as not exposed, so traffic harvested today would not be "
                "exposed in this model."
            )
        else:
            lines.append(
                f"Today's recorded session used classical key establishment, but the data is "
                f"confidential for only {x} years, less than the assumed {horizon_years}-year "
                f"horizon ({x} < {horizon_years}), so traffic harvested today would not be "
                "exposed in this model."
            )
    elif exposure == "MITIGATED_BY_HYBRID":
        lines.append(
            "The session negotiated hybrid key establishment (X25519MLKEM768). Harvested "
            "traffic would also require breaking ML-KEM-768, which reduces HNDL exposure "
            "under current cryptographic assumptions. It does not guarantee absolute security."
        )
    else:
        lines.append(
            "The referenced experiment did not establish a session, so the HNDL risk of "
            "this connection cannot be assessed from it."
        )

    # Organisational migration risk is a separate question from the
    # exposure of today's recorded session: it covers traffic that is
    # still sent with classical key establishment while migration runs.
    if exposure != "NO_SESSION_ESTABLISHED":
        scope = (
            "This connection already negotiates hybrid key establishment, so "
            "this applies to any systems that still use classical key establishment: "
            if exposure == "MITIGATED_BY_HYBRID"
            else "Organisational migration risk, for traffic still sent classically "
                 "while migration runs: "
        )
        if classification["mosca_condition"] == "AT_RISK":
            lines.append(
                f"{scope}Mosca's inequality {x} + {migration_years} > {horizon_years} holds. "
                f"Traffic sent at the end of migration would still need to stay confidential "
                f"in year {x + migration_years}, after the assumed horizon."
            )
        else:
            lines.append(
                f"{scope}Mosca's inequality does not hold ({x} + {migration_years} <= "
                f"{horizon_years}). With these assumptions, migration finishes in time "
                "for this data profile."
            )

    if authentication == "CLASSICAL":
        lines.append(
            "Authentication was classical. HNDL is a confidentiality risk: a future quantum "
            "computer cannot retroactively forge the signature of a session that already "
            "happened, but classical authentication remains a risk for future active attacks."
        )
    elif authentication == "POST_QUANTUM":
        lines.append(
            "Authentication used ML-DSA-65. That addresses future active impersonation; "
            "HNDL exposure depends on key establishment."
        )

    urgency = classification["migration_urgency"].replace("_", " ").lower()
    lines.append(
        f"Suggested migration urgency for this connection in this simulation: {urgency}."
    )
    return lines
