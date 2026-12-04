import asyncio
import json

from app.services.workflow_engine import (
    WorkflowEngine,
    InvalidTransitionError,
)


SUCCESS_SESSION = (
    "efbc84cb-d250-45d2-a195-ecca8620bd12"
)

ROLLBACK_SESSION = (
    "99fb1d82-b341-4550-8326-c91bd675ca26"
)


async def main():

    engine = WorkflowEngine()

    print("\n=== SUCCESSFUL MIGRATION REPORT ===")

    success = await engine.advance_to_report(
        SUCCESS_SESSION
    )

    print(json.dumps(success, indent=2))

    assert success["report"]["final_status"] == (
        "MIGRATION_VERIFIED"
    )

    print("\n=== FAILED MIGRATION RECOVERY REPORT ===")

    recovery = await engine.advance_to_report(
        ROLLBACK_SESSION
    )

    print(json.dumps(recovery, indent=2))

    assert recovery["report"]["final_status"] == (
        "MIGRATION_FAILED_RECOVERY_VERIFIED"
    )

    assert recovery["report"]["rollback_status"] == (
        "VERIFIED"
    )

    print("\n=== VERIFY COMPLETED SESSIONS ===")

    for session_id in [
        SUCCESS_SESSION,
        ROLLBACK_SESSION,
    ]:

        state = await engine.get_session(session_id)

        assert state["current_phase"] == "REPORT"
        assert state["completed_at"] is not None

        print(
            "PASS: Completed session:",
            session_id,
        )

    print("\n=== TEST DUPLICATE REPORT ===")

    try:

        await engine.advance_to_report(
            SUCCESS_SESSION
        )

    except InvalidTransitionError:

        print("PASS: Duplicate report blocked.")

    else:

        raise AssertionError(
            "Duplicate report was not blocked."
        )

    with open(
        "workflow_final_reports.json",
        "w",
        encoding="utf-8",
    ) as file:

        json.dump(
            {
                "successful_migration": success,
                "verified_recovery": recovery,
            },
            file,
            indent=2,
        )

    print("\nALL WORKFLOW REPORT CHECKS PASSED")
    print("Both six-stage workflows completed.")


if __name__ == "__main__":
    asyncio.run(main())