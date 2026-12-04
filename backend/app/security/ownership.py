"""
QuantumVault AI - Step 34B.1 per-visitor record ownership.

Root records carry a nullable `owner_id` (sessions, audit_log,
security_reports, benchmark_runs, adversarial_test_results). Child workflow
records (approvals, verification, rollback, agent outputs, lab
configuration) are reached only through an owned session.

When isolation is enabled (public mode):
  - reads are filtered to `owner_id == current visitor`;
  - records with a NULL owner (pre-existing local data) are never visible;
  - with no visitor in context, nothing is visible (fail closed).
When isolation is disabled (local mode) every query behaves as before.
"""

from sqlalchemy import false, true

from app.security.public_config import get_config
from app.security.visitor import current_visitor


def isolation_enabled():
    return get_config().isolation_enabled


def current_owner():
    return current_visitor.get()


def owner_clause(column):
    if not isolation_enabled():
        return true()
    visitor_id = current_visitor.get()
    if visitor_id is None:
        return false()
    return column == visitor_id


def owns(row):
    if row is None:
        return False
    if not isolation_enabled():
        return True
    visitor_id = current_visitor.get()
    return visitor_id is not None and getattr(row, "owner_id", None) == visitor_id


def tag_new_rows(session, flush_context, instances):
    """
    SQLAlchemy before_flush hook: stamp newly inserted ownable rows with the
    current visitor. Existing rows are never re-assigned.
    """
    visitor_id = current_visitor.get()
    if visitor_id is None:
        return
    for obj in session.new:
        if hasattr(obj, "owner_id") and getattr(obj, "owner_id") is None:
            obj.owner_id = visitor_id
