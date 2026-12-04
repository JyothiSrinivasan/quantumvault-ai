"""
SQLite async database setup using SQLAlchemy 2.0 async + aiosqlite.
"""
from sqlalchemy import event
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase, Session as OrmSession
import os

from app.security.ownership import tag_new_rows

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite+aiosqlite:///./quantumvault.db")

engine = create_async_engine(DATABASE_URL, echo=False)
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)

# Step 34B.1: stamp new ownable rows with the current guest visitor.
event.listen(OrmSession, "before_flush", tag_new_rows)

# Step 34B.1: tables that carry a nullable owner_id (added in place to
# existing databases; create_all never alters an existing table).
OWNER_TABLES = (
    "sessions",
    "audit_log",
    "security_reports",
    "benchmark_runs",
    "adversarial_test_results",
)


class Base(DeclarativeBase):
    pass


def add_owner_columns(sync_conn):
    """Additive, idempotent migration: ADD COLUMN owner_id (NULL for existing
    rows, which are therefore never visible to public visitors)."""
    if sync_conn.dialect.name != "sqlite":
        return
    for table in OWNER_TABLES:
        columns = {row[1] for row in sync_conn.exec_driver_sql(f'PRAGMA table_info("{table}")')}
        if not columns:
            continue
        if "owner_id" not in columns:
            sync_conn.exec_driver_sql(f'ALTER TABLE "{table}" ADD COLUMN owner_id TEXT')
        sync_conn.exec_driver_sql(
            f'CREATE INDEX IF NOT EXISTS "ix_{table}_owner_id" ON "{table}" (owner_id)'
        )


async def init_db():
    """Create all tables if they do not exist, then apply additive migrations."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.run_sync(add_owner_columns)


async def get_db():
    """FastAPI dependency — yields an async session."""
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()
