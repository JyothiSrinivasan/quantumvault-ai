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

    print("\n=== PRE-MIGRATION CONFIGURATION ===")

    before = await engine.get_session(SESSION_ID)

    print(json.dumps(before, indent=2))

    assert before["current_phase"] == "APPROVE"

    assert (
        before["configuration"]["server_group"]
        == "X25519"
    )

    print("\n=== EXECUTE APPROVED HYBRID MIGRATION ===")

    result = await engine.execute_migration(
        SESSION_ID
    )

    print(json.dumps(result, indent=2))

    with open(
        "workflow_migration_results.json",
        "w",
        encoding="utf-8",
    ) as file:

        json.dump(result, file, indent=2)

    assert result["status"] == "SUCCESS", (
        result.get("failure_reason")
    )

    assert (
        result["verification_evidence"]["negotiated_group"]
        == "X25519MLKEM768"
    )

    assert (
        result["verification_evidence"]["certificate_verified"]
        is True
    )

    assert (
        result["verification_evidence"]["http_status"]
        == 200
    )

    assert result["rollback_status"] == "NOT_REQUIRED"

    print("\n=== CHECK PERSISTENT CONFIGURATION ===")

    after = await engine.get_session(SESSION_ID)

    print(json.dumps(after, indent=2))

    assert after["current_phase"] == "VERIFY"

    assert (
        after["configuration"]["server_group"]
        == "X25519MLKEM768"
    )

    assert after["configuration"]["config_version"] == 2

    assert after["configuration"]["authentication"] == "RSA"

    print("\n=== TEST REPEATED MIGRATION ===")

    try:

        await engine.execute_migration(SESSION_ID)

    except (ApprovalGateError, ApprovalReuseError):

        print("PASS: Repeated migration blocked.")

    else:

        raise AssertionError(
            "Repeated migration was not blocked."
        )

    print("\nALL MIGRATION CHECKS PASSED")
    print("Hybrid key establishment verified.")
    print("RSA authentication remains classical.")


if __name__ == "__main__":
    asyncio.run(main())