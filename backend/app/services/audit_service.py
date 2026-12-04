"""
AuditService — append-only audit log writer.

This is a P0 service: it must be working before any other service is built,
so every component can record events from day one.

Security contract:
- Only INSERT operations — never UPDATE or DELETE.
- details_json must NOT contain private keys, raw shared secrets, or derived key values.
- Forbidden field names: 'private_key', 'secret', 'raw_key', 'shared_secret', 'derived_key'.
"""
import uuid
import hashlib
import json
from datetime import datetime, timezone
from typing import Optional
from app.security.guardrails import Guardrails
from app.security.visitor import current_visitor


class AuditService:
    FORBIDDEN_FIELDS = {"private_key", "secret", "raw_key", "shared_secret", "derived_key"}

    def __init__(self, session_factory):
        self._session_factory = session_factory

    async def record(
        self,
        event_type: str,
        actor: str,
        input_hash: Optional[str],
        outcome: str,
        session_id: Optional[str] = None,
        details: Optional[dict] = None,
    ) -> str:
        """
        Write one append-only audit log entry. Returns the log_id.

        Never call this with key material in details.
        Never update or delete existing log entries.
        """
        # Validate details dict for forbidden field names
        if details:
            self._validate_no_key_material(details)

        log_id = str(uuid.uuid4())
        timestamp = datetime.now(timezone.utc).isoformat()
        details_json = json.dumps(details) if details else None

        async with self._session_factory() as session:
            from app.models.db_models import AuditLog

            entry = AuditLog(
                log_id=log_id,
                timestamp=timestamp,
                event_type=event_type,
                actor=actor,
                session_id=session_id,
                input_hash=input_hash,
                outcome=outcome,
                details_json=details_json,
                # Step 34B.1 (G-8): stamp the guest visitor explicitly, read
                # in the calling request task. The before_flush hook remains
                # as a second layer; NULL means "no visitor" (local/system).
                owner_id=current_visitor.get(),
            )
            session.add(entry)
            await session.commit()

        return log_id

    def _validate_no_key_material(self, d: dict) -> None:
        """
        Reject sensitive fields and private key material
        at any nesting level before audit persistence.
        """

        if not isinstance(d, dict):
            raise ValueError(
                "Audit details must be a dictionary."
            )

        findings = Guardrails.find_sensitive_fields(d)

        if findings:
            raise ValueError(
                "Audit details contain prohibited "
                "sensitive data fields or key material."
            )

    @staticmethod
    def hash_input(text: str) -> str:
        """Return SHA-256 hex digest of input — for input_hash field only."""
        return hashlib.sha256(text.encode()).hexdigest()


# Singleton — initialized in main.py lifespan with the session factory
audit_service: Optional[AuditService] = None
