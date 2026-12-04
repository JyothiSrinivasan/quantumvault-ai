"""
QuantumVault AI - Controlled Migration Workflow.

Persistent session state, configuration management,
approval binding and auditable phase transitions.
"""

import hashlib
import json

from starlette.concurrency import run_in_threadpool
from app.services.tls_engine import TLSEngine
from app.services.agent_orchestrator import run_investigation
from datetime import datetime, timezone
from uuid import uuid4
from sqlalchemy import select, update, text
from sqlalchemy.exc import IntegrityError
from app.database import AsyncSessionLocal
from app.models.db_models import (
    Session,
    LabConfiguration,
    ApprovalRecord,
    AgentOutput,
    AuditLog,
    RollbackConfiguration,
    VerificationResult,
)
from app.security.guardrails import Guardrails
from app.security.visitor import current_visitor


PHASES = (
    "DISCOVER",
    "INVESTIGATE",
    "RECOMMEND",
    "APPROVE",
    "VERIFY",
    "REPORT",
)

ACTION_ITEM_ID = "migrate-to-hybrid"


class WorkflowError(Exception):
    pass


class ApprovalGateError(WorkflowError):
    pass


class ApprovalReuseError(WorkflowError):
    pass


class SessionNotFoundError(WorkflowError):
    pass


class InvalidTransitionError(WorkflowError):
    pass


class LabUnsupportedError(WorkflowError):
    """Step 35A: the server cannot run the required TLS experiment.
    Raised before any state change; message is a fixed safe string."""


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def config_to_dict(config):
    return {
        "server_group": config.server_group,
        "client_group": config.client_group,
        "tls_version": config.tls_version,
        "authentication": config.authentication,
        "config_version": config.config_version,
    }


def configuration_hash(config):
    serialized = json.dumps(
        config,
        sort_keys=True,
        separators=(",", ":"),
    )

    return hashlib.sha256(
        serialized.encode("utf-8")
    ).hexdigest()


def add_audit(
    db,
    session_id,
    event_type,
    actor,
    outcome,
    details=None,
):
    details = details or {}

    if Guardrails.find_sensitive_fields(details):
        raise WorkflowError(
            "Sensitive audit data rejected."
        )

    log_id = str(uuid4())

    db.add(
        AuditLog(
            log_id=log_id,
            timestamp=utc_now(),
            event_type=event_type,
            actor=actor,
            session_id=session_id,
            input_hash=None,
            outcome=outcome,
            details_json=json.dumps(details),
            # Step 34B.1 (G-8): explicit guest ownership (flush hook is the
            # second layer).
            owner_id=current_visitor.get(),
        )
    )

    return log_id


class WorkflowEngine:

    @staticmethod
    async def create_session():

        session_id = str(uuid4())
        actor = "local_lab_operator"
        timestamp = utc_now()

        async with AsyncSessionLocal() as db:

            db.add(
                Session(
                    session_id=session_id,
                    actor=actor,
                    current_phase="DISCOVER",
                    created_at=timestamp,
                    completed_at=None,
                    owner_id=current_visitor.get(),
                )
            )

            await db.flush()

            config = LabConfiguration(
                session_id=session_id,
                server_group="X25519",
                client_group="X25519",
                tls_version="TLSv1.3",
                authentication="RSA",
                config_version=1,
                updated_at=timestamp,
            )

            db.add(config)

            add_audit(
                db,
                session_id,
                "WORKFLOW_SESSION_CREATED",
                actor,
                "SUCCESS",
                {
                    "phase": "DISCOVER",
                    "environment": "CONTROLLED_LOCAL_LAB",
                },
            )

            await db.commit()

        return {
            "session_id": session_id,
            "actor": actor,
            "current_phase": "DISCOVER",
            "configuration": config_to_dict(config),
            "created_at": timestamp,
        }

    @staticmethod
    async def get_session(session_id):

        async with AsyncSessionLocal() as db:

            session = await db.get(
                Session,
                session_id,
            )

            if session is None:
                raise SessionNotFoundError(
                    "Workflow session not found."
                )

            config = await db.get(
                LabConfiguration,
                session_id,
            )

            if config is None:
                raise WorkflowError(
                    "Laboratory configuration missing."
                )

            approval_query = await db.execute(
                select(ApprovalRecord).where(
                    ApprovalRecord.session_id == session_id
                )
            )

            approvals = approval_query.scalars().all()

            return {
                "session_id": session.session_id,
                "actor": session.actor,
                "current_phase": session.current_phase,
                "configuration": config_to_dict(config),
                "configuration_hash": configuration_hash(
                    config_to_dict(config)
                ),
                "created_at": session.created_at,
                "completed_at": session.completed_at,
                "approvals": [
                    {
                        "approval_id": item.approval_id,
                        "action_item_id": item.action_item_id,
                        "decision": item.decision,
                        "actor": item.actor,
                        "timestamp": item.timestamp,
                    }
                    for item in approvals
                ],
            }

    @staticmethod
    async def transition(
        session_id,
        expected_phase,
        next_phase,
    ):

        # Execution-sensitive transitions are deliberately
        # unavailable until the verification engine exists.
        allowed_transitions = {
            ("DISCOVER", "INVESTIGATE"),
            ("INVESTIGATE", "RECOMMEND"),
            ("RECOMMEND", "APPROVE"),
        }

        if (expected_phase, next_phase) not in allowed_transitions:
            raise InvalidTransitionError(
                "Transition is not currently permitted."
            )

        async with AsyncSessionLocal() as db:

            session = await db.get(
                Session,
                session_id,
            )

            if session is None:
                raise SessionNotFoundError(
                    "Workflow session not found."
                )

            if session.current_phase != expected_phase:
                raise InvalidTransitionError(
                    f"Expected {expected_phase}, "
                    f"found {session.current_phase}."
                )

            evidence_query = await db.execute(
                select(AgentOutput.output_id).where(
                    AgentOutput.session_id == session_id,
                    AgentOutput.phase == expected_phase,
                ).limit(1)
            )

            if evidence_query.scalar_one_or_none() is None:
                raise InvalidTransitionError(
                    "Required phase evidence is missing."
                )

            result = await db.execute(
                update(Session)
                .where(
                    Session.session_id == session_id,
                    Session.current_phase == expected_phase,
                )
                .values(current_phase=next_phase)
            )

            if result.rowcount != 1:
                raise InvalidTransitionError(
                    "Workflow state changed concurrently."
                )

            add_audit(
                db,
                session_id,
                "PHASE_TRANSITION",
                session.actor,
                next_phase,
                {
                    "previous_phase": expected_phase,
                    "new_phase": next_phase,
                },
            )

            await db.commit()

        return await WorkflowEngine.get_session(
            session_id
        )

    async def advance_to_investigate(self, session_id):
        return await self.transition(
            session_id,
            "DISCOVER",
            "INVESTIGATE",
        )

    async def advance_to_recommend(self, session_id):
        return await self.transition(
            session_id,
            "INVESTIGATE",
            "RECOMMEND",
        )

    async def advance_to_approve(self, session_id):
        return await self.transition(
            session_id,
            "RECOMMEND",
            "APPROVE",
        )

    @staticmethod
    async def discover(session_id):

        state = await WorkflowEngine.get_session(session_id)

        if state["current_phase"] != "DISCOVER":
            raise InvalidTransitionError(
                "Discovery is only permitted in DISCOVER phase."
            )

        config = state["configuration"]

        if (
            config["server_group"] != "X25519"
            or config["client_group"] != "X25519"
        ):
            raise WorkflowError(
                "Unsupported initial laboratory configuration."
            )

        try:
            result = await run_in_threadpool(
                TLSEngine.run,
                "classical",
            )
        except Exception as exc:
            raise WorkflowError(
                f"TLS discovery execution failed: "
                f"{type(exc).__name__}"
            ) from exc

        evidence = result.get("evidence", {})

        verified = (
            result.get("status") == "SUCCESS"
            and result.get("test_passed") is True
            and result.get("actual_outcome") == "CONNECTED"
            and evidence.get("protocol") == "TLSv1.3"
            and evidence.get("negotiated_group") == "X25519"
            and evidence.get("certificate_verified") is True
            and evidence.get("http_status") == 200
        )

        if not verified:
            raise WorkflowError(
                "Classical TLS discovery could not be verified."
            )

        safe_evidence = {
            "protocol": evidence.get("protocol"),
            "negotiated_group": evidence.get("negotiated_group"),
            "cipher_suite": evidence.get("cipher_suite"),
            "signature_algorithm": evidence.get(
                "signature_algorithm"
            ),
            "certificate_verified": evidence.get(
                "certificate_verified"
            ),
            "http_status": evidence.get("http_status"),
            "connection_execution_ms": result.get(
                "connection_execution_ms"
            ),
        }

        guard = Guardrails.scan_evidence(safe_evidence)

        if not guard.allowed:
            raise WorkflowError(
                "Discovery evidence rejected by guardrails."
            )

        async with AsyncSessionLocal() as db:

            session = await db.get(Session, session_id)
            active_config = await db.get(
                LabConfiguration,
                session_id,
            )

            if (
                session is None
                or active_config is None
                or session.current_phase != "DISCOVER"
                or config_to_dict(active_config) != config
            ):
                raise InvalidTransitionError(
                    "Workflow state changed during discovery."
                )

            output_id = str(uuid4())

            db.add(
                AgentOutput(
                    output_id=output_id,
                    session_id=session_id,
                    agent_name="tls_discovery_engine",
                    phase="DISCOVER",
                    output_json=json.dumps(safe_evidence),
                    created_at=utc_now(),
                )
            )

            audit_id = add_audit(
                db,
                session_id,
                "TLS_DISCOVERY",
                "tls_discovery_engine",
                "SUCCESS",
                safe_evidence,
            )

            await db.commit()

        return {
            "session_id": session_id,
            "status": "SUCCESS",
            "mode": "LIVE_LOCAL_TLS_DISCOVERY",
            "current_phase": "DISCOVER",
            "evidence_id": output_id,
            "audit_log_id": audit_id,
            "evidence": safe_evidence,
        }

    @staticmethod
    async def investigate(session_id):

        state = await WorkflowEngine.get_session(session_id)

        if state["current_phase"] != "INVESTIGATE":
            raise InvalidTransitionError(
                "Investigation requires INVESTIGATE phase."
            )

        if state["configuration"]["server_group"] != "X25519":
            raise WorkflowError(
                "Unsupported investigation configuration."
            )

        result = await run_investigation(
            tls_experiment="classical",
            timeout_seconds=180,
        )

        if result.get("status") != "SUCCESS":
            raise WorkflowError(
                "AI investigation did not complete successfully."
            )

        recommendation = result.get(
            "migration_recommendation"
        ) or {}

        if (
            result.get("requires_human_approval") is not True
            or recommendation.get(
                "requires_human_approval"
            ) is not True
            or recommendation.get(
                "primary_action"
            ) != "MIGRATE_TO_HYBRID"
        ):
            raise WorkflowError(
                "Migration recommendation failed validation."
            )

        investigation_evidence = {
            "investigation_id": result["investigation_id"],
            "investigation_session_id": result["session_id"],
            "agent_results": result["agent_results"],
            "migration_recommendation": recommendation,
            "audit_log_ids": result["audit_log_ids"],
            "security_events_summary": result[
                "security_events_summary"
            ],
        }

        if Guardrails.find_sensitive_fields(
            investigation_evidence
        ):
            raise WorkflowError(
                "Sensitive investigation evidence rejected."
            )

        async with AsyncSessionLocal() as db:

            session = await db.get(Session, session_id)
            active_config = await db.get(
                LabConfiguration,
                session_id,
            )

            if (
                session is None
                or active_config is None
                or session.current_phase != "INVESTIGATE"
                or config_to_dict(active_config)
                != state["configuration"]
            ):
                raise InvalidTransitionError(
                    "Workflow state changed during investigation."
                )

            output_id = str(uuid4())

            db.add(
                AgentOutput(
                    output_id=output_id,
                    session_id=session_id,
                    agent_name="agent_orchestrator",
                    phase="INVESTIGATE",
                    output_json=json.dumps(
                        investigation_evidence
                    ),
                    created_at=utc_now(),
                )
            )

            audit_id = add_audit(
                db,
                session_id,
                "WORKFLOW_INVESTIGATION",
                "agent_orchestrator",
                "SUCCESS",
                {
                    "investigation_id": result[
                        "investigation_id"
                    ],
                    "investigation_session_id": result[
                        "session_id"
                    ],
                    "primary_action": recommendation[
                        "primary_action"
                    ],
                    "requires_human_approval": True,
                    "audit_log_ids": result["audit_log_ids"],
                },
            )

            await db.commit()

        return {
            "session_id": session_id,
            "status": "SUCCESS",
            "current_phase": "INVESTIGATE",
            "evidence_id": output_id,
            "audit_log_id": audit_id,
            **investigation_evidence,
        }        

    @staticmethod
    async def recommend(session_id):

        async with AsyncSessionLocal() as db:

            await db.execute(text("BEGIN IMMEDIATE"))

            session = await db.get(Session, session_id)
            config = await db.get(
                LabConfiguration, session_id
            )

            if session is None:
                raise SessionNotFoundError(
                    "Session not found."
                )

            if (
                config is None
                or session.current_phase != "RECOMMEND"
            ):
                raise InvalidTransitionError(
                    "Recommendation requires RECOMMEND phase."
                )

            existing = await db.execute(
                select(AgentOutput).where(
                    AgentOutput.session_id == session_id,
                    AgentOutput.phase == "RECOMMEND",
                )
            )

            if existing.scalars().first() is not None:
                raise InvalidTransitionError(
                    "Recommendation already recorded."
                )

            query = await db.execute(
                select(AgentOutput)
                .where(
                    AgentOutput.session_id == session_id,
                    AgentOutput.phase == "INVESTIGATE",
                    AgentOutput.agent_name == "agent_orchestrator",
                )
                .order_by(AgentOutput.created_at.desc())
                .limit(1)
            )

            investigation = query.scalar_one_or_none()

            if investigation is None:
                raise WorkflowError(
                    "Investigation evidence missing."
                )

            data = json.loads(
                investigation.output_json
            )

            recommendation = data[
                "migration_recommendation"
            ]

            if (
                recommendation.get("primary_action")
                != "MIGRATE_TO_HYBRID"
                or recommendation.get("recommended_algorithm")
                != "X25519MLKEM768"
                or recommendation.get("requires_human_approval")
                is not True
            ):
                raise WorkflowError(
                    "Unsupported migration recommendation."
                )

            current = config_to_dict(config)

            if (
                current["server_group"] != "X25519"
                or current["client_group"] != "X25519"
            ):
                raise WorkflowError(
                    "Unsupported source configuration."
                )

            target = {
                **current,
                "server_group": "X25519MLKEM768",
                "client_group": "X25519MLKEM768",
                "config_version": current["config_version"] + 1,
            }

            action = {
                "action_item_id": ACTION_ITEM_ID,
                "description": (
                    "Migrate laboratory TLS key establishment "
                    "from X25519 to X25519MLKEM768."
                ),
                "priority": recommendation[
                    "migration_urgency"
                ],
                "current_configuration": current,
                "target_configuration": target,
                "config_state_hash": configuration_hash(
                    current
                ),
                "target_config_hash": configuration_hash(
                    target
                ),
                "performance_acceptable": recommendation[
                    "performance_acceptable"
                ],
                "requires_human_approval": True,
                "authentication_remains_classical": True,
                "investigation_evidence_id": (
                    investigation.output_id
                ),
                "audit_log_ids": data["audit_log_ids"],
                "verification_step": recommendation[
                    "verification_step"
                ],
                "rollback_step": recommendation[
                    "rollback_step"
                ],
                "disclaimer": recommendation[
                    "disclaimer"
                ],
            }

            if Guardrails.find_sensitive_fields(action):
                raise WorkflowError(
                    "Sensitive recommendation data rejected."
                )

            output_id = str(uuid4())

            db.add(
                AgentOutput(
                    output_id=output_id,
                    session_id=session_id,
                    agent_name="migration_recommendation",
                    phase="RECOMMEND",
                    output_json=json.dumps(action),
                    created_at=utc_now(),
                )
            )

            audit_id = add_audit(
                db,
                session_id,
                "MIGRATION_RECOMMENDATION",
                session.actor,
                "PENDING_APPROVAL",
                {
                    "action_item_id": ACTION_ITEM_ID,
                    "source_group": current["server_group"],
                    "target_group": target["server_group"],
                    "config_state_hash": action[
                        "config_state_hash"
                    ],
                    "target_config_hash": action[
                        "target_config_hash"
                    ],
                    "performance_acceptable": action[
                        "performance_acceptable"
                    ],
                },
            )

            await db.commit()

        return {
            "status": "SUCCESS",
            "session_id": session_id,
            "evidence_id": output_id,
            "audit_log_id": audit_id,
            "action_item": action,
        }        

    @staticmethod
    async def record_approval(
        session_id,
        action_item_id,
        decision,
        rejection_reason=None,
        acknowledge_performance_risk=False,
    ):

        if decision not in {"APPROVED", "REJECTED"}:
            raise WorkflowError(
                "Invalid approval decision."
            )

        if action_item_id != ACTION_ITEM_ID:
            raise WorkflowError(
                "Unknown migration action."
            )

        if decision == "REJECTED":

            if (
                not isinstance(rejection_reason, str)
                or not rejection_reason.strip()
                or len(rejection_reason) > 500
            ):
                raise WorkflowError(
                    "A valid rejection reason is required."
                )

            guard = Guardrails.scan_input(
                rejection_reason
            )

            if not guard.allowed:
                raise WorkflowError(
                    "Rejection reason failed validation."
                )

        else:
            rejection_reason = None

        async with AsyncSessionLocal() as db:

            await db.execute(text("BEGIN IMMEDIATE"))

            session = await db.get(Session, session_id)
            config = await db.get(
                LabConfiguration, session_id
            )

            if session is None:
                raise SessionNotFoundError(
                    "Session not found."
                )

            existing = await db.execute(
                select(ApprovalRecord).where(
                    ApprovalRecord.session_id == session_id,
                    ApprovalRecord.action_item_id
                    == action_item_id,
                )
            )

            if existing.scalars().first() is not None:
                raise ApprovalReuseError(
                    "A decision has already been recorded."
                )

            if (
                config is None
                or session.current_phase != "APPROVE"
            ):
                raise ApprovalGateError(
                    "Approval requires APPROVE phase."
                )

            query = await db.execute(
                select(AgentOutput).where(
                    AgentOutput.session_id == session_id,
                    AgentOutput.phase == "RECOMMEND",
                    AgentOutput.agent_name
                    == "migration_recommendation",
                )
            )

            stored = query.scalar_one_or_none()

            if stored is None:
                raise ApprovalGateError(
                    "Migration action is missing."
                )

            action = json.loads(stored.output_json)

            current_hash = configuration_hash(
                config_to_dict(config)
            )

            if (
                action["action_item_id"] != action_item_id
                or action["config_state_hash"] != current_hash
            ):
                raise ApprovalGateError(
                    "Configuration changed after recommendation."
                )

            if (
                decision == "APPROVED"
                and action["performance_acceptable"] != "YES"
                and acknowledge_performance_risk is not True
            ):
                raise ApprovalGateError(
                    "Performance risk must be acknowledged."
                )

            approval_id = str(uuid4())
            timestamp = utc_now()

            db.add(
                ApprovalRecord(
                    approval_id=approval_id,
                    session_id=session_id,
                    action_item_id=action_item_id,
                    actor=session.actor,
                    decision=decision,
                    rejection_reason=rejection_reason,
                    config_state_hash=current_hash,
                    timestamp=timestamp,
                )
            )

            audit_id = add_audit(
                db,
                session_id,
                "HUMAN_MIGRATION_DECISION",
                session.actor,
                decision,
                {
                    "approval_id": approval_id,
                    "action_item_id": action_item_id,
                    "config_state_hash": current_hash,
                    "target_config_hash": action[
                        "target_config_hash"
                    ],
                    "performance_risk_acknowledged": (
                        acknowledge_performance_risk is True
                    ),
                },
            )

            try:
                await db.commit()
            except IntegrityError:
                await db.rollback()
                raise ApprovalReuseError(
                    "Duplicate approval rejected."
                ) from None

        return {
            "status": "SUCCESS",
            "session_id": session_id,
            "approval_id": approval_id,
            "audit_log_id": audit_id,
            "action_item_id": action_item_id,
            "decision": decision,
            "configuration_hash": current_hash,
            "migration_executed": False,
            "timestamp": timestamp,
        }

    @staticmethod
    def validate_tls_connection(result, expected_group):

        evidence = result.get("evidence") or {}

        return (
            result.get("status") == "SUCCESS"
            and result.get("test_passed") is True
            and result.get("actual_outcome") == "CONNECTED"
            and evidence.get("protocol") == "TLSv1.3"
            and evidence.get("negotiated_group") == expected_group
            and evidence.get("certificate_verified") is True
            and evidence.get("verified_peername") == "localhost"
            and evidence.get("http_status") == 200
            and str(
                evidence.get("signature_algorithm") or ""
            ).startswith("rsa_")
        )

    @staticmethod
    async def execute_migration(session_id):

        # Step 35A pre-flight: verification needs a hybrid (X25519MLKEM768)
        # handshake. If this server cannot perform one, stop BEFORE the
        # snapshot, configuration change or any audit record, so an
        # unsupported environment is never recorded as a failed migration.
        # The human approval stays valid and unused.
        reason = await run_in_threadpool(
            TLSEngine.unsupported_reason,
            "hybrid",
            "rsa",
        )

        if reason:
            raise LabUnsupportedError(reason)

        async with AsyncSessionLocal() as db:

            await db.execute(text("BEGIN IMMEDIATE"))

            session = await db.get(Session, session_id)

            config = await db.get(
                LabConfiguration, session_id
            )

            if session is None:
                raise SessionNotFoundError(
                    "Session not found."
                )

            if (
                config is None
                or session.current_phase != "APPROVE"
            ):
                raise ApprovalGateError(
                    "Migration requires APPROVE phase."
                )

            approval_query = await db.execute(
                select(ApprovalRecord).where(
                    ApprovalRecord.session_id == session_id,
                    ApprovalRecord.action_item_id
                    == ACTION_ITEM_ID,
                )
            )

            approval = approval_query.scalar_one_or_none()

            if (
                approval is None
                or approval.decision != "APPROVED"
            ):
                raise ApprovalGateError(
                    "Valid human approval required."
                )

            current = config_to_dict(config)
            current_hash = configuration_hash(current)

            if approval.config_state_hash != current_hash:
                raise ApprovalGateError(
                    "Approved configuration has changed."
                )

            recommendation_query = await db.execute(
                select(AgentOutput).where(
                    AgentOutput.session_id == session_id,
                    AgentOutput.phase == "RECOMMEND",
                    AgentOutput.agent_name
                    == "migration_recommendation",
                )
            )

            recommendation = (
                recommendation_query.scalar_one_or_none()
            )

            if recommendation is None:
                raise ApprovalGateError(
                    "Migration recommendation missing."
                )

            action = json.loads(
                recommendation.output_json
            )

            target = {
                **current,
                "server_group": "X25519MLKEM768",
                "client_group": "X25519MLKEM768",
                "config_version": current["config_version"] + 1,
            }

            if (
                current["server_group"] != "X25519"
                or current["client_group"] != "X25519"
                or current["tls_version"] != "TLSv1.3"
                or current["authentication"] != "RSA"
                or action["action_item_id"] != ACTION_ITEM_ID
                or action["config_state_hash"] != current_hash
                or action["target_configuration"] != target
                or action["target_config_hash"]
                != configuration_hash(target)
            ):
                raise ApprovalGateError(
                    "Migration configuration validation failed."
                )

            # Confirm the approved target matches the
            # original approval audit record.

            audit_query = await db.execute(
                select(AuditLog).where(
                    AuditLog.session_id == session_id,
                    AuditLog.event_type
                    == "HUMAN_MIGRATION_DECISION",
                    AuditLog.outcome == "APPROVED",
                )
            )

            approval_audits = audit_query.scalars().all()

            approval_bound = False

            for event in approval_audits:

                details = json.loads(
                    event.details_json or "{}"
                )

                if (
                    details.get("approval_id")
                    == approval.approval_id
                    and details.get("action_item_id")
                    == ACTION_ITEM_ID
                    and details.get("config_state_hash")
                    == current_hash
                    and details.get("target_config_hash")
                    == configuration_hash(target)
                    and (
                        action["performance_acceptable"] == "YES"
                        or details.get(
                            "performance_risk_acknowledged"
                        ) is True
                    )
                ):
                    approval_bound = True
                    break

            if not approval_bound:
                raise ApprovalGateError(
                    "Approval target binding could not be verified."
                )

            # Prevent repeated migration execution.

            previous_query = await db.execute(
                select(VerificationResult).where(
                    VerificationResult.session_id == session_id,
                    VerificationResult.action_item_id
                    == ACTION_ITEM_ID,
                )
            )

            if previous_query.scalars().first() is not None:
                raise ApprovalReuseError(
                    "Migration has already been executed."
                )

            # Save the original laboratory configuration.

            snapshot_id = str(uuid4())

            db.add(
                RollbackConfiguration(
                    snapshot_id=snapshot_id,
                    session_id=session_id,
                    action_item_id=ACTION_ITEM_ID,
                    config_snapshot=json.dumps(current),
                    created_at=utc_now(),
                )
            )

            add_audit(
                db,
                session_id,
                "ROLLBACK_SNAPSHOT_CREATED",
                session.actor,
                "SUCCESS",
                {
                    "snapshot_id": snapshot_id,
                    "configuration_hash": current_hash,
                },
            )

            session.current_phase = "VERIFY"

            config.server_group = target["server_group"]
            config.client_group = target["client_group"]
            config.config_version = target["config_version"]
            config.updated_at = utc_now()

            await db.flush()

            add_audit(
                db,
                session_id,
                "MIGRATION_EXECUTION",
                session.actor,
                "STARTED",
                {
                    "approval_id": approval.approval_id,
                    "snapshot_id": snapshot_id,
                    "algorithm_before": current["server_group"],
                    "algorithm_after": target["server_group"],
                },
            )

            tls_result = {}
            failure_reason = None

            try:

                tls_result = await run_in_threadpool(
                    TLSEngine.run,
                    "hybrid",
                )

                verified = (
                    WorkflowEngine.validate_tls_connection(
                        tls_result,
                        target["server_group"],
                    )
                )

                if not verified:
                    failure_reason = (
                        "Hybrid TLS verification failed."
                    )

            except Exception as exc:

                verified = False

                failure_reason = (
                    f"TLS execution failed: "
                    f"{type(exc).__name__}"
                )

            evidence = tls_result.get("evidence") or {}

            safe_evidence = {
                "protocol": evidence.get("protocol"),
                "negotiated_group": evidence.get(
                    "negotiated_group"
                ),
                "certificate_verified": evidence.get(
                    "certificate_verified"
                ),
                "http_status": evidence.get("http_status"),
                "signature_algorithm": evidence.get(
                    "signature_algorithm"
                ),
                "connection_execution_ms": tls_result.get(
                    "connection_execution_ms"
                ),
            }

            if not Guardrails.scan_evidence(
                safe_evidence
            ).allowed:

                verified = False
                safe_evidence = {}

                failure_reason = (
                    "Verification evidence rejected."
                )

            rollback_status = "NOT_REQUIRED"
            rollback_evidence = None

            if not verified:

                # Restore the original cryptographic profile.
                # Increase version to invalidate old approvals.

                config.server_group = current["server_group"]
                config.client_group = current["client_group"]
                config.tls_version = current["tls_version"]
                config.authentication = current["authentication"]

                config.config_version = (
                    target["config_version"] + 1
                )

                config.updated_at = utc_now()

                try:

                    recovery = await run_in_threadpool(
                        TLSEngine.run,
                        "classical",
                    )

                    recovered = (
                        WorkflowEngine.validate_tls_connection(
                            recovery,
                            current["server_group"],
                        )
                    )

                    facts = recovery.get("evidence") or {}

                    rollback_evidence = {
                        "negotiated_group": facts.get(
                            "negotiated_group"
                        ),
                        "certificate_verified": facts.get(
                            "certificate_verified"
                        ),
                        "http_status": facts.get("http_status"),
                    }

                    if not Guardrails.scan_evidence(
                        rollback_evidence
                    ).allowed:

                        recovered = False
                        rollback_evidence = None

                    rollback_status = (
                        "VERIFIED"
                        if recovered
                        else "RECOVERY_NOT_VERIFIED"
                    )

                except Exception:

                    rollback_status = (
                        "RECOVERY_NOT_VERIFIED"
                    )

                add_audit(
                    db,
                    session_id,
                    "MIGRATION_ROLLBACK",
                    session.actor,
                    rollback_status,
                    {
                        "snapshot_id": snapshot_id,
                        "restored_group": config.server_group,
                        "recovery_evidence": rollback_evidence,
                    },
                )

            outcome = "SUCCESS" if verified else "FAILURE"

            result_id = str(uuid4())

            db.add(
                VerificationResult(
                    result_id=result_id,
                    session_id=session_id,
                    action_item_id=ACTION_ITEM_ID,
                    outcome=outcome,
                    algorithm_before=current["server_group"],
                    algorithm_after=target["server_group"],
                    negotiated_group=safe_evidence.get(
                        "negotiated_group"
                    ),
                    failure_reason=failure_reason,
                    created_at=utc_now(),
                )
            )

            audit_id = add_audit(
                db,
                session_id,
                "MIGRATION_VERIFICATION",
                session.actor,
                outcome,
                {
                    "result_id": result_id,
                    "snapshot_id": snapshot_id,
                    "evidence": safe_evidence,
                    "rollback_status": rollback_status,
                },
            )

            final_configuration = config_to_dict(config)

            await db.commit()

        return {
            "status": outcome,
            "session_id": session_id,
            "current_phase": "VERIFY",
            "mode": "CONTROLLED_LOCAL_TLS_MIGRATION",
            "approval_id": approval.approval_id,
            "verification_id": result_id,
            "snapshot_id": snapshot_id,
            "audit_log_id": audit_id,
            "configuration_before": current,
            "attempted_configuration": target,
            "configuration_after": final_configuration,
            "verification_evidence": safe_evidence,
            "failure_reason": failure_reason,
            "rollback_status": rollback_status,
            "rollback_evidence": rollback_evidence,
            "authentication_remains_classical": True,
        }

    @staticmethod
    async def advance_to_report(session_id):

        async with AsyncSessionLocal() as db:

            await db.execute(text("BEGIN IMMEDIATE"))

            session = await db.get(Session, session_id)

            if session is None:
                raise SessionNotFoundError(
                    "Session not found."
                )

            if session.current_phase != "VERIFY":
                raise InvalidTransitionError(
                    "Report requires VERIFY phase."
                )

            config = await db.get(
                LabConfiguration,
                session_id,
            )

            if config is None:
                raise WorkflowError(
                    "Laboratory configuration missing."
                )

            query = await db.execute(
                select(VerificationResult).where(
                    VerificationResult.session_id
                    == session_id,
                    VerificationResult.action_item_id
                    == ACTION_ITEM_ID,
                )
            )

            verification = query.scalar_one_or_none()

            if verification is None:
                raise InvalidTransitionError(
                    "Verification evidence is missing."
                )

            audit_query = await db.execute(
                select(AuditLog).where(
                    AuditLog.session_id == session_id,
                    AuditLog.event_type
                    == "MIGRATION_VERIFICATION",
                )
            )

            verification_audit = None
            verification_details = None

            for event in audit_query.scalars().all():

                details = json.loads(
                    event.details_json or "{}"
                )

                if (
                    details.get("result_id")
                    == verification.result_id
                ):
                    verification_audit = event
                    verification_details = details
                    break

            if verification_audit is None:
                raise WorkflowError(
                    "Verification audit evidence missing."
                )

            rollback_status = verification_details.get(
                "rollback_status"
            )

            if (
                verification.outcome == "SUCCESS"
                and rollback_status == "NOT_REQUIRED"
                and config.server_group == "X25519MLKEM768"
                and config.client_group == "X25519MLKEM768"
            ):

                final_status = "MIGRATION_VERIFIED"

            elif (
                verification.outcome == "FAILURE"
                and rollback_status == "VERIFIED"
                and config.server_group == "X25519"
                and config.client_group == "X25519"
            ):

                final_status = (
                    "MIGRATION_FAILED_RECOVERY_VERIFIED"
                )

            else:

                final_status = (
                    "MANUAL_REVIEW_REQUIRED"
                )

            report = {
                "session_id": session_id,
                "final_status": final_status,
                "migration_outcome": verification.outcome,
                "verification_id": verification.result_id,
                "verification_audit_id": (
                    verification_audit.log_id
                ),
                "algorithm_before": (
                    verification.algorithm_before
                ),
                "algorithm_attempted": (
                    verification.algorithm_after
                ),
                "negotiated_group": (
                    verification.negotiated_group
                ),
                "final_configuration": (
                    config_to_dict(config)
                ),
                "rollback_status": rollback_status,
                "failure_reason": (
                    verification.failure_reason
                ),
                "authentication_remains_classical": True,
                "environment": "CONTROLLED_LOCAL_LAB",
                "generated_at": utc_now(),
            }

            if Guardrails.find_sensitive_fields(report):
                raise WorkflowError(
                    "Sensitive report data rejected."
                )

            report_id = str(uuid4())

            db.add(
                AgentOutput(
                    output_id=report_id,
                    session_id=session_id,
                    agent_name="workflow_report_engine",
                    phase="REPORT",
                    output_json=json.dumps(report),
                    created_at=utc_now(),
                )
            )

            session.current_phase = "REPORT"

            session.completed_at = (
                report["generated_at"]
            )

            audit_id = add_audit(
                db,
                session_id,
                "WORKFLOW_REPORT_COMPLETED",
                session.actor,
                final_status,
                {
                    "report_id": report_id,
                    "verification_id": (
                        verification.result_id
                    ),
                    "rollback_status": rollback_status,
                    "final_group": config.server_group,
                },
            )

            await db.commit()

        return {
            "status": "SUCCESS",
            "current_phase": "REPORT",
            "report_id": report_id,
            "audit_log_id": audit_id,
            "report": report,
        }