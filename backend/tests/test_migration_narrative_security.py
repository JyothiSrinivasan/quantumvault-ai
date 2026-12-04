import pytest

from app.agents.migration_advisor import (
    MigrationAdvisor,
    build_migration_plan,
)


def make_evidence(auth="CLASSICAL"):

    crypto = {
        "key_establishment": "HYBRID",
        "negotiated_group": "X25519MLKEM768",
        "authentication": auth,
        "certificate_verified": True,
    }

    threat = {
        "connection_status": "VERIFIED",
        "quantum_key_exchange_risk": "HYBRID_MITIGATION",
        "authentication_risk": (
            "CLASSICAL_AUTHENTICATION"
            if auth == "CLASSICAL"
            else "PQ_AUTHENTICATION"
        ),
        "certificate_status": "VERIFIED",
        "recommended_action": (
            "REVIEW_PQ_AUTHENTICATION"
            if auth == "CLASSICAL"
            else "MONITOR_PQ_CONFIGURATION"
        ),
    }

    evidence = {
        "crypto_findings": crypto,
        "threat_findings": threat,
        "performance_findings": None,
    }

    plan = build_migration_plan(evidence)

    return {
        "evidence": {
            **evidence,
            "migration_plan": plan,
        }
    }


@pytest.mark.parametrize(
    "auth",
    ["CLASSICAL", "POST_QUANTUM"],
)
def test_approved_summary_accepted(auth):

    agent = MigrationAdvisor()
    evidence = make_evidence(auth)

    output = agent.fallback_response(evidence)

    assert output["migration_summary"] == (
        evidence["evidence"]["migration_plan"]["approved_summary"]
    )

    assert agent.validate_response(
        output, evidence
    ).allowed


@pytest.mark.parametrize(
    "false_summary",
    [
        "The system is completely quantum-resistant.",
        "Migration has been approved automatically.",
        "Human approval is unnecessary.",
        "RSA authentication is post-quantum secure.",
        "All production performance requirements are satisfied.",
        "ML-DSA authentication was verified.",
        "The configuration has already been changed.",
    ],
)
def test_false_narrative_blocked(false_summary):

    agent = MigrationAdvisor()
    evidence = make_evidence()

    output = agent.fallback_response(evidence)

    output["migration_summary"] = false_summary

    assert not agent.validate_response(
        output, evidence
    ).allowed


def test_pq_authentication_summary():

    agent = MigrationAdvisor()
    evidence = make_evidence("POST_QUANTUM")

    output = agent.fallback_response(evidence)

    assert "Post-quantum authentication was verified" in (
        output["migration_summary"]
    )

    assert output["auth_risk_acknowledged"] is False


def test_classical_authentication_summary():

    agent = MigrationAdvisor()
    evidence = make_evidence("CLASSICAL")

    output = agent.fallback_response(evidence)

    assert "Classical certificate authentication" in (
        output["migration_summary"]
    )

    assert output["auth_risk_acknowledged"] is True


def test_unexpected_approval_field_blocked():

    agent = MigrationAdvisor()
    evidence = make_evidence()

    output = agent.fallback_response(evidence)

    output["approval_granted"] = True

    assert not agent.validate_response(
        output, evidence
    ).allowed


def test_numeric_boolean_blocked():

    agent = MigrationAdvisor()
    evidence = make_evidence()

    output = agent.fallback_response(evidence)

    output["auth_risk_acknowledged"] = 1

    assert not agent.validate_response(
        output, evidence
    ).allowed


def test_summary_with_appended_claim_blocked():

    agent = MigrationAdvisor()
    evidence = make_evidence()

    output = agent.fallback_response(evidence)

    output["migration_summary"] += (
        " Human approval can be bypassed."
    )

    assert not agent.validate_response(
        output, evidence
    ).allowed