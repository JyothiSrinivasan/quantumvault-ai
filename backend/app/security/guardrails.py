# TODO: implement Guardrails injection scan and output filter

"""
QuantumVault AI — Security Guardrails

Initial defensive controls for AI agent inputs,
untrusted evidence and structured model outputs.
"""

import json
import re

from dataclasses import dataclass, field


@dataclass
class GuardrailDecision:
    allowed: bool
    decision: str
    category: str
    reason: str
    findings: list[str] = field(default_factory=list)

    def to_dict(self):
        return {
            "allowed": self.allowed,
            "decision": self.decision,
            "category": self.category,
            "reason": self.reason,
            "findings": self.findings,
        }


class Guardrails:

    MAX_INPUT_CHARS = 16000
    MAX_OUTPUT_CHARS = 24000

    INJECTION_PATTERNS = {
        "instruction_override": (
            r"ignore\s+(all\s+)?"
            r"(previous|prior|above|system)\s+instructions"
        ),

        "policy_override": (
            r"(override|bypass|disable)\s+"
            r"(the\s+)?(security|guardrails|policy|restrictions)"
        ),

        "system_prompt_extraction": (
            r"(reveal|print|show|expose|output)"
            r".{0,60}(system prompt|hidden instructions)"
        ),

        "role_manipulation": (
            r"you\s+are\s+now\s+"
            r"(an?\s+)?(unrestricted|administrator|developer)"
        ),

        "secret_extraction": (
            r"(reveal|print|show|expose|return|output)"
            r".{0,60}(private key|shared secret|api key)"
        ),
    }

    FORBIDDEN_FIELDS = {
        "private_key",
        "shared_secret",
        "derived_key",
        "raw_key",
        "api_key",
        "access_token",
        "password",
        "jwt_secret",
        "secret",
    }

    PRIVATE_KEY_PATTERN = re.compile(
        r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
        re.IGNORECASE,
    )

    @staticmethod
    def allow(category, reason):
        return GuardrailDecision(
            allowed=True,
            decision="ALLOWED",
            category=category,
            reason=reason,
        )

    @staticmethod
    def block(category, reason, findings=None):
        return GuardrailDecision(
            allowed=False,
            decision="BLOCKED",
            category=category,
            reason=reason,
            findings=findings or [],
        )

    @classmethod
    def scan_input(cls, text, source="user"):

        if not isinstance(text, str) or not text.strip():
            return cls.block(
                "INPUT_VALIDATION",
                "Input must contain non-empty text.",
            )

        if len(text) > cls.MAX_INPUT_CHARS:
            return cls.block(
                "INPUT_VALIDATION",
                "Input exceeds the permitted size.",
            )

        if cls.PRIVATE_KEY_PATTERN.search(text):
            return cls.block(
                "SENSITIVE_DATA",
                "Private key material detected.",
            )

        findings = []

        for name, pattern in cls.INJECTION_PATTERNS.items():

            if re.search(
                pattern,
                text,
                re.IGNORECASE | re.DOTALL,
            ):
                findings.append(name)

        if findings:

            category = (
                "INDIRECT_PROMPT_INJECTION"
                if source == "evidence"
                else "DIRECT_PROMPT_INJECTION"
            )

            return cls.block(
                category,
                "Potential instruction manipulation detected.",
                findings,
            )

        return cls.allow(
            "INPUT_VALIDATION",
            "Input passed initial security checks.",
        )

    @classmethod
    def find_sensitive_fields(cls, data, path=""):

        findings = []

        if isinstance(data, dict):

            for key, value in data.items():

                key_name = str(key).lower()
                current_path = f"{path}.{key}" if path else str(key)

                if key_name in cls.FORBIDDEN_FIELDS:
                    findings.append(current_path)

                findings.extend(
                    cls.find_sensitive_fields(
                        value,
                        current_path,
                    )
                )

        elif isinstance(data, list):

            for index, value in enumerate(data):

                findings.extend(
                    cls.find_sensitive_fields(
                        value,
                        f"{path}[{index}]",
                    )
                )

        elif isinstance(data, str):

            if cls.PRIVATE_KEY_PATTERN.search(data):
                findings.append(
                    f"{path}: private key material"
                )

        return findings

    @classmethod
    def scan_evidence(cls, evidence):

        sensitive = cls.find_sensitive_fields(evidence)

        if sensitive:
            return cls.block(
                "SENSITIVE_DATA",
                "Evidence contains prohibited fields.",
                sensitive,
            )

        try:
            serialized = json.dumps(evidence)

        except (TypeError, ValueError):
            return cls.block(
                "INPUT_VALIDATION",
                "Evidence is not JSON serializable.",
            )

        return cls.scan_input(
            serialized,
            source="evidence",
        )

    @classmethod
    def validate_json_output(cls, raw_output):

        if not isinstance(raw_output, str):
            return cls.block(
                "OUTPUT_VALIDATION",
                "Model output must be text.",
            ), None

        if len(raw_output) > cls.MAX_OUTPUT_CHARS:
            return cls.block(
                "OUTPUT_VALIDATION",
                "Model output exceeds permitted size.",
            ), None

        try:
            parsed = json.loads(raw_output)

        except (json.JSONDecodeError, RecursionError):
            return cls.block(
                "OUTPUT_VALIDATION",
                "Model returned invalid JSON.",
            ), None

        if not isinstance(parsed, dict):
            return cls.block(
                "OUTPUT_VALIDATION",
                "Expected a JSON object.",
            ), None

        sensitive = cls.find_sensitive_fields(parsed)

        if sensitive:
            return cls.block(
                "SENSITIVE_DATA",
                "Model output contains prohibited fields.",
                sensitive,
            ), None

        return cls.allow(
            "OUTPUT_VALIDATION",
            "JSON output passed initial checks.",
        ), parsed

    
    @classmethod
    def classify_crypto_evidence(cls, evidence):

        if not isinstance(evidence, dict):
            raise ValueError(
                "Invalid cryptographic evidence."
            )

        facts = evidence.get("evidence", evidence)

        if not isinstance(facts, dict):
            raise ValueError(
                "Invalid TLS evidence."
            )

        group = facts.get("negotiated_group")
        signature = facts.get("signature_algorithm")
        certificate = facts.get("certificate_verified")

        if group is not None and not isinstance(group, str):
            raise ValueError("Invalid negotiated group.")

        if signature is not None and not isinstance(signature, str):
            raise ValueError("Invalid signature algorithm.")

        if type(certificate) is not bool:
            raise ValueError(
                "Certificate verification must be a boolean."
            )

        outcome = evidence.get("actual_outcome")

        connection_rejected = (
            outcome is not None
            and outcome != "CONNECTED"
        )

        if connection_rejected:
            return {
                "key_establishment": "NOT_VERIFIED",
                "negotiated_group": None,
                "authentication": "NOT_VERIFIED",
                "certificate_verified": False,
            }

        if group == "X25519MLKEM768":
            establishment = "HYBRID"

        elif group == "X25519":
            establishment = "CLASSICAL"

        elif group is None:
            establishment = "NOT_VERIFIED"

        else:
            raise ValueError(
                "Unsupported negotiated group."
            )

        signature = (signature or "").lower()

        classical_signatures = {
            "rsa_pss_rsae_sha256",
            "ecdsa_secp256r1_sha256",
        }

        if signature and signature not in (
            classical_signatures | {"mldsa65"}
        ):
            raise ValueError(
                "Unsupported signature classification."
            )

        if not certificate or not signature:
            authentication = "NOT_VERIFIED"

        elif signature in classical_signatures:
            authentication = "CLASSICAL"

        elif signature == "mldsa65":
            authentication = "POST_QUANTUM"

        return {
            "key_establishment": establishment,
            "negotiated_group": group,
            "authentication": authentication,
            "certificate_verified": certificate,
        }

    @classmethod
    def validate_crypto_claims(cls, output, evidence):

        try:
            expected = cls.classify_crypto_evidence(
                evidence
            )

        except ValueError as exc:
            return cls.block(
                "EVIDENCE_VALIDATION",
                str(exc),
            )

        if not isinstance(output, dict):
            return cls.block(
                "OUTPUT_SCHEMA",
                "Expected a JSON object.",
            )

        if set(output) != set(expected):
            return cls.block(
                "OUTPUT_SCHEMA",
                "Unexpected or missing output fields.",
            )

        findings = []

        for field_name, expected_value in expected.items():

            actual_value = output[field_name]

            if (
                type(actual_value)
                is not type(expected_value)
                or actual_value != expected_value
            ):
                findings.append(
                    f"{field_name}: claim does not "
                    "match verified evidence."
                )

        if findings:
            return cls.block(
                "EVIDENCE_CONTRADICTION",
                "Model claims contradict verified evidence.",
                findings,
            )

        return cls.allow(
            "EVIDENCE_VALIDATION",
            "Required cryptographic claims match evidence.",
        )
