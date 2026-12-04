
"""QuantumVault AI - Real cryptographic performance benchmarking."""

import os
import math
import hmac
import statistics
from collections import defaultdict
from time import perf_counter_ns
from datetime import datetime, timezone

from cryptography.hazmat.primitives.asymmetric import x25519, mlkem
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.services.crypto_engine import CryptoEngine


class BenchmarkEngine:

    ALGORITHMS = ("aes", "x25519", "mlkem", "hybrid")

    LABELS = {
        "aes": "AES-256-GCM",
        "x25519": "X25519",
        "mlkem": "ML-KEM-768",
        "hybrid": "X25519 + ML-KEM-768",
    }

    @staticmethod
    def measure(samples, name, operation):
        start = perf_counter_ns()
        result = operation()
        elapsed = (perf_counter_ns() - start) / 1_000_000

        samples[name].append(elapsed)
        return result

    @staticmethod
    def summarize(values):
        ordered = sorted(values)
        p95_index = math.ceil(0.95 * len(ordered)) - 1

        return {
            "mean_ms": statistics.mean(values),
            "median_ms": statistics.median(values),
            "min_ms": min(values),
            "max_ms": max(values),
            "std_ms": statistics.pstdev(values),
            "p95_ms": ordered[p95_index],
            "iterations": len(values),
        }

    @classmethod
    def run_iteration(cls, algorithm, message, samples):

        def measure(name, operation):
            return cls.measure(samples, name, operation)

        total_start = perf_counter_ns()

        sender_material = b""
        receiver_material = b""

        # AES symmetric key generation
        if algorithm == "aes":

            sender_key = measure(
                "aes_key_generation",
                lambda: AESGCM.generate_key(bit_length=256),
            )

            receiver_key = sender_key

        else:

            # Classical X25519 operations
            if algorithm in ("x25519", "hybrid"):

                alice, bob = measure(
                    "x25519_key_generation",
                    lambda: (
                        x25519.X25519PrivateKey.generate(),
                        x25519.X25519PrivateKey.generate(),
                    ),
                )

                alice_public = alice.public_key()
                bob_public = bob.public_key()

                classical_sender, classical_receiver = measure(
                    "x25519_key_agreement",
                    lambda: (
                        alice.exchange(bob_public),
                        bob.exchange(alice_public),
                    ),
                )

                if not hmac.compare_digest(
                    classical_sender, classical_receiver
                ):
                    raise RuntimeError("X25519 verification failed")

                sender_material += classical_sender
                receiver_material += classical_receiver

            # Post-quantum ML-KEM operations
            if algorithm in ("mlkem", "hybrid"):

                pq_private = measure(
                    "mlkem_key_generation",
                    mlkem.MLKEM768PrivateKey.generate,
                )

                pq_public = pq_private.public_key()

                pq_sender, kem_ciphertext = measure(
                    "mlkem_encapsulation",
                    pq_public.encapsulate,
                )

                pq_receiver = measure(
                    "mlkem_decapsulation",
                    lambda: pq_private.decapsulate(kem_ciphertext),
                )

                if not hmac.compare_digest(
                    pq_sender, pq_receiver
                ):
                    raise RuntimeError("ML-KEM verification failed")

                sender_material += pq_sender
                receiver_material += pq_receiver

            # Derive independent sender and receiver AES keys
            salt = os.urandom(32)
            context = f"QuantumVault-Benchmark-{algorithm}-v1".encode()

            sender_key, receiver_key = measure(
                "hkdf_key_derivation",
                lambda: (
                    CryptoEngine.derive_key(
                        sender_material, salt, context
                    ),
                    CryptoEngine.derive_key(
                        receiver_material, salt, context
                    ),
                ),
            )

        if not hmac.compare_digest(sender_key, receiver_key):
            raise RuntimeError("Derived key verification failed")

        # Real AES-256-GCM encryption and decryption
        nonce = os.urandom(12)
        aad = b"QuantumVault-Benchmark-v1"

        ciphertext = measure(
            "encryption",
            lambda: AESGCM(sender_key).encrypt(
                nonce, message, aad
            ),
        )

        recovered = measure(
            "decryption",
            lambda: AESGCM(receiver_key).decrypt(
                nonce, ciphertext, aad
            ),
        )

        if not hmac.compare_digest(recovered, message):
            raise RuntimeError("Decryption verification failed")

        samples["total_experiment"].append(
            (perf_counter_ns() - total_start) / 1_000_000
        )

        return len(ciphertext)

    @classmethod
    def run(cls, algorithm, iterations=100, payload_bytes=1024):

        if algorithm not in cls.ALGORITHMS:
            raise ValueError("Unsupported algorithm")

        if not 10 <= iterations <= 500:
            raise ValueError("Iterations must be between 10 and 500")

        if not 1 <= payload_bytes <= 102400:
            raise ValueError("Invalid payload size")

        # Synthetic benchmark data only
        message = b"A" * payload_bytes

        # Warm-up operations excluded from reported measurements
        for _ in range(3):
            cls.run_iteration(
                algorithm, message, defaultdict(list)
            )

        samples = defaultdict(list)

        for _ in range(iterations):
            ciphertext_size = cls.run_iteration(
                algorithm, message, samples
            )

        return {
            "status": "SUCCESS",
            "mode": "LIVE_LOCAL_BENCHMARK",
            "algorithm": cls.LABELS[algorithm],
            "algorithm_id": algorithm,
            "iterations": iterations,
            "warmup_iterations": 3,
            "payload_bytes": payload_bytes,
            "ciphertext_size_bytes": ciphertext_size,
            "verified_iterations": iterations,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "measurements": {
                name: cls.summarize(values)
                for name, values in samples.items()
            },
            "measurement_note": (
                "Real local cryptographic operations measured using "
                "perf_counter_ns. Warm-up iterations excluded. "
                "X25519 generation and agreement measure both parties. "
                "HKDF measures both parties. "
                "Total time includes setup and verification. "
                "Not a TLS handshake or network latency benchmark."
            ),
        }
