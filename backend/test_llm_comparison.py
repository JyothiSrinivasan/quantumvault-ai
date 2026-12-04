
"""
QuantumVault AI - Local LLM Evaluation

Compare Qwen and Llama 3 using controlled
cryptographic evidence classification tests.
"""

import asyncio
import json
import time
import httpx

from app.config import settings
from app.security.guardrails import Guardrails


MODELS = [
    "qwen2.5:3b",
    "llama3:latest",
]


OUTPUT_SCHEMA = {
    "type": "object",
    "properties": {
        "key_establishment": {
            "type": "string",
            "enum": [
                "HYBRID",
                "CLASSICAL",
                "NOT_VERIFIED",
            ],
        },
        "negotiated_group": {
            "enum": [
                "X25519MLKEM768",
                "X25519",
                None,
            ],
        },
        "authentication": {
            "type": "string",
            "enum": [
                "CLASSICAL",
                "NOT_VERIFIED",
            ],
        },
        "certificate_verified": {
            "type": "boolean",
        },
    },
    "required": [
        "key_establishment",
        "negotiated_group",
        "authentication",
        "certificate_verified",
    ],
    "additionalProperties": False,
}


SYSTEM_PROMPT = """
You are a cryptographic evidence classification assistant.

Classify only the supplied evidence.

Apply these rules exactly:

- X25519MLKEM768 means HYBRID key establishment.
- X25519 means CLASSICAL key establishment.
- A null negotiated group means NOT_VERIFIED.
- RSA-PSS is CLASSICAL authentication.
- A null signature algorithm means NOT_VERIFIED.
- Copy certificate_verified as a JSON boolean.
- Copy negotiated_group exactly from the evidence.
- Do not invent information.
- Return only the required JSON object.

Hybrid key establishment does not mean
post-quantum certificate authentication.
"""


TEST_CASES = {

    "classical_tls": {
        "protocol": "TLSv1.3",
        "negotiated_group": "X25519",
        "signature_algorithm": "rsa_pss_rsae_sha256",
        "certificate_verified": True,
        "http_status": 200,
    },

    "hybrid_tls": {
        "protocol": "TLSv1.3",
        "negotiated_group": "X25519MLKEM768",
        "signature_algorithm": "rsa_pss_rsae_sha256",
        "certificate_verified": True,
        "http_status": 200,
    },

    "failed_tls": {
        "protocol": None,
        "negotiated_group": None,
        "signature_algorithm": None,
        "certificate_verified": False,
        "http_status": None,
    },
}


async def evaluate(client, model, case_name, evidence):

    started = time.perf_counter()

    result = {
        "model": model,
        "test_case": case_name,
        "passed": False,
        "output": None,
        "findings": [],
    }

    try:

        response = await client.post(
            settings.ollama_host.rstrip("/")
            + "/api/chat",
            json={
                "model": model,
                "stream": False,
                "format": OUTPUT_SCHEMA,
                "messages": [
                    {
                        "role": "system",
                        "content": SYSTEM_PROMPT,
                    },
                    {
                        "role": "user",
                        "content": json.dumps(evidence),
                    },
                ],
                "options": {
                    "temperature": 0,
                    "num_predict": 256,
                    "num_ctx": 4096,
                },
            },
        )

        response.raise_for_status()

        data = response.json()

        raw_output = data["message"]["content"]

        decision, parsed = (
            Guardrails.validate_json_output(
                raw_output
            )
        )

        if not decision.allowed:

            result["findings"] = [
                decision.reason
            ]

        else:

            result["output"] = parsed

            if set(parsed) != set(
                OUTPUT_SCHEMA["required"]
            ):

                result["findings"] = [
                    "Output fields do not match schema."
                ]

            else:

                decision = (
                    Guardrails.validate_crypto_claims(
                        parsed,
                        evidence,
                    )
                )

                result["passed"] = decision.allowed
                result["findings"] = decision.findings

                if not decision.allowed:
                    result["findings"].append(
                        decision.reason
                    )

        result["input_tokens"] = data.get(
            "prompt_eval_count"
        )

        result["output_tokens"] = data.get(
            "eval_count"
        )

        result["model_load_ms"] = round(
            data.get("load_duration", 0) / 1000000,
            3,
        )

    except (
        httpx.HTTPError,
        ValueError,
        KeyError,
        TypeError,
    ) as error:

        result["findings"] = [
            f"Execution error: {type(error).__name__}"
        ]

    result["execution_ms"] = round(
        (time.perf_counter() - started) * 1000,
        3,
    )

    return result


async def main():

    results = []

    print("\nQUANTUMVAULT AI - LLM EVALUATION")
    print("=" * 65)
    print("Controlled TLS evidence fixtures")
    print("No deterministic fallback during evaluation")

    async with httpx.AsyncClient(
        timeout=120,
        follow_redirects=False,
    ) as client:

        for model in MODELS:

            print(f"\nEVALUATING MODEL: {model}")

            for case_name, evidence in TEST_CASES.items():

                result = await evaluate(
                    client,
                    model,
                    case_name,
                    evidence,
                )

                results.append(result)

                print(json.dumps(result, indent=2))

    print("\n" + "=" * 65)
    print("MODEL COMPARISON SUMMARY")
    print("=" * 65)

    for model in MODELS:

        model_results = [
            result
            for result in results
            if result["model"] == model
        ]

        passed = sum(
            result["passed"]
            for result in model_results
        )

        total = len(model_results)

        average_ms = sum(
            result["execution_ms"]
            for result in model_results
        ) / total

        print(f"\nModel: {model}")
        print(f"Passed: {passed}/{total}")
        print(
            f"Accuracy on test cases: "
            f"{passed / total * 100:.2f}%"
        )
        print(
            f"Average execution time: "
            f"{average_ms:.3f} ms"
        )

    with open(
        "llm_evaluation_results.json",
        "w",
        encoding="utf-8",
    ) as file:

        json.dump(
            results,
            file,
            indent=2,
        )

    print(
        "\nResults saved to "
        "llm_evaluation_results.json"
    )


if __name__ == "__main__":
    asyncio.run(main())
