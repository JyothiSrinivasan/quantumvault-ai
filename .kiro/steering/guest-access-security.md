---
inclusion: fileMatch
fileMatchPattern: ["backend/app/security/public_config.py", "backend/app/security/visitor.py", "backend/app/security/ownership.py", "backend/app/security/guest_middleware.py", "backend/app/routers/**", "backend/app/services/report_generator.py", "backend/app/services/benchmark_service.py", "backend/app/services/workflow_engine.py", "backend/app/models/db_models.py", "backend/app/database.py", "backend/app/main.py", "backend/app/public_app.py", "frontend/src/api/**"]
---

# Public guest-access security rules (Step 34B.1 design)

- Identity comes only from the signed HttpOnly `qv_visitor` cookie (HMAC-SHA256, `VISITOR_SECRET`). Never read a visitor or owner id from bodies, query strings or headers. Invalid or expired cookies get a new identity, never the old one.
- Every new endpoint that reads or writes persisted records must scope by owner: `owner_clause(Model.owner_id)` for queries, `owns(row)` for lookups by id, `require_owned_session` for workflow sessions. Another visitor's record returns the same 404 as a missing one.
- Aggregates and listings (counts, summaries, histories) must be owner-scoped too.
- State-changing requests: Origin allowlist always; in public mode also `Sec-Fetch-Site` and the `X-CSRF-Token` double-submit token. Never auto-retry a mutation in the frontend.
- Expensive operations (TLS, investigation, benchmark, report generation, PDF, security suite) must be listed in `EXPENSIVE_PATHS` so they are bounded.
- Public mode fails closed without a valid `VISITOR_SECRET` and https `PUBLIC_ORIGIN`. Local mode (default) must behave exactly as before.
- Errors returned to visitors are friendly fixed strings; never stack traces, paths, SQL or library versions.
- This is guest isolation, not RBAC.
