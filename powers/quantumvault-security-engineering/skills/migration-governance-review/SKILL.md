---
name: migration-governance-review
description: Review procedure for the human-controlled migration workflow in QuantumVault AI (Discover, Investigate, Recommend, Approve, Verify, Report; approval binding and reuse; execution, verification and rollback; security reports and integrity). Use when reviewing workflow_engine.py, routers/workflow.py, report_generator.py or the Migration and Reports labs and Chapters 4–6.
---

# Migration governance review

Rules: `.kiro/steering/ai-security.md` (advisory agents), `.kiro/steering/guest-access-security.md` (ownership), `.kiro/steering/cinematic-experience.md` (no automatic operations). Specs: requirements 15, 16, 17, 18.14, 18.17, 18.18, 25, 28, 33.

## Checklist
1. **Phase machine:** only allowed transitions; each transition checks the current phase in the same transaction (`BEGIN IMMEDIATE` or conditional `UPDATE … WHERE current_phase = …`).
2. **Approval gate:** VERIFY requires an APPROVED record bound to session, action item, actor and configuration hash (Req 15.6, 18.14, 18.17). A rejection needs a reason and blocks execution.
3. **Reuse and duplicates:** a second approve, reject or execute returns 409; concurrent execution cannot run twice (database constraint or lock plus the guest concurrency gate).
4. **Rollback:** snapshot saved before change (Req 28.1); failed verification restores and re-verifies; rollback events audited with reason. Note any gap against Req 28.2 (user-triggered rollback) and Req 16.7 (UNSUPPORTED outcome).
5. **Verification evidence:** outcome comes from a real handshake; check which details are persisted (negotiated group, signature, cipher suite, certificate verification) and what is lost after reload.
6. **Reports:** built only from persisted records; append-only; SHA-256 recomputed on every read and export; corrupted content refused (409); supplemental evidence explicitly selected and in scope.
7. **Ownership:** every session, approval, report and evidence lookup is owner-scoped in public mode.
8. **Frontend:** mutations only from explicit controls, once, not while busy, never auto-retried; after errors the UI reloads state read-only.

## Output format
`[SEVERITY] path:line — finding — evidence — suggested correction — needs run? (yes/no)`
Severity: CRITICAL (execution without approval, cross-visitor change), HIGH (duplicate execution, unverified success shown), MEDIUM (missing failure-path test, lost evidence), LOW (wording).
End with: `Governance review: <n> findings; verified by reading: <list>; requires run: <list>`.
