# QuantumVault Security Engineering Power — instructions

This Power provides review procedures. Rules (what must always be true) live in the workspace steering files in `.kiro/steering/`. The skills here describe how to check those rules against a change. Do not copy steering text into findings; cite the steering file instead.

## How to use
1. Pick the skill that matches the change:
   - `pqc-evidence-review`: cryptography, TLS, PKI, benchmarks, HNDL.
   - `ai-guardrail-review`: agents, guardrails, tool registry, orchestrator.
   - `migration-governance-review`: workflow engine, approval, verification, rollback, reports.
   - `guest-isolation-review`: guest identity, ownership, CSRF, abuse limits, public mode.
   - `deployment-readiness-review`: Docker, OpenSSL 3.5, certificates, env, README, submission claims.
2. Read the files named in the change and the spec sections the skill lists.
3. Report findings in the skill's output format. Each finding needs a file path, the evidence (quoted line or behaviour) and a severity.

## Boundaries
- Review only. Do not modify files, run commands, install anything or contact external services.
- Never open or print `.env` files, private keys (`*.key`, `*.pem`), lab PKI directories or SQLite databases.
- Separate what you verified by reading code from what needs a test run or a browser check.
