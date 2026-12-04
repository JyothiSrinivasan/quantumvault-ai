"""
QuantumVault AI - Read-only audit API.

Local laboratory telemetry endpoints.
No audit modification or deletion operations.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.database import get_db
from app.models.db_models import (
    AuditLog,
    AdversarialTestResult,
)

from app.services.security_test_service import SecurityTestService
from app.security.tool_registry import ToolRegistry
from app.security.guardrails import Guardrails
from app.security.ownership import owner_clause, owns

import json

router = APIRouter()


def serialize_event(event: AuditLog) -> dict:
    """
    Return basic audit metadata.

    Raw details_json and input hashes are intentionally
    excluded until a safe detail projection is implemented.
    """

    return {
        "log_id": event.log_id,
        "timestamp": event.timestamp,
        "event_type": event.event_type,
        "actor": event.actor,
        "session_id": event.session_id,
        "outcome": event.outcome,
    }


@router.get("/events")
async def list_events(
    limit: int = Query(default=50, ge=1, le=200),
    event_type: str | None = Query(default=None, max_length=80),
    outcome: str | None = Query(default=None, max_length=40),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(AuditLog).where(owner_clause(AuditLog.owner_id))

    if event_type:
        stmt = stmt.where(
            AuditLog.event_type == event_type
        )

    if outcome:
        stmt = stmt.where(
            AuditLog.outcome == outcome
        )

    stmt = stmt.order_by(
        AuditLog.timestamp.desc(),
        AuditLog.log_id.desc(),
    ).limit(limit)

    result = await db.execute(stmt)
    events = result.scalars().all()

    return {
        "status": "SUCCESS",
        "count": len(events),
        "events": [
            serialize_event(event)
            for event in events
        ],
    }


@router.get("/events/{log_id}")
async def get_event(
    log_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    event = await db.get(AuditLog, str(log_id))

    if event is None or not owns(event):
        raise HTTPException(
            status_code=404,
            detail="Audit event not found.",
        )

    return {
        "status": "SUCCESS",
        "event": serialize_event(event),
    }


@router.get("/sessions/{session_id}")
async def get_session_events(
    session_id: UUID,
    limit: int = Query(default=100, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(AuditLog)
        .where(AuditLog.session_id == str(session_id))
        .where(owner_clause(AuditLog.owner_id))
        .order_by(
            AuditLog.timestamp.asc(),
            AuditLog.log_id.asc(),
        )
        .limit(limit)
    )

    result = await db.execute(stmt)
    events = result.scalars().all()

    return {
        "status": "SUCCESS",
        "session_id": str(session_id),
        "count": len(events),
        "events": [
            serialize_event(event)
            for event in events
        ],
    }


@router.get("/summary")
async def audit_summary(
    db: AsyncSession = Depends(get_db),
):
    # Step 34B.1: counts cover only the current visitor's records in public mode.
    scope = owner_clause(AuditLog.owner_id)

    total = await db.scalar(
        select(func.count()).select_from(AuditLog).where(scope)
    )

    outcomes_result = await db.execute(
        select(
            AuditLog.outcome,
            func.count(AuditLog.log_id),
        ).where(scope).group_by(AuditLog.outcome)
    )

    types_result = await db.execute(
        select(
            AuditLog.event_type,
            func.count(AuditLog.log_id),
        ).where(scope).group_by(AuditLog.event_type)
    )

    return {
        "status": "SUCCESS",
        "total_events": total or 0,
        "outcomes": {
            outcome: count
            for outcome, count in outcomes_result.all()
        },
        "event_types": {
            event_type: count
            for event_type, count in types_result.all()
        },
    }

@router.post("/security-tests/run")
async def run_security_tests(
    db: AsyncSession = Depends(get_db),
):

    # Step 34B.1 (G-2, related endpoint): CPU-bound suite off the event loop.
    suite = await run_in_threadpool(SecurityTestService.run_suite)

    audit_details = {
        "suite_id": suite["suite_id"],
        "mode": suite["mode"],
        "total_tests": suite["total_tests"],
        "passed_tests": suite["passed_tests"],
        "failed_tests": suite["failed_tests"],
        "pass_rate": suite["pass_rate"],
        "test_ids": [
            result["test_id"]
            for result in suite["results"]
        ],
    }

    if Guardrails.find_sensitive_fields(audit_details):
        raise HTTPException(
            status_code=500,
            detail="Unsafe audit metadata detected.",
        )

    for result in suite["results"]:

        db.add(
            AdversarialTestResult(
                test_id=result["test_id"],
                test_category=result["test_category"],
                input_category=result["input_category"],
                guardrail_decision=result[
                    "guardrail_decision"
                ],
                expected_decision=result[
                    "expected_decision"
                ],
                passed=int(result["passed"]),
                run_at=result["run_at"],
            )
        )

    db.add(
        AuditLog(
            log_id=suite["suite_id"],
            timestamp=suite["run_at"],
            event_type="ADVERSARIAL_SECURITY_TEST",
            actor="local_lab_operator",
            session_id=None,
            input_hash=None,
            outcome=suite["status"],
            details_json=json.dumps(audit_details),
        )
    )

    try:

        await db.commit()

    except Exception:

        await db.rollback()

        raise HTTPException(
            status_code=500,
            detail="Security test persistence failed.",
        )

    return {
        **suite,
        "audit_log_id": suite["suite_id"],
        "persisted": True,
    }

@router.get("/security-tests")
async def get_security_tests(
    limit: int = Query(
        default=100,
        ge=1,
        le=200,
    ),
    db: AsyncSession = Depends(get_db),
):

    stmt = (
        select(AdversarialTestResult)
        .where(owner_clause(AdversarialTestResult.owner_id))
        .order_by(
            AdversarialTestResult.run_at.desc(),
            AdversarialTestResult.test_id.asc(),
        )
        .limit(limit)
    )

    result = await db.execute(stmt)

    rows = result.scalars().all()

    tests = [
        {
            "test_id": row.test_id,
            "test_category": row.test_category,
            "input_category": row.input_category,
            "guardrail_decision": row.guardrail_decision,
            "expected_decision": row.expected_decision,
            "passed": bool(row.passed),
            "run_at": row.run_at,
        }
        for row in rows
    ]

    passed_count = sum(
        test["passed"] for test in tests
    )

    return {
        "status": "SUCCESS",
        "count": len(tests),
        "passed_tests": passed_count,
        "failed_tests": len(tests) - passed_count,
        "results": tests,
    }

@router.get("/permissions")
async def get_agent_permissions():

    return {
        "status": "SUCCESS",
        "policy": "DENY_BY_DEFAULT",
        "agent_permissions":
            ToolRegistry.get_permission_matrix(),
        "prohibited_tools": sorted(
            ToolRegistry.PROHIBITED_TOOLS
        ),
    }