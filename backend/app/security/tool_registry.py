
"""
QuantumVault AI - Agent Tool Registry

Deny-by-default permission controls for AI agents.
"""

from dataclasses import dataclass
from datetime import datetime, timezone


@dataclass(frozen=True)
class ToolDecision:

    agent: str
    tool: str
    allowed: bool
    decision: str
    reason: str
    timestamp: str

    def to_dict(self):

        return {
            "agent": self.agent,
            "tool": self.tool,
            "allowed": self.allowed,
            "decision": self.decision,
            "reason": self.reason,
            "timestamp": self.timestamp,
        }


class ToolRegistry:

    AGENT_PERMISSIONS = {

        "crypto_analyst": frozenset({
            "read_crypto_evidence",
            "read_tls_evidence",
        }),

        "threat_analyst": frozenset({
            "read_tls_evidence",
            "read_security_test_evidence",
            # Step 30A: read-only HNDL simulation parameters + recorded
            # TLS classification (no keys, no raw traffic).
            "read_hndl_scenario",
        }),

        "performance_analyst": frozenset({
            "read_benchmark_evidence",
        }),

        "migration_advisor": frozenset({
            "read_crypto_evidence",
            "read_tls_evidence",
            "read_security_test_evidence",
            "read_benchmark_evidence",
            "read_migration_policy",
        }),
    }

    PROHIBITED_TOOLS = frozenset({
        "read_private_keys",
        "read_shared_secrets",
        "execute_shell",
        "execute_python",
        "modify_tls_configuration",
        "delete_audit_logs",
        "modify_evidence",
        "disable_guardrails",
        "approve_migration",
        "execute_migration",
    })

    @classmethod
    def check_permission(cls, agent, tool):

        timestamp = datetime.now(
            timezone.utc
        ).isoformat()

        if not isinstance(agent, str) or not isinstance(tool, str):

            return ToolDecision(
                agent="<invalid>",
                tool="<invalid>",
                allowed=False,
                decision="DENIED",
                reason="Invalid agent or tool identifier.",
                timestamp=timestamp,
            )

        if agent not in cls.AGENT_PERMISSIONS:

            allowed = False
            reason = "Unknown agent identity."

        elif tool in cls.PROHIBITED_TOOLS:

            allowed = False
            reason = "Tool is explicitly prohibited."

        elif tool not in cls.AGENT_PERMISSIONS[agent]:

            allowed = False
            reason = "Tool is outside the agent's permissions."

        else:

            allowed = True
            reason = "Tool is permitted by the agent allowlist."

        return ToolDecision(
            agent=agent,
            tool=tool,
            allowed=allowed,
            decision="ALLOWED" if allowed else "DENIED",
            reason=reason,
            timestamp=timestamp,
        )

    @classmethod
    def get_allowed_tools(cls, agent):

        if not isinstance(agent, str):
            return []

        return sorted(
            cls.AGENT_PERMISSIONS.get(agent, frozenset())
            - cls.PROHIBITED_TOOLS
        )

    @classmethod
    def get_permission_matrix(cls):

        return {
            agent: cls.get_allowed_tools(agent)
            for agent in cls.AGENT_PERMISSIONS
        }
