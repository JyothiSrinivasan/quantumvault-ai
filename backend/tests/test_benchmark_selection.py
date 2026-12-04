
"""
QuantumVault AI - Compatible benchmark selection tests.
"""

from app.services.agent_orchestrator import (
    _select_compatible_benchmark_set,
)


def make_run(
    algorithm,
    payload=1024,
    iterations=100,
    mean=1.0,
    run_id=None,
):

    return {
        "status": "SUCCESS",
        "algorithm_id": algorithm,
        "payload_bytes": payload,
        "iterations": iterations,
        "verified_iterations": iterations,
        "run_id": run_id or f"run-{algorithm}",
        "audit_log_id": f"audit-{algorithm}",
        "measurements": {
            "total_experiment": {
                "mean_ms": mean,
                "median_ms": mean,
                "std_ms": 0.01,
                "p95_ms": mean + 0.02,
            }
        },
    }


def compatible_runs():

    return [
        make_run("hybrid", mean=0.35),
        make_run("mlkem", mean=0.22),
        make_run("x25519", mean=0.10),
    ]


def test_complete_compatible_set():

    result, error = (
        _select_compatible_benchmark_set(
            compatible_runs()
        )
    )

    assert error is None
    assert result["payload_bytes"] == 1024
    assert result["iterations"] == 100


def test_newest_incompatible_hybrid_is_skipped():

    history = [
        make_run(
            "hybrid",
            payload=10240,
            iterations=250,
            run_id="incompatible-hybrid",
        ),
        *compatible_runs(),
    ]

    result, error = (
        _select_compatible_benchmark_set(history)
    )

    assert error is None
    assert result["hybrid_run_id"] == "run-hybrid"
    assert result["payload_bytes"] == 1024


def test_missing_algorithm_returns_error():

    history = [
        make_run("x25519"),
        make_run("hybrid"),
    ]

    result, error = (
        _select_compatible_benchmark_set(history)
    )

    assert result is None
    assert error is not None


def test_different_payloads_are_not_combined():

    history = [
        make_run("x25519", payload=1024),
        make_run("mlkem", payload=2048),
        make_run("hybrid", payload=4096),
    ]

    result, error = (
        _select_compatible_benchmark_set(history)
    )

    assert result is None
    assert error is not None


def test_different_iterations_are_not_combined():

    history = [
        make_run("x25519", iterations=100),
        make_run("mlkem", iterations=200),
        make_run("hybrid", iterations=300),
    ]

    result, error = (
        _select_compatible_benchmark_set(history)
    )

    assert result is None
    assert error is not None


def test_aes_is_excluded():

    history = [
        make_run("aes", mean=0.001),
        *compatible_runs(),
    ]

    result, error = (
        _select_compatible_benchmark_set(history)
    )

    assert error is None
    assert result["fastest_algorithm"] == "x25519"


def test_newest_complete_configuration_selected():

    history = [
        make_run("hybrid", payload=2048),
        make_run("mlkem", payload=2048),
        make_run("x25519", payload=2048),
        *compatible_runs(),
    ]

    result, error = (
        _select_compatible_benchmark_set(history)
    )

    assert error is None
    assert result["payload_bytes"] == 2048


def test_audit_references_preserved():

    result, error = (
        _select_compatible_benchmark_set(
            compatible_runs()
        )
    )

    assert error is None

    for algorithm in [
        "x25519", "mlkem", "hybrid"
    ]:

        assert result[
            f"{algorithm}_audit_log_id"
        ] == f"audit-{algorithm}"


def test_empty_history():

    result, error = (
        _select_compatible_benchmark_set([])
    )

    assert result is None
    assert error is not None


def test_invalid_measurement_rejected():

    history = compatible_runs()

    history[0]["measurements"][
        "total_experiment"
    ]["mean_ms"] = float("nan")

    result, error = (
        _select_compatible_benchmark_set(history)
    )

    assert result is None
    assert error is not None


def test_invalid_verification_count_rejected():

    history = compatible_runs()

    history[0]["verified_iterations"] = 101

    result, error = (
        _select_compatible_benchmark_set(history)
    )

    assert result is None
    assert error is not None


def test_failed_benchmark_excluded():

    history = compatible_runs()

    history[0]["status"] = "FAILED"

    result, error = (
        _select_compatible_benchmark_set(history)
    )

    assert result is None
    assert error is not None
