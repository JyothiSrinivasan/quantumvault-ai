# Milestone 4 — Multi-Agent Orchestration: Audit Traceability Progress

## Status: Implementation complete, tests pending manual execution

### Work completed in this session

#### app/services/agent_orchestrator.py (rewritten)

- `audit_refs` / `audit_log_ids` now contains only `AuditLog.log_id` values
  written during the investigation. Agent execution UUIDs are kept separately
  in `agent_execution_ids` and `agent_results[*].execution_id`.
- TLS evidence facts (negotiated_group, protocol, certificate_verified,
  http_status, outcome, experiment) are persisted to the audit log via a
  dedicated `TLS_EVIDENCE_RECORDED` event.
- Agent security event summaries (counts of blocked, retried, fallback events)
  are persisted with each `AGENT_EXECUTION` audit record. Raw content is never
  stored.
- `_audit_required()` raises `RuntimeError` on audit service unavailability or
  write failure. The investigation returns FAILED with an explicit reason
  rather than silently continuing.
- `_audit_optional()` swallows exceptions for non-critical events (tool
  dispatch, benchmark missing) so they cannot derail an investigation.
- `_sanitize_detail()` enforces an allowlist before every audit write and
  raises `ValueError` if any forbidden key (private_key, raw_llm_response,
  raw_prompt, etc.) is present.
- Agent result dicts now include `model`, `security_events_summary` and
  `execution_ms` alongside the existing fields.
- `security_events_summary` is returned at investigation level too.

#### test_orchestrator_live.py (rewritten)

- Both classical and hybrid investigations are required to succeed; failure
  is a hard validation fail.
- All four agents (crypto_analyst, threat_analyst, performance_analyst,
  migration_advisor) must complete successfully.
- Every `audit_log_id` in the response is verified against SQLite by primary
  key lookup.
- Session ownership verified: each audit record's `session_id` must match
  the investigation's `session_id`.
- `details_json` for every audit record is parsed and scanned recursively
  for sensitive patterns before saving results.
- Unsanitized response is validated before the sanitized copy is saved.
- Benchmark provenance (run_id and audit_log_id) verified for all three
  algorithms.
- TLS evidence audit record verified to contain negotiated_group,
  certificate_verified, and experiment name.
- Cross-scenario: audit_log_ids and agent_execution_ids must not overlap
  between investigations.

#### tests/test_orchestrator.py (updated + extended)

- All `_audit` mock patches replaced with `_audit_required` / `_audit_optional`
  to match the new function signatures.
- Existing test #24 split: replaced the incorrect assertion that agent
  execution IDs appear in audit_refs with:
  - `test_audit_log_ids_do_not_contain_agent_execution_ids`
  - `test_agent_execution_ids_kept_separately`
  - `test_agent_results_preserve_execution_ids` (kept)
- New test classes added:
  - `TestAuditLogIdSeparation` (6 tests)
  - `TestSanitizeDetail` (6 tests)
  - `TestAuditPersistenceFailure` (2 tests)
  - `TestSecurityEventsSummary` (7 tests)

### Tests NOT yet executed (require manual run)

The 155 previously passing tests have not been re-run after these changes.
Run the following commands to verify:

```powershell
cd "<repo>\backend"
.\venv\Scripts\python.exe -m pytest tests/ -v --tb=short
```

Expected: all previous 155 tests pass + ~21 new tests = ~176 total.

### Limitations

- `test_orchestrator_live.py` requires a running OpenSSL environment with
  `tls_lab/` certificates, populated benchmark history, and optionally Ollama.
  It is an integration test run manually, not in the pytest suite.
- The audit router (`routers/audit.py`) is unchanged. It already excludes
  `details_json` and `input_hash` from responses. No new endpoints added.
- Milestone 5 (WorkflowEngine) not started.
