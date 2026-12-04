
import asyncio
import json

from app.database import AsyncSessionLocal
from app.models.db_models import AuditLog
from app.security.guardrails import Guardrails


async def main():

    with open(
        "tls_api_matrix_results.json",
        encoding="utf-8",
    ) as file:
        results = json.load(file)

    passed_count = 0
    audit_ids = set()

    async with AsyncSessionLocal() as db:

        for item in results:

            result = item["result"]
            audit_id = result["audit_log_id"]

            record = await db.get(
                AuditLog,
                audit_id,
            )

            if record is None:
                print("FAIL: Missing audit record")
                continue

            details = json.loads(
                record.details_json or "{}"
            )

            fields = [
                "experiment",
                "authentication_profile",
                "authentication_algorithm",
                "configured_authentication_type",
                "server_signature_algorithm",
                "client_signature_algorithm",
                "certificate_sizes_bytes",
                "server_diagnostics",
                "actual_outcome",
                "test_passed",
                "evidence",
            ]

            checks = {
                field: (
                    field in details
                    and details[field] == result[field]
                )
                for field in fields
            }

            checks["event_type"] = (
                record.event_type
                == "TLS_SECURITY_EXPERIMENT"
            )

            checks["unique_audit_id"] = (
                audit_id not in audit_ids
            )

            checks["no_sensitive_fields"] = (
                not Guardrails.find_sensitive_fields(
                    details
                )
            )

            audit_ids.add(audit_id)

            passed = all(checks.values())

            passed_count += int(passed)

            print(
                f"{'PASS' if passed else 'FAIL'}: "
                f"{item['authentication']} / "
                f"{item['experiment']}"
            )

            for name, value in checks.items():

                if not value:
                    print("  FAILED CHECK:", name)

    print("\n" + "=" * 60)

    print(
        f"AUDIT EVIDENCE VERIFIED: "
        f"{passed_count}/{len(results)}"
    )

    print(
        f"UNIQUE AUDIT RECORDS: "
        f"{len(audit_ids)}"
    )

    print("=" * 60)

    if passed_count != len(results):
        raise SystemExit(1)


if __name__ == "__main__":
    asyncio.run(main())
