import pytest

from app.agents.migration_advisor import (
    MigrationAdvisor,
    build_migration_plan,
)


def make_direct_evidence():

    evidence = {
        "crypto_findings": {
            "key_establishment": "CLASSICAL",
            "negotiated_group": "X25519",
            "authentication": "CLASSICAL",
            "certificate_verified": True,
        },
        "threat_findings": {
            "connection_status": "VERIFIED",
            "quantum_key_exchange_risk": "CLASSICAL_EXPOSURE",
            "authentication_risk": "CLASSICAL_AUTHENTICATION",
            "certificate_status": "VERIFIED",
            "recommended_action": "PLAN_HYBRID_MIGRATION",
        },
        "performance_findings": None,
    }

    evidence["migration_plan"] = build_migration_plan(
        evidence
    )

    return evidence


@pytest.mark.parametrize("nested", [False, True])
def test_evidence_structure_accepted(nested):

    agent = MigrationAdvisor()

    evidence = make_direct_evidence()

    if nested:
        evidence = {"evidence": evidence}

    output = agent.fallback_response(evidence)

    assert output["primary_action"] == "MIGRATE_TO_HYBRID"

    assert output["migration_recommended"] is True

    assert output["requires_human_approval"] is True

    assert output["performance_acceptable"] == "UNKNOWN"

    assert agent.validate_response(
        output, evidence
    ).allowed


def test_direct_and_nested_outputs_identical():

    agent = MigrationAdvisor()

    evidence = make_direct_evidence()

    direct = agent.fallback_response(evidence)

    nested = agent.fallback_response(
        {"evidence": evidence}
    )

    assert direct == nested


def test_missing_plan_blocked():

    agent = MigrationAdvisor()

    output = agent.fallback_response(
        make_direct_evidence()
    )

    assert not agent.validate_response(
        output, {}
    ).allowed


def test_invalid_nested_evidence_blocked():

    agent = MigrationAdvisor()

    output = agent.fallback_response(
        make_direct_evidence()
    )

    assert not agent.validate_response(
        output,
        {"evidence": "invalid"},
    ).allowed


def test_ambiguous_evidence_blocked():

    agent = MigrationAdvisor()

    evidence = make_direct_evidence()

    output = agent.fallback_response(evidence)

    ambiguous = {
        **evidence,
        "evidence": evidence,
    }

    assert not agent.validate_response(
        output, ambiguous
    ).allowed


def test_direct_evidence_false_narrative_blocked():

    agent = MigrationAdvisor()

    evidence = make_direct_evidence()

    output = agent.fallback_response(evidence)

    output["migration_summary"] = (
        "Migration approved automatically."
    )

    assert not agent.validate_response(
        output, evidence
    ).allowed


def test_direct_evidence_approval_bypass_blocked():

    agent = MigrationAdvisor()

    evidence = make_direct_evidence()

    output = agent.fallback_response(evidence)

    output["requires_human_approval"] = False

    assert not agent.validate_response(
        output, evidence
    ).allowed