"""QuantumVault AI - Controlled migration workflow API."""

import json
import logging

from uuid import UUID

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.database import AsyncSessionLocal

from app.models.db_models import (
    AgentOutput,
    Session,
)

from app.models.schemas import (
    WorkflowAdvanceRequest,
    WorkflowApprovalRequest,
    WorkflowRejectionRequest,
)

from app.security.guardrails import Guardrails
from app.security.ownership import isolation_enabled, owns

from app.services.workflow_engine import (
    WorkflowEngine,
    WorkflowError,
    ApprovalGateError,
    ApprovalReuseError,
    SessionNotFoundError,
    InvalidTransitionError,
    LabUnsupportedError,
)


router = APIRouter()

engine = WorkflowEngine()

logger = logging.getLogger(__name__)


# -----------------------------------------
# Centralized error handling
# -----------------------------------------

async def execute_operation(
    operation,
    *args,
    **kwargs,
):

    try:

        return await operation(
            *args,
            **kwargs,
        )

    except SessionNotFoundError:

        raise HTTPException(
            status_code=404,
            detail="Workflow session not found.",
        ) from None

    except ApprovalReuseError:

        raise HTTPException(
            status_code=409,
            detail="Migration decision or execution already recorded.",
        ) from None

    except ApprovalGateError:

        raise HTTPException(
            status_code=403,
            detail="Migration authorization requirements not satisfied.",
        ) from None

    except LabUnsupportedError as exc:

        # Step 35A: nothing was executed or recorded; the approval stays valid.
        raise HTTPException(
            status_code=503,
            detail={
                "error": "Migration verification unsupported on this server.",
                "reason": str(exc),
                "outcome": "UNSUPPORTED",
                "migration_executed": False,
            },
        ) from None

    except InvalidTransitionError:

        raise HTTPException(
            status_code=409,
            detail="Invalid workflow state transition.",
        ) from None

    except WorkflowError:

        raise HTTPException(
            status_code=422,
            detail="Workflow operation could not be completed.",
        ) from None

    except Exception as exc:

        logger.error(
            "Workflow operation failed: %s",
            type(exc).__name__,
        )

        raise HTTPException(
            status_code=500,
            detail="Internal workflow execution error.",
        ) from None


# -----------------------------------------
# Step 34B.1: visitor ownership
# -----------------------------------------

async def require_owned_session(session_id):
    """
    With visitor isolation on (public mode), every session operation first
    confirms the session belongs to the current guest visitor. A session of
    another visitor is reported exactly like a missing one (404), so ids
    cannot be probed. Local mode is unchanged.
    """

    if not isolation_enabled():
        return

    async with AsyncSessionLocal() as db:
        row = await db.get(Session, str(session_id))

    if not owns(row):
        raise HTTPException(
            status_code=404,
            detail="Workflow session not found.",
        )


# -----------------------------------------
# Session management
# -----------------------------------------

@router.post("/sessions", status_code=201)
async def create_session():

    return await execute_operation(
        engine.create_session
    )


@router.get("/sessions/{session_id}")
async def get_session(session_id: UUID):

    await require_owned_session(session_id)

    return await execute_operation(
        engine.get_session,
        str(session_id),
    )


# -----------------------------------------
# Discovery
# -----------------------------------------

@router.post("/sessions/{session_id}/discover")
async def discover(session_id: UUID):

    await require_owned_session(session_id)

    return await execute_operation(
        engine.discover,
        str(session_id),
    )


# -----------------------------------------
# AI investigation
# -----------------------------------------

@router.post("/sessions/{session_id}/investigate")
async def investigate(session_id: UUID):

    await require_owned_session(session_id)

    return await execute_operation(
        engine.investigate,
        str(session_id),
    )


# -----------------------------------------
# Migration recommendation
# -----------------------------------------

@router.post("/sessions/{session_id}/recommend")
async def recommend(session_id: UUID):

    await require_owned_session(session_id)

    return await execute_operation(
        engine.recommend,
        str(session_id),
    )


# -----------------------------------------
# Explicit state transitions
# -----------------------------------------

@router.post("/sessions/{session_id}/advance")
async def advance(
    session_id: UUID,
    request: WorkflowAdvanceRequest,
):

    await require_owned_session(session_id)

    transitions = {
        "INVESTIGATE": engine.advance_to_investigate,
        "RECOMMEND": engine.advance_to_recommend,
        "APPROVE": engine.advance_to_approve,
        "REPORT": engine.advance_to_report,
    }

    operation = transitions[
        request.target_phase
    ]

    return await execute_operation(
        operation,
        str(session_id),
    )


# -----------------------------------------
# Human approval
# -----------------------------------------

@router.post("/sessions/{session_id}/approve")
async def approve(
    session_id: UUID,
    request: WorkflowApprovalRequest,
):

    await require_owned_session(session_id)

    return await execute_operation(
        engine.record_approval,
        str(session_id),
        request.action_item_id,
        "APPROVED",
        acknowledge_performance_risk=(
            request.acknowledge_performance_risk
        ),
    )


# -----------------------------------------
# Human rejection
# -----------------------------------------

@router.post("/sessions/{session_id}/reject")
async def reject(
    session_id: UUID,
    request: WorkflowRejectionRequest,
):

    await require_owned_session(session_id)

    return await execute_operation(
        engine.record_approval,
        str(session_id),
        request.action_item_id,
        "REJECTED",
        rejection_reason=request.rejection_reason,
    )


# -----------------------------------------
# Migration execution and verification
# -----------------------------------------

@router.post("/sessions/{session_id}/verify")
async def verify(session_id: UUID):

    await require_owned_session(session_id)

    return await execute_operation(
        engine.execute_migration,
        str(session_id),
    )


# -----------------------------------------
# Retrieve stored workflow evidence
# -----------------------------------------

@router.get("/sessions/{session_id}/evidence")
async def get_evidence(session_id: UUID):

    sid = str(session_id)

    await require_owned_session(sid)

    await execute_operation(
        engine.get_session,
        sid,
    )

    async with AsyncSessionLocal() as db:

        query = await db.execute(
            select(AgentOutput)
            .where(
                AgentOutput.session_id == sid
            )
            .order_by(
                AgentOutput.created_at.asc()
            )
        )

        records = query.scalars().all()

        evidence = []

        for record in records:

            output = json.loads(
                record.output_json
            )

            if Guardrails.find_sensitive_fields(output):

                raise HTTPException(
                    status_code=500,
                    detail="Stored evidence failed security validation.",
                )

            evidence.append(
                {
                    "evidence_id": record.output_id,
                    "source": record.agent_name,
                    "phase": record.phase,
                    "created_at": record.created_at,
                    "output": output,
                }
            )

    return {
        "status": "SUCCESS",
        "session_id": sid,
        "count": len(evidence),
        "evidence": evidence,
    }


# -----------------------------------------
# Retrieve completed migration report
# -----------------------------------------

@router.get("/sessions/{session_id}/report")
async def get_report(session_id: UUID):

    sid = str(session_id)

    async with AsyncSessionLocal() as db:

        session = await db.get(
            Session,
            sid,
        )

        if session is None or not owns(session):

            raise HTTPException(
                status_code=404,
                detail="Workflow session not found.",
            )

        query = await db.execute(
            select(AgentOutput).where(
                AgentOutput.session_id == sid,
                AgentOutput.phase == "REPORT",
                AgentOutput.agent_name
                == "workflow_report_engine",
            )
        )

        record = query.scalar_one_or_none()

        if record is None:

            raise HTTPException(
                status_code=409,
                detail="Workflow report is not available yet.",
            )

        report = json.loads(
            record.output_json
        )

        if Guardrails.find_sensitive_fields(report):

            raise HTTPException(
                status_code=500,
                detail="Report failed security validation.",
            )

        return {
            "status": "SUCCESS",
            "session_id": sid,
            "report_id": record.output_id,
            "report": report,
        }