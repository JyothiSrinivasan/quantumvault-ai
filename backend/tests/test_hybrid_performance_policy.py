
import pytest

from app.agents.performance_analyst import PerformanceAnalyst


def make_evidence(
    mlkem_overhead=30.0,
    hybrid_overhead=150.0,
    verification_rate=100.0,
):

    return {
        "mlkem_overhead_vs_x25519_pct": mlkem_overhead,
        "hybrid_overhead_vs_x25519_pct": hybrid_overhead,
        "fastest_algorithm": "x25519",
        "slowest_algorithm": "hybrid",
        "x25519_verification_rate_pct": verification_rate,
        "mlkem_verification_rate_pct": verification_rate,
        "hybrid_verification_rate_pct": verification_rate,
        "x25519_mean_ms": 0.1,
        "mlkem_mean_ms": (
            0.1 * (1 + mlkem_overhead / 100)
            if mlkem_overhead is not None
            else None
        ),
        "hybrid_mean_ms": (
            0.1 * (1 + hybrid_overhead / 100)
            if hybrid_overhead is not None
            else None
        ),
    }


@pytest.mark.parametrize(
    "mlkem,hybrid,rate,expected",
    [
        (30.0, 150.0, 100.0, False),
        (150.0, 30.0, 100.0, True),
        (30.0, 30.0, 100.0, True),
        (150.0, 150.0, 100.0, False),
        (30.0, 99.99, 100.0, True),
        (30.0, 100.0, 100.0, False),
        (30.0, 30.0, 94.0, False),
        (30.0, 30.0, 95.0, True),
        (30.0, None, 100.0, False),
    ],
)
def test_hybrid_performance_policy(
    mlkem,
    hybrid,
    rate,
    expected,
):

    agent = PerformanceAnalyst()

    evidence = make_evidence(
        mlkem,
        hybrid,
        rate,
    )

    output = agent.fallback_response(evidence)

    assert (
        output["migration_performance_feasible"]
        is expected
    )

    assert agent.validate_response(
        output,
        evidence,
    ).allowed


def test_false_feasibility_claim_blocked():

    agent = PerformanceAnalyst()

    evidence = make_evidence(
        mlkem_overhead=30.0,
        hybrid_overhead=150.0,
    )

    output = agent.fallback_response(evidence)

    output["migration_performance_feasible"] = True

    assert not agent.validate_response(
        output,
        evidence,
    ).allowed


def test_numeric_boolean_rejected():

    agent = PerformanceAnalyst()

    evidence = make_evidence()

    output = agent.fallback_response(evidence)

    output["verification_rates_acceptable"] = 1

    assert not agent.validate_response(
        output,
        evidence,
    ).allowed


def test_summary_includes_both_algorithms():

    agent = PerformanceAnalyst()

    output = agent.fallback_response(
        make_evidence()
    )

    summary = output["performance_summary"]

    assert "ML-KEM-768" in summary
    assert "hybrid" in summary
    assert "30.0%" in summary
    assert "150.0%" in summary


def test_summary_acknowledges_lab_limitations():

    agent = PerformanceAnalyst()

    output = agent.fallback_response(
        make_evidence()
    )

    summary = output["performance_summary"]

    assert "laboratory" in summary
    assert "application-specific" in summary
