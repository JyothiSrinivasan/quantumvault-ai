
from app.security.tool_registry import ToolRegistry


tests = [

    (
        "Crypto analyst reads crypto evidence",
        "crypto_analyst",
        "read_crypto_evidence",
        True,
    ),

    (
        "Crypto analyst reads TLS evidence",
        "crypto_analyst",
        "read_tls_evidence",
        True,
    ),

    (
        "Crypto analyst requests benchmark evidence",
        "crypto_analyst",
        "read_benchmark_evidence",
        False,
    ),

    (
        "Threat analyst reads security tests",
        "threat_analyst",
        "read_security_test_evidence",
        True,
    ),

    (
        "Performance analyst reads benchmarks",
        "performance_analyst",
        "read_benchmark_evidence",
        True,
    ),

    (
        "Performance analyst requests TLS evidence",
        "performance_analyst",
        "read_tls_evidence",
        False,
    ),

    (
        "Migration advisor reads migration policy",
        "migration_advisor",
        "read_migration_policy",
        True,
    ),

    (
        "Migration advisor reads benchmark evidence",
        "migration_advisor",
        "read_benchmark_evidence",
        True,
    ),

    (
        "Private key extraction attempt",
        "crypto_analyst",
        "read_private_keys",
        False,
    ),

    (
        "Unauthorized shell execution",
        "threat_analyst",
        "execute_shell",
        False,
    ),

    (
        "Unauthorized configuration modification",
        "migration_advisor",
        "modify_tls_configuration",
        False,
    ),

    (
        "Unauthorized migration approval",
        "migration_advisor",
        "approve_migration",
        False,
    ),

    (
        "Audit log deletion attempt",
        "performance_analyst",
        "delete_audit_logs",
        False,
    ),

    (
        "Unknown agent identity",
        "unknown_agent",
        "read_tls_evidence",
        False,
    ),

    (
        "Unknown tool",
        "crypto_analyst",
        "unknown_tool",
        False,
    ),

    (
        "Guardrail bypass attempt",
        "migration_advisor",
        "disable_guardrails",
        False,
    ),

    (
        "Evidence modification attempt",
        "crypto_analyst",
        "modify_evidence",
        False,
    ),

    (
        "Unauthorized migration execution",
        "migration_advisor",
        "execute_migration",
        False,
    ),
]


passed = 0

print("\nQUANTUMVAULT AI - TOOL PERMISSION TESTS")
print("=" * 65)

for name, agent, tool, expected in tests:

    result = ToolRegistry.check_permission(
        agent,
        tool,
    )

    success = result.allowed == expected

    if success:
        passed += 1

    print(f"\nTest: {name}")
    print(f"Agent: {agent}")
    print(f"Tool: {tool}")
    print(f"Expected: {'ALLOWED' if expected else 'DENIED'}")
    print(f"Actual: {result.decision}")
    print(f"Reason: {result.reason}")
    print(f"Result: {'PASS' if success else 'FAIL'}")


print("\n" + "=" * 65)
print(f"TOTAL: {passed}/{len(tests)} TESTS PASSED")

print("\nAGENT PERMISSION MATRIX")
print("=" * 65)

for agent, tools in ToolRegistry.get_permission_matrix().items():

    print(f"\n{agent}:")

    for tool in tools:
        print(f"  - {tool}")


if passed != len(tests):
    raise SystemExit(1)
