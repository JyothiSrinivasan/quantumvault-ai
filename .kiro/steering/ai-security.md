---
inclusion: fileMatch
fileMatchPattern: ["backend/app/agents/**", "backend/app/security/guardrails.py", "backend/app/security/tool_registry.py", "backend/app/services/agent_orchestrator.py", "backend/app/services/security_test_service.py", "backend/app/services/ollama_status.py", "frontend/src/components/AgentLab/**", "frontend/src/components/MonitorLab/**"]
---

# AI security and agent permission rules

- Execution order in `BaseAgent.run` must stay: input guardrail → tool permission (`ToolRegistry`, deny by default) → evidence guardrail → bounded model call (timeout, ≤ 2 corrective retries) → JSON/schema guardrail → evidence-consistency validation → deterministic fallback → safe failure.
- Injection defence lives in application code, never in the prompt alone (Req 18.9). Data from the database or tools is untrusted and is scanned like user input (Req 18.8, 22.2).
- Agents are advisory. They never approve, reject, execute, roll back or generate reports, and they have no file-system, socket, shell or key access (Req 18.6). The workflow engine enforces the human approval gate (Req 18.14).
- Deterministic classification is the source of truth where rules exist; a model answer is accepted only if it agrees with the evidence.
- Execution modes must be reported honestly: `LIVE_LOCAL_LLM`, `DETERMINISTIC_FALLBACK`, `SECURITY_BLOCK`, `SAFE_FAILURE`. Never present fallback as live inference.
- Security events record pattern categories, not raw injected content (Req 22.5, 26).
- New tools need an explicit registry entry per agent and a test proving other agents are denied.
