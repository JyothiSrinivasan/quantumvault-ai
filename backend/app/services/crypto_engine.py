
"""QuantumVault AI - Educational cryptography engine."""

import os
import base64
import hmac
from time import perf_counter_ns

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import x25519, mlkem
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF


class CryptoEngine:

    @staticmethod
    def derive_key(material: bytes, salt: bytes, context: bytes) -> bytes:
        return HKDF(
            algorithm=hashes.SHA256(),
            length=32,
            salt=salt,
            info=context,
        ).derive(material)

    @staticmethod
    def encode(data: bytes) -> str:
        return base64.b64encode(data).decode("ascii")

    @staticmethod
    def aes_roundtrip(
        message: bytes,
        sender_key: bytes,
        receiver_key: bytes,
    ) -> dict:

        nonce = os.urandom(12)
        aad = b"QuantumVault-AI-Lab-v1"

        start = perf_counter_ns()

        ciphertext = AESGCM(sender_key).encrypt(
            nonce, message, aad
        )

        encryption_ms = (perf_counter_ns() - start) / 1_000_000

        start = perf_counter_ns()

        recovered = AESGCM(receiver_key).decrypt(
            nonce, ciphertext, aad
        )

        decryption_ms = (perf_counter_ns() - start) / 1_000_000

        # Modify a ciphertext byte to test authentication.
        modified = bytearray(ciphertext)
        modified[0] ^= 1

        tampering_detected = False

        try:
            AESGCM(receiver_key).decrypt(
                nonce, bytes(modified), aad
            )
        except InvalidTag:
            tampering_detected = True

        return {
            "encryption_algorithm": "AES-256-GCM",
            "key_size_bits": 256,
            "nonce_size_bytes": len(nonce),
            "ciphertext_size_bytes": len(ciphertext),
            "ciphertext_base64": CryptoEngine.encode(ciphertext),
            "nonce_base64": CryptoEngine.encode(nonce),
            "authentication_tag_size_bytes": 16,
            "decryption_verified": hmac.compare_digest(
                recovered, message
            ),
            "tampering_detected": tampering_detected,
            "encryption_ms": encryption_ms,
            "decryption_ms": decryption_ms,
        }

    @staticmethod
    def run_aes(message: str) -> dict:

        key = AESGCM.generate_key(bit_length=256)

        return {
            "algorithm": "AES-256-GCM",
            "experiment_type": "Symmetric encryption",
            **CryptoEngine.aes_roundtrip(
                message.encode("utf-8"), key, key
            ),
        }

    @staticmethod
    def run_x25519(message: str) -> dict:

        alice = x25519.X25519PrivateKey.generate()
        bob = x25519.X25519PrivateKey.generate()

        alice_secret = alice.exchange(bob.public_key())
        bob_secret = bob.exchange(alice.public_key())

        verified = hmac.compare_digest(
            alice_secret, bob_secret
        )

        if not verified:
            raise RuntimeError("X25519 agreement failed")

        salt = os.urandom(32)
        context = b"QuantumVault-X25519-v1"

        alice_key = CryptoEngine.derive_key(
            alice_secret, salt, context
        )

        bob_key = CryptoEngine.derive_key(
            bob_secret, salt, context
        )

        return {
            "algorithm": "X25519",
            "experiment_type": "Classical key agreement",
            "agreement_verified": verified,
            "public_key_size_bytes": len(
                alice.public_key().public_bytes_raw()
            ),
            **CryptoEngine.aes_roundtrip(
                message.encode("utf-8"), alice_key, bob_key
            ),
        }

    @staticmethod
    def run_mlkem(message: str) -> dict:

        receiver = mlkem.MLKEM768PrivateKey.generate()
        public_key = receiver.public_key()

        sender_secret, kem_ciphertext = public_key.encapsulate()

        receiver_secret = receiver.decapsulate(kem_ciphertext)

        verified = hmac.compare_digest(
            sender_secret, receiver_secret
        )

        if not verified:
            raise RuntimeError("ML-KEM agreement failed")

        salt = os.urandom(32)
        context = b"QuantumVault-MLKEM768-v1"

        sender_key = CryptoEngine.derive_key(
            sender_secret, salt, context
        )

        receiver_key = CryptoEngine.derive_key(
            receiver_secret, salt, context
        )

        return {
            "algorithm": "ML-KEM-768",
            "experiment_type": "Post-quantum key establishment",
            "nist_security_category": 3,
            "agreement_verified": verified,
            "public_key_size_bytes": len(
                public_key.public_bytes_raw()
            ),
            "kem_ciphertext_size_bytes": len(kem_ciphertext),
            **CryptoEngine.aes_roundtrip(
                message.encode("utf-8"),
                sender_key,
                receiver_key,
            ),
        }

    @staticmethod
    def run_hybrid(message: str) -> dict:

        alice = x25519.X25519PrivateKey.generate()
        bob = x25519.X25519PrivateKey.generate()

        classical_sender = alice.exchange(bob.public_key())
        classical_receiver = bob.exchange(alice.public_key())

        pq_receiver = mlkem.MLKEM768PrivateKey.generate()

        pq_sender_secret, kem_ciphertext = (
            pq_receiver.public_key().encapsulate()
        )

        pq_receiver_secret = pq_receiver.decapsulate(
            kem_ciphertext
        )

        classical_verified = hmac.compare_digest(
            classical_sender, classical_receiver
        )

        pq_verified = hmac.compare_digest(
            pq_sender_secret, pq_receiver_secret
        )

        if not classical_verified or not pq_verified:
            raise RuntimeError("Hybrid agreement failed")

        salt = os.urandom(32)
        context = b"QuantumVault-Educational-Hybrid-v1"

        sender_key = CryptoEngine.derive_key(
            classical_sender + pq_sender_secret,
            salt,
            context,
        )

        receiver_key = CryptoEngine.derive_key(
            classical_receiver + pq_receiver_secret,
            salt,
            context,
        )

        return {
            "algorithm": "X25519 + ML-KEM-768",
            "experiment_type": "Educational hybrid construction",
            "classical_agreement_verified": classical_verified,
            "pq_agreement_verified": pq_verified,
            "agreement_verified": hmac.compare_digest(
                sender_key, receiver_key
            ),
            "key_derivation": "HKDF-SHA256",
            "kem_ciphertext_size_bytes": len(kem_ciphertext),
            "protocol_note": (
                "Standalone educational experiment. "
                "This is not a TLS handshake or a production protocol."
            ),
            **CryptoEngine.aes_roundtrip(
                message.encode("utf-8"),
                sender_key,
                receiver_key,
            ),
        }
