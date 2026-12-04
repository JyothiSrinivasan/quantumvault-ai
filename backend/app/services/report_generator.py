"""
QuantumVault AI - Reports & Evidence Centre: report generation (Step 31A).

Pipeline
  1. LOAD (async, read-only): assemble an evidence bundle from persisted
     records: one workflow session (optional) and explicitly selected
     supplemental audit records (optional).
  2. BUILD (pure, deterministic): turn the bundle into the canonical
     report (schema REPORT_SCHEMA_VERSION). Every value comes from a
     persisted record. Missing evidence is reported as NOT_AVAILABLE or
     NOT_ASSESSED, never inferred. No LLM is involved: the executive
     summary and recommendations are rule-generated from validated facts.
  3. PERSIST: append-only `security_reports` row with a SHA-256 hash of
     the canonical JSON, plus a REPORT_GENERATED audit event.
  4. VERIFY (read): recompute the hash and re-check audit references.

Boundaries
  - A session report contains only that session's records and the audit
    records its investigation explicitly references.
  - Supplemental evidence must be explicitly selected, must be of an
    allowlisted standalone experiment type, and must not belong to any
    workflow session. Each item keeps its own provenance.
"""

import hashlib
import json
from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.db_models import (
    AdversarialTestResult,
    AgentOutput,
    ApprovalRecord,
    AuditLog,
    BenchmarkRun,
    LabConfiguration,
    RollbackConfiguration,
    SecurityReport,
    Session,
    VerificationResult,
)
from app.security.guardrails import Guardrails
from app.security.ownership import owner_clause, owns


REPORT_SCHEMA_VERSION = "qv-report/1"
ACTION_ITEM_ID = "migrate-to-hybrid"
MAX_SUPPLEMENTAL = 25

# Provenance classes used throughout the report.
LIVE_EXPERIMENT = "LIVE_EXPERIMENT_RECORD"          # real local experiment, recorded
WORKFLOW_RECORD = "WORKFLOW_RECORD"                 # persisted workflow state
HUMAN_DECISION = "HUMAN_DECISION"
AI_LIVE = "AI_LIVE_LLM_VALIDATED"                   # local LLM output that passed validation
AI_FALLBACK = "AI_DETERMINISTIC_FALLBACK"
AI_FAILED = "AI_NOT_COMPLETED"
# Step 37: deterministic rules because the deployment disabled live inference
# (no model call was attempted); distinct from a fallback after a failed model.
AI_DISABLED = "AI_DETERMINISTIC_LIVE_MODEL_DISABLED"
CONTROLLED_TEST = "CONTROLLED_SECURITY_TEST"
HYPOTHETICAL = "HYPOTHETICAL_SIMULATION"
NOT_AVAILABLE = "NOT_AVAILABLE"

PROVENANCE_DESCRIPTIONS = {
    LIVE_EXPERIMENT: "Result of a real local laboratory experiment, read from its persisted record.",
    WORKFLOW_RECORD: "Persisted migration workflow state (recommendation, snapshot, verification, report).",
    HUMAN_DECISION: "Recorded human approval or rejection.",
    AI_LIVE: "Local LLM output that passed schema and evidence validation against deterministic rules.",
    AI_FALLBACK: "Deterministic fallback used because the model output was rejected or unavailable.",
    AI_FAILED: "The agent did not produce a validated result (blocked, failed or skipped).",
    AI_DISABLED: (
        "Deterministic analysis: live model inference is disabled on this deployment, so no model "
        "call was attempted. Validated deterministic rules produced the result from recorded evidence."
    ),
    CONTROLLED_TEST: "Controlled security test with synthetic data (replay, nonce reuse, tampering, guardrail suite).",
    HYPOTHETICAL: "Educational simulation of a hypothetical future scenario. Not evidence of an attack.",
    NOT_AVAILABLE: "No persisted evidence exists for this item.",
}

# Supplemental evidence: allowlisted standalone experiment audit types.
SUPPLEMENTAL_TYPES = {
    "TLS_SECURITY_EXPERIMENT": "tls",
    "CRYPTO_EXPERIMENT": "crypto",
    "CRYPTO_BENCHMARK": "benchmark",
    "CRYPTO_SECURITY_EXPERIMENT": "security_experiment",
    "HNDL_SIMULATION": "hndl",
    "ADVERSARIAL_SECURITY_TEST": "adversarial",
}

MODE_PROVENANCE = {
    "LIVE_LOCAL_LLM": AI_LIVE,
    "DETERMINISTIC_FALLBACK": AI_FALLBACK,
}


class ReportError(Exception):
    """Base error (maps to HTTP 422)."""


class ReportNotFoundError(ReportError):
    """Session or report not found (maps to HTTP 404)."""


class EvidenceBoundaryError(ReportError):
    """Supplemental evidence violates scope rules (maps to HTTP 422)."""


class ReportIntegrityError(ReportError):
    """Generated report failed safety validation (maps to HTTP 500)."""


class ReportCorruptedError(ReportError):
    """Stored content no longer matches its recorded hash (maps to HTTP 409).
    Exports are refused rather than serving modified content."""


# Generation bounds.
MAX_SESSION_AUDIT_ROWS = 1000
MAX_REPORT_BYTES = 2_000_000


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def _loads(text, default=None):
    try:
        value = json.loads(text) if text else default
    except (TypeError, ValueError):
        return default
    return value


def canonical_json(data):
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def content_hash(report):
    return hashlib.sha256(canonical_json(report).encode("utf-8")).hexdigest()


def _audit_row(row):
    return {
        "log_id": row.log_id,
        "timestamp": row.timestamp,
        "event_type": row.event_type,
        "actor": row.actor,
        "session_id": row.session_id,
        "outcome": row.outcome,
        "details": _loads(row.details_json, {}) or {},
    }


def _unavailable(reason):
    return {"status": "NOT_AVAILABLE", "provenance": NOT_AVAILABLE, "reason": reason}


# ─────────────────────────────────────────────────────────────────────────────
# 1. LOAD
# ─────────────────────────────────────────────────────────────────────────────

async def load_bundle(session_id=None, supplemental_audit_ids=()):
    """Read-only assembly of the evidence bundle. Raises on scope violations."""
    supplemental_audit_ids = list(supplemental_audit_ids or [])
    if session_id is None and not supplemental_audit_ids:
        raise ReportError("Select a workflow session or at least one supplemental evidence record.")
    if len(supplemental_audit_ids) > MAX_SUPPLEMENTAL:
        raise EvidenceBoundaryError(f"At most {MAX_SUPPLEMENTAL} supplemental records can be selected.")
    if len(set(supplemental_audit_ids)) != len(supplemental_audit_ids):
        raise EvidenceBoundaryError("Supplemental evidence contains duplicates.")

    bundle = {
        "scope": "SESSION" if session_id else "EVIDENCE",
        "session": None,
        "configuration": None,
        "outputs": {},
        "approval": None,
        "verification": None,
        "rollback_snapshot": None,
        "session_audit": [],
        "investigation_audit": [],
        "investigation_audit_missing": [],
        "investigation_audit_out_of_scope": [],
        "session_audit_truncated": False,
        "supplemental": [],
    }

    async with AsyncSessionLocal() as db:

        if session_id:
            session = await db.get(Session, session_id)
            # Step 34B.1: another visitor's session is treated as missing.
            if session is None or not owns(session):
                raise ReportNotFoundError("Workflow session not found.")
            bundle["session"] = {
                "session_id": session.session_id,
                "actor": session.actor,
                "current_phase": session.current_phase,
                "created_at": session.created_at,
                "completed_at": session.completed_at,
            }

            config = await db.get(LabConfiguration, session_id)
            if config is not None:
                bundle["configuration"] = {
                    "server_group": config.server_group,
                    "client_group": config.client_group,
                    "tls_version": config.tls_version,
                    "authentication": config.authentication,
                    "config_version": config.config_version,
                }

            rows = (await db.execute(
                select(AgentOutput)
                .where(AgentOutput.session_id == session_id)
                .order_by(AgentOutput.created_at.asc())
            )).scalars().all()
            for row in rows:
                # Latest record per (phase, agent) wins; workflow phases are single-write.
                bundle["outputs"][(row.phase, row.agent_name)] = {
                    "output_id": row.output_id,
                    "created_at": row.created_at,
                    "data": _loads(row.output_json, {}) or {},
                }

            approval = (await db.execute(
                select(ApprovalRecord).where(
                    ApprovalRecord.session_id == session_id,
                    ApprovalRecord.action_item_id == ACTION_ITEM_ID,
                )
            )).scalars().first()
            if approval is not None:
                bundle["approval"] = {
                    "approval_id": approval.approval_id,
                    "decision": approval.decision,
                    "actor": approval.actor,
                    "rejection_reason": approval.rejection_reason,
                    "config_state_hash": approval.config_state_hash,
                    "timestamp": approval.timestamp,
                }

            verification = (await db.execute(
                select(VerificationResult).where(
                    VerificationResult.session_id == session_id,
                    VerificationResult.action_item_id == ACTION_ITEM_ID,
                )
            )).scalars().first()
            if verification is not None:
                bundle["verification"] = {
                    "result_id": verification.result_id,
                    "outcome": verification.outcome,
                    "algorithm_before": verification.algorithm_before,
                    "algorithm_after": verification.algorithm_after,
                    "negotiated_group": verification.negotiated_group,
                    "failure_reason": verification.failure_reason,
                    "created_at": verification.created_at,
                }

            snapshot = (await db.execute(
                select(RollbackConfiguration).where(
                    RollbackConfiguration.session_id == session_id,
                    RollbackConfiguration.action_item_id == ACTION_ITEM_ID,
                )
            )).scalars().first()
            if snapshot is not None:
                bundle["rollback_snapshot"] = {
                    "snapshot_id": snapshot.snapshot_id,
                    "configuration": _loads(snapshot.config_snapshot, {}) or {},
                    "created_at": snapshot.created_at,
                }

            audits = (await db.execute(
                select(AuditLog)
                .where(AuditLog.session_id == session_id)
                .where(owner_clause(AuditLog.owner_id))
                .order_by(AuditLog.timestamp.asc(), AuditLog.log_id.asc())
                .limit(MAX_SESSION_AUDIT_ROWS + 1)
            )).scalars().all()
            bundle["session_audit_truncated"] = len(audits) > MAX_SESSION_AUDIT_ROWS
            bundle["session_audit"] = [_audit_row(a) for a in audits[:MAX_SESSION_AUDIT_ROWS]]

            # Audit records explicitly referenced by the stored investigation
            # (they carry the orchestrator's own investigation session id).
            inv = bundle["outputs"].get(("INVESTIGATE", "agent_orchestrator"))
            inv_data = (inv or {}).get("data", {})
            inv_session = inv_data.get("investigation_session_id")
            referenced = [i for i in inv_data.get("audit_log_ids", []) if isinstance(i, str)]
            for log_id in referenced:
                row = await db.get(AuditLog, log_id)
                if row is None or not owns(row):
                    bundle["investigation_audit_missing"].append(log_id)
                elif row.session_id != inv_session:
                    # Boundary: only records of this investigation are included.
                    bundle["investigation_audit_out_of_scope"].append(log_id)
                else:
                    bundle["investigation_audit"].append(_audit_row(row))

        session_log_ids = {a["log_id"] for a in bundle["session_audit"]} | {
            a["log_id"] for a in bundle["investigation_audit"]
        }

        for log_id in supplemental_audit_ids:
            row = await db.get(AuditLog, log_id)
            if row is None or not owns(row):
                raise ReportNotFoundError(f"Supplemental evidence {log_id} not found.")
            if row.event_type not in SUPPLEMENTAL_TYPES:
                raise EvidenceBoundaryError(
                    f"Audit record {log_id} ({row.event_type}) is not a selectable experiment record."
                )
            if row.session_id is not None:
                raise EvidenceBoundaryError(
                    f"Audit record {log_id} belongs to a workflow session and cannot be attached "
                    "as supplemental evidence."
                )
            if log_id in session_log_ids:
                raise EvidenceBoundaryError(f"Audit record {log_id} is already part of the session evidence.")

            item = _audit_row(row)
            if row.event_type == "CRYPTO_BENCHMARK":
                run = (await db.execute(
                    select(BenchmarkRun).where(
                        BenchmarkRun.audit_log_id == log_id,
                        owner_clause(BenchmarkRun.owner_id),
                    )
                )).scalars().first()
                if run is not None:
                    result = _loads(run.result_json, {}) or {}
                    item["benchmark_run"] = {
                        "run_id": run.run_id,
                        "created_at": run.created_at,
                        "measurement_note": result.get("measurement_note"),
                        "measurements": result.get("measurements"),
                    }
            if row.event_type == "ADVERSARIAL_SECURITY_TEST":
                # Association key: the suite's audit record lists the exact
                # per-run test ids (each a fresh UUID in SecurityTestService),
                # so rows are matched by test_id, not by timestamp. Only rows
                # whose ids the suite record lists are included; nothing is
                # filled in for ids that cannot be found.
                test_ids = [t for t in (item["details"].get("test_ids") or []) if isinstance(t, str)]
                rows = []
                if test_ids:
                    rows = (await db.execute(
                        select(AdversarialTestResult).where(
                            AdversarialTestResult.test_id.in_(test_ids),
                            owner_clause(AdversarialTestResult.owner_id),
                        )
                    )).scalars().all()
                matched = {r.test_id for r in rows}
                item["adversarial_results"] = [
                    {
                        "test_id": r.test_id,
                        "test_category": r.test_category,
                        "input_category": r.input_category,
                        "guardrail_decision": r.guardrail_decision,
                        "expected_decision": r.expected_decision,
                        "passed": bool(r.passed),
                    }
                    for r in sorted(rows, key=lambda r: r.test_id)
                ]
                item["adversarial_association"] = {
                    "method": "TEST_IDS_LISTED_IN_SUITE_AUDIT_RECORD",
                    "listed": len(test_ids),
                    "matched": len(matched),
                    "unmatched_test_ids": sorted(set(test_ids) - matched),
                    "status": (
                        "NOT_AVAILABLE" if not test_ids
                        else "COMPLETE" if len(matched) == len(test_ids)
                        else "PARTIAL"
                    ),
                    # Recorded consistency check only (not the join key).
                    "run_timestamps_match_suite": all(r.run_at == row.timestamp for r in rows) if rows else None,
                }
            bundle["supplemental"].append(item)

    return bundle


# ─────────────────────────────────────────────────────────────────────────────
# 2. BUILD (pure)
# ─────────────────────────────────────────────────────────────────────────────

def _classify_tls(actual_outcome, facts):
    """Key establishment / authentication classes, only for a connected session."""
    if actual_outcome != "CONNECTED" or not isinstance(facts, dict):
        return "NOT_ESTABLISHED", "NOT_VERIFIED"
    try:
        c = Guardrails.classify_crypto_evidence({"actual_outcome": actual_outcome, "evidence": facts})
    except ValueError:
        return "UNCLASSIFIED", "UNCLASSIFIED"
    return c["key_establishment"], c["authentication"]


def _find_audit(audits, event_type, predicate=lambda d: True):
    for a in audits:
        if a["event_type"] == event_type and predicate(a["details"]):
            return a
    return None


def _performed_retries(attempts):
    return attempts - 1 if isinstance(attempts, int) and attempts > 0 else 0


def _tls_discovery(bundle):
    out = bundle["outputs"].get(("DISCOVER", "tls_discovery_engine"))
    if not out:
        return _unavailable("No TLS discovery was recorded for this session.")
    facts = out["data"]
    key, auth = _classify_tls("CONNECTED", facts)
    audit = _find_audit(bundle["session_audit"], "TLS_DISCOVERY")
    return {
        "status": "RECORDED",
        "provenance": LIVE_EXPERIMENT,
        "evidence_id": out["output_id"],
        "audit_log_id": audit["log_id"] if audit else None,
        "recorded_at": out["created_at"],
        "protocol": facts.get("protocol"),
        "negotiated_group": facts.get("negotiated_group"),
        "cipher_suite": facts.get("cipher_suite"),
        "signature_algorithm": facts.get("signature_algorithm"),
        "certificate_verified": facts.get("certificate_verified"),
        "http_status": facts.get("http_status"),
        "key_establishment": key,
        "authentication": auth,
    }


def _investigation(bundle):
    out = bundle["outputs"].get(("INVESTIGATE", "agent_orchestrator"))
    if not out:
        return _unavailable("No AI investigation was recorded for this session.")
    data = out["data"]
    agents = []
    for agent_id, r in (data.get("agent_results") or {}).items():
        if not isinstance(r, dict):
            continue
        mode = r.get("mode")
        status = r.get("status")
        provenance = MODE_PROVENANCE.get(mode, AI_FAILED) if status == "SUCCESS" else AI_FAILED
        inference = (r.get("security_events_summary") or {}).get("model_inference")
        if provenance == AI_FALLBACK and inference == "DISABLED_BY_DEPLOYMENT":
            provenance = AI_DISABLED
        output = r.get("output") if isinstance(r.get("output"), dict) else None
        agents.append({
            "agent_id": agent_id,
            "status": status,
            "mode": mode,
            "provenance": provenance,
            "model": r.get("model"),
            "attempts": r.get("attempts"),
            "retries_performed": _performed_retries(r.get("attempts")),
            "model_inference": inference if isinstance(inference, str) else None,
            "execution_id": r.get("execution_id"),
            "audit_log_id": r.get("audit_log_id"),
            "findings": output,
        })
    return {
        "status": "RECORDED",
        "provenance": WORKFLOW_RECORD,
        "evidence_id": out["output_id"],
        "recorded_at": out["created_at"],
        "investigation_id": data.get("investigation_id"),
        "investigation_session_id": data.get("investigation_session_id"),
        "agents": sorted(agents, key=lambda a: a["agent_id"]),
        "referenced_audit_log_ids": data.get("audit_log_ids") or [],
        "missing_audit_references": list(bundle["investigation_audit_missing"]),
        "out_of_scope_audit_references": list(bundle.get("investigation_audit_out_of_scope", [])),
    }


def _performance(bundle, investigation, supplemental_benchmarks):
    perf = None
    if investigation.get("status") == "RECORDED":
        perf = next((a for a in investigation["agents"] if a["agent_id"] == "performance_analyst"), None)
    section = {"session_assessment": None, "supplemental_benchmarks": supplemental_benchmarks}
    if perf and perf["findings"]:
        section["session_assessment"] = {
            "status": "ASSESSED",
            "provenance": perf["provenance"],
            "agent_mode": perf["mode"],
            "findings": perf["findings"],
        }
    elif perf:
        section["session_assessment"] = {
            "status": "NOT_ASSESSED",
            "provenance": AI_FAILED,
            "agent_mode": perf["mode"],
            "reason": "The Performance Analyst did not produce findings (for example, no comparable benchmark set).",
        }
    else:
        section["session_assessment"] = _unavailable("No session performance assessment exists.")
    section["status"] = (
        "ASSESSED" if section["session_assessment"].get("status") == "ASSESSED" or supplemental_benchmarks
        else "NOT_ASSESSED"
    )
    return section


def _recommendation(bundle):
    out = bundle["outputs"].get(("RECOMMEND", "migration_recommendation"))
    if not out:
        return _unavailable("No migration recommendation was recorded for this session.")
    a = out["data"]
    audit = _find_audit(bundle["session_audit"], "MIGRATION_RECOMMENDATION")
    return {
        "status": "RECORDED",
        "provenance": WORKFLOW_RECORD,
        "evidence_id": out["output_id"],
        "audit_log_id": audit["log_id"] if audit else None,
        "action_item_id": a.get("action_item_id"),
        "description": a.get("description"),
        "priority": a.get("priority"),
        "performance_acceptable": a.get("performance_acceptable"),
        "requires_human_approval": a.get("requires_human_approval"),
        "authentication_remains_classical": a.get("authentication_remains_classical"),
        "current_configuration": a.get("current_configuration"),
        "target_configuration": a.get("target_configuration"),
        "config_state_hash": a.get("config_state_hash"),
        "target_config_hash": a.get("target_config_hash"),
        "verification_step": a.get("verification_step"),
        "rollback_step": a.get("rollback_step"),
    }


def _approval(bundle, recommendation):
    ap = bundle["approval"]
    if ap is None:
        reason = ("A recommendation awaits a human decision."
                  if recommendation.get("status") == "RECORDED"
                  else "No recommendation reached the approval stage.")
        return {"status": "NO_DECISION", "provenance": NOT_AVAILABLE, "reason": reason}
    audit = _find_audit(
        bundle["session_audit"], "HUMAN_MIGRATION_DECISION",
        lambda d: d.get("approval_id") == ap["approval_id"],
    )
    return {
        "status": ap["decision"],
        "provenance": HUMAN_DECISION,
        "approval_id": ap["approval_id"],
        "actor": ap["actor"],
        "timestamp": ap["timestamp"],
        "rejection_reason": ap["rejection_reason"],
        "config_state_hash": ap["config_state_hash"],
        "audit_log_id": audit["log_id"] if audit else None,
        "performance_risk_acknowledged": (audit or {}).get("details", {}).get("performance_risk_acknowledged"),
        "bound_to_recommendation": (
            recommendation.get("status") == "RECORDED"
            and ap["config_state_hash"] == recommendation.get("config_state_hash")
        ),
    }


def _verification(bundle):
    v = bundle["verification"]
    if v is None:
        return _unavailable("No migration was executed or verified for this session.")
    audit = _find_audit(
        bundle["session_audit"], "MIGRATION_VERIFICATION",
        lambda d: d.get("result_id") == v["result_id"],
    )
    rollback_audit = _find_audit(bundle["session_audit"], "MIGRATION_ROLLBACK")
    details = (audit or {}).get("details", {})
    evidence = details.get("evidence") if isinstance(details.get("evidence"), dict) else {}
    return {
        "status": "RECORDED",
        "provenance": LIVE_EXPERIMENT,
        "verification_id": v["result_id"],
        "audit_log_id": audit["log_id"] if audit else None,
        "outcome": v["outcome"],
        "algorithm_before": v["algorithm_before"],
        "algorithm_attempted": v["algorithm_after"],
        "negotiated_group": v["negotiated_group"],
        "signature_algorithm": evidence.get("signature_algorithm"),
        "certificate_verified": evidence.get("certificate_verified"),
        "failure_reason": v["failure_reason"],
        "rollback_status": details.get("rollback_status") if audit else "NOT_AVAILABLE",
        "rollback_snapshot_id": (bundle["rollback_snapshot"] or {}).get("snapshot_id"),
        "rollback_audit_log_id": rollback_audit["log_id"] if rollback_audit else None,
        "verified_at": v["created_at"],
    }


def _workflow_report(bundle):
    out = bundle["outputs"].get(("REPORT", "workflow_report_engine"))
    if not out:
        return None
    return {"evidence_id": out["output_id"], **out["data"]}


# Workflow report final_status expected for each evidence-derived outcome.
_WORKFLOW_STATUS_FOR = {
    "MIGRATION_VERIFIED": "MIGRATION_VERIFIED",
    "MIGRATION_FAILED_RECOVERY_VERIFIED": "MIGRATION_FAILED_RECOVERY_VERIFIED",
    "MIGRATION_FAILED_ROLLBACK_FAILED": "MANUAL_REVIEW_REQUIRED",
    "MANUAL_REVIEW_REQUIRED": "MANUAL_REVIEW_REQUIRED",
}

_APPROVAL_CHAIN = (
    "human_approval_recorded",
    "approval_bound_to_recommended_configuration",
    "approval_audit_record_present",
    "verification_audit_record_present",
    "rollback_snapshot_present",
)


def _migration_outcome(bundle, recommendation, approval, verification, workflow_report):
    """
    Evidence-derived execution outcome. Returns None before execution.

    A MIGRATION_VERIFIED outcome requires every criterion: recorded human
    approval bound to the recommended configuration with its audit record,
    a verification record with its audit record, outcome SUCCESS, the
    negotiated group equal to the recommended target, rollback NOT_REQUIRED,
    the current configuration equal to the target, and a rollback snapshot.
    The stored workflow report is only a cross-check: if it disagrees, the
    outcome is INCONSISTENT_EVIDENCE.
    """
    criteria = []

    def c(name, met, detail=None):
        entry = {"criterion": name, "met": bool(met)}
        if detail:
            entry["detail"] = detail
        criteria.append(entry)

    target = recommendation.get("target_configuration") or {}
    before = ((bundle.get("rollback_snapshot") or {}).get("configuration")
              or recommendation.get("current_configuration") or {})
    current = bundle.get("configuration") or {}

    def groups_equal(a, b):
        return bool(a) and bool(b) and a.get("server_group") == b.get("server_group") \
            and a.get("client_group") == b.get("client_group")

    if verification.get("status") != "RECORDED":
        if _find_audit(bundle["session_audit"], "MIGRATION_EXECUTION"):
            c("migration_execution_started", True)
            c("verification_record_present", False)
            return {"status": "EXECUTED_UNVERIFIED", "criteria": criteria,
                    "workflow_report_present": bool(workflow_report), "consistent_with_workflow_report": None}
        return None

    approved = approval.get("status") == "APPROVED"
    c("human_approval_recorded", approved)
    c("approval_bound_to_recommended_configuration", approval.get("bound_to_recommendation") is True)
    c("approval_audit_record_present", bool(approval.get("audit_log_id")))
    c("verification_audit_record_present", bool(verification.get("audit_log_id")))
    c("rollback_snapshot_present", bool(verification.get("rollback_snapshot_id")))
    chain_ok = all(x["met"] for x in criteria)

    if not approved:
        # A verification run without a recorded approval contradicts the workflow gate.
        status = "INCONSISTENT_EVIDENCE"
    elif verification.get("outcome") == "SUCCESS":
        c("verification_outcome_success", True)
        c("negotiated_group_matches_target",
          bool(target) and verification.get("negotiated_group") == target.get("server_group"))
        c("rollback_not_required", verification.get("rollback_status") == "NOT_REQUIRED")
        c("current_configuration_matches_target", groups_equal(current, target))
        status = "MIGRATION_VERIFIED" if all(x["met"] for x in criteria) else "MANUAL_REVIEW_REQUIRED"
    else:
        c("verification_outcome_success", False, verification.get("failure_reason"))
        rollback = verification.get("rollback_status")
        restored = groups_equal(current, before)
        c("rollback_verified", rollback == "VERIFIED")
        c("configuration_restored_to_snapshot", restored)
        if rollback == "VERIFIED" and restored and chain_ok:
            status = "MIGRATION_FAILED_RECOVERY_VERIFIED"
        elif rollback == "RECOVERY_NOT_VERIFIED":
            status = "MIGRATION_FAILED_ROLLBACK_FAILED"
        else:
            status = "MANUAL_REVIEW_REQUIRED"

    consistent = None
    if workflow_report:
        consistent = (
            workflow_report.get("final_status") == _WORKFLOW_STATUS_FOR.get(status)
            and workflow_report.get("migration_outcome") == verification.get("outcome")
            and workflow_report.get("verification_id") == verification.get("verification_id")
        )
        if not consistent:
            status = "INCONSISTENT_EVIDENCE"

    return {"status": status, "criteria": criteria,
            "workflow_report_present": bool(workflow_report), "consistent_with_workflow_report": consistent}


def _overall_status(bundle, recommendation, approval, verification, workflow_report, discovery, investigation):
    """Returns (overall_status, outcome_assessment)."""
    if bundle["scope"] == "EVIDENCE":
        return "SUPPLEMENTAL_EVIDENCE_ONLY", None
    outcome = _migration_outcome(bundle, recommendation, approval, verification, workflow_report)
    if outcome:
        return outcome["status"], outcome
    if approval.get("status") == "REJECTED":
        return "MIGRATION_REJECTED", None
    if approval.get("status") == "APPROVED":
        return "APPROVED_NOT_EXECUTED", None
    if recommendation.get("status") == "RECORDED":
        return "AWAITING_HUMAN_DECISION", None
    if investigation.get("status") == "RECORDED":
        return "INVESTIGATED", None
    if discovery.get("status") == "RECORDED":
        return "DISCOVERED", None
    return "NO_EVIDENCE", None


OVERALL_TEXT = {
    "MIGRATION_VERIFIED": "The approved migration to hybrid key establishment was executed and verified by a live TLS handshake, with matching approval, configuration and verification evidence.",
    "MIGRATION_FAILED_RECOVERY_VERIFIED": "The migration did not verify; the previous configuration was restored and the recovery was verified.",
    "MIGRATION_FAILED_ROLLBACK_FAILED": "The migration did not verify and the rollback could not be verified. The laboratory configuration requires manual review.",
    "MANUAL_REVIEW_REQUIRED": "The recorded verification evidence does not meet the criteria for a definite outcome. Manual review is required.",
    "INCONSISTENT_EVIDENCE": "The recorded evidence is contradictory (for example, the stored workflow report disagrees with the verification record, or verification exists without approval). No conclusion is drawn.",
    "EXECUTED_UNVERIFIED": "Migration execution started, but no verification result is recorded. The outcome is unverified.",
    "MIGRATION_REJECTED": "A human reviewer rejected the recommended migration. No migration was executed.",
    "APPROVED_NOT_EXECUTED": "The migration was approved but has not been executed or verified. Approval alone is not a completed migration.",
    "AWAITING_HUMAN_DECISION": "A migration recommendation awaits a human approval decision.",
    "INVESTIGATED": "The AI investigation is recorded; no recommendation has been recorded yet.",
    "DISCOVERED": "Only the initial TLS discovery is recorded for this session.",
    "NO_EVIDENCE": "No workflow evidence is recorded for this session yet.",
    "SUPPLEMENTAL_EVIDENCE_ONLY": "Evidence-only report: it summarises explicitly selected laboratory records and contains no migration workflow.",
}


def _supplemental_item(item):
    kind = SUPPLEMENTAL_TYPES[item["event_type"]]
    d = item["details"]
    base = {
        "audit_log_id": item["log_id"],
        "event_type": item["event_type"],
        "recorded_at": item["timestamp"],
        "outcome": item["outcome"],
        "selection": "EXPLICIT_SUPPLEMENTAL",
    }
    if kind == "tls":
        facts = d.get("evidence") if isinstance(d.get("evidence"), dict) else {}
        key, auth = _classify_tls(d.get("actual_outcome"), facts)
        return kind, {
            **base,
            "provenance": LIVE_EXPERIMENT,
            "experiment": d.get("experiment"),
            "authentication_profile": d.get("authentication_profile"),
            "expected_outcome": d.get("expected_outcome"),
            "actual_outcome": d.get("actual_outcome"),
            "test_passed": d.get("test_passed"),
            "negotiated_group": facts.get("negotiated_group") if d.get("actual_outcome") == "CONNECTED" else None,
            "signature_algorithm": facts.get("signature_algorithm") if d.get("actual_outcome") == "CONNECTED" else None,
            "certificate_verified": facts.get("certificate_verified"),
            "key_establishment": key,
            "authentication": auth,
            "session_established": d.get("actual_outcome") == "CONNECTED",
        }
    if kind == "crypto":
        return kind, {
            **base,
            "provenance": LIVE_EXPERIMENT,
            "algorithm": d.get("algorithm"),
            "experiment": d.get("experiment"),
            "decryption_verified": d.get("decryption_verified"),
            "tampering_detected": d.get("tampering_detected"),
            "agreement_verified": d.get("agreement_verified"),
        }
    if kind == "benchmark":
        run = item.get("benchmark_run") or {}
        return kind, {
            **base,
            "provenance": LIVE_EXPERIMENT,
            "algorithm": d.get("algorithm"),
            "iterations": d.get("iterations"),
            "payload_bytes": d.get("payload_bytes"),
            "verified_iterations": d.get("verified_iterations"),
            "mean_total_ms": d.get("mean_total_ms"),
            "run_id": run.get("run_id"),
            "measurement_note": run.get("measurement_note"),
        }
    if kind == "security_experiment":
        flags = {k: v for k, v in d.items() if k != "experiment"}
        return kind, {
            **base,
            "provenance": CONTROLLED_TEST,
            "experiment": d.get("experiment"),
            "all_checks_matched": item["outcome"] == "SUCCESS",
            "recorded_checks": flags,
        }
    if kind == "hndl":
        mode = d.get("analyst_mode")
        return kind, {
            **base,
            "provenance": HYPOTHETICAL,
            "simulation": d.get("simulation"),
            "tls_audit_log_id": d.get("tls_audit_log_id"),
            "key_establishment": d.get("key_establishment"),
            "data_profile": d.get("data_profile"),
            "quantum_horizon_years": d.get("quantum_horizon_years"),
            "migration_years": d.get("migration_years"),
            "classification": d.get("classification"),
            "analyst_mode": mode,
            "analyst_provenance": (
                # Step 37: live inference disabled on the deployment (no model call) is not a failed model.
                AI_DISABLED
                if mode == "DETERMINISTIC_FALLBACK" and d.get("analyst_model_inference") == "DISABLED_BY_DEPLOYMENT"
                else MODE_PROVENANCE.get(mode, "DETERMINISTIC_RULES" if mode == "RULES_ONLY" else AI_FAILED)
            ),
            "analyst_model_inference": d.get("analyst_model_inference"),
            "agent_execution_id": d.get("agent_execution_id"),
            "note": "Hypothetical scenario. No traffic was captured and no decryption was attempted.",
        }
    # adversarial
    association = item.get("adversarial_association") or {
        "method": "TEST_IDS_LISTED_IN_SUITE_AUDIT_RECORD", "listed": 0, "matched": 0,
        "unmatched_test_ids": [], "status": "NOT_AVAILABLE", "run_timestamps_match_suite": None,
    }
    return kind, {
        **base,
        "provenance": CONTROLLED_TEST,
        "suite_mode": d.get("mode"),
        "total_tests": d.get("total_tests"),
        "passed_tests": d.get("passed_tests"),
        "failed_tests": d.get("failed_tests"),
        "pass_rate": d.get("pass_rate"),
        "results": item.get("adversarial_results", []),
        "results_association": association,
    }


def _residual_risks(discovery, recommendation, verification, overall, supplemental):
    risks = []

    def add(risk_id, severity, text, evidence):
        risks.append({"risk_id": risk_id, "severity": severity, "description": text,
                      "evidence": [e for e in evidence if e]})

    authentication_classical = (
        recommendation.get("authentication_remains_classical") is True
        or discovery.get("authentication") == "CLASSICAL"
        or str(verification.get("signature_algorithm") or "").startswith(("rsa_", "ecdsa_"))
    )
    if authentication_classical:
        add("CLASSICAL_AUTHENTICATION", "MEDIUM",
            "Certificate authentication remains classical (RSA or ECDSA). Hybrid key establishment does "
            "not change authentication; classical signatures remain a risk against future active attacks.",
            [discovery.get("audit_log_id"), recommendation.get("evidence_id"), verification.get("audit_log_id")])

    if overall in {"DISCOVERED", "INVESTIGATED", "AWAITING_HUMAN_DECISION", "APPROVED_NOT_EXECUTED",
                   "MIGRATION_REJECTED", "MIGRATION_FAILED_RECOVERY_VERIFIED"} and \
            discovery.get("key_establishment") == "CLASSICAL":
        add("CLASSICAL_KEY_ESTABLISHMENT", "HIGH",
            "The laboratory connection still uses classical X25519 key establishment. Long-lived "
            "confidential traffic remains exposed to harvest-now-decrypt-later under a hypothetical "
            "future quantum computer.",
            [discovery.get("audit_log_id")])

    if overall in {"MANUAL_REVIEW_REQUIRED", "INCONSISTENT_EVIDENCE", "EXECUTED_UNVERIFIED",
                   "MIGRATION_FAILED_ROLLBACK_FAILED"}:
        add("UNVERIFIED_OUTCOME", "HIGH",
            "The migration outcome could not be established from consistent evidence.",
            [verification.get("audit_log_id")])

    if recommendation.get("status") == "RECORDED" and recommendation.get("performance_acceptable") not in ("YES", None):
        add("PERFORMANCE_OVERHEAD", "LOW",
            f"Performance acceptability was recorded as {recommendation.get('performance_acceptable')}; "
            "measured overhead should be reviewed before production use.",
            [recommendation.get("evidence_id")])

    for item in supplemental.get("hndl", []):
        if (item.get("classification") or {}).get("harvest_exposure") == "EXPOSED_BEFORE_EXPIRY":
            add("HNDL_EXPOSURE_HYPOTHETICAL", "HIGH",
                "A hypothetical HNDL assessment classified harvested traffic as exposed before its "
                "confidentiality period ends (simulation, not an observed attack).",
                [item["audit_log_id"], item.get("tls_audit_log_id")])

    for item in supplemental.get("security_experiment", []) + supplemental.get("adversarial", []):
        if item["outcome"] != "SUCCESS":
            add("CONTROL_TEST_FAILED", "HIGH",
                f"A controlled security test did not behave as expected ({item.get('experiment') or 'guardrail suite'}).",
                [item["audit_log_id"]])
    return risks


RISK_RECOMMENDATIONS = {
    "CLASSICAL_AUTHENTICATION": "Plan a review of post-quantum certificate authentication (for example ML-DSA) separately from key establishment.",
    "CLASSICAL_KEY_ESTABLISHMENT": "Complete the approval, execution and verification of hybrid X25519MLKEM768 key establishment for long-lived confidential traffic.",
    "UNVERIFIED_OUTCOME": "Investigate the verification and rollback records before relying on the migration state.",
    "PERFORMANCE_OVERHEAD": "Review the recorded benchmark overhead under representative load before production adoption.",
    "HNDL_EXPOSURE_HYPOTHETICAL": "Prioritise migration for data whose confidentiality period exceeds the assumed quantum horizon.",
    "CONTROL_TEST_FAILED": "Investigate the failed control test before relying on that control.",
}


def _executive_summary(overall, discovery, verification, approval, investigation, supplemental, risks):
    points = []

    def point(text, refs):
        points.append({"statement": text, "evidence": [r for r in refs if r]})

    if discovery.get("status") == "RECORDED":
        point(f"Initial TLS discovery recorded {discovery.get('protocol')} with key establishment "
              f"{discovery.get('negotiated_group')} and signature {discovery.get('signature_algorithm')}.",
              [discovery.get("audit_log_id")])
    if investigation.get("status") == "RECORDED":
        modes = {}
        for a in investigation["agents"]:
            modes[a["provenance"]] = modes.get(a["provenance"], 0) + 1
        desc = ", ".join(f"{n} {k}" for k, n in sorted(modes.items()))
        point(f"AI investigation {investigation.get('investigation_id')} recorded {len(investigation['agents'])} "
              f"agent results ({desc}).", [investigation.get("evidence_id")])
    if approval.get("provenance") == HUMAN_DECISION:
        point(f"Human decision: {approval['status']} at {approval['timestamp']}.", [approval.get("audit_log_id")])
    if verification.get("status") == "RECORDED":
        point(f"Verification outcome {verification['outcome']}: negotiated group "
              f"{verification.get('negotiated_group') or 'none'}; rollback {verification.get('rollback_status')}.",
              [verification.get("audit_log_id")])
    counts = {k: len(v) for k, v in supplemental.items() if v}
    if counts:
        point("Supplemental evidence explicitly selected: " +
              ", ".join(f"{n} {k.replace('_', ' ')}" for k, n in sorted(counts.items())) + ".",
              [i["audit_log_id"] for v in supplemental.values() for i in v])
    if risks:
        point(f"{len(risks)} residual risk(s) identified: " + ", ".join(r["risk_id"] for r in risks) + ".", [])

    return {
        "overall_status": overall,
        "headline": OVERALL_TEXT[overall],
        "key_points": points,
        "generation_method": "DETERMINISTIC_RULES_FROM_RECORDED_EVIDENCE",
    }


METHODOLOGY = [
    "This report is compiled deterministically from persisted laboratory records. No language model writes or overrides any statement in it.",
    "Agent findings are included as recorded, labelled live local LLM (validated against deterministic rules) or deterministic fallback.",
    "Missing evidence is reported as not available or not assessed; nothing is inferred or estimated.",
    "Supplemental evidence is included only when explicitly selected, keeps its own audit reference and provenance, and never changes the session's migration status.",
    "All experiments run in a controlled local laboratory with synthetic data. Benchmarks are wall-clock measurements on a development machine and are indicative only.",
    "HNDL assessments are hypothetical simulations. The quantum horizon is a user assumption, not a prediction; no traffic was captured and no decryption was attempted.",
    "Hybrid key establishment mitigates harvest-now-decrypt-later risk under current assumptions about ML-KEM-768. It is not a guarantee of security.",
    "Replay-guard and nonce-ledger state in the security experiments is request-scoped and demonstrates application-level controls, not TLS behaviour.",
    "The SHA-256 integrity hash detects accidental or unsophisticated modification of the stored report. It is not a digital signature, does not authenticate the author, and the database is not tamper-proof storage: anyone able to rewrite both the report and its audit records could also rewrite the hash.",
    "A verified-migration status requires recorded human approval bound to the recommended configuration, audit records for the approval and verification, a successful verification whose negotiated group matches the target, no rollback, and a current configuration equal to the target. The stored workflow report is used only as a cross-check.",
]


def build_report(bundle, report_id, generated_at):
    """Pure, deterministic report builder."""
    session = bundle.get("session")

    supplemental = {k: [] for k in ("tls", "crypto", "benchmark", "security_experiment", "hndl", "adversarial")}
    for item in bundle.get("supplemental", []):
        kind, entry = _supplemental_item(item)
        supplemental[kind].append(entry)

    if bundle["scope"] == "SESSION":
        discovery = _tls_discovery(bundle)
        investigation = _investigation(bundle)
        recommendation = _recommendation(bundle)
        approval = _approval(bundle, recommendation)
        verification = _verification(bundle)
        workflow_report = _workflow_report(bundle)
    else:
        reason = "Evidence-only report: no workflow session selected."
        discovery = investigation = recommendation = verification = _unavailable(reason)
        approval = {"status": "NOT_APPLICABLE", "provenance": NOT_AVAILABLE, "reason": reason}
        workflow_report = None

    overall, outcome = _overall_status(bundle, recommendation, approval, verification, workflow_report,
                                       discovery, investigation)
    risks = _residual_risks(discovery, recommendation, verification, overall, supplemental)

    before = (bundle.get("rollback_snapshot") or {}).get("configuration") or recommendation.get("current_configuration")
    attempted = recommendation.get("target_configuration")

    integrity_checks = []
    if bundle["scope"] == "SESSION":
        if approval.get("provenance") == HUMAN_DECISION:
            integrity_checks.append({
                "check": "approval_bound_to_recommended_configuration",
                "passed": approval.get("bound_to_recommendation") is True,
            })
            integrity_checks.append({"check": "approval_audit_record_present", "passed": bool(approval.get("audit_log_id"))})
        if verification.get("status") == "RECORDED":
            integrity_checks.append({"check": "verification_audit_record_present", "passed": bool(verification.get("audit_log_id"))})
            integrity_checks.append({"check": "verification_preceded_by_approval", "passed": approval.get("status") == "APPROVED"})
            integrity_checks.append({"check": "rollback_snapshot_present", "passed": bool(verification.get("rollback_snapshot_id"))})
        if workflow_report:
            integrity_checks.append({"check": "workflow_report_matches_verification",
                                     "passed": (outcome or {}).get("consistent_with_workflow_report") is not False
                                     and overall != "INCONSISTENT_EVIDENCE"})
        if investigation.get("status") == "RECORDED":
            integrity_checks.append({"check": "investigation_audit_references_resolve",
                                     "passed": not investigation["missing_audit_references"]})
            integrity_checks.append({"check": "investigation_audit_references_in_scope",
                                     "passed": not investigation["out_of_scope_audit_references"]})

    audit_refs = []
    seen = set()
    for a in bundle.get("session_audit", []) + bundle.get("investigation_audit", []):
        if a["log_id"] in seen:
            continue
        seen.add(a["log_id"])
        audit_refs.append({k: a[k] for k in ("log_id", "event_type", "outcome", "timestamp", "session_id")}
                          | {"origin": "SESSION" if a["session_id"] == (session or {}).get("session_id") else "INVESTIGATION"})
    for i in bundle.get("supplemental", []):
        audit_refs.append({k: i[k] for k in ("log_id", "event_type", "outcome", "timestamp", "session_id")}
                          | {"origin": "SUPPLEMENTAL"})

    provenance_items = []

    def prov(evidence_id, source, provenance, origin):
        if evidence_id:
            provenance_items.append({"evidence_id": evidence_id, "source": source,
                                     "provenance": provenance, "origin": origin})

    if bundle["scope"] == "SESSION":
        prov(discovery.get("evidence_id"), "tls_discovery", discovery.get("provenance"), "SESSION")
        prov(investigation.get("evidence_id"), "ai_investigation", WORKFLOW_RECORD, "SESSION")
        for a in investigation.get("agents", []):
            prov(a.get("execution_id"), f"agent:{a['agent_id']}", a["provenance"], "SESSION")
        prov(recommendation.get("evidence_id"), "migration_recommendation", WORKFLOW_RECORD, "SESSION")
        prov(approval.get("approval_id"), "human_decision", HUMAN_DECISION, "SESSION")
        prov(verification.get("verification_id"), "migration_verification", LIVE_EXPERIMENT, "SESSION")
        prov((bundle.get("rollback_snapshot") or {}).get("snapshot_id"), "rollback_snapshot", WORKFLOW_RECORD, "SESSION")
        prov((workflow_report or {}).get("evidence_id"), "workflow_report", WORKFLOW_RECORD, "SESSION")
    for kind, items in supplemental.items():
        for i in items:
            prov(i["audit_log_id"], f"supplemental:{kind}", i["provenance"], "SUPPLEMENTAL")

    report = {
        "schema_version": REPORT_SCHEMA_VERSION,
        "report_id": report_id,
        "generated_at": generated_at,
        "scope": {
            "type": bundle["scope"],
            "session_id": (session or {}).get("session_id"),
            "session_phase": (session or {}).get("current_phase"),
            "session_created_at": (session or {}).get("created_at"),
            "session_completed_at": (session or {}).get("completed_at"),
            "investigation_id": investigation.get("investigation_id"),
            "investigation_session_id": investigation.get("investigation_session_id"),
            "supplemental_audit_ids": [i["log_id"] for i in bundle.get("supplemental", [])],
            "environment": "CONTROLLED_LOCAL_LAB",
            "session_audit_truncated": bool(bundle.get("session_audit_truncated")),
        },
        "executive_summary": _executive_summary(overall, discovery, verification, approval,
                                                investigation, supplemental, risks),
        "cryptographic_findings": {
            "tls_discovery": discovery,
            "supplemental_tls_experiments": supplemental["tls"],
            "supplemental_crypto_experiments": supplemental["crypto"],
        },
        "performance_findings": _performance(bundle, investigation, supplemental["benchmark"]),
        "ai_investigation": investigation,
        "security_experiments": {
            "status": "INCLUDED" if supplemental["security_experiment"] or supplemental["adversarial"] else "NOT_SELECTED",
            "controlled_experiments": supplemental["security_experiment"],
            "guardrail_test_suites": supplemental["adversarial"],
        },
        "hndl_assessment": {
            "status": "INCLUDED" if supplemental["hndl"] else "NOT_SELECTED",
            "provenance": HYPOTHETICAL if supplemental["hndl"] else NOT_AVAILABLE,
            "assessments": supplemental["hndl"],
        },
        "migration": {
            "recommendation": recommendation,
            "approval": approval,
            "configuration": {
                "before": before or None,
                "attempted": attempted or None,
                "current": bundle.get("configuration"),
            },
        },
        "verification_and_rollback": {
            **verification,
            "workflow_final_status": (workflow_report or {}).get("final_status"),
            # Evidence-derived outcome and the criteria behind it.
            "outcome_assessment": outcome or {
                "status": overall, "criteria": [],
                "workflow_report_present": bool(workflow_report),
                "consistent_with_workflow_report": None,
            },
        },
        "residual_risks": risks,
        "recommendations": [
            {"for_risk": r["risk_id"], "recommendation": RISK_RECOMMENDATIONS[r["risk_id"]]} for r in risks
        ],
        "audit_references": audit_refs,
        "evidence_provenance": {
            "classes": PROVENANCE_DESCRIPTIONS,
            "items": provenance_items,
        },
        "integrity_checks": integrity_checks,
        "methodology_and_limitations": METHODOLOGY,
    }
    return report


REQUIRED_SECTIONS = (
    "schema_version", "report_id", "generated_at", "scope", "executive_summary",
    "cryptographic_findings", "performance_findings", "ai_investigation",
    "security_experiments", "hndl_assessment", "migration", "verification_and_rollback",
    "residual_risks", "recommendations", "audit_references", "evidence_provenance",
    "integrity_checks", "methodology_and_limitations",
)


def validate_report(report):
    """Structural and safety validation before persistence."""
    missing = [s for s in REQUIRED_SECTIONS if s not in report]
    if missing:
        raise ReportIntegrityError(f"Report is missing sections: {missing}")
    if report["executive_summary"]["overall_status"] not in OVERALL_TEXT:
        raise ReportIntegrityError("Unknown overall status.")
    if Guardrails.find_sensitive_fields(report):
        raise ReportIntegrityError("Report contains prohibited fields or key material.")
    known = set(PROVENANCE_DESCRIPTIONS) | {"DETERMINISTIC_RULES"}
    for item in report["evidence_provenance"]["items"]:
        if item["provenance"] not in known:
            raise ReportIntegrityError("Unknown provenance class.")
    if len(canonical_json(report).encode("utf-8")) > MAX_REPORT_BYTES:
        raise ReportError("The report exceeds the size limit; select less supplemental evidence.")


# ─────────────────────────────────────────────────────────────────────────────
# 3. PERSIST and 4. VERIFY
# ─────────────────────────────────────────────────────────────────────────────

async def generate_report(session_id=None, supplemental_audit_ids=(), actor="local_lab_operator"):
    bundle = await load_bundle(session_id, supplemental_audit_ids)
    report_id = str(uuid4())
    generated_at = utc_now()
    report = build_report(bundle, report_id, generated_at)
    validate_report(report)
    digest = content_hash(report)
    overall = report["executive_summary"]["overall_status"]
    log_id = str(uuid4())

    details = {
        "report_id": report_id,
        "schema_version": REPORT_SCHEMA_VERSION,
        "scope": bundle["scope"],
        "overall_status": overall,
        "content_hash": digest,
        "supplemental_count": len(bundle["supplemental"]),
        "audit_reference_count": len(report["audit_references"]),
    }

    async with AsyncSessionLocal() as db:
        db.add(SecurityReport(
            report_id=report_id,
            schema_version=REPORT_SCHEMA_VERSION,
            scope=bundle["scope"],
            session_id=session_id,
            overall_status=overall,
            content_json=canonical_json(report),
            content_hash=digest,
            audit_log_id=log_id,
            generated_at=generated_at,
        ))
        db.add(AuditLog(
            log_id=log_id,
            timestamp=generated_at,
            event_type="REPORT_GENERATED",
            actor=actor,
            session_id=session_id,
            input_hash=None,
            outcome="SUCCESS",
            details_json=json.dumps(details),
        ))
        await db.commit()

    return {"report": report, "content_hash": digest, "audit_log_id": log_id}


async def get_report(report_id):
    async with AsyncSessionLocal() as db:
        row = await db.get(SecurityReport, report_id)
    # Step 34B.1: reads, exports and /verify all pass through here.
    if row is None or not owns(row):
        raise ReportNotFoundError("Report not found.")
    report = _loads(row.content_json)
    if not isinstance(report, dict):
        raise ReportIntegrityError("Stored report is unreadable.")
    if Guardrails.find_sensitive_fields(report):
        raise ReportIntegrityError("Stored report failed security validation.")
    return row, report


async def load_verified(report_id):
    """
    The only read path for serving or exporting a report. The stored content
    must still match its recorded SHA-256 hash; otherwise the report is
    refused (ReportCorruptedError) rather than served. JSON, HTML and PDF
    exports are all rendered from the dict returned here, so they share one
    canonical source.
    """
    row, report = await get_report(report_id)
    if content_hash(report) != row.content_hash:
        raise ReportCorruptedError(
            "The stored report no longer matches its integrity hash. Export refused."
        )
    if report.get("report_id") != row.report_id:
        raise ReportCorruptedError("The stored report identifier does not match. Export refused.")
    return row, report


async def verify_report(report_id):
    """Recompute the content hash and confirm every audit reference exists unchanged in type."""
    row, report = await get_report(report_id)
    recomputed = content_hash(report)
    unresolved = []
    async with AsyncSessionLocal() as db:
        for ref in report.get("audit_references", []):
            audit = await db.get(AuditLog, ref.get("log_id"))
            if audit is None or not owns(audit) or audit.event_type != ref.get("event_type") or audit.outcome != ref.get("outcome"):
                unresolved.append(ref.get("log_id"))
        generation = await db.get(AuditLog, row.audit_log_id)
    generation_ok = (
        generation is not None
        and generation.event_type == "REPORT_GENERATED"
        and (_loads(generation.details_json, {}) or {}).get("content_hash") == row.content_hash
    )
    return {
        "report_id": report_id,
        "stored_hash": row.content_hash,
        "recomputed_hash": recomputed,
        "content_intact": recomputed == row.content_hash,
        "generation_audit_verified": generation_ok,
        "audit_references_checked": len(report.get("audit_references", [])),
        "unresolved_audit_references": unresolved,
        "verified": recomputed == row.content_hash and generation_ok and not unresolved,
    }


async def list_reports(limit=50, session_id=None):
    async with AsyncSessionLocal() as db:
        stmt = (
            select(SecurityReport)
            .where(owner_clause(SecurityReport.owner_id))
            .order_by(SecurityReport.generated_at.desc())
            .limit(limit)
        )
        if session_id:
            stmt = stmt.where(SecurityReport.session_id == session_id)
        rows = (await db.execute(stmt)).scalars().all()
    return [
        {
            "report_id": r.report_id,
            "schema_version": r.schema_version,
            "scope": r.scope,
            "session_id": r.session_id,
            "overall_status": r.overall_status,
            "content_hash": r.content_hash,
            "audit_log_id": r.audit_log_id,
            "generated_at": r.generated_at,
        }
        for r in rows
    ]
