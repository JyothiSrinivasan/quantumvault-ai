---
name: ai-guardrail-review
description: Review procedure for QuantumVault AI agent and guardrail changes (BaseAgent pipeline, Guardrails, ToolRegistry, agent_orchestrator, HNDL threat analyst, adversarial suite, Ollama status, LLM_ENABLED fallback). Use when reviewing backend/app/agents, security/guardrails.py, security/tool_registry.py or the AI Security Monitor.
---

# AI guardrail and agent-permission review

Rules: `.kiro/steering/ai-security.md`. Specs: requirements 11–14, 18, 21–24, 26, 27, 29.

## Checklist
1. **Pipeline order:** `BaseAgent.run` keeps input guardrail → tool permission → evidence guardrail → bounded model call → output guardrail → evidence validation → fallback → safe failure. No early return skips a guardrail.
2. **Deny by default:** any new tool is registered for exactly the agents that need it; prohibited tools stay denied; a test proves a different agent is denied.
3. **Untrusted data:** database or tool data placed in a prompt goes through `scan_evidence` or `scan_input` (Req 18.8, 22.2).
4. **Context budget:** prompts are bounded (input length, evidence size, `num_ctx`, `num_predict`). Check whether `max_input_tokens` is actually enforced (Req 18.2).
5. **Output safety:** JSON-only parsing, schema validation, evidence references required for findings (Req 18.13), output filtering for PEM headers, 32+ hex runs and PII with redaction events (Req 18.10, 24).
6. **Advisory only:** no agent code path can approve, reject, execute, roll back, write configuration or generate reports.
7. **Honest modes:** result mode matches what happened; fallback is labelled; `LLM_ENABLED=false` never calls the model.
8. **Audit:** each invocation records agent, input hash, validation outcome and execution trace without raw injected content (Req 18.5, 18.15, 22.5).
9. **Timeouts and retries:** `asyncio.wait_for` around each call; at most 2 corrective retries; failures end in fallback or safe failure, never an exception leaking to the client.
10. **Adversarial suite:** at least 5 injection, 3 oversized and 2 malformed-output cases, results persisted and owner-scoped (Req 27).

## Output format
`[SEVERITY] path:line — finding — evidence — suggested correction — needs run? (yes/no)`
Severity: CRITICAL (agent can act, guardrail bypass), HIGH (unscanned untrusted data, dishonest mode), MEDIUM (missing test, unbounded context), LOW (wording).
End with: `AI security review: <n> findings; verified by reading: <list>; requires run: <list>`.
