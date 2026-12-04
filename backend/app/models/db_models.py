"""
ORM models for QuantumVault AI — SQLAlchemy 2.0 mapped_column syntax.
"""
from sqlalchemy import Integer, Text, Float, ForeignKey, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from app.database import Base


class Session(Base):
    __tablename__ = "sessions"

    session_id: Mapped[str] = mapped_column(Text, primary_key=True)
    actor: Mapped[str] = mapped_column(Text, nullable=False)
    current_phase: Mapped[str] = mapped_column(Text, nullable=False, default="DISCOVER")
    created_at: Mapped[str] = mapped_column(Text, nullable=False)
    completed_at: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Step 34B.1: anonymous guest visitor that created the record (NULL = local/legacy).
    owner_id: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)


class BenchmarkResult(Base):
    __tablename__ = "benchmark_results"

    benchmark_id: Mapped[str] = mapped_column(Text, primary_key=True)
    session_id: Mapped[str | None] = mapped_column(Text, ForeignKey("sessions.session_id"), nullable=True)
    algorithm: Mapped[str] = mapped_column(Text, nullable=False)
    operation: Mapped[str] = mapped_column(Text, nullable=False)
    mean_ms: Mapped[float] = mapped_column(Float, nullable=False)
    std_ms: Mapped[float] = mapped_column(Float, nullable=False)
    iterations: Mapped[int] = mapped_column(Integer, nullable=False)
    key_size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    ciphertext_size_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    negotiated_group: Mapped[str | None] = mapped_column(Text, nullable=True)
    measurement_note: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[str] = mapped_column(Text, nullable=False)


class ApprovalRecord(Base):
    __tablename__ = "approval_records"
    __table_args__ = (UniqueConstraint("session_id", "action_item_id"),)

    approval_id: Mapped[str] = mapped_column(Text, primary_key=True)
    session_id: Mapped[str] = mapped_column(Text, ForeignKey("sessions.session_id"), nullable=False)
    action_item_id: Mapped[str] = mapped_column(Text, nullable=False)
    actor: Mapped[str] = mapped_column(Text, nullable=False)
    decision: Mapped[str] = mapped_column(Text, nullable=False)
    rejection_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    config_state_hash: Mapped[str] = mapped_column(Text, nullable=False)
    timestamp: Mapped[str] = mapped_column(Text, nullable=False)


class VerificationResult(Base):
    __tablename__ = "verification_results"

    result_id: Mapped[str] = mapped_column(Text, primary_key=True)
    session_id: Mapped[str] = mapped_column(Text, ForeignKey("sessions.session_id"), nullable=False)
    action_item_id: Mapped[str] = mapped_column(Text, nullable=False)
    outcome: Mapped[str] = mapped_column(Text, nullable=False)
    algorithm_before: Mapped[str | None] = mapped_column(Text, nullable=True)
    algorithm_after: Mapped[str | None] = mapped_column(Text, nullable=True)
    negotiated_group: Mapped[str | None] = mapped_column(Text, nullable=True)
    failure_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[str] = mapped_column(Text, nullable=False)


class RollbackConfiguration(Base):
    __tablename__ = "rollback_configurations"

    snapshot_id: Mapped[str] = mapped_column(Text, primary_key=True)
    session_id: Mapped[str] = mapped_column(Text, ForeignKey("sessions.session_id"), nullable=False)
    action_item_id: Mapped[str] = mapped_column(Text, nullable=False)
    config_snapshot: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[str] = mapped_column(Text, nullable=False)


class AgentOutput(Base):
    __tablename__ = "agent_outputs"

    output_id: Mapped[str] = mapped_column(Text, primary_key=True)
    session_id: Mapped[str] = mapped_column(Text, ForeignKey("sessions.session_id"), nullable=False)
    agent_name: Mapped[str] = mapped_column(Text, nullable=False)
    phase: Mapped[str] = mapped_column(Text, nullable=False)
    output_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[str] = mapped_column(Text, nullable=False)


class AuditLog(Base):
    __tablename__ = "audit_log"

    log_id: Mapped[str] = mapped_column(Text, primary_key=True)
    timestamp: Mapped[str] = mapped_column(Text, nullable=False)
    event_type: Mapped[str] = mapped_column(Text, nullable=False)
    actor: Mapped[str] = mapped_column(Text, nullable=False)
    session_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    input_hash: Mapped[str | None] = mapped_column(Text, nullable=True)
    outcome: Mapped[str] = mapped_column(Text, nullable=False)
    details_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    owner_id: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)


class AdversarialTestResult(Base):
    __tablename__ = "adversarial_test_results"

    test_id: Mapped[str] = mapped_column(Text, primary_key=True)
    test_category: Mapped[str] = mapped_column(Text, nullable=False)
    input_category: Mapped[str] = mapped_column(Text, nullable=False)
    guardrail_decision: Mapped[str] = mapped_column(Text, nullable=False)
    expected_decision: Mapped[str] = mapped_column(Text, nullable=False)
    passed: Mapped[int] = mapped_column(Integer, nullable=False)
    run_at: Mapped[str] = mapped_column(Text, nullable=False)
    owner_id: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)

class BenchmarkRun(Base):
    __tablename__ = "benchmark_runs"

    run_id: Mapped[str] = mapped_column(
        Text,
        primary_key=True
    )

    algorithm: Mapped[str] = mapped_column(
        Text,
        nullable=False
    )

    iterations: Mapped[int] = mapped_column(
        Integer,
        nullable=False
    )

    payload_bytes: Mapped[int] = mapped_column(
        Integer,
        nullable=False
    )

    verified_iterations: Mapped[int] = mapped_column(
        Integer,
        nullable=False
    )

    result_json: Mapped[str] = mapped_column(
        Text,
        nullable=False
    )

    audit_log_id: Mapped[str] = mapped_column(
        Text,
        nullable=False
    )

    created_at: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        index=True
    )

    owner_id: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)

class SecurityReport(Base):
    """
    Step 31A: compiled, evidence-backed security report. Append-only: the
    application never updates or deletes rows. `content_hash` is the
    SHA-256 of the canonical report JSON (integrity check on read).
    `session_id` is NULL for evidence-only reports.
    """
    __tablename__ = "security_reports"

    report_id: Mapped[str] = mapped_column(Text, primary_key=True)
    schema_version: Mapped[str] = mapped_column(Text, nullable=False)
    scope: Mapped[str] = mapped_column(Text, nullable=False)
    session_id: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)
    overall_status: Mapped[str] = mapped_column(Text, nullable=False)
    content_json: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)
    audit_log_id: Mapped[str] = mapped_column(Text, nullable=False)
    generated_at: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    owner_id: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)


class LabConfiguration(Base):
    __tablename__ = "lab_configurations"

    session_id: Mapped[str] = mapped_column(
        Text,
        ForeignKey("sessions.session_id"),
        primary_key=True
    )

    server_group: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="X25519"
    )

    client_group: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="X25519"
    )

    tls_version: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="TLSv1.3"
    )

    authentication: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default="RSA"
    )

    config_version: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1
    )

    updated_at: Mapped[str] = mapped_column(
        Text,
        nullable=False
    )