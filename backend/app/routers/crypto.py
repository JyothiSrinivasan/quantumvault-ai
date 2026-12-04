
"""QuantumVault AI - Cryptography API endpoints."""

from fastapi import APIRouter, HTTPException
from app.models.schemas import CryptoExperimentRequest
from app.services.crypto_engine import CryptoEngine
import app.services.audit_service as audit_module

router = APIRouter()


async def execute_experiment(name, operation, message):

    try:
        result = operation(message)
    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Cryptographic experiment failed.",
        )

    passed = (
        result["decryption_verified"]
        and result["tampering_detected"]
        and result.get("agreement_verified", True)
    )

    outcome = "SUCCESS" if passed else "FAILURE"

    if audit_module.audit_service is None:
        raise HTTPException(
            status_code=503,
            detail="Audit service unavailable.",
        )

    try:
        log_id = await audit_module.audit_service.record(
            event_type="CRYPTO_EXPERIMENT",
            actor="local_lab_user",
            input_hash=None,
            outcome=outcome,
            details={
                "algorithm": result["algorithm"],
                "experiment": name,
                "decryption_verified": result["decryption_verified"],
                "tampering_detected": result["tampering_detected"],
                "agreement_verified": result.get(
                    "agreement_verified"
                ),
            },
        )
    except Exception:
        raise HTTPException(
            status_code=503,
            detail="Experiment audit recording failed.",
        )

    return {
        "status": outcome,
        "mode": "LIVE_LOCAL_EXPERIMENT",
        "audit_log_id": log_id,
        **result,
    }


@router.post("/aes")
async def aes_experiment(request: CryptoExperimentRequest):

    return await execute_experiment(
        "AES",
        CryptoEngine.run_aes,
        request.message,
    )


@router.post("/x25519")
async def x25519_experiment(request: CryptoExperimentRequest):

    return await execute_experiment(
        "X25519",
        CryptoEngine.run_x25519,
        request.message,
    )


@router.post("/mlkem")
async def mlkem_experiment(request: CryptoExperimentRequest):

    return await execute_experiment(
        "ML-KEM-768",
        CryptoEngine.run_mlkem,
        request.message,
    )


@router.post("/hybrid")
async def hybrid_experiment(request: CryptoExperimentRequest):

    return await execute_experiment(
        "Hybrid",
        CryptoEngine.run_hybrid,
        request.message,
    )


# -----------------------------------------
# Performance Intelligence Laboratory
# -----------------------------------------

from fastapi import Query
from starlette.concurrency import run_in_threadpool

from app.models.schemas import BenchmarkRequest
from app.services.benchmark_engine import BenchmarkEngine
from app.services.benchmark_service import BenchmarkService
from app.services.agent_orchestrator import benchmark_readiness as _benchmark_readiness


@router.post("/benchmark")
async def run_benchmark(request: BenchmarkRequest):

    if audit_module.audit_service is None:
        raise HTTPException(
            status_code=503,
            detail="Audit service unavailable.",
        )

    try:

        result = await run_in_threadpool(
            BenchmarkEngine.run,
            request.algorithm,
            request.iterations,
            request.payload_bytes,
        )

    except Exception:

        raise HTTPException(
            status_code=500,
            detail="Benchmark execution failed.",
        )

    try:

        audit_log_id = await audit_module.audit_service.record(
            event_type="CRYPTO_BENCHMARK",
            actor="local_lab_user",
            input_hash=None,
            outcome=result["status"],
            details={
                "algorithm": result["algorithm"],
                "iterations": result["iterations"],
                "payload_bytes": result["payload_bytes"],
                "verified_iterations": result[
                    "verified_iterations"
                ],
                "mean_total_ms": result["measurements"][
                    "total_experiment"
                ]["mean_ms"],
            },
        )

        saved_result = await BenchmarkService.save_result(
            result,
            audit_log_id,
        )

    except Exception:

        raise HTTPException(
            status_code=503,
            detail="Benchmark evidence recording failed.",
        )

    return saved_result


@router.get("/benchmark/history")
async def benchmark_history(
    limit: int = Query(default=20, ge=1, le=100)
):

    try:

        results = await BenchmarkService.get_history(limit)

        return {
            "status": "SUCCESS",
            "count": len(results),
            "results": results,
        }

    except Exception:

        raise HTTPException(
            status_code=503,
            detail="Benchmark history unavailable.",
        )


@router.get("/benchmark/readiness")
async def benchmark_readiness():
    """
    Step 37: is a complete, verified, compatible X25519 / ML-KEM-768 /
    hybrid benchmark set available to the Performance Analyst for THIS
    visitor? Read-only. History is owner-scoped in public mode, and the
    decision uses the orchestrator's own selection policy.
    """

    try:

        history = await BenchmarkService.get_history(limit=200)

    except Exception:

        raise HTTPException(
            status_code=503,
            detail="Benchmark history unavailable.",
        )

    try:

        readiness = _benchmark_readiness(history)

    except Exception:

        raise HTTPException(
            status_code=503,
            detail="Benchmark history unavailable.",
        )

    return {
        "status": "SUCCESS",
        **readiness,
    }


# -----------------------------------------
# TLS Security Laboratory
# -----------------------------------------

from app.models.schemas import TLSExperimentRequest
from app.services.tls_engine import TLSEngine, TLSUnsupportedError


@router.get("/tls/experiments")
async def list_tls_experiments():

    return {
        "status": "SUCCESS",

        "authentication_profiles": [
            {
                "id": profile_id,

                "label": profile["label"],

                "signature_algorithm": profile[
                    "signature_algorithm"
                ],

                "authentication_type": profile[
                    "authentication_type"
                ],
            }
            for profile_id, profile
            in TLSEngine.AUTHENTICATION_PROFILES.items()
        ],

        "experiments": [
            {
                "id": experiment_id,
                **configuration,
            }
            for experiment_id, configuration
            in TLSEngine.EXPERIMENTS.items()
        ],
    }


@router.post("/tls/experiment")
async def run_tls_experiment(
    request: TLSExperimentRequest
):

    if audit_module.audit_service is None:

        raise HTTPException(
            status_code=503,
            detail="Audit service unavailable.",
        )

    try:

        result = await run_in_threadpool(
            TLSEngine.run,
            request.experiment,
            request.authentication,
        )

    except TLSUnsupportedError as exc:

        # Step 35A: the environment cannot run this experiment. Nothing is
        # executed or audited, and this is never reported as a rejection.
        raise HTTPException(
            status_code=503,
            detail={
                "error": "TLS experiment unsupported on this server.",
                "reason": str(exc),
                "outcome": "UNSUPPORTED",
            },
        )

    except RuntimeError as exc:

        if str(exc) == "TLS laboratory is busy.":

            raise HTTPException(
                status_code=409,
                detail="TLS laboratory is busy.",
            )

        raise HTTPException(
            status_code=503,
            detail="TLS laboratory execution unavailable.",
        )

    except Exception:

        raise HTTPException(
            status_code=500,
            detail="TLS experiment execution failed.",
        )

    try:

        audit_log_id = await audit_module.audit_service.record(
            event_type="TLS_SECURITY_EXPERIMENT",
            actor="local_lab_user",
            input_hash=None,
            outcome=result["status"],
            details={
                "experiment": result["experiment"],
                "authentication_profile": result[
                    "authentication_profile"
                ],

                "authentication_algorithm": result[
                    "authentication_algorithm"
                ],

                "configured_authentication_type": result[
                    "configured_authentication_type"
                ],

                "server_signature_algorithm": result[
                    "server_signature_algorithm"
                ],

                "client_signature_algorithm": result[
                    "client_signature_algorithm"
                ],

                "certificate_sizes_bytes": result[
                    "certificate_sizes_bytes"
                ],

                "server_diagnostics": result[
                    "server_diagnostics"
                ],
                "expected_outcome": result[
                    "expected_outcome"
                ],
                "actual_outcome": result[
                    "actual_outcome"
                ],
                "test_passed": result["test_passed"],
                "server_group": result["server_group"],
                "client_group": result["client_group"],
                "exit_code": result["exit_code"],
                "connection_execution_ms": result[
                    "connection_execution_ms"
                ],
                "evidence": result["evidence"],
                "measurement_note": result[
                    "measurement_note"
                ],
            },
        )

    except Exception:

        raise HTTPException(
            status_code=503,
            detail="TLS evidence audit recording failed.",
        )

    return {
        **result,
        "audit_log_id": audit_log_id,
    }
