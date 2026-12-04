import asyncio
import json

import app.services.audit_service as audit_module

from app.database import AsyncSessionLocal, init_db
from app.services.audit_service import AuditService
from app.services.workflow_engine import WorkflowEngine


async def main():

    await init_db()

    audit_module.audit_service = AuditService(
        AsyncSessionLocal
    )

    engine = WorkflowEngine()

    print("\n=== CREATE SESSION ===")

    session = await engine.create_session()
    session_id = session["session_id"]

    print(json.dumps(session, indent=2))

    print("\n=== LIVE TLS DISCOVERY ===")

    discovery = await engine.discover(session_id)

    print(json.dumps(discovery, indent=2))

    assert discovery["status"] == "SUCCESS"
    assert discovery["evidence"]["negotiated_group"] == "X25519"

    print("\n=== ADVANCE TO INVESTIGATE ===")

    state = await engine.advance_to_investigate(session_id)

    assert state["current_phase"] == "INVESTIGATE"

    print("\n=== FOUR-AGENT INVESTIGATION ===")

    investigation = await engine.investigate(session_id)

    print(json.dumps(investigation, indent=2))

    assert investigation["status"] == "SUCCESS"

    recommendation = investigation[
        "migration_recommendation"
    ]

    assert recommendation["primary_action"] == "MIGRATE_TO_HYBRID"
    assert recommendation["requires_human_approval"] is True

    print("\n=== ADVANCE TO RECOMMEND ===")

    state = await engine.advance_to_recommend(session_id)

    assert state["current_phase"] == "RECOMMEND"
    assert state["configuration"]["server_group"] == "X25519"

    print(json.dumps(state, indent=2))

    with open(
        "workflow_discovery_results.json",
        "w",
        encoding="utf-8",
    ) as file:

        json.dump(
            {
                "discovery": discovery,
                "investigation": investigation,
                "final_state": state,
            },
            file,
            indent=2,
        )

    print("\nALL WORKFLOW DISCOVERY CHECKS PASSED")
    print("Configuration remains unchanged.")
    print("Human approval is still required.")


if __name__ == "__main__":
    asyncio.run(main())