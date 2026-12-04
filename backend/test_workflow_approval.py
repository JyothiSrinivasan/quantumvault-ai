import asyncio
import json

from app.services.workflow_engine import (
    WorkflowEngine,
    ApprovalGateError,
    ApprovalReuseError,
)

SESSION_ID = "efbc84cb-d250-45d2-a195-ecca8620bd12"


async def main():

    engine = WorkflowEngine()

    print("\n=== CREATE MIGRATION RECOMMENDATION ===")

    result = await engine.recommend(SESSION_ID)

    print(json.dumps(result, indent=2))

    action_id = result["action_item"]["action_item_id"]

    print("\n=== ADVANCE TO APPROVE ===")

    state = await engine.advance_to_approve(
        SESSION_ID
    )

    assert state["current_phase"] == "APPROVE"

    print("\n=== TEST PERFORMANCE RISK GATE ===")

    try:
        await engine.record_approval(
            SESSION_ID,
            action_id,
            "APPROVED",
        )
    except ApprovalGateError:
        print("PASS: Unacknowledged risk blocked.")
    else:
        raise AssertionError(
            "Performance risk gate failed."
        )

    print("\n=== RECORD HUMAN APPROVAL ===")

    approval = await engine.record_approval(
        SESSION_ID,
        action_id,
        "APPROVED",
        acknowledge_performance_risk=True,
    )

    print(json.dumps(approval, indent=2))

    assert approval["decision"] == "APPROVED"
    assert approval["migration_executed"] is False

    print("\n=== TEST DUPLICATE APPROVAL ===")

    try:
        await engine.record_approval(
            SESSION_ID,
            action_id,
            "APPROVED",
            acknowledge_performance_risk=True,
        )
    except ApprovalReuseError:
        print("PASS: Duplicate approval blocked.")
    else:
        raise AssertionError(
            "Duplicate approval gate failed."
        )

    print("\n=== VERIFY CONFIGURATION STATE ===")

    state = await engine.get_session(SESSION_ID)

    assert state["current_phase"] == "APPROVE"

    assert (
        state["configuration"]["server_group"]
        == "X25519"
    )

    print(json.dumps(state, indent=2))

    print("\nALL APPROVAL CHECKS PASSED")
    print("Migration authorized but not executed.")


if __name__ == "__main__":
    asyncio.run(main())