
"""QuantumVault AI - Benchmark evidence storage."""

import json
from uuid import uuid4

from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.db_models import BenchmarkRun
from app.security.ownership import owner_clause


class BenchmarkService:

    @staticmethod
    async def save_result(result, audit_log_id):

        run_id = str(uuid4())

        record = BenchmarkRun(
            run_id=run_id,
            algorithm=result["algorithm_id"],
            iterations=result["iterations"],
            payload_bytes=result["payload_bytes"],
            verified_iterations=result["verified_iterations"],
            result_json=json.dumps(result),
            audit_log_id=audit_log_id,
            created_at=result["created_at"],
        )

        async with AsyncSessionLocal() as session:

            session.add(record)

            await session.commit()

        return {
            **result,
            "run_id": run_id,
            "audit_log_id": audit_log_id,
        }

    @staticmethod
    async def get_history(limit=20):

        async with AsyncSessionLocal() as session:

            query = (
                select(BenchmarkRun)
                # Step 34B.1: only the current visitor's runs in public mode.
                .where(owner_clause(BenchmarkRun.owner_id))
                .order_by(BenchmarkRun.created_at.desc())
                .limit(limit)
            )

            records = (
                await session.execute(query)
            ).scalars().all()

            return [
                {
                    **json.loads(record.result_json),
                    "run_id": record.run_id,
                    "audit_log_id": record.audit_log_id,
                }
                for record in records
            ]
