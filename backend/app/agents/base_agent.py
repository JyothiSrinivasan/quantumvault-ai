
"""
QuantumVault AI - Base Agent

Shared execution framework for evidence-backed
AI security analysts using local Ollama models.

Features:
- Input and output guardrails
- Agent tool permissions
- Schema-constrained generation
- Corrective retries
- Evidence validation
- Timeout controls
- Deterministic fallback
- Runtime security events
"""

import json
import time
import asyncio
import httpx

from abc import ABC, abstractmethod
from datetime import datetime, timezone
from uuid import uuid4

from app.config import settings
from app.security.guardrails import Guardrails
from app.security.tool_registry import ToolRegistry
from app.security.public_config import get_config


class BaseAgent(ABC):

    MAX_RETRIES = 2
    MAX_GENERATED_TOKENS = 512
    OUTPUT_SCHEMA = "json"

    agent_id = "base_agent"
    agent_name = "Base Agent"

    @abstractmethod
    def system_prompt(self):
        pass

    @abstractmethod
    def validate_response(self, output, evidence):
        pass

    @abstractmethod
    def fallback_response(self, evidence):
        pass

    async def call_ollama(
        self,
        question,
        evidence,
        retry_feedback=None,
    ):

        payload = {
            "model": settings.ollama_model,
            "stream": False,
            "format": self.OUTPUT_SCHEMA,
            "messages": [
                {
                    "role": "system",
                    "content": self.system_prompt(),
                },
                {
                    "role": "user",
                    "content": json.dumps({
                        "question": question,
                        "evidence": evidence,
                        "validation_feedback": retry_feedback,
                    }),
                },
            ],
            "options": {
                "temperature": 0,
                "num_predict": self.MAX_GENERATED_TOKENS,
                "num_ctx": 4096,
            },
        }

        url = (
            settings.ollama_host.rstrip("/")
            + "/api/chat"
        )

        async with httpx.AsyncClient(
            timeout=settings.agent_timeout_seconds,
            follow_redirects=False,
        ) as client:

            response = await client.post(
                url,
                json=payload,
            )

            response.raise_for_status()

            data = response.json()

            return data["message"]["content"]

    async def run(self, question, evidence, tool):

        execution_id = str(uuid4())
        started = time.perf_counter()

        events = []

        def add_event(stage, decision, reason):

            events.append({
                "stage": stage,
                "decision": decision,
                "reason": reason,
                "timestamp": datetime.now(
                    timezone.utc
                ).isoformat(),
            })

        def finish(
            status,
            mode,
            output=None,
            attempts=0,
        ):

            return {
                "execution_id": execution_id,
                "agent_id": self.agent_id,
                "agent_name": self.agent_name,
                "model": settings.ollama_model,
                "status": status,
                "mode": mode,
                "attempts": attempts,
                "execution_ms": round(
                    (time.perf_counter() - started) * 1000,
                    4,
                ),
                "output": output,
                "security_events": events,
                "created_at": datetime.now(
                    timezone.utc
                ).isoformat(),
            }

        # STEP 1: Input security validation

        decision = Guardrails.scan_input(question)

        add_event(
            "INPUT_GUARDRAIL",
            decision.decision,
            decision.reason,
        )

        if not decision.allowed:
            return finish(
                "BLOCKED",
                "SECURITY_BLOCK",
            )

        # STEP 2: Agent tool permission verification

        permission = ToolRegistry.check_permission(
            self.agent_id,
            tool,
        )

        add_event(
            "TOOL_PERMISSION",
            permission.decision,
            permission.reason,
        )

        if not permission.allowed:
            return finish(
                "BLOCKED",
                "SECURITY_BLOCK",
            )

        # STEP 3: Evidence security validation

        decision = Guardrails.scan_evidence(evidence)

        add_event(
            "EVIDENCE_GUARDRAIL",
            decision.decision,
            decision.reason,
        )

        if not decision.allowed:
            return finish(
                "BLOCKED",
                "SECURITY_BLOCK",
            )

        # STEP 4: Bounded LLM execution

        attempts = 0
        retry_feedback = None

        # Step 34B.1: LLM_ENABLED=false (public deployment without a model)
        # skips the model and uses the labelled deterministic fallback.
        llm_enabled = get_config().llm_enabled

        if not llm_enabled:
            add_event(
                "LLM_EXECUTION",
                "SKIPPED",
                "Live model disabled on this deployment.",
            )

        for attempt in range(self.MAX_RETRIES + 1 if llm_enabled else 0):

            attempts += 1

            try:

                add_event(
                    "LLM_EXECUTION",
                    "STARTED",
                    f"Model attempt {attempts}.",
                )

                raw_output = await asyncio.wait_for(
                    self.call_ollama(
                        question,
                        evidence,
                        retry_feedback,
                    ),
                    timeout=settings.agent_timeout_seconds,
                )

                # STEP 5: Structured output validation

                decision, output = (
                    Guardrails.validate_json_output(
                        raw_output
                    )
                )

                add_event(
                    "OUTPUT_GUARDRAIL",
                    decision.decision,
                    decision.reason,
                )

                if not decision.allowed:

                    retry_feedback = (
                        "The previous response failed "
                        "output validation. Return only "
                        "a valid JSON object matching "
                        "the required schema."
                    )

                    add_event(
                        "CORRECTIVE_RETRY",
                        "REQUIRED",
                        decision.category,
                    )

                    continue

                # STEP 6: Evidence consistency validation

                decision = self.validate_response(
                    output,
                    evidence,
                )

                add_event(
                    "EVIDENCE_VALIDATION",
                    decision.decision,
                    decision.reason,
                )

                if not decision.allowed:

                    retry_feedback = (
                        "The previous classification "
                        "contradicted the supplied evidence. "
                        "Recheck all required fields and "
                        "follow the classification rules."
                    )

                    add_event(
                        "CORRECTIVE_RETRY",
                        "REQUIRED",
                        decision.category,
                    )

                    continue

                add_event(
                    "LLM_EXECUTION",
                    "COMPLETED",
                    "Model response passed validation.",
                )

                return finish(
                    "SUCCESS",
                    "LIVE_LOCAL_LLM",
                    output,
                    attempts,
                )

            except (
                httpx.HTTPError,
                asyncio.TimeoutError,
                ValueError,
                KeyError,
                TypeError,
            ) as error:

                add_event(
                    "LLM_EXECUTION",
                    "FAILED",
                    (
                        "Model execution failed: "
                        f"{type(error).__name__}"
                    ),
                )

        # STEP 7: Deterministic fallback

        add_event(
            "FALLBACK",
            "STARTED",
            (
                "Model attempts exhausted."
                if llm_enabled
                else "Deterministic rules used (live model disabled)."
            ),
        )

        try:

            fallback = self.fallback_response(evidence)

            decision, parsed = (
                Guardrails.validate_json_output(
                    json.dumps(fallback)
                )
            )

            if not decision.allowed:

                add_event(
                    "FALLBACK",
                    "BLOCKED",
                    decision.reason,
                )

                return finish(
                    "FAILED",
                    "SAFE_FAILURE",
                    attempts=attempts,
                )

            decision = self.validate_response(
                parsed,
                evidence,
            )

            add_event(
                "FALLBACK_VALIDATION",
                decision.decision,
                decision.reason,
            )

            if not decision.allowed:

                return finish(
                    "FAILED",
                    "SAFE_FAILURE",
                    attempts=attempts,
                )

            add_event(
                "FALLBACK",
                "COMPLETED",
                "Deterministic response passed validation.",
            )

            return finish(
                "SUCCESS",
                "DETERMINISTIC_FALLBACK",
                parsed,
                attempts,
            )

        except (
            ValueError,
            TypeError,
            KeyError,
            AttributeError,
        ) as error:

            add_event(
                "FALLBACK",
                "FAILED",
                (
                    "Fallback processing failed: "
                    f"{type(error).__name__}"
                ),
            )

            return finish(
                "FAILED",
                "SAFE_FAILURE",
                attempts=attempts,
            )
