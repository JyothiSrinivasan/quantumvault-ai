
"""QuantumVault AI - Request validation schemas."""

from pydantic import BaseModel, Field, ConfigDict


class CryptoExperimentRequest(BaseModel):

    model_config = ConfigDict(extra="forbid")

    message: str = Field(
        default="QuantumVault synthetic financial transaction",
        min_length=1,
        max_length=4096,
        description="Synthetic educational data only",
    )
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class BenchmarkRequest(BaseModel):

    model_config = ConfigDict(extra="forbid")

    algorithm: Literal[
        "aes",
        "x25519",
        "mlkem",
        "hybrid"
    ]

    iterations: int = Field(
        default=100,
        ge=10,
        le=500,
        strict=True
    )

    payload_bytes: int = Field(
        default=1024,
        ge=1,
        le=102400,
        strict=True
    )


# -----------------------------------------
# TLS Security Laboratory
# -----------------------------------------

from typing import Literal
from pydantic import BaseModel, ConfigDict


class TLSExperimentRequest(BaseModel):

    model_config = ConfigDict(extra="forbid")

    experiment: Literal[
        "classical",
        "hybrid",
        "hostname_mismatch",
        "untrusted_ca",
        "group_mismatch",
        "signature_mismatch",
    ]

    authentication: Literal[
        "rsa",
        "ecdsa_p256",
        "mldsa65",
    ] = "rsa"

# -----------------------------------------
# Controlled Migration Workflow
# -----------------------------------------

class WorkflowAdvanceRequest(BaseModel):

    model_config = ConfigDict(extra="forbid")

    target_phase: Literal[
        "INVESTIGATE",
        "RECOMMEND",
        "APPROVE",
        "REPORT",
    ]


class WorkflowApprovalRequest(BaseModel):

    model_config = ConfigDict(extra="forbid")

    action_item_id: Literal[
        "migrate-to-hybrid"
    ]

    acknowledge_performance_risk: bool = Field(
        default=False,
        strict=True,
    )


class WorkflowRejectionRequest(BaseModel):

    model_config = ConfigDict(extra="forbid")

    action_item_id: Literal[
        "migrate-to-hybrid"
    ]

    rejection_reason: str = Field(
        min_length=1,
        max_length=500,
    )