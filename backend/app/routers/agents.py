"""
QuantumVault AI - AI Agents Router

Exposes the controlled multi-agent investigation.
Agent identities remain server-controlled.
"""

from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.services.agent_orchestrator import model_inference, run_investigation
from app.services.tls_engine import TLSEngine


router = APIRouter()


class InvestigationRequest(BaseModel):

    model_config = ConfigDict(extra="forbid")

    tls_experiment: str = "classical"

    authentication: Literal[
        "rsa",
        "ecdsa_p256",
        "mldsa65",
    ] = "rsa"

    timeout_seconds: int = Field(
        default=120,
        ge=10,
        le=300,
        strict=True,
    )

    @field_validator("tls_experiment")
    @classmethod
    def validate_experiment(cls, v):

        allowed = set(TLSEngine.EXPERIMENTS.keys())

        if v not in allowed:
            raise ValueError(
                f"tls_experiment must be one of: {sorted(allowed)}"
            )

        return v


@router.post("/investigate")
async def run_full_investigation(
    request: InvestigationRequest,
):

    result = await run_investigation(
        tls_experiment=request.tls_experiment,
        timeout_seconds=request.timeout_seconds,
        authentication=request.authentication,
    )

    if result["status"] == "FAILED":

        raise HTTPException(
            status_code=422,
            detail={
                "error": "Investigation failed.",
                "reason": result.get("failure_reason"),
                "step_log": result.get("step_log", []),
            },
        )

    return result


# ─────────────────────────────────────────────────────────────────────────────
# Step 30A: Harvest-Now-Decrypt-Later educational simulation
# ─────────────────────────────────────────────────────────────────────────────

from uuid import UUID

import app.services.audit_service as audit_module
from app.agents.hndl_threat_analyst import HndlThreatAnalyst
from app.database import AsyncSessionLocal
from app.models.db_models import AuditLog
from app.security.ownership import owns
from app.services import hndl_engine


class HndlRequest(BaseModel):

    model_config = ConfigDict(extra="forbid")

    # The TLS evidence is loaded server-side from this audit record; the
    # client cannot supply or alter the evidence itself.
    tls_audit_log_id: UUID

    data_profile: Literal[
        "session_telemetry",
        "payment_records",
        "product_designs",
        "health_records",
        "government_archive",
    ]

    quantum_horizon_years: int = Field(
        default=15,
        ge=hndl_engine.HORIZON_RANGE[0],
        le=hndl_engine.HORIZON_RANGE[1],
        strict=True,
    )

    migration_years: int = Field(
        default=3,
        ge=hndl_engine.MIGRATION_RANGE[0],
        le=hndl_engine.MIGRATION_RANGE[1],
        strict=True,
    )

    # "llm": live local Threat Analyst (validated against the rules, with
    # deterministic fallback). "rules": deterministic rules only.
    analyst: Literal["llm", "rules"] = "llm"


def _analyst_summary(result):

    return {
        "execution_id": result["execution_id"],
        "agent_name": result["agent_name"],
        "model": result["model"],
        "status": result["status"],
        "mode": result["mode"],
        "attempts": result["attempts"],
        "execution_ms": result["execution_ms"],
        "output": result["output"],
        "security_events": result["security_events"],
        # Step 37: authoritative reason for the model's involvement.
        "model_inference": model_inference(result["security_events"]),
    }


@router.get("/threat-analyst/hndl/profiles")
async def hndl_profiles():

    return {
        "status": "SUCCESS",
        "mode": "EDUCATIONAL_SIMULATION",
        "disclaimer": hndl_engine.DISCLAIMER,
        "profiles": [
            {"id": profile_id, **profile}
            for profile_id, profile in hndl_engine.DATA_PROFILES.items()
        ],
        "quantum_horizon_years": {
            "min": hndl_engine.HORIZON_RANGE[0],
            "max": hndl_engine.HORIZON_RANGE[1],
            "note": "Hypothetical assumption chosen by the user, not a prediction.",
        },
        "migration_years": {
            "min": hndl_engine.MIGRATION_RANGE[0],
            "max": hndl_engine.MIGRATION_RANGE[1],
        },
    }


@router.post("/threat-analyst/hndl")
async def hndl_simulation(request: HndlRequest):

    if audit_module.audit_service is None:
        raise HTTPException(status_code=503, detail="Audit service unavailable.")

    tls_log_id = str(request.tls_audit_log_id)

    try:
        async with AsyncSessionLocal() as db:
            row = await db.get(AuditLog, tls_log_id)
    except Exception:
        raise HTTPException(status_code=503, detail="Audit evidence unavailable.")

    # Step 34B.1: another visitor's record is reported exactly like a missing one.
    if row is None or not owns(row):
        raise HTTPException(status_code=404, detail="TLS audit record not found.")

    try:
        tls = hndl_engine.tls_evidence_from_audit(row.event_type, row.details_json)
    except hndl_engine.HndlEvidenceError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    profile_id = request.data_profile
    horizon = request.quantum_horizon_years
    migration = request.migration_years

    rules = hndl_engine.assess(tls["key_establishment"], profile_id, horizon, migration)

    if request.analyst == "llm":
        agent = HndlThreatAnalyst()
        result = await agent.run(
            question=HndlThreatAnalyst.QUESTION,
            evidence=HndlThreatAnalyst.build_evidence(tls, profile_id, horizon, migration),
            tool=HndlThreatAnalyst.TOOL,
        )
        analyst = _analyst_summary(result)
    else:
        analyst = {
            "agent_name": HndlThreatAnalyst.agent_name,
            "status": "NOT_REQUESTED",
            "mode": "RULES_ONLY",
            "output": None,
            "security_events": [],
            "model_inference": "NOT_REQUESTED",
        }

    # The displayed classification is always the deterministic one. A
    # successful agent output is, by validation, identical to it.
    classification = rules

    comparison = [
        {
            "key_establishment": kind,
            "from_your_experiment": kind == tls["key_establishment"],
            **hndl_engine.assess(kind, profile_id, horizon, migration),
        }
        for kind in ("CLASSICAL", "HYBRID")
    ]

    try:
        log_id = await audit_module.audit_service.record(
            event_type="HNDL_SIMULATION",
            actor="threat_analyst" if request.analyst == "llm" else "local_lab_user",
            input_hash=None,
            outcome="SUCCESS",
            details={
                "simulation": "HYPOTHETICAL",
                "tls_audit_log_id": tls_log_id,
                "key_establishment": tls["key_establishment"],
                "data_profile": profile_id,
                "quantum_horizon_years": horizon,
                "migration_years": migration,
                "classification": classification,
                "analyst_mode": analyst["mode"],
                "analyst_status": analyst["status"],
                "analyst_model_inference": analyst.get("model_inference"),
                "agent_execution_id": analyst.get("execution_id"),
            },
        )
    except Exception:
        raise HTTPException(status_code=503, detail="HNDL audit recording failed.")

    return {
        "status": "SUCCESS",
        "mode": "EDUCATIONAL_SIMULATION",
        "disclaimer": hndl_engine.DISCLAIMER,
        "audit_log_id": log_id,
        "tls_evidence": {"audit_log_id": tls_log_id, **tls},
        "parameters": {
            "data_profile": {"id": profile_id, **hndl_engine.DATA_PROFILES[profile_id]},
            "quantum_horizon_years": horizon,
            "migration_years": migration,
        },
        "classification": classification,
        "timeline": hndl_engine.build_timeline(
            tls["key_establishment"], profile_id, horizon, migration, classification
        ),
        "commentary": hndl_engine.commentary(
            classification, profile_id, horizon, migration, tls["authentication"]
        ),
        "comparison": comparison,
        "comparison_note": (
            "Rule comparison for the same parameters. Only the row marked as "
            "your experiment comes from recorded evidence."
        ),
        "threat_analyst": analyst,
    }


@router.get("/experiments")
async def list_experiments():

    return {
        "experiments": list(
            TLSEngine.EXPERIMENTS.keys()
        ),

        "authentication_profiles": [
            {
                "id": profile_id,
                "label": profile["label"],
                "signature_algorithm": profile["signature_algorithm"],
                "authentication_type": profile["authentication_type"],
            }
            for profile_id, profile
            in TLSEngine.AUTHENTICATION_PROFILES.items()
        ],

        "note": (
            "Select a supported TLS experiment "
            "and authentication profile."
        ),
    }