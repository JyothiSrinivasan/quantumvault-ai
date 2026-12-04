import asyncio
import json

from unittest.mock import patch

import app.services.audit_service as audit_module

from app.database import AsyncSessionLocal, init_db
from app.services.audit_service import AuditService

from app.services.workflow_engine import (
    WorkflowEngine,
    ApprovalGateError,
)

from app.services.tls_engine import TLSEngine


async def main():

    await init_db()

    audit_module.audit_service = AuditService(
        AsyncSessionLocal
    )

    engine = WorkflowEngine()

    print("\n=== CREATE ROLLBACK TEST SESSION ===")

    session = await engine.create_session()
    session_id = session["session_id"]

    print("Session:", session_id)

    print("\n=== DISCOVER AND INVESTIGATE ===")

    await engine.discover(session_id)

    await engine.advance_to_investigate(
        session_id
    )

    await engine.investigate(session_id)

    await engine.advance_to_recommend(
        session_id
    )

    recommendation = await engine.recommend(
        session_id
    )

    action_id = recommendation[
        "action_item"
    ]["action_item_id"]

    await engine.advance_to_approve(
        session_id
    )

    print("\n=== TEST UNAUTHORIZED MIGRATION ===")

    try:

        await engine.execute_migration(
            session_id
        )

    except ApprovalGateError:

        print("PASS: Migration without approval blocked.")

    else:

        raise AssertionError(
            "Unauthorized migration was not blocked."
        )

    print("\n=== APPROVE LABORATORY MIGRATION ===")

    await engine.record_approval(
        session_id,
        action_id,
        "APPROVED",
        acknowledge_performance_risk=True,
    )

    print("\n=== INJECT TLS GROUP MISMATCH ===")

    original_run = TLSEngine.run

    experiment_calls = []

    def fault_injected_run(experiment_id):

        experiment_calls.append(experiment_id)

        if experiment_id == "hybrid":

            print(
                "TEST FAULT: Running real TLS "
                "group mismatch experiment."
            )

            return original_run(
                "group_mismatch"
            )

        return original_run(experiment_id)

    with patch.object(
        TLSEngine,
        "run",
        side_effect=fault_injected_run,
    ):

        result = await engine.execute_migration(
            session_id
        )

    print("\n=== MIGRATION AND ROLLBACK RESULTS ===")

    print(json.dumps(result, indent=2))

    assert result["status"] == "FAILURE"

    assert result["rollback_status"] == "VERIFIED"

    assert experiment_calls == [
        "hybrid",
        "classical",
    ]

    assert (
        result["configuration_after"]["server_group"]
        == "X25519"
    )

    assert (
        result["configuration_after"]["client_group"]
        == "X25519"
    )

    assert (
        result["configuration_after"]["config_version"]
        == 3
    )

    assert (
        result["rollback_evidence"]["certificate_verified"]
        is True
    )

    assert (
        result["rollback_evidence"]["http_status"]
        == 200
    )

    print("\n=== VERIFY PERSISTENT RECOVERY ===")

    state = await engine.get_session(
        session_id
    )

    assert (
        state["configuration"]["server_group"]
        == "X25519"
    )

    assert (
        state["configuration"]["config_version"]
        == 3
    )

    print(json.dumps(state, indent=2))

    with open(
        "workflow_rollback_results.json",
        "w",
        encoding="utf-8",
    ) as file:

        json.dump(
            {
                "test_mode": "CONTROLLED_FAULT_INJECTION",
                "injected_fault": "TLS_GROUP_MISMATCH",
                "experiment_calls": experiment_calls,
                "migration_result": result,
                "persistent_state": state,
            },
            file,
            indent=2,
        )

    print("\nALL ROLLBACK CHECKS PASSED")
    print("Failed migration correctly detected.")
    print("Original configuration restored.")
    print("Recovery verified using real OpenSSL.")


if __name__ == "__main__":
    asyncio.run(main())