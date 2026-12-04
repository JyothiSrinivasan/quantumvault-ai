"""
QuantumVault AI - Multi-Agent Investigation Orchestrator

Coordinates a four-agent post-quantum security investigation:
  1. CryptoAnalyst   — classifies TLS key establishment and authentication
  2. ThreatAnalyst   — assesses quantum risk and recommended action
  3. PerformanceAnalyst — evaluates migration overhead feasibility
  4. MigrationAdvisor  — produces structured, human-approval-gated recommendation

Security design:
- Agent identities are server-controlled; never supplied by callers or LLMs.
- Tool dispatch is enforced by ToolRegistry before any execution.
- Evidence is retrieved from trusted backend services, never from user input.
- Agent outputs are validated before passing downstream.
- Raw prompts and sensitive model responses are never persisted in audit logs.
- Deterministic fallback is clearly distinguished from live LLM inference.
- No agent can approve or execute migration; that gate is explicit in the output.
- Workflow steps and retries are bounded; the orchestrator stops safely on failure.

Audit traceability:
- audit_refs in the response contains only AuditLog.log_id values written
  during this investigation.  Agent execution_ids are kept separately in
  agent_results[*].execution_id and never mixed into audit_refs.
- Persistence failures are reported explicitly; the investigation stops safely
  when a required audit write fails rather than silently continuing.
"""

import asyncio
import hashlib
import json
import logging
import time
from datetime import datetime, timezone
from uuid import uuid4

from starlette.concurrency import run_in_threadpool

from app.agents.crypto_analyst import CryptoAnalyst
from app.agents.threat_analyst import ThreatAnalyst
from app.agents.performance_analyst import PerformanceAnalyst, compute_comparison
from app.agents.migration_advisor import MigrationAdvisor, build_migration_plan
from app.security.tool_registry import ToolRegistry
from app.security.guardrails import Guardrails
from app.services.benchmark_service import BenchmarkService
from app.services.tls_engine import TLSEngine
from app.services import openssl_capabilities as _ossl
import app.services.audit_service as _audit_module

_logger = logging.getLogger(__name__)

# Maximum number of sequential orchestrator steps before hard-stopping.
MAX_WORKFLOW_STEPS = 10

# Algorithms required for a comparable benchmark set.
_REQUIRED_BENCHMARK_ALGORITHMS = {"x25519", "mlkem", "hybrid"}

# Allowlisted keys from AuditLog.details_json that may be returned to callers.
_SAFE_DETAIL_KEYS = frozenset({
    "agent_id", "status", "mode", "attempts", "execution_ms", "output_keys",
    "tool", "reason", "error", "investigation_id", "primary_action",
    "migration_urgency", "requires_human_approval", "timeout_seconds",
    "experiment", "negotiated_group", "protocol", "certificate_verified",
    "http_status", "outcome", "algorithm", "iterations", "payload_bytes",
    "verified_iterations", "mean_total_ms",
    "security_event_count", "blocked_count", "retry_count", "fallback_used",
    "model_inference",
    "authentication_profile",
    "signature_algorithm",
    "actual_outcome",
    "expected_outcome",
})

# Sensitive field names that must never appear in audit details.
_FORBIDDEN_DETAIL_KEYS = frozenset({
    "private_key", "shared_secret", "derived_key", "raw_key", "api_key",
    "access_token", "password", "jwt_secret", "secret",
    "raw_llm_response", "raw_prompt", "prompt",
})


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------

def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _short_hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def _sanitize_detail(d: dict) -> dict:
    """
    Return a copy of d keeping only allowlisted keys.
    Raises ValueError if any forbidden key is present.
    """
    forbidden = {k for k in d if k.lower() in _FORBIDDEN_DETAIL_KEYS}
    if forbidden:
        raise ValueError(
            f"Audit detail contains forbidden key(s): {sorted(forbidden)}"
        )
    return {k: v for k, v in d.items() if k in _SAFE_DETAIL_KEYS}


def _safe_audit_detail(agent_result: dict) -> dict:
    """
    Extract only safe, non-sensitive fields from an agent result for audit storage.
    Never persists raw model prompts, raw model output strings, or key material.
    """
    output = agent_result.get("output") or {}
    return {
        "agent_id": agent_result.get("agent_id"),
        "status": agent_result.get("status"),
        "mode": agent_result.get("mode"),
        "attempts": agent_result.get("attempts"),
        "execution_ms": agent_result.get("execution_ms"),
        "output_keys": list(output.keys()) if isinstance(output, dict) else [],
    }


def _safe_security_events_summary(security_events: list) -> dict:
    """
    Produce a sanitized structured summary of an agent's security events
    for audit storage.  Only counts and allowlisted decision labels are
    persisted — raw content, matched patterns, and model text are excluded.
    """
    total = len(security_events)
    blocked = sum(1 for e in security_events if e.get("decision") == "BLOCKED")
    # BaseAgent logs one "LLM_EXECUTION STARTED" event per model attempt.
    # It also logs "CORRECTIVE_RETRY REQUIRED" after every failed
    # validation, including the last attempt, after which no retry is
    # performed. Actual retries are therefore attempts - 1. Event lists
    # without attempt markers keep the previous count.
    attempts = sum(
        1 for e in security_events
        if e.get("stage") == "LLM_EXECUTION" and e.get("decision") == "STARTED"
    )
    if attempts > 0:
        retries = attempts - 1
    else:
        retries = sum(1 for e in security_events if e.get("stage") == "CORRECTIVE_RETRY")
    fallback = any(e.get("stage") == "FALLBACK" for e in security_events)
    return {
        "security_event_count": total,
        "blocked_count": blocked,
        "retry_count": retries,
        "fallback_used": fallback,
        # Step 37: why (or whether) a model ran, from BaseAgent's own events.
        "model_inference": model_inference(security_events),
    }


MODEL_INFERENCE_DISABLED = "DISABLED_BY_DEPLOYMENT"
MODEL_INFERENCE_ATTEMPTED = "ATTEMPTED"
MODEL_INFERENCE_NOT_ATTEMPTED = "NOT_ATTEMPTED"


def model_inference(security_events) -> str:
    """
    Authoritative reason for the model's involvement, read from the events
    BaseAgent records (never inferred from the attempt count alone):
      DISABLED_BY_DEPLOYMENT  LLM_ENABLED=false: BaseAgent logged
                              LLM_EXECUTION SKIPPED and made no model call;
      ATTEMPTED               at least one model call was started;
      NOT_ATTEMPTED           no model call (blocked before execution, or
                              no events recorded).
    """
    events = [e for e in (security_events or []) if isinstance(e, dict)]
    if any(e.get("stage") == "LLM_EXECUTION" and e.get("decision") == "SKIPPED" for e in events):
        return MODEL_INFERENCE_DISABLED
    if any(e.get("stage") == "LLM_EXECUTION" and e.get("decision") == "STARTED" for e in events):
        return MODEL_INFERENCE_ATTEMPTED
    return MODEL_INFERENCE_NOT_ATTEMPTED


def _safe_tls_evidence_detail(
    tls_evidence: dict,
    experiment: str,
) -> dict:
    """
    Extract allowlisted TLS facts for security audit storage.

    Records negotiated evidence rather than private key material
    or raw model responses.
    """

    return {
        "experiment": experiment,
        "authentication_profile": tls_evidence.get(
            "authentication_profile"
        ),
        "negotiated_group": tls_evidence.get(
            "negotiated_group"
        ),
        "signature_algorithm": tls_evidence.get(
            "signature_algorithm"
        ),
        "protocol": tls_evidence.get("protocol"),
        "certificate_verified": tls_evidence.get(
            "certificate_verified"
        ),
        "http_status": tls_evidence.get("http_status"),
        "actual_outcome": tls_evidence.get("actual_outcome"),
        "expected_outcome": tls_evidence.get("expected_outcome"),
        "outcome": tls_evidence.get("actual_outcome"),
    }


async def _audit_required(
    event_type: str,
    actor: str,
    outcome: str,
    session_id: str,
    details: dict,
) -> str:
    """
    Write one audit entry that is required for investigation integrity.
    Returns the log_id string.
    Raises RuntimeError if the audit service is unavailable or write fails.
    Details dict is sanitized before writing.
    """
    svc = _audit_module.audit_service
    if svc is None:
        raise RuntimeError(
            f"Audit service unavailable — cannot record required event "
            f"'{event_type}' for session {session_id}."
        )
    safe_details = _sanitize_detail(details)
    log_id = await svc.record(
        event_type=event_type,
        actor=actor,
        input_hash=None,
        outcome=outcome,
        session_id=session_id,
        details=safe_details,
    )
    return log_id


async def _audit_optional(
    event_type: str,
    actor: str,
    outcome: str,
    session_id: str,
    details: dict,
) -> str:
    """
    Write one advisory audit entry. Returns log_id or "" on failure.
    Does not raise; failures are silently swallowed for non-critical events.
    """
    svc = _audit_module.audit_service
    if svc is None:
        return ""
    try:
        safe_details = _sanitize_detail(details)
        return await svc.record(
            event_type=event_type,
            actor=actor,
            input_hash=None,
            outcome=outcome,
            session_id=session_id,
            details=safe_details,
        )
    except Exception:
        return ""


# ---------------------------------------------------------------------------
# Tool dispatch layer
# ---------------------------------------------------------------------------

async def _dispatch_tool(agent_id: str, tool_name: str,
                         session_id: str, **kwargs):
    """
    Enforce ToolRegistry permission, then execute the requested tool.
    Returns (result, error_string).  error_string is None on success.
    """
    perm = ToolRegistry.check_permission(agent_id, tool_name)

    await _audit_optional(
        event_type="TOOL_DISPATCH",
        actor=agent_id,
        outcome=perm.decision,
        session_id=session_id,
        details={"tool": tool_name, "reason": perm.reason},
    )

    if not perm.allowed:
        return None, f"Tool '{tool_name}' denied for '{agent_id}': {perm.reason}"

    # --- Actual tool implementations ---
    try:
        if tool_name == "read_tls_evidence":

            experiment = kwargs.get(
                "experiment", "classical"
            )

            authentication = kwargs.get(
                "authentication", "rsa"
            )

            result = await run_in_threadpool(
                TLSEngine.run,
                experiment,
                authentication,
            )

            return result, None

        if tool_name == "read_benchmark_evidence":
            history = await BenchmarkService.get_history(limit=200)
            return history, None

        if tool_name in ("read_crypto_evidence",
                         "read_security_test_evidence",
                         "read_migration_policy"):
            # Satisfied by already-validated upstream pipeline context.
            return {"_pipeline_provided": True}, None

    except Exception as exc:
        # Step 34B.1 (G-1): this text reaches visitors through
        # failure_reason and step_log. Only fixed engine messages are
        # passed on; anything else (paths, OS or library errors) is logged
        # server-side and replaced by a fixed string.
        return None, _safe_tool_error(tool_name, exc)

    return None, f"Tool '{tool_name}' has no backend implementation."


# Fixed, non-sensitive RuntimeError messages raised by TLSEngine.
_SAFE_TOOL_ERROR_MESSAGES = frozenset({
    "TLS laboratory is busy.",
    "OpenSSL executable unavailable.",
    "TLS laboratory certificate files unavailable.",
    "TLS server exited unexpectedly.",
    "TLS server startup timed out.",
    "TLS experiment execution timed out.",
    # Step 35A: fixed UNSUPPORTED reasons from openssl_capabilities.
    *_ossl.SAFE_MESSAGES,
})


def _safe_tool_error(tool_name: str, exc: Exception) -> str:
    message = str(exc)
    if isinstance(exc, RuntimeError) and message in _SAFE_TOOL_ERROR_MESSAGES:
        return f"Tool '{tool_name}' execution failed: {message}"
    _logger.error(
        "Tool %s execution failed: %s: %s", tool_name, type(exc).__name__, message,
    )
    return f"Tool '{tool_name}' execution failed."


# ---------------------------------------------------------------------------
# Evidence retrieval
# ---------------------------------------------------------------------------

async def _fetch_tls_evidence(
    agent_id: str,
    session_id: str,
    experiment: str = "classical",
    authentication: str = "rsa",
):
    """
    Retrieve and validate actual TLS evidence.
    Returns (evidence_dict, error_string).
    """
    raw, err = await _dispatch_tool(
        agent_id,
        "read_tls_evidence",
        session_id,
        experiment=experiment,
        authentication=authentication,
    )

    if err:
        return None, err

    if not isinstance(raw, dict):
        return None, "Invalid TLS experiment response."

    if raw.get("status") != "SUCCESS":
        return None, (
            f"TLS experiment did not complete successfully "
            f"(status={raw.get('status')!r}, "
            f"actual_outcome={raw.get('actual_outcome')!r})."
        )

    if raw.get("test_passed") is not True:
        return None, "TLS experiment did not match its expected outcome."

    facts = raw.get("evidence")
    if not isinstance(facts, dict):
        return None, "TLS evidence object is missing or invalid."

    required_fields = {
        "negotiated_group",
        "signature_algorithm",
        "certificate_verified",
        "http_status",
    }
    missing = required_fields - set(facts.keys())
    if missing:
        return None, f"TLS evidence is missing required fields: {sorted(missing)}"

    guard = Guardrails.scan_evidence(facts)
    if not guard.allowed:
        return None, guard.reason

    if type(facts["certificate_verified"]) is not bool:
        return None, "Invalid certificate verification field."

    actual_outcome = raw.get("actual_outcome")

    if not isinstance(actual_outcome, str) or not actual_outcome:
        return None, "TLS connection outcome is missing or invalid."

    if raw.get("authentication_profile") != authentication:
        return None, "TLS authentication profile mismatch."

    if actual_outcome != raw.get("expected_outcome"):
        return None, "TLS outcome contradicts expected experiment outcome."

    if actual_outcome == "CONNECTED":

        if facts.get("certificate_verified") is not True:
            return None, "Connected TLS session lacks certificate verification."

        if facts.get("http_status") != 200:
            return None, "TLS application exchange was not verified."

        expected_signature = TLSEngine.AUTHENTICATION_PROFILES[
            authentication
        ]["signature_algorithm"]

        negotiated_signature = facts.get("signature_algorithm")

        if (
            not isinstance(negotiated_signature, str)
            or negotiated_signature.lower() != expected_signature.lower()
        ):
            return None, "Negotiated signature does not match authentication profile."

    enriched_evidence = {
        **facts,
        "actual_outcome": actual_outcome,
        "authentication_profile": authentication,
        "expected_outcome": raw.get("expected_outcome"),
    }

    guard = Guardrails.scan_evidence(enriched_evidence)

    if not guard.allowed:
        return None, guard.reason

    return enriched_evidence, None



REQUIRED_BENCHMARK_ALGORITHMS = tuple(sorted(_REQUIRED_BENCHMARK_ALGORITHMS))


def benchmark_readiness(history, default_payload_bytes=1024, default_iterations=100):
    """
    Step 37: read-only readiness view built from the SAME selection policy
    the Performance Analyst uses (_select_compatible_benchmark_set), so the
    cinematic experience and the investigation can never disagree.
    `present_at_default` lists the required algorithms that already have a
    successful run at the default parameters, so a retry after a partial
    failure only measures what is missing.
    """
    comparison, error = _select_compatible_benchmark_set(history or [])
    present = sorted({
        run.get("algorithm_id")
        for run in history or []
        if isinstance(run, dict)
        and run.get("algorithm_id") in _REQUIRED_BENCHMARK_ALGORITHMS
        and run.get("payload_bytes") == default_payload_bytes
        and run.get("iterations") == default_iterations
        and run.get("status", "SUCCESS") == "SUCCESS"
    })
    if comparison is None:
        return {
            "ready": False,
            "reason": error,
            "required_algorithms": list(REQUIRED_BENCHMARK_ALGORITHMS),
            "defaults": {"payload_bytes": default_payload_bytes, "iterations": default_iterations},
            "present_at_default": present,
            "missing_at_default": [a for a in REQUIRED_BENCHMARK_ALGORITHMS if a not in present],
            "parameters": None,
            "runs": [],
        }
    return {
        "ready": True,
        "reason": None,
        "required_algorithms": list(REQUIRED_BENCHMARK_ALGORITHMS),
        "defaults": {"payload_bytes": default_payload_bytes, "iterations": default_iterations},
        "present_at_default": present,
        "missing_at_default": [],
        "parameters": {
            "payload_bytes": comparison.get("payload_bytes"),
            "iterations": comparison.get("iterations"),
        },
        "runs": [
            {
                "algorithm": algorithm,
                "run_id": comparison.get(f"{algorithm}_run_id"),
                "audit_log_id": comparison.get(f"{algorithm}_audit_log_id"),
                "mean_ms": comparison.get(f"{algorithm}_mean_ms"),
                "verification_rate_pct": comparison.get(f"{algorithm}_verification_rate_pct"),
            }
            for algorithm in ("x25519", "mlkem", "hybrid")
        ],
    }


def _select_compatible_benchmark_set(history):
    """
    Select the latest complete comparable benchmark set.

    History is supplied in newest-first order by BenchmarkService.

    Only X25519, ML-KEM and hybrid key-establishment
    benchmarks are considered.
    """

    groups = {}

    for run in history:

        if not isinstance(run, dict):
            continue

        algorithm = run.get("algorithm_id")

        if algorithm not in _REQUIRED_BENCHMARK_ALGORITHMS:
            continue

        payload = run.get("payload_bytes")
        iterations = run.get("iterations")
        verified = run.get("verified_iterations")

        if (
            type(payload) is not int
            or payload <= 0
            or type(iterations) is not int
            or iterations <= 0
            or type(verified) is not int
            or not 0 <= verified <= iterations
        ):
            continue

        if run.get("status", "SUCCESS") != "SUCCESS":
            continue

        key = (payload, iterations)

        if key not in groups:
            groups[key] = {}

        # Preserve the newest record for each algorithm
        # within this experimental configuration.
        groups[key].setdefault(algorithm, run)

        runs = groups[key]

        if not _REQUIRED_BENCHMARK_ALGORITHMS.issubset(runs):
            continue

        try:

            comparison = compute_comparison(
                runs["x25519"],
                runs["mlkem"],
                runs["hybrid"],
            )

        except ValueError:

            # This configuration is not valid.
            # Continue searching other configurations.
            continue

        return comparison, None

    return None, (
        "No complete compatible benchmark set found. "
        "Run X25519, ML-KEM and hybrid benchmarks "
        "using identical payload sizes and iteration counts."
    )


async def _fetch_benchmark_evidence(
    agent_id: str,
    session_id: str,
):
    """
    Retrieve benchmark history and select comparable evidence.
    """

    raw, err = await _dispatch_tool(
        agent_id,
        "read_benchmark_evidence",
        session_id,
    )

    if err:
        return None, err

    return _select_compatible_benchmark_set(raw or [])



# ---------------------------------------------------------------------------
# Public orchestrator entry point
# ---------------------------------------------------------------------------

async def run_investigation(
    tls_experiment: str = "classical",
    timeout_seconds: int = 120,
    authentication: str = "rsa",
) -> dict:
    """
    Execute the full multi-agent post-quantum security investigation.

    Returns a dict with:
        investigation_id, session_id, status, requires_human_approval,
        migration_recommendation, agent_results (with execution_id,
        status, mode, attempts, execution_ms, model, output per agent),
        audit_log_ids (AuditLog.log_id values written during this
        investigation), agent_execution_ids (kept separately),
        security_events_summary, step_log, elapsed_ms, created_at.
    """

    investigation_id = str(uuid4())
    session_id = str(uuid4())
    started = time.perf_counter()
    steps = 0
    step_log = []
    # Accumulates AuditLog.log_id values written during this investigation.
    audit_log_ids: list[str] = []

    def elapsed_ms():
        return round((time.perf_counter() - started) * 1000, 1)

    def add_step(stage, outcome, detail=""):
        nonlocal steps
        steps += 1
        entry = {
            "step": steps,
            "stage": stage,
            "outcome": outcome,
            "detail": detail,
            "elapsed_ms": elapsed_ms(),
        }
        step_log.append(entry)
        return entry

    def failure(reason, agent_results=None):
        return {
            "investigation_id": investigation_id,
            "session_id": session_id,
            "status": "FAILED",
            "failure_reason": reason,
            "requires_human_approval": True,
            "migration_recommendation": None,
            "agent_results": agent_results or {},
            # Return whatever audit IDs were written before the failure.
            "audit_log_ids": audit_log_ids,
            "audit_refs": audit_log_ids,          # backward-compatible alias
            "agent_execution_ids": {},
            "security_events_summary": {},
            "step_log": step_log,
            "elapsed_ms": elapsed_ms(),
            "created_at": _now(),
        }

    try:
        result = await asyncio.wait_for(
            _run_investigation_inner(
                investigation_id=investigation_id,
                session_id=session_id,
                tls_experiment=tls_experiment,
                authentication=authentication,
                add_step=add_step,
                step_log=step_log,
                elapsed_ms=elapsed_ms,
                failure=failure,
                started=started,
                audit_log_ids=audit_log_ids,
                ),
            timeout=timeout_seconds,
        )
        return result

    except asyncio.TimeoutError:
        add_step("TIMEOUT", "EXCEEDED",
                 f"Wall-clock limit {timeout_seconds}s exceeded.")
        await _audit_optional(
            "INVESTIGATION_TIMEOUT", "orchestrator", "TIMEOUT",
            session_id, {"timeout_seconds": timeout_seconds},
        )
        return failure(
            f"Investigation timed out after {timeout_seconds} seconds."
        )


async def _run_investigation_inner(
    investigation_id, session_id, tls_experiment,
    add_step, step_log, elapsed_ms, failure, started,
    audit_log_ids: list,
    authentication: str = "rsa",
):
    agent_results: dict = {}
    agent_execution_ids: dict = {}
    security_events_summary: dict = {}

    # ------------------------------------------------------------------
    # STEP 0: Validate inputs
    # ------------------------------------------------------------------
    if tls_experiment not in TLSEngine.EXPERIMENTS:
        add_step("INPUT_VALIDATION", "REJECTED",
                 f"Unknown experiment '{tls_experiment}'.")
        return failure(f"Invalid tls_experiment: '{tls_experiment}'.")

    add_step("SESSION_INIT", "OK",
             f"investigation_id={investigation_id}")
    
    if authentication not in TLSEngine.AUTHENTICATION_PROFILES:

        add_step(
            "INPUT_VALIDATION",
            "REJECTED",
            "Unsupported authentication profile.",
        )

        return failure(
            "Invalid authentication profile."
        )

    # REQUIRED audit write — investigation cannot proceed without this record.
    try:
        log_id = await _audit_required(
            "INVESTIGATION_START", "orchestrator", "STARTED",
            session_id,
            {"investigation_id": investigation_id,
             "experiment": tls_experiment},
        )
        audit_log_ids.append(log_id)
        
    except (RuntimeError, ValueError) as exc:
        add_step("AUDIT_WRITE", "FAILED", str(exc)[:200])
        return failure(f"Required audit write failed: {exc}")

    # ------------------------------------------------------------------
    # STEP 1: Fetch and persist TLS evidence
    # ------------------------------------------------------------------
    if len(step_log) >= MAX_WORKFLOW_STEPS:
        return failure("Maximum workflow steps reached before TLS fetch.")

    tls_evidence, tls_err = await _fetch_tls_evidence(
        "crypto_analyst",
        session_id,
        experiment=tls_experiment,
        authentication=authentication,
    )

    if tls_err or not tls_evidence:
        add_step("TLS_EVIDENCE", "FAILED",
                 tls_err or "No TLS evidence returned.")
        try:
            log_id = await _audit_required(
                "TLS_EVIDENCE_FAILED", "orchestrator", "FAILED",
                session_id, {"error": str(tls_err)[:200]},
            )
            audit_log_ids.append(log_id)
        except Exception:
            pass
        return failure(f"TLS evidence unavailable: {tls_err}")

    add_step("TLS_EVIDENCE", "OK",
             f"experiment={tls_experiment} "
             f"group={tls_evidence.get('negotiated_group', '?')}")

    # Persist the sanitized TLS evidence facts.
    try:
        log_id = await _audit_required(
            "TLS_EVIDENCE_RECORDED", "orchestrator", "SUCCESS",
            session_id,
            _safe_tls_evidence_detail(tls_evidence, tls_experiment),
        )
        audit_log_ids.append(log_id)
        tls_audit_log_id = log_id
    except (RuntimeError, ValueError) as exc:
        add_step("AUDIT_WRITE", "FAILED", str(exc)[:200])
        return failure(f"Required audit write failed: {exc}")

    # ------------------------------------------------------------------
    # STEP 2: Crypto Analyst
    # ------------------------------------------------------------------
    if len(step_log) >= MAX_WORKFLOW_STEPS:
        return failure("Maximum workflow steps reached before CryptoAnalyst.")

    crypto_agent = CryptoAnalyst()
    crypto_evidence = {
        "actual_outcome": tls_evidence.get("actual_outcome"),
        "authentication_profile": authentication,
        "evidence": tls_evidence,
    }

    guard = Guardrails.scan_evidence(tls_evidence)
    if not guard.allowed:
        add_step("CRYPTO_ANALYST", "BLOCKED", guard.reason)
        return failure(f"TLS evidence failed guardrail scan: {guard.reason}")

    crypto_result = await crypto_agent.run(
        question="Classify the TLS key establishment and authentication.",
        evidence=crypto_evidence,
        tool="read_tls_evidence",
    )

    agent_execution_ids["crypto_analyst"] = crypto_result.get("execution_id")

    # Persist sanitized agent execution record (required).
    sec_summary = _safe_security_events_summary(
        crypto_result.get("security_events") or []
    )
    security_events_summary["crypto_analyst"] = sec_summary
    try:
        log_id = await _audit_required(
            "AGENT_EXECUTION", "crypto_analyst",
            crypto_result.get("status", "UNKNOWN"),
            session_id,
            {**_safe_audit_detail(crypto_result), **sec_summary},
        )
        audit_log_ids.append(log_id)
    except (RuntimeError, ValueError) as exc:
        add_step("AUDIT_WRITE", "FAILED", str(exc)[:200])
        return failure(f"Required audit write failed: {exc}")

    agent_results["crypto_analyst"] = {
        "execution_id": crypto_result.get("execution_id"),
        "audit_log_id": log_id,
        "status": crypto_result.get("status"),
        "mode": crypto_result.get("mode"),
        "attempts": crypto_result.get("attempts"),
        "execution_ms": crypto_result.get("execution_ms"),
        "model": crypto_result.get("model"),
        "output": crypto_result.get("output"),
        "security_events_summary": sec_summary,
    }

    if crypto_result.get("status") != "SUCCESS":
        add_step("CRYPTO_ANALYST", "FAILED",
                 f"mode={crypto_result.get('mode')}")
        return failure(
            "CryptoAnalyst did not produce a validated result.",
            agent_results,
        )

    crypto_findings = crypto_result["output"]
    add_step("CRYPTO_ANALYST", "OK",
             f"mode={crypto_result['mode']} "
             f"ke={crypto_findings.get('key_establishment')}")

    # ------------------------------------------------------------------
    # STEP 3: Threat Analyst
    # ------------------------------------------------------------------
    if len(step_log) >= MAX_WORKFLOW_STEPS:
        return failure("Maximum workflow steps reached before ThreatAnalyst.")

    threat_agent = ThreatAnalyst()
    threat_result = await threat_agent.run(
        question=(
            "Assess the quantum key establishment risk, "
            "authentication risk and recommended action."
        ),
        evidence=crypto_evidence,
        tool="read_tls_evidence",
    )

    agent_execution_ids["threat_analyst"] = threat_result.get("execution_id")

    sec_summary = _safe_security_events_summary(
        threat_result.get("security_events") or []
    )
    security_events_summary["threat_analyst"] = sec_summary
    try:
        log_id = await _audit_required(
            "AGENT_EXECUTION", "threat_analyst",
            threat_result.get("status", "UNKNOWN"),
            session_id,
            {**_safe_audit_detail(threat_result), **sec_summary},
        )
        audit_log_ids.append(log_id)
    except (RuntimeError, ValueError) as exc:
        add_step("AUDIT_WRITE", "FAILED", str(exc)[:200])
        return failure(f"Required audit write failed: {exc}")

    agent_results["threat_analyst"] = {
        "execution_id": threat_result.get("execution_id"),
        "audit_log_id": log_id,
        "status": threat_result.get("status"),
        "mode": threat_result.get("mode"),
        "attempts": threat_result.get("attempts"),
        "execution_ms": threat_result.get("execution_ms"),
        "model": threat_result.get("model"),
        "output": threat_result.get("output"),
        "security_events_summary": sec_summary,
    }

    if threat_result.get("status") != "SUCCESS":
        add_step("THREAT_ANALYST", "FAILED",
                 f"mode={threat_result.get('mode')}")
        return failure(
            "ThreatAnalyst did not produce a validated result.",
            agent_results,
        )

    threat_findings = threat_result["output"]
    add_step("THREAT_ANALYST", "OK",
             f"mode={threat_result['mode']} "
             f"risk={threat_findings.get('quantum_key_exchange_risk')}")

    # ------------------------------------------------------------------
    # STEP 4: Performance Analyst (conditional)
    # ------------------------------------------------------------------
    if len(step_log) >= MAX_WORKFLOW_STEPS:
        return failure("Maximum workflow steps reached before PerformanceAnalyst.")

    perf_findings = None
    benchmark_comparison, bench_err = await _fetch_benchmark_evidence(
        "performance_analyst", session_id
    )

    if bench_err or benchmark_comparison is None:

        reason = (
            bench_err
            or "No compatible benchmark evidence available."
        )

        add_step(
            "BENCHMARK_EVIDENCE",
            "MISSING",
            reason[:120],
        )

        sec_summary = _safe_security_events_summary([])

        security_events_summary[
            "performance_analyst"
        ] = sec_summary

        agent_results["performance_analyst"] = {
            "execution_id": None,
            "audit_log_id": None,
            "status": "SKIPPED",
            "mode": "INSUFFICIENT_EVIDENCE",
            "attempts": 0,
            "execution_ms": 0.0,
            "model": None,
            "output": None,
            "reason": reason[:200],
            "security_events_summary": sec_summary,
        }

        try:
            log_id = await _audit_required(
                "BENCHMARK_EVIDENCE_MISSING",
                "orchestrator",
                "SKIPPED",
                session_id,
                {
                    "agent_id": "performance_analyst",
                    "status": "SKIPPED",
                    "mode": "INSUFFICIENT_EVIDENCE",
                    "reason": reason[:200],
                },
            )

            audit_log_ids.append(log_id)

        except (RuntimeError, ValueError) as exc:

            add_step(
                "AUDIT_WRITE",
                "FAILED",
                str(exc)[:200],
            )

            return failure(
                f"Required audit write failed: {exc}",
                agent_results,
            )
    else:
        add_step("BENCHMARK_EVIDENCE", "OK",
                 f"mlkem_overhead="
                 f"{benchmark_comparison.get('mlkem_overhead_vs_x25519_pct')}%")

        perf_agent = PerformanceAnalyst()
        perf_evidence = {"evidence": benchmark_comparison}

        perf_guard = Guardrails.scan_evidence(benchmark_comparison)
        if not perf_guard.allowed:

            add_step(
                "PERF_ANALYST",
                "BLOCKED",
                perf_guard.reason,
            )

            sec_summary = {
                "security_event_count": 1,
                "blocked_count": 1,
                "retry_count": 0,
                "fallback_used": False,
            }

            security_events_summary[
                "performance_analyst"
            ] = sec_summary

            agent_results["performance_analyst"] = {
                "execution_id": None,
                "status": "BLOCKED",
                "mode": "SECURITY_BLOCK",
                "attempts": 0,
                "execution_ms": 0.0,
                "model": None,
                "output": None,
                "reason": "Benchmark evidence failed security validation.",
                "security_events_summary": sec_summary,
            }

            try:
                log_id = await _audit_required(
                    "BENCHMARK_EVIDENCE_BLOCKED",
                    "orchestrator",
                    "BLOCKED",
                    session_id,
                    {
                        "agent_id": "performance_analyst",
                        "status": "BLOCKED",
                        "mode": "SECURITY_BLOCK",
                        **sec_summary,
                    },
                )

                audit_log_ids.append(log_id)

            except (RuntimeError, ValueError) as exc:

                add_step(
                    "AUDIT_WRITE",
                    "FAILED",
                    str(exc)[:200],
                )

                return failure(
                    f"Required audit write failed: {exc}",
                    agent_results,
                )
        else:
            perf_result = await perf_agent.run(
                question=(
                    "Classify cryptographic performance overhead "
                    "for migration planning."
                ),
                evidence=perf_evidence,
                tool="read_benchmark_evidence",
            )

            agent_execution_ids["performance_analyst"] = (
                perf_result.get("execution_id")
            )

            sec_summary = _safe_security_events_summary(
                perf_result.get("security_events") or []
            )
            security_events_summary["performance_analyst"] = sec_summary

            try:
                log_id = await _audit_required(
                    "AGENT_EXECUTION", "performance_analyst",
                    perf_result.get("status", "UNKNOWN"),
                    session_id,
                    {**_safe_audit_detail(perf_result), **sec_summary},
                )
                audit_log_ids.append(log_id)
            except (RuntimeError, ValueError) as exc:
                add_step("AUDIT_WRITE", "FAILED", str(exc)[:200])
                return failure(f"Required audit write failed: {exc}")

            agent_results["performance_analyst"] = {
                "execution_id": perf_result.get("execution_id"),
                "audit_log_id": log_id,
                "status": perf_result.get("status"),
                "mode": perf_result.get("mode"),
                "attempts": perf_result.get("attempts"),
                "execution_ms": perf_result.get("execution_ms"),
                "model": perf_result.get("model"),
                "output": perf_result.get("output"),
                "security_events_summary": sec_summary,
            }

            if perf_result.get("status") == "SUCCESS":
                perf_findings = perf_result["output"]
                add_step("PERF_ANALYST", "OK",
                         f"mode={perf_result['mode']} "
                         f"overhead="
                         f"{perf_findings.get('overhead_classification')}")
            else:
                add_step("PERF_ANALYST", "FAILED",
                         f"mode={perf_result.get('mode')}")

    # ------------------------------------------------------------------
    # STEP 5: Cross-validate crypto + threat
    # ------------------------------------------------------------------
    if len(step_log) >= MAX_WORKFLOW_STEPS:
        return failure("Maximum workflow steps reached before cross-validation.")

    evidence_provenance = {
        "tls": {
            "audit_log_id": tls_audit_log_id,
            "experiment": tls_experiment,
            "authentication_profile": authentication,
            "negotiated_group": tls_evidence.get(
                "negotiated_group"
            ),
            "signature_algorithm": tls_evidence.get(
                "signature_algorithm"
            ),
            "certificate_verified": tls_evidence.get(
                "certificate_verified"
            ),
            "actual_outcome": tls_evidence.get(
                "actual_outcome"
            ),
        },
        "benchmarks": [],
        "agent_audit_log_ids": {},
    }

    if perf_findings is not None:
        for algorithm in ("x25519", "mlkem", "hybrid"):

            evidence_provenance["benchmarks"].append({
                "algorithm": algorithm,
                "run_id": benchmark_comparison.get(
                    f"{algorithm}_run_id"
                ),
                "audit_log_id": benchmark_comparison.get(
                    f"{algorithm}_audit_log_id"
                ),
            })

    combined_evidence = {
        "crypto_findings": {
            **crypto_findings,
            "execution_id": crypto_result.get(
                "execution_id"
            ),
            "audit_log_id": agent_results[
                "crypto_analyst"
            ]["audit_log_id"],
        },
        "threat_findings": {
            **threat_findings,
            "execution_id": threat_result.get(
                "execution_id"
            ),
            "audit_log_id": agent_results[
                "threat_analyst"
            ]["audit_log_id"],
        },
        "performance_findings": (
            {
                **perf_findings,
                "execution_id": agent_results[
                    "performance_analyst"
                ].get("execution_id"),
                "audit_log_id": agent_results[
                    "performance_analyst"
                ].get("audit_log_id"),
            }
            if perf_findings is not None
            else None
        ),
    }

    try:
        migration_plan = build_migration_plan(combined_evidence)
    except ValueError as exc:
        add_step("CROSS_VALIDATION", "CONTRADICTORY", str(exc)[:200])
        await _audit_optional(
            "EVIDENCE_CONTRADICTORY", "orchestrator", "FAILED",
            session_id, {"error": str(exc)[:200]},
        )
        return failure(
            f"Evidence cross-validation failed: {exc}", agent_results
        )

    add_step("CROSS_VALIDATION", "OK",
             f"action={migration_plan['primary_action']} "
             f"urgency={migration_plan['migration_urgency']}")

    # ------------------------------------------------------------------
    # STEP 6: Migration Advisor
    # ------------------------------------------------------------------
    if len(step_log) >= MAX_WORKFLOW_STEPS:
        return failure("Maximum workflow steps reached before MigrationAdvisor.")

    advisor_agent = MigrationAdvisor()
    advisor_evidence = {
        "evidence": {
            **combined_evidence,
            "migration_plan": migration_plan,
        }
    }

    advisor_result = await advisor_agent.run(
        question=(
            "Produce a structured post-quantum migration recommendation "
            "based on the validated evidence."
        ),
        evidence=advisor_evidence,
        tool="read_migration_policy",
    )

    agent_execution_ids["migration_advisor"] = advisor_result.get("execution_id")

    sec_summary = _safe_security_events_summary(
        advisor_result.get("security_events") or []
    )
    security_events_summary["migration_advisor"] = sec_summary

    try:
        log_id = await _audit_required(
            "AGENT_EXECUTION", "migration_advisor",
            advisor_result.get("status", "UNKNOWN"),
            session_id,
            {**_safe_audit_detail(advisor_result), **sec_summary},
        )
        audit_log_ids.append(log_id)
    except (RuntimeError, ValueError) as exc:
        add_step("AUDIT_WRITE", "FAILED", str(exc)[:200])
        return failure(f"Required audit write failed: {exc}")

    agent_results["migration_advisor"] = {
        "execution_id": advisor_result.get("execution_id"),
        "audit_log_id": log_id,
        "status": advisor_result.get("status"),
        "mode": advisor_result.get("mode"),
        "attempts": advisor_result.get("attempts"),
        "execution_ms": advisor_result.get("execution_ms"),
        "model": advisor_result.get("model"),
        "output": advisor_result.get("output"),
        "security_events_summary": sec_summary,
    }

    if advisor_result.get("status") != "SUCCESS":
        add_step("MIGRATION_ADVISOR", "FAILED",
                 f"mode={advisor_result.get('mode')}")
        return failure(
            "MigrationAdvisor did not produce a validated result.",
            agent_results,
        )

    advisor_output = advisor_result["output"]
    add_step("MIGRATION_ADVISOR", "OK",
             f"mode={advisor_result['mode']} "
             f"action={advisor_output.get('primary_action')}")

    # Enforce: requires_human_approval must always be True.
    if advisor_output.get("requires_human_approval") is not True:
        add_step("APPROVAL_GATE", "VIOLATED",
                 "Migration Advisor returned requires_human_approval=False.")
        await _audit_optional(
            "APPROVAL_GATE_VIOLATION", "orchestrator", "BLOCKED",
            session_id, {},
        )
        return failure(
            "Security violation: MigrationAdvisor claimed autonomous approval.",
            agent_results,
        )

    add_step("APPROVAL_GATE", "ENFORCED",
             "Human approval required before any configuration change.")

    # ------------------------------------------------------------------
    # STEP 7: Finalise — write completion audit record
    # ------------------------------------------------------------------
    try:
        log_id = await _audit_required(
            "INVESTIGATION_COMPLETE", "orchestrator", "SUCCESS",
            session_id,
            {
                "investigation_id": investigation_id,
                "primary_action": advisor_output.get("primary_action"),
                "migration_urgency": advisor_output.get("migration_urgency"),
                "requires_human_approval": True,
            },
        )
        audit_log_ids.append(log_id)
    except (RuntimeError, ValueError) as exc:
        add_step("AUDIT_WRITE", "FAILED", str(exc)[:200])
        return failure(f"Required audit write failed at completion: {exc}")

    # Note: audit_refs == audit_log_ids.  Agent execution UUIDs are kept
    # separately in agent_execution_ids and agent_results[*].execution_id.
    evidence_provenance["agent_audit_log_ids"] = {
        agent_id: result["audit_log_id"]
        for agent_id, result in agent_results.items()
        if result.get("audit_log_id")
    }
        
    return {
        "investigation_id": investigation_id,
        "session_id": session_id,
        "status": "SUCCESS",
        "failure_reason": None,
        "requires_human_approval": True,
        "migration_recommendation": {
            **advisor_output,
            "auth_action": migration_plan["auth_action"],
            "verification_step": migration_plan["verification_step"],
            "rollback_step": migration_plan["rollback_step"],
            "disclaimer": migration_plan["disclaimer"],
            "recommended_algorithm": migration_plan["recommended_algorithm"],
        },
        "agent_results": agent_results,
        "evidence_provenance": evidence_provenance,
        # audit_log_ids: AuditLog.log_id values written during this investigation.
        "audit_log_ids": audit_log_ids,
        # Backward-compatible alias used by existing tests.
        "audit_refs": audit_log_ids,
        # Agent execution UUIDs (UUID from BaseAgent.run, not log_ids).
        "agent_execution_ids": agent_execution_ids,
        "security_events_summary": security_events_summary,
        "step_log": step_log,
        "elapsed_ms": elapsed_ms(),
        "created_at": _now(),
    }
