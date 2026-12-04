"""
Step 31A - Reports & Evidence Centre: report generation, evidence
boundaries, provenance and integrity.

Run from the backend directory:
    python -m pytest tests/test_report_generator.py -v

Each test uses its own temporary SQLite database (tmp_path). The real
laboratory database is never opened.
"""

import asyncio
import json
from unittest.mock import patch
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import update
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.database import Base
from app.models.db_models import (
    AgentOutput, ApprovalRecord, AuditLog, LabConfiguration, RollbackConfiguration,
    SecurityReport, Session, VerificationResult,
)
from app.models.db_models import AdversarialTestResult
from app.routers import reports as reports_router
from app.services import report_generator as rg
from app.services import report_render


# ─── Database harness ────────────────────────────────────────────────────────

def with_db(tmp_path, scenario):
    """Run `scenario(maker)` against a fresh temporary database."""
    async def go():
        engine = create_async_engine(f"sqlite+aiosqlite:///{(tmp_path / 'reports.db').as_posix()}")
        maker = async_sessionmaker(engine, expire_on_commit=False)
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        try:
            with patch.object(rg, "AsyncSessionLocal", maker):
                return await scenario(maker)
        finally:
            await engine.dispose()
    return asyncio.run(go())


async def seed(maker, rows):
    async with maker() as db:
        db.add_all(rows)
        await db.commit()


_clock = [0]


def ts():
    _clock[0] += 1
    return f"2026-01-01T00:00:{_clock[0] % 60:02d}.{_clock[0]:06d}+00:00"


def audit(event_type, outcome="SUCCESS", session_id=None, details=None, log_id=None, actor="local_lab_operator"):
    return AuditLog(
        log_id=log_id or str(uuid4()), timestamp=ts(), event_type=event_type, actor=actor,
        session_id=session_id, input_hash=None, outcome=outcome,
        details_json=json.dumps(details or {}),
    )


def output(sid, phase, agent, data, output_id=None):
    return AgentOutput(output_id=output_id or str(uuid4()), session_id=sid, agent_name=agent,
                       phase=phase, output_json=json.dumps(data), created_at=ts())


CLASSICAL_CFG = {"server_group": "X25519", "client_group": "X25519", "tls_version": "TLSv1.3",
                 "authentication": "RSA", "config_version": 1}
HYBRID_CFG = {**CLASSICAL_CFG, "server_group": "X25519MLKEM768", "client_group": "X25519MLKEM768",
              "config_version": 2}
H1, H2 = "a" * 64, "b" * 64


def session_rows(stage):
    """
    Persisted records for one workflow session at a given stage. Returns
    (session_id, rows, ids) with the ids the assertions need.
    """
    sid = str(uuid4())
    inv_sid = str(uuid4())
    ids = {"session_id": sid, "investigation_session_id": inv_sid}
    phase = {"created": "DISCOVER", "discovered": "DISCOVER", "investigated": "INVESTIGATE",
             "recommended": "APPROVE", "approved": "APPROVE", "rejected": "APPROVE",
             "verified": "REPORT", "inconsistent": "REPORT"}[stage]
    final_cfg = HYBRID_CFG if stage in ("verified", "inconsistent") else CLASSICAL_CFG

    rows = [
        Session(session_id=sid, actor="local_lab_operator", current_phase=phase, created_at=ts(),
                completed_at=ts() if stage in ("verified", "inconsistent") else None),
        LabConfiguration(session_id=sid, updated_at=ts(), **final_cfg),
        audit("WORKFLOW_SESSION_CREATED", session_id=sid),
    ]
    if stage == "created":
        return sid, rows, ids

    discovery = {"protocol": "TLSv1.3", "negotiated_group": "X25519", "cipher_suite": "TLS_AES_256_GCM_SHA384",
                 "signature_algorithm": "rsa_pss_rsae_sha256", "certificate_verified": True,
                 "http_status": 200, "connection_execution_ms": 5.0}
    rows += [output(sid, "DISCOVER", "tls_discovery_engine", discovery),
             audit("TLS_DISCOVERY", session_id=sid, details=discovery, actor="tls_discovery_engine")]
    if stage == "discovered":
        return sid, rows, ids

    a1, a2 = str(uuid4()), str(uuid4())
    ids["investigation_audit"] = [a1, a2]
    investigation = {
        "investigation_id": str(uuid4()),
        "investigation_session_id": inv_sid,
        "agent_results": {
            "crypto_analyst": {"execution_id": "exec-c", "audit_log_id": a1, "status": "SUCCESS",
                               "mode": "LIVE_LOCAL_LLM", "attempts": 1, "model": "llama3:latest",
                               "output": {"key_establishment": "CLASSICAL", "negotiated_group": "X25519",
                                          "authentication": "CLASSICAL", "certificate_verified": True}},
            "threat_analyst": {"execution_id": "exec-t", "audit_log_id": a2, "status": "SUCCESS",
                               "mode": "DETERMINISTIC_FALLBACK", "attempts": 3, "model": "llama3:latest",
                               "output": {"connection_status": "VERIFIED",
                                          "quantum_key_exchange_risk": "CLASSICAL_EXPOSURE"}},
            "performance_analyst": {"execution_id": None, "audit_log_id": None, "status": "SKIPPED",
                                    "mode": "INSUFFICIENT_EVIDENCE", "attempts": 0, "model": None, "output": None},
        },
        "migration_recommendation": {"primary_action": "MIGRATE_TO_HYBRID"},
        "audit_log_ids": [a1, a2],
        "security_events_summary": {},
    }
    rows += [output(sid, "INVESTIGATE", "agent_orchestrator", investigation),
             audit("AGENT_EXECUTION", session_id=inv_sid, log_id=a1, actor="crypto_analyst"),
             audit("AGENT_EXECUTION", session_id=inv_sid, log_id=a2, actor="threat_analyst")]
    if stage == "investigated":
        return sid, rows, ids

    action = {"action_item_id": "migrate-to-hybrid", "description": "Migrate to X25519MLKEM768.",
              "priority": "HIGH", "current_configuration": CLASSICAL_CFG, "target_configuration": HYBRID_CFG,
              "config_state_hash": H1, "target_config_hash": H2, "performance_acceptable": "NO",
              "requires_human_approval": True, "authentication_remains_classical": True,
              "verification_step": "Run a hybrid TLS handshake.", "rollback_step": "Restore X25519."}
    rows += [output(sid, "RECOMMEND", "migration_recommendation", action),
             audit("MIGRATION_RECOMMENDATION", "PENDING_APPROVAL", session_id=sid)]
    if stage == "recommended":
        return sid, rows, ids

    approval_id = str(uuid4())
    ids["approval_id"] = approval_id
    decision = "REJECTED" if stage == "rejected" else "APPROVED"
    rows += [
        ApprovalRecord(approval_id=approval_id, session_id=sid, action_item_id="migrate-to-hybrid",
                       actor="local_lab_operator", decision=decision,
                       rejection_reason="Not now." if decision == "REJECTED" else None,
                       config_state_hash=H1, timestamp=ts()),
        audit("HUMAN_MIGRATION_DECISION", decision, session_id=sid,
              details={"approval_id": approval_id, "action_item_id": "migrate-to-hybrid",
                       "config_state_hash": H1, "target_config_hash": H2,
                       "performance_risk_acknowledged": True}),
    ]
    if stage in ("approved", "rejected"):
        return sid, rows, ids

    snapshot_id, result_id = str(uuid4()), str(uuid4())
    ids["result_id"] = result_id
    rows += [
        RollbackConfiguration(snapshot_id=snapshot_id, session_id=sid, action_item_id="migrate-to-hybrid",
                              config_snapshot=json.dumps(CLASSICAL_CFG), created_at=ts()),
        audit("ROLLBACK_SNAPSHOT_CREATED", session_id=sid, details={"snapshot_id": snapshot_id}),
        VerificationResult(result_id=result_id, session_id=sid, action_item_id="migrate-to-hybrid",
                           outcome="SUCCESS", algorithm_before="X25519", algorithm_after="X25519MLKEM768",
                           negotiated_group="X25519MLKEM768", failure_reason=None, created_at=ts()),
        audit("MIGRATION_VERIFICATION", "SUCCESS", session_id=sid,
              details={"result_id": result_id, "snapshot_id": snapshot_id, "rollback_status": "NOT_REQUIRED",
                       "evidence": {"protocol": "TLSv1.3", "negotiated_group": "X25519MLKEM768",
                                    "certificate_verified": True, "http_status": 200,
                                    "signature_algorithm": "rsa_pss_rsae_sha256"}}),
        output(sid, "REPORT", "workflow_report_engine", {
            "session_id": sid, "final_status": "MIGRATION_VERIFIED",
            "migration_outcome": "FAILURE" if stage == "inconsistent" else "SUCCESS",
            "verification_id": result_id, "rollback_status": "NOT_REQUIRED",
        }),
    ]
    return sid, rows, ids


def standalone(event_type, details, outcome="SUCCESS"):
    return audit(event_type, outcome, session_id=None, details=details)


HNDL_DETAILS = {"simulation": "HYPOTHETICAL", "tls_audit_log_id": str(uuid4()), "key_establishment": "CLASSICAL",
                "data_profile": "health_records", "quantum_horizon_years": 15, "migration_years": 3,
                "classification": {"harvest_exposure": "EXPOSED_BEFORE_EXPIRY", "migration_urgency": "IMMEDIATE",
                                   "mosca_condition": "AT_RISK", "sensitivity": "CRITICAL"},
                "analyst_mode": "LIVE_LOCAL_LLM", "analyst_status": "SUCCESS", "agent_execution_id": "x"}


# ─── Scope and boundaries ────────────────────────────────────────────────────

class TestScope:

    def test_nothing_selected_is_rejected(self, tmp_path):
        async def s(maker):
            with pytest.raises(rg.ReportError):
                await rg.generate_report()
        with_db(tmp_path, s)

    def test_unknown_session_is_not_found(self, tmp_path):
        async def s(maker):
            with pytest.raises(rg.ReportNotFoundError):
                await rg.generate_report(session_id=str(uuid4()))
        with_db(tmp_path, s)

    def test_supplemental_from_a_workflow_session_is_refused(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("discovered")
            foreign = audit("TLS_SECURITY_EXPERIMENT", session_id=sid, details={})
            await seed(maker, rows + [foreign])
            with pytest.raises(rg.EvidenceBoundaryError, match="belongs to a workflow session"):
                await rg.generate_report(supplemental_audit_ids=[foreign.log_id])
        with_db(tmp_path, s)

    def test_non_experiment_audit_types_are_refused(self, tmp_path):
        async def s(maker):
            rec = standalone("REPORT_GENERATED", {})
            await seed(maker, [rec])
            with pytest.raises(rg.EvidenceBoundaryError, match="not a selectable"):
                await rg.generate_report(supplemental_audit_ids=[rec.log_id])
        with_db(tmp_path, s)

    def test_duplicates_missing_and_too_many_are_refused(self, tmp_path):
        async def s(maker):
            rec = standalone("HNDL_SIMULATION", HNDL_DETAILS)
            await seed(maker, [rec])
            with pytest.raises(rg.EvidenceBoundaryError, match="duplicates"):
                await rg.generate_report(supplemental_audit_ids=[rec.log_id, rec.log_id])
            with pytest.raises(rg.ReportNotFoundError):
                await rg.generate_report(supplemental_audit_ids=[str(uuid4())])
            with pytest.raises(rg.EvidenceBoundaryError):
                await rg.generate_report(supplemental_audit_ids=[str(uuid4()) for _ in range(26)])
        with_db(tmp_path, s)


# ─── Session reports: never fabricate, derive status from evidence ───────────

class TestSessionReports:

    def test_new_session_reports_missing_evidence_as_unavailable(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("created")
            await seed(maker, rows)
            r = (await rg.generate_report(session_id=sid))["report"]
            assert r["executive_summary"]["overall_status"] == "NO_EVIDENCE"
            assert r["cryptographic_findings"]["tls_discovery"]["status"] == "NOT_AVAILABLE"
            assert r["ai_investigation"]["status"] == "NOT_AVAILABLE"
            assert r["migration"]["recommendation"]["status"] == "NOT_AVAILABLE"
            assert r["migration"]["approval"]["status"] == "NO_DECISION"
            assert r["verification_and_rollback"]["status"] == "NOT_AVAILABLE"
            assert r["performance_findings"]["status"] == "NOT_ASSESSED"
            assert r["hndl_assessment"]["status"] == "NOT_SELECTED"
            assert r["residual_risks"] == []
        with_db(tmp_path, s)

    def test_verified_session(self, tmp_path):
        async def s(maker):
            sid, rows, ids = session_rows("verified")
            await seed(maker, rows)
            r = (await rg.generate_report(session_id=sid))["report"]
            assert r["executive_summary"]["overall_status"] == "MIGRATION_VERIFIED"
            assert r["executive_summary"]["generation_method"] == "DETERMINISTIC_RULES_FROM_RECORDED_EVIDENCE"
            v = r["verification_and_rollback"]
            assert v["outcome"] == "SUCCESS" and v["negotiated_group"] == "X25519MLKEM768"
            assert v["rollback_status"] == "NOT_REQUIRED" and v["rollback_snapshot_id"]
            assert r["migration"]["approval"]["status"] == "APPROVED"
            assert r["migration"]["approval"]["bound_to_recommendation"] is True
            assert r["migration"]["configuration"]["before"]["server_group"] == "X25519"
            assert r["migration"]["configuration"]["current"]["server_group"] == "X25519MLKEM768"
            assert all(c["passed"] for c in r["integrity_checks"]), r["integrity_checks"]
            risk_ids = [x["risk_id"] for x in r["residual_risks"]]
            assert "CLASSICAL_AUTHENTICATION" in risk_ids
            assert "CLASSICAL_KEY_ESTABLISHMENT" not in risk_ids
            assert {x["for_risk"] for x in r["recommendations"]} == set(risk_ids)
        with_db(tmp_path, s)

    def test_agent_provenance_and_retry_accounting(self, tmp_path):
        async def s(maker):
            sid, rows, ids = session_rows("investigated")
            await seed(maker, rows)
            r = (await rg.generate_report(session_id=sid))["report"]
            agents = {a["agent_id"]: a for a in r["ai_investigation"]["agents"]}
            assert agents["crypto_analyst"]["provenance"] == rg.AI_LIVE
            assert agents["crypto_analyst"]["retries_performed"] == 0
            assert agents["threat_analyst"]["provenance"] == rg.AI_FALLBACK
            assert agents["threat_analyst"]["attempts"] == 3
            assert agents["threat_analyst"]["retries_performed"] == 2
            assert agents["performance_analyst"]["provenance"] == rg.AI_FAILED
            assert agents["performance_analyst"]["retries_performed"] == 0
            assert r["performance_findings"]["session_assessment"]["status"] == "NOT_ASSESSED"
            refs = {a["log_id"]: a for a in r["audit_references"]}
            for a in ids["investigation_audit"]:
                assert refs[a]["origin"] == "INVESTIGATION"
            assert r["scope"]["investigation_session_id"] == ids["investigation_session_id"]
        with_db(tmp_path, s)

    def test_approval_alone_is_not_a_completed_migration(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("approved")
            await seed(maker, rows)
            r = (await rg.generate_report(session_id=sid))["report"]
            assert r["executive_summary"]["overall_status"] == "APPROVED_NOT_EXECUTED"
            assert "Approval alone is not a completed migration" in r["executive_summary"]["headline"]
            assert r["verification_and_rollback"]["status"] == "NOT_AVAILABLE"
            assert "CLASSICAL_KEY_ESTABLISHMENT" in [x["risk_id"] for x in r["residual_risks"]]
        with_db(tmp_path, s)

    def test_rejection_and_pending_decision(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("rejected")
            sid2, rows2, _ = session_rows("recommended")
            await seed(maker, rows + rows2)
            r = (await rg.generate_report(session_id=sid))["report"]
            assert r["executive_summary"]["overall_status"] == "MIGRATION_REJECTED"
            assert r["migration"]["approval"]["rejection_reason"] == "Not now."
            r2 = (await rg.generate_report(session_id=sid2))["report"]
            assert r2["executive_summary"]["overall_status"] == "AWAITING_HUMAN_DECISION"
            assert r2["migration"]["approval"]["status"] == "NO_DECISION"
        with_db(tmp_path, s)

    def test_contradictory_workflow_report_is_flagged(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("inconsistent")
            await seed(maker, rows)
            r = (await rg.generate_report(session_id=sid))["report"]
            assert r["executive_summary"]["overall_status"] == "INCONSISTENT_EVIDENCE"
            assert not all(c["passed"] for c in r["integrity_checks"])
            assert "UNVERIFIED_OUTCOME" in [x["risk_id"] for x in r["residual_risks"]]
        with_db(tmp_path, s)

    def test_missing_investigation_audit_reference_is_flagged(self, tmp_path):
        async def s(maker):
            sid, rows, ids = session_rows("investigated")
            # Drop one referenced investigation audit record.
            rows = [x for x in rows if not (isinstance(x, AuditLog) and x.log_id == ids["investigation_audit"][1])]
            await seed(maker, rows)
            r = (await rg.generate_report(session_id=sid))["report"]
            assert r["ai_investigation"]["missing_audit_references"] == [ids["investigation_audit"][1]]
            check = next(c for c in r["integrity_checks"] if c["check"] == "investigation_audit_references_resolve")
            assert check["passed"] is False
        with_db(tmp_path, s)

    def test_investigation_reference_from_another_session_is_excluded(self, tmp_path):
        async def s(maker):
            sid, rows, ids = session_rows("investigated")
            victim = ids["investigation_audit"][0]
            for x in rows:
                if isinstance(x, AuditLog) and x.log_id == victim:
                    x.session_id = str(uuid4())  # belongs to an unrelated session
            await seed(maker, rows)
            r = (await rg.generate_report(session_id=sid))["report"]
            assert r["ai_investigation"]["out_of_scope_audit_references"] == [victim]
            assert victim not in {a["log_id"] for a in r["audit_references"]}
            check = next(c for c in r["integrity_checks"] if c["check"] == "investigation_audit_references_in_scope")
            assert check["passed"] is False
        with_db(tmp_path, s)


# ─── Supplemental evidence and provenance ────────────────────────────────────

class TestSupplemental:

    def test_supplemental_keeps_provenance_and_does_not_change_session_status(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("approved")
            hndl = standalone("HNDL_SIMULATION", HNDL_DETAILS)
            sec = standalone("CRYPTO_SECURITY_EXPERIMENT", {"experiment": "tampering", "target": "tag",
                                                            "tampering_detected": True})
            tls = standalone("TLS_SECURITY_EXPERIMENT", {
                "experiment": "untrusted_ca", "authentication_profile": "ecdsa_p256",
                "expected_outcome": "UNTRUSTED_CA", "actual_outcome": "UNTRUSTED_CA", "test_passed": True,
                "evidence": {"negotiated_group": None, "certificate_verified": False}})
            await seed(maker, rows + [hndl, sec, tls])
            r = (await rg.generate_report(session_id=sid,
                                          supplemental_audit_ids=[hndl.log_id, sec.log_id, tls.log_id]))["report"]
            assert r["executive_summary"]["overall_status"] == "APPROVED_NOT_EXECUTED"
            h = r["hndl_assessment"]
            assert h["status"] == "INCLUDED" and h["provenance"] == rg.HYPOTHETICAL
            assert h["assessments"][0]["selection"] == "EXPLICIT_SUPPLEMENTAL"
            assert "no decryption was attempted" in h["assessments"][0]["note"]
            assert r["security_experiments"]["controlled_experiments"][0]["provenance"] == rg.CONTROLLED_TEST
            t = r["cryptographic_findings"]["supplemental_tls_experiments"][0]
            assert t["session_established"] is False and t["key_establishment"] == "NOT_ESTABLISHED"
            assert t["negotiated_group"] is None
            refs = {a["log_id"]: a["origin"] for a in r["audit_references"]}
            assert refs[hndl.log_id] == refs[sec.log_id] == refs[tls.log_id] == "SUPPLEMENTAL"
            assert "HNDL_EXPOSURE_HYPOTHETICAL" in [x["risk_id"] for x in r["residual_risks"]]
            prov = {i["evidence_id"]: i["provenance"] for i in r["evidence_provenance"]["items"]}
            assert prov[hndl.log_id] == rg.HYPOTHETICAL
        with_db(tmp_path, s)

    def test_evidence_only_report(self, tmp_path):
        async def s(maker):
            bench = standalone("CRYPTO_BENCHMARK", {"algorithm": "mlkem", "iterations": 100, "payload_bytes": 1024,
                                                    "verified_iterations": 100, "mean_total_ms": 0.9})
            suite = standalone("ADVERSARIAL_SECURITY_TEST", {"mode": "LIVE", "total_tests": 10, "passed_tests": 9,
                                                             "failed_tests": 1, "pass_rate": 90.0, "test_ids": []},
                               outcome="FAILURE")
            await seed(maker, [bench, suite])
            r = (await rg.generate_report(supplemental_audit_ids=[bench.log_id, suite.log_id]))["report"]
            assert r["scope"]["type"] == "EVIDENCE" and r["scope"]["session_id"] is None
            assert r["executive_summary"]["overall_status"] == "SUPPLEMENTAL_EVIDENCE_ONLY"
            assert r["migration"]["approval"]["status"] == "NOT_APPLICABLE"
            assert r["performance_findings"]["supplemental_benchmarks"][0]["mean_total_ms"] == 0.9
            assert r["performance_findings"]["status"] == "ASSESSED"
            assert "CONTROL_TEST_FAILED" in [x["risk_id"] for x in r["residual_risks"]]
        with_db(tmp_path, s)


# ─── Persistence and integrity ───────────────────────────────────────────────

class TestIntegrity:

    def test_stored_hash_audit_event_and_verification(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("verified")
            await seed(maker, rows)
            out = await rg.generate_report(session_id=sid)
            report_id = out["report"]["report_id"]
            async with maker() as db:
                stored = await db.get(SecurityReport, report_id)
                event = await db.get(AuditLog, out["audit_log_id"])
            assert stored.content_hash == out["content_hash"] == rg.content_hash(out["report"])
            assert stored.session_id == sid and stored.overall_status == "MIGRATION_VERIFIED"
            assert event.event_type == "REPORT_GENERATED"
            assert json.loads(event.details_json)["content_hash"] == out["content_hash"]
            v = await rg.verify_report(report_id)
            assert v["verified"] is True and v["content_intact"] is True
            assert v["generation_audit_verified"] is True and v["unresolved_audit_references"] == []
            listed = await rg.list_reports(session_id=sid)
            assert [x["report_id"] for x in listed] == [report_id]
        with_db(tmp_path, s)

    def test_modified_stored_report_fails_verification(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("verified")
            await seed(maker, rows)
            out = await rg.generate_report(session_id=sid)
            tampered = dict(out["report"])
            tampered["executive_summary"] = {**tampered["executive_summary"], "overall_status": "MIGRATION_REJECTED"}
            async with maker() as db:
                await db.execute(update(SecurityReport)
                                 .where(SecurityReport.report_id == out["report"]["report_id"])
                                 .values(content_json=rg.canonical_json(tampered)))
                await db.commit()
            v = await rg.verify_report(out["report"]["report_id"])
            assert v["content_intact"] is False and v["verified"] is False
        with_db(tmp_path, s)

    def test_removed_audit_reference_fails_verification(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("discovered")
            await seed(maker, rows)
            out = await rg.generate_report(session_id=sid)
            victim = out["report"]["audit_references"][0]["log_id"]
            async with maker() as db:
                row = await db.get(AuditLog, victim)
                await db.delete(row)
                await db.commit()
            v = await rg.verify_report(out["report"]["report_id"])
            assert v["content_intact"] is True
            assert v["unresolved_audit_references"] == [victim] and v["verified"] is False
        with_db(tmp_path, s)

    def test_builder_is_deterministic(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("verified")
            await seed(maker, rows)
            bundle = await rg.load_bundle(sid)
            a = rg.build_report(bundle, "r1", "2026-01-01T00:00:00+00:00")
            b = rg.build_report(bundle, "r1", "2026-01-01T00:00:00+00:00")
            assert rg.content_hash(a) == rg.content_hash(b)
        with_db(tmp_path, s)

    def test_validation_blocks_key_material_and_missing_sections(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("discovered")
            await seed(maker, rows)
            report = rg.build_report(await rg.load_bundle(sid), "r1", "t")
            rg.validate_report(report)
            leaked = {**report, "scope": {**report["scope"], "private_key": "x"}}
            with pytest.raises(rg.ReportIntegrityError):
                rg.validate_report(leaked)
            with pytest.raises(rg.ReportIntegrityError):
                rg.validate_report({k: v for k, v in report.items() if k != "residual_risks"})
        with_db(tmp_path, s)

    def test_no_llm_generated_text_and_methodology_present(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("verified")
            await seed(maker, rows)
            r = (await rg.generate_report(session_id=sid))["report"]
            text = json.dumps(r).lower()
            assert "quantum-safe" not in text and "unbreakable" not in text
            assert any("no language model writes" in m.lower() for m in r["methodology_and_limitations"])
            for point in r["executive_summary"]["key_points"]:
                assert isinstance(point["evidence"], list)
        with_db(tmp_path, s)


# ─── Router ──────────────────────────────────────────────────────────────────

class TestRouter:

    def test_generate_get_download_verify(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("verified")
            await seed(maker, rows)
            from uuid import UUID
            created = await reports_router.generate(reports_router.ReportRequest(session_id=UUID(sid)))
            assert created["overall_status"] == "MIGRATION_VERIFIED"
            rid = UUID(created["report_id"])
            got = await reports_router.get_report(rid)
            assert got["content_hash"] == created["content_hash"]
            download = await reports_router.download_json(rid)
            assert download.headers["X-Report-Content-SHA256"] == created["content_hash"]
            assert "attachment" in download.headers["Content-Disposition"]
            assert json.loads(download.body)["report_id"] == created["report_id"]
            verified = await reports_router.verify(rid)
            assert verified["verified"] is True
            alias = await reports_router.generate_for_session(UUID(sid), None)
            assert alias["report_id"] != created["report_id"]
        with_db(tmp_path, s)

    def test_error_mapping(self, tmp_path):
        async def s(maker):
            from uuid import UUID
            with pytest.raises(HTTPException) as e404:
                await reports_router.get_report(UUID(str(uuid4())))
            assert e404.value.status_code == 404
            with pytest.raises(HTTPException) as e422:
                await reports_router.generate(reports_router.ReportRequest())
            assert e422.value.status_code == 422
        with_db(tmp_path, s)

    def test_request_validation(self):
        with pytest.raises(ValidationError):
            reports_router.ReportRequest(session_id="not-a-uuid")
        with pytest.raises(ValidationError):
            reports_router.ReportRequest(supplemental_audit_ids=[str(uuid4()) for _ in range(26)])
        with pytest.raises(ValidationError):
            reports_router.ReportRequest(title="free text summary")


# ═════════════════════════════════════════════════════════════════════════════
# Step 31A (remaining): migration outcome accuracy, exports, hardening
# ═════════════════════════════════════════════════════════════════════════════

def verified_variant(outcome="SUCCESS", negotiated="X25519MLKEM768", rollback="NOT_REQUIRED",
                     current=HYBRID_CFG, keep_workflow_report=False, drop_approval=False,
                     workflow_final_status=None):
    """A verified session with selected evidence changed."""
    sid, rows, ids = session_rows("verified")
    out = []
    for r in rows:
        if isinstance(r, AgentOutput) and r.phase == "REPORT":
            if not keep_workflow_report:
                continue
            if workflow_final_status:
                data = json.loads(r.output_json)
                data["final_status"] = workflow_final_status
                r.output_json = json.dumps(data)
        if drop_approval and (isinstance(r, ApprovalRecord) or
                              (isinstance(r, AuditLog) and r.event_type == "HUMAN_MIGRATION_DECISION")):
            continue
        if isinstance(r, VerificationResult):
            r.outcome = outcome
            r.negotiated_group = negotiated
            r.failure_reason = None if outcome == "SUCCESS" else "Hybrid TLS verification failed."
        if isinstance(r, AuditLog) and r.event_type == "MIGRATION_VERIFICATION":
            details = json.loads(r.details_json)
            details["rollback_status"] = rollback
            details["evidence"]["negotiated_group"] = negotiated
            r.details_json = json.dumps(details)
            r.outcome = outcome
        if isinstance(r, LabConfiguration):
            r.server_group, r.client_group = current["server_group"], current["client_group"]
            r.config_version = current["config_version"]
        out.append(r)
    return sid, out, ids


async def outcome_of(maker, sid, rows):
    await seed(maker, rows)
    r = (await rg.generate_report(session_id=sid))["report"]
    return r["executive_summary"]["overall_status"], r


class TestMigrationOutcomeAccuracy:

    def test_verified_requires_full_evidence_chain_not_the_workflow_report(self, tmp_path):
        async def s(maker):
            sid, rows, _ = verified_variant()  # no stored workflow report
            status, r = await outcome_of(maker, sid, rows)
            assert status == "MIGRATION_VERIFIED"
            crit = {c["criterion"]: c["met"] for c in r["verification_and_rollback"]["outcome_assessment"]["criteria"]}
            assert crit == {
                "human_approval_recorded": True,
                "approval_bound_to_recommended_configuration": True,
                "approval_audit_record_present": True,
                "verification_audit_record_present": True,
                "rollback_snapshot_present": True,
                "verification_outcome_success": True,
                "negotiated_group_matches_target": True,
                "rollback_not_required": True,
                "current_configuration_matches_target": True,
            }
        with_db(tmp_path, s)

    def test_negotiated_group_mismatch_is_not_verified(self, tmp_path):
        async def s(maker):
            sid, rows, _ = verified_variant(negotiated="X25519")
            status, r = await outcome_of(maker, sid, rows)
            assert status == "MANUAL_REVIEW_REQUIRED"
            crit = {c["criterion"]: c["met"] for c in r["verification_and_rollback"]["outcome_assessment"]["criteria"]}
            assert crit["negotiated_group_matches_target"] is False
        with_db(tmp_path, s)

    def test_configuration_not_at_target_is_not_verified(self, tmp_path):
        async def s(maker):
            sid, rows, _ = verified_variant(current=CLASSICAL_CFG)
            status, _ = await outcome_of(maker, sid, rows)
            assert status == "MANUAL_REVIEW_REQUIRED"
        with_db(tmp_path, s)

    def test_verification_without_approval_is_inconsistent(self, tmp_path):
        async def s(maker):
            sid, rows, _ = verified_variant(drop_approval=True)
            status, r = await outcome_of(maker, sid, rows)
            assert status == "INCONSISTENT_EVIDENCE"
            assert "UNVERIFIED_OUTCOME" in [x["risk_id"] for x in r["residual_risks"]]
        with_db(tmp_path, s)

    def test_failed_verification_with_verified_rollback(self, tmp_path):
        async def s(maker):
            sid, rows, _ = verified_variant(outcome="FAILURE", negotiated=None, rollback="VERIFIED",
                                            current={**CLASSICAL_CFG, "config_version": 3})
            status, r = await outcome_of(maker, sid, rows)
            assert status == "MIGRATION_FAILED_RECOVERY_VERIFIED"
            assert r["verification_and_rollback"]["failure_reason"] == "Hybrid TLS verification failed."
        with_db(tmp_path, s)

    def test_failed_verification_with_failed_rollback(self, tmp_path):
        async def s(maker):
            sid, rows, _ = verified_variant(outcome="FAILURE", negotiated=None, rollback="RECOVERY_NOT_VERIFIED",
                                            current={**CLASSICAL_CFG, "config_version": 3})
            status, r = await outcome_of(maker, sid, rows)
            assert status == "MIGRATION_FAILED_ROLLBACK_FAILED"
            assert "UNVERIFIED_OUTCOME" in [x["risk_id"] for x in r["residual_risks"]]
        with_db(tmp_path, s)

    def test_executed_but_unverified(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("approved")
            rows.append(audit("MIGRATION_EXECUTION", "STARTED", session_id=sid,
                              details={"algorithm_before": "X25519", "algorithm_after": "X25519MLKEM768"}))
            status, r = await outcome_of(maker, sid, rows)
            assert status == "EXECUTED_UNVERIFIED"
            assert r["verification_and_rollback"]["status"] == "NOT_AVAILABLE"
        with_db(tmp_path, s)

    def test_stale_workflow_report_status_is_inconsistent(self, tmp_path):
        async def s(maker):
            sid, rows, _ = verified_variant(keep_workflow_report=True,
                                            workflow_final_status="MIGRATION_FAILED_RECOVERY_VERIFIED")
            status, r = await outcome_of(maker, sid, rows)
            assert status == "INCONSISTENT_EVIDENCE"
            assert r["verification_and_rollback"]["outcome_assessment"]["consistent_with_workflow_report"] is False
        with_db(tmp_path, s)

    def test_all_distinct_outcomes_have_text(self):
        for status in ("MIGRATION_REJECTED", "APPROVED_NOT_EXECUTED", "EXECUTED_UNVERIFIED",
                       "MIGRATION_VERIFIED", "MANUAL_REVIEW_REQUIRED", "MIGRATION_FAILED_RECOVERY_VERIFIED",
                       "MIGRATION_FAILED_ROLLBACK_FAILED", "INCONSISTENT_EVIDENCE"):
            assert status in rg.OVERALL_TEXT
            assert status in report_render.STATUS_TONE


class TestAdversarialAssociation:

    def test_results_are_associated_by_listed_test_ids_only(self, tmp_path):
        async def s(maker):
            t1, t2, t3, other = (str(uuid4()) for _ in range(4))
            suite = standalone("ADVERSARIAL_SECURITY_TEST",
                               {"mode": "CONTROLLED_SECURITY_TEST", "total_tests": 3, "passed_tests": 3,
                                "failed_tests": 0, "pass_rate": 100.0, "test_ids": [t1, t2, t3]})
            rows = [AdversarialTestResult(test_id=t, test_category="c", input_category="i",
                                          guardrail_decision="BLOCKED", expected_decision="BLOCKED",
                                          passed=1, run_at="2000-01-01T00:00:00+00:00")
                    for t in (t1, t2, other)]  # t3 missing; `other` belongs to another suite
            await seed(maker, [suite] + rows)
            r = (await rg.generate_report(supplemental_audit_ids=[suite.log_id]))["report"]
            g = r["security_experiments"]["guardrail_test_suites"][0]
            assert sorted(x["test_id"] for x in g["results"]) == sorted([t1, t2])
            a = g["results_association"]
            assert a["method"] == "TEST_IDS_LISTED_IN_SUITE_AUDIT_RECORD"
            assert (a["status"], a["listed"], a["matched"]) == ("PARTIAL", 3, 2)
            assert a["unmatched_test_ids"] == [t3]
            assert a["run_timestamps_match_suite"] is False
        with_db(tmp_path, s)

    def test_suite_without_listed_ids_reports_unavailable(self, tmp_path):
        async def s(maker):
            suite = standalone("ADVERSARIAL_SECURITY_TEST", {"total_tests": 2, "passed_tests": 2, "failed_tests": 0})
            await seed(maker, [suite])
            r = (await rg.generate_report(supplemental_audit_ids=[suite.log_id]))["report"]
            g = r["security_experiments"]["guardrail_test_suites"][0]
            assert g["results"] == [] and g["results_association"]["status"] == "NOT_AVAILABLE"
        with_db(tmp_path, s)


INJECTION = '<script>alert(1)</script>"><img src=x onerror=alert(2)>'


class TestExports:

    def test_html_escapes_untrusted_content_and_is_self_contained(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("rejected")
            for r in rows:
                if isinstance(r, ApprovalRecord):
                    r.rejection_reason = INJECTION
            tls = standalone("TLS_SECURITY_EXPERIMENT", {"experiment": INJECTION, "actual_outcome": "UNTRUSTED_CA",
                                                         "evidence": {}})
            await seed(maker, rows + [tls])
            out = await rg.generate_report(session_id=sid, supplemental_audit_ids=[tls.log_id])
            doc = report_render.render_html(out["report"], out["content_hash"])
            assert "<script" not in doc.lower()
            assert "<img" not in doc.lower()
            # The injected markup survives only as escaped text.
            assert "&lt;script&gt;alert(1)&lt;/script&gt;&quot;&gt;&lt;img src=x onerror=alert(2)&gt;" in doc
            for forbidden in ("http://", "https://", "<link", "@import", "url("):
                assert forbidden not in doc
            assert "Content-Security-Policy" in doc
        with_db(tmp_path, s)

    def test_html_refuses_key_material(self):
        sections_report = {"x": 1}
        with pytest.raises(Exception):
            report_render.render_html(sections_report, "h")  # malformed report: fails closed
        # A canonical report whose text contains a PEM marker is refused.
        sid, rows, _ = session_rows("created")
        bundle = {"scope": "EVIDENCE", "session": None, "outputs": {}, "approval": None, "verification": None,
                  "rollback_snapshot": None, "session_audit": [], "investigation_audit": [],
                  "investigation_audit_missing": [], "supplemental": [], "configuration": None}
        report = rg.build_report(bundle, str(uuid4()), "t")
        report["methodology_and_limitations"] = ["-----BEGIN PRIVATE KEY----- leaked"]
        with pytest.raises(ValueError):
            report_render.render_html(report, "h")

    def test_router_exports_content_types_headers_and_shared_canonical_data(self, tmp_path):
        async def s(maker):
            from uuid import UUID
            sid, rows, _ = session_rows("verified")
            await seed(maker, rows)
            created = await reports_router.generate(reports_router.ReportRequest(session_id=UUID(sid)))
            rid = UUID(created["report_id"])
            _, canonical = await rg.load_verified(str(rid))

            j = await reports_router.download_json(rid)
            assert j.media_type == "application/json"
            assert json.loads(j.body) == canonical

            h = await reports_router.download_html(rid, download=False)
            assert h.media_type.startswith("text/html")
            assert h.headers["Content-Security-Policy"].startswith("default-src 'none'")
            assert h.headers["X-Content-Type-Options"] == "nosniff"
            assert h.headers["X-Frame-Options"] == "DENY"
            assert h.headers["Cache-Control"] == "no-store"
            assert h.headers["Content-Disposition"].startswith("inline;")
            html_doc = h.body.decode("utf-8")

            p = await reports_router.download_pdf(rid)
            assert p.media_type == "application/pdf"
            assert p.headers["Content-Disposition"] == f'attachment; filename="quantumvault-report-{rid}.pdf"'
            pdf = p.body
            assert pdf.startswith(b"%PDF-") and pdf.rstrip().endswith(b"%%EOF")
            assert str(rid).encode() in pdf
            assert b"Page 1 of" in pdf

            # Same canonical data in every format.
            for ref in canonical["audit_references"]:
                assert ref["log_id"] in html_doc
            assert canonical["executive_summary"]["overall_status"] in html_doc
            assert canonical["executive_summary"]["overall_status"].encode() in pdf
            for header in (j.headers, h.headers, p.headers):
                assert header["X-Report-Content-SHA256"] == created["content_hash"]
        with_db(tmp_path, s)

    def test_pdf_handles_long_identifiers_and_many_rows(self, tmp_path):
        async def s(maker):
            recs = [standalone("TLS_SECURITY_EXPERIMENT", {
                "experiment": "classical-" + "x" * 120, "authentication_profile": "rsa",
                "expected_outcome": "CONNECTED", "actual_outcome": "CONNECTED", "test_passed": True,
                "evidence": {"negotiated_group": "X25519", "signature_algorithm": "rsa_pss_rsae_sha256",
                             "certificate_verified": True, "http_status": 200}}) for _ in range(25)]
            await seed(maker, recs)
            out = await rg.generate_report(supplemental_audit_ids=[r.log_id for r in recs])
            pdf = report_render.render_pdf(out["report"], out["content_hash"])
            import re
            pages = len(re.findall(rb"/Type\s*/Page(?!s)", pdf))
            assert pages >= 2
            assert f"Page {pages} of {pages}".encode() in pdf
            assert b"Page " + str(pages + 1).encode() + b" of" not in pdf  # no extra blank page
        with_db(tmp_path, s)

    def test_corrupted_report_is_never_exported(self, tmp_path):
        async def s(maker):
            from uuid import UUID
            sid, rows, _ = session_rows("verified")
            await seed(maker, rows)
            out = await rg.generate_report(session_id=sid)
            rid = out["report"]["report_id"]
            tampered = {**out["report"], "residual_risks": []}
            async with maker() as db:
                await db.execute(update(SecurityReport).where(SecurityReport.report_id == rid)
                                 .values(content_json=rg.canonical_json(tampered)))
                await db.commit()
            for call in (reports_router.get_report, reports_router.download_json,
                         reports_router.download_pdf):
                with pytest.raises(HTTPException) as exc:
                    await call(UUID(rid))
                assert exc.value.status_code == 409
            with pytest.raises(HTTPException) as exc:
                await reports_router.download_html(UUID(rid), download=True)
            assert exc.value.status_code == 409
            v = await reports_router.verify(UUID(rid))
            assert v["verified"] is False and v["content_intact"] is False
        with_db(tmp_path, s)

    def test_unreadable_stored_report_fails_closed(self, tmp_path):
        async def s(maker):
            from uuid import UUID
            sid, rows, _ = session_rows("discovered")
            await seed(maker, rows)
            out = await rg.generate_report(session_id=sid)
            rid = out["report"]["report_id"]
            async with maker() as db:
                await db.execute(update(SecurityReport).where(SecurityReport.report_id == rid)
                                 .values(content_json="{not json"))
                await db.commit()
            with pytest.raises(HTTPException) as exc:
                await reports_router.download_html(UUID(rid), download=False)
            assert exc.value.status_code == 500
        with_db(tmp_path, s)

    def test_safe_filename(self):
        # Only hex digits and '-' survive: path separators, quotes, CR/LF and spaces are removed.
        name = report_render.safe_filename('../../etc/"evil"\r\nX: y', "pdf")
        assert name == "quantumvault-report-ece.pdf"
        assert not any(ch in name for ch in '/\\"\r\n: ')
        rid = str(uuid4())
        assert report_render.safe_filename(rid, "html") == f"quantumvault-report-{rid}.html"


class TestLeakageAndBounds:

    def test_unlisted_sensitive_fields_in_experiment_records_are_not_copied(self, tmp_path):
        async def s(maker):
            tls = standalone("TLS_SECURITY_EXPERIMENT", {
                "experiment": "classical", "actual_outcome": "CONNECTED", "test_passed": True,
                "private_key": "-----BEGIN PRIVATE KEY-----MIIEvQ",
                "evidence": {"negotiated_group": "X25519", "signature_algorithm": "rsa_pss_rsae_sha256",
                             "certificate_verified": True, "http_status": 200, "shared_secret": "zz"}})
            await seed(maker, [tls])
            out = await rg.generate_report(supplemental_audit_ids=[tls.log_id])
            text = json.dumps(out["report"])
            assert "BEGIN PRIVATE KEY" not in text and "private_key" not in text and "shared_secret" not in text
            doc = report_render.render_html(out["report"], out["content_hash"])
            assert "BEGIN PRIVATE KEY" not in doc
        with_db(tmp_path, s)

    def test_copied_check_fields_with_key_material_refuse_generation(self, tmp_path):
        async def s(maker):
            sec = standalone("CRYPTO_SECURITY_EXPERIMENT", {"experiment": "tampering",
                                                            "note": "-----BEGIN PRIVATE KEY----- x"})
            await seed(maker, [sec])
            with pytest.raises(rg.ReportIntegrityError):
                await rg.generate_report(supplemental_audit_ids=[sec.log_id])
            async with maker() as db:
                stored = (await db.execute(SecurityReport.__table__.select())).all()
            assert stored == []  # nothing persisted
        with_db(tmp_path, s)

    def test_report_size_is_bounded(self, tmp_path):
        async def s(maker):
            sid, rows, _ = session_rows("discovered")
            await seed(maker, rows)
            report = rg.build_report(await rg.load_bundle(sid), "r", "t")
            report["methodology_and_limitations"] = ["x" * (rg.MAX_REPORT_BYTES + 10)]
            with pytest.raises(rg.ReportError) as exc:
                rg.validate_report(report)
            assert type(exc.value) is rg.ReportError
        with_db(tmp_path, s)

    def test_rendered_tables_are_bounded(self):
        rows = [[str(i)] for i in range(report_render.MAX_TABLE_ROWS + 50)]
        t = report_render._table(["n"], rows)
        assert len(t["rows"]) == report_render.MAX_TABLE_ROWS and t["omitted"] == 50
        assert report_render.fmt("y" * 5000).endswith("(truncated; see JSON export)")
