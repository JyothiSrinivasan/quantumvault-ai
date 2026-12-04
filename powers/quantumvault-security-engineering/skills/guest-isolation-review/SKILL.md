---
name: guest-isolation-review
description: Review procedure for QuantumVault AI public guest access (signed visitor cookie, owner_id isolation, CSRF, Origin checks, rate limits, bounded expensive operations, fail-closed public configuration, friendly errors, frontend credential handling). Use when reviewing backend/app/security, any router or service that reads persisted records, public_app.py or frontend/src/api.
---

# Guest isolation and public-mode review

Rules: `.kiro/steering/guest-access-security.md`. Specs: requirement 23 scope decision, 19, 24.3, 25; tasks.md Step 34B.1.

## Checklist
1. **Identity source:** the visitor id is read only from the verified cookie. Search the change for `owner_id`, `visitor`, `X-` headers and request fields that could set identity.
2. **Token validation:** HMAC compare in constant time, version, expiry, clock skew, maximum lifetime, length limit; cookie attributes HttpOnly, SameSite=Strict, Secure in public mode.
3. **Read-path inventory:** list every `select(...)`, `db.get(...)` and raw SQL on `sessions`, `audit_log`, `security_reports`, `benchmark_runs`, `adversarial_test_results` reachable from HTTP. Each must use `owner_clause` or `owns`, or be reached only through an owned session. Include aggregates (`func.count`) and listings.
4. **Write path:** new rows are stamped (`before_flush` hook); existing rows are never reassigned; NULL-owner legacy rows are invisible in public mode.
5. **Oracle resistance:** another visitor's id yields exactly the same status and message as a missing id.
6. **CSRF:** every non-GET route is covered; GET routes have no side effects; Origin and `Sec-Fetch-Site` handling; double-submit token bound to the visitor.
7. **Abuse limits:** expensive routes are in `EXPENSIVE_PATHS`; buckets have bounded memory; 429/503 include `Retry-After`; limits are not feature quotas.
8. **Fail closed:** missing or weak `VISITOR_SECRET`, non-https `PUBLIC_ORIGIN` → startup refusal and 503.
9. **Local mode unchanged:** with `PUBLIC_MODE` unset, behaviour and existing tests are unaffected.
10. **Frontend:** `withCredentials`, CSRF header only on mutations, no automatic retry of mutations, friendly messages.

## Output format
`[SEVERITY] path:line — finding — evidence — suggested correction — needs run? (yes/no)`
Severity: CRITICAL (cross-visitor read or write, identity spoofing), HIGH (unscoped aggregate, CSRF gap, unbounded expensive route), MEDIUM (test gap, header detail), LOW (wording).
End with: `Guest isolation review: <n> findings; verified by reading: <list>; requires run: <list>`.
