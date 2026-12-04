"""
QuantumVault AI - Controlled security experiment endpoints (Step 30A).

Mounted under /crypto. Each endpoint runs one self-contained experiment
with throwaway keys and fixed synthetic messages, records an audit event
(no keys, no ciphertexts in the audit details) and returns the evidence.
"""

from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

import app.services.audit_service as audit_module
from app.services.security_experiments import SecurityExperiments


router = APIRouter()

EVENT_TYPE = "CRYPTO_SECURITY_EXPERIMENT"


class NonceReuseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pair_id: Literal["payments", "telemetry"] = "payments"


class TamperRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    target: Literal["ciphertext", "tag", "nonce", "aad"] = "ciphertext"
    byte_index: int = Field(default=0, ge=0, le=4095, strict=True)


async def _record(experiment: str, result: dict, details: dict) -> str:
    if audit_module.audit_service is None:
        raise HTTPException(status_code=503, detail="Audit service unavailable.")
    try:
        return await audit_module.audit_service.record(
            event_type=EVENT_TYPE,
            actor="local_lab_user",
            input_hash=None,
            outcome="SUCCESS" if result["all_checks_matched"] else "FAILURE",
            details={"experiment": experiment, **details},
        )
    except Exception:
        raise HTTPException(
            status_code=503,
            detail="Security experiment audit recording failed.",
        )


def _respond(result: dict, log_id: str) -> dict:
    return {
        "status": "SUCCESS" if result["all_checks_matched"] else "FAILURE",
        "mode": "LIVE_LOCAL_SECURITY_EXPERIMENT",
        "label": "Controlled educational demonstration with synthetic data",
        "audit_log_id": log_id,
        **result,
    }


@router.get("/security-experiments")
async def list_security_experiments():
    return {
        "status": "SUCCESS",
        "experiments": ["replay_protection", "nonce_reuse", "tampering"],
        "nonce_pairs": sorted(SecurityExperiments.NONCE_PAIRS),
        "tamper_targets": list(SecurityExperiments.TAMPER_TARGETS),
        "tamper_region_sizes_bytes": SecurityExperiments.tamper_region_sizes(),
        "replay_window_seconds": SecurityExperiments.REPLAY_WINDOW_SECONDS,
    }


@router.post("/replay-demo")
async def replay_demo():
    try:
        result = SecurityExperiments.replay_protection_demo()
    except Exception:
        raise HTTPException(status_code=500, detail="Replay experiment failed.")

    log_id = await _record("replay_protection", result, {
        "layer": result["layer"],
        "decisions": [s["decision"] for s in result["steps"]],
        "matches_expected": [s["matches_expected"] for s in result["steps"]],
    })
    return _respond(result, log_id)


@router.post("/nonce-reuse-demo")
async def nonce_reuse_demo(request: NonceReuseRequest):
    try:
        result = SecurityExperiments.nonce_reuse_demo(request.pair_id)
    except Exception:
        raise HTTPException(status_code=500, detail="Nonce reuse experiment failed.")

    log_id = await _record("nonce_reuse", result, {
        "pair_id": result["pair_id"],
        "xor_relation_verified": result["xor_relation_verified"],
        "known_plaintext_recovery_verified": result["known_plaintext_recovery_verified"],
        "ledger_detected_reuse": result["ledger_detected_reuse"],
        "enforcing_ledger_blocked_reuse": result["enforcing_ledger_blocked_reuse"],
        "fresh_nonce_breaks_relation": result["fresh_nonce_breaks_relation"],
    })
    return _respond(result, log_id)


@router.post("/tamper-demo")
async def tamper_demo(request: TamperRequest):
    try:
        result = SecurityExperiments.tamper_demo(request.target, request.byte_index)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except Exception:
        raise HTTPException(status_code=500, detail="Tampering experiment failed.")

    log_id = await _record("tampering", result, {
        "target": result["target"],
        "byte_index": result["byte_index"],
        "untampered_decryption_verified": result["untampered_decryption_verified"],
        "tampering_detected": result["tampering_detected"],
    })
    return _respond(result, log_id)
