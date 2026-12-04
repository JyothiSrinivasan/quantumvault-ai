"""
QuantumVault AI - Controlled security experiments (Step 30A).

Three self-contained laboratory experiments that run REAL AES-256-GCM
operations from the `cryptography` library and report what the actual
checks returned:

  - replay_protection_demo: application-level replay protection
    (sequence number + freshness window, header bound as AEAD associated
    data). This is NOT TLS: TLS 1.3 protects records inside one connection
    with implicit sequence numbers; this experiment protects individual
    application messages.
  - nonce_reuse_demo: what AES-GCM nonce reuse leaks, and an
    application-level nonce ledger that detects and blocks reuse.
  - tamper_demo: user-selected single-bit modification of the ciphertext,
    tag, nonce or associated data, then a real decryption attempt.

Security contract:
  - Every key is a throwaway key generated inside the call and discarded
    when the call returns. No key, keystream or GHASH value is returned,
    logged or persisted.
  - Only fixed synthetic messages are used (Requirement 19.5).
  - Receiver state (replay guard, nonce ledger) lives only for the
    duration of one call; nothing is shared between requests.
"""

import base64
import hashlib
import hmac
import json
import os
from uuid import uuid4

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


TAG_BYTES = 16
NONCE_BYTES = 12


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def _fingerprint(data: bytes) -> str:
    """Short public fingerprint of a ciphertext (16 hex chars)."""
    return hashlib.sha256(data).hexdigest()[:16]


def _xor(a: bytes, b: bytes) -> bytes:
    n = min(len(a), len(b))
    return bytes(x ^ y for x, y in zip(a[:n], b[:n]))


# ─────────────────────────────────────────────────────────────────────────────
# Replay protection
# ─────────────────────────────────────────────────────────────────────────────

class ReplayGuard:
    """
    Application-level receiver state.

    A message is accepted only if it is fresh (sent within the window of
    the receiver clock) and its sequence number is strictly greater than
    the highest sequence already accepted from that sender. State is
    committed only after the AEAD check and the replay check both pass.
    """

    def __init__(self, window_seconds: int):
        self.window_seconds = window_seconds
        self.highest_seq = {}

    def check(self, header: dict, receiver_now: int):
        age = receiver_now - header["sent_at"]
        if age > self.window_seconds or age < -self.window_seconds:
            return False, "REJECTED_STALE"
        if header["seq"] <= self.highest_seq.get(header["sender"], 0):
            return False, "REJECTED_DUPLICATE"
        return True, "ACCEPTED"

    def commit(self, header: dict):
        self.highest_seq[header["sender"]] = header["seq"]


def _header_aad(header: dict) -> bytes:
    return json.dumps(header, sort_keys=True, separators=(",", ":")).encode()


class SecurityExperiments:

    REPLAY_WINDOW_SECONDS = 30
    REPLAY_SENDER = "synthetic-client-01"
    REPLAY_MESSAGES = (
        "Synthetic order 1001: buy 10 units",
        "Synthetic order 1002: transfer INR 50000 to ACC-7781",
        "Synthetic order 1003: cancel order 1001",
        "Synthetic order 1004: buy 5 units",
    )

    @classmethod
    def replay_protection_demo(cls) -> dict:
        """
        Run the replay scenario on a virtual laboratory clock (no waiting).

        Each step performs a real AES-GCM decryption with the header as
        associated data, then the replay guard check. `expected` is fixed
        by the scenario; `matches_expected` compares it with what actually
        happened.
        """
        key = AESGCM.generate_key(bit_length=256)
        aead = AESGCM(key)
        base_time = 1_000_000  # virtual clock origin (seconds)

        def send(seq: int, sent_at: int):
            header = {
                "sender": cls.REPLAY_SENDER,
                "seq": seq,
                "msg_id": uuid4().hex[:12],
                "sent_at": sent_at,
            }
            nonce = os.urandom(NONCE_BYTES)
            plaintext = cls.REPLAY_MESSAGES[seq - 1].encode()
            ciphertext = aead.encrypt(nonce, plaintext, _header_aad(header))
            return {"header": header, "nonce": nonce, "ciphertext": ciphertext}

        def receive(packet, guard, receiver_now, use_guard=True):
            try:
                aead.decrypt(
                    packet["nonce"],
                    packet["ciphertext"],
                    _header_aad(packet["header"]),
                )
                aead_valid = True
            except InvalidTag:
                return {
                    "aead_valid": False,
                    "decision": "REJECTED_AUTHENTICATION",
                    "accepted": False,
                }
            if not use_guard:
                return {
                    "aead_valid": aead_valid,
                    "decision": "ACCEPTED_NO_REPLAY_CHECK",
                    "accepted": True,
                }
            ok, decision = guard.check(packet["header"], receiver_now)
            if ok:
                guard.commit(packet["header"])
            return {"aead_valid": aead_valid, "decision": decision, "accepted": ok}

        guard = ReplayGuard(cls.REPLAY_WINDOW_SECONDS)
        unprotected = ReplayGuard(cls.REPLAY_WINDOW_SECONDS)  # never consulted

        m1 = send(1, base_time + 0)
        m2 = send(2, base_time + 1)
        m3 = send(3, base_time + 6)
        # Message 4 is held back by the network and delivered two minutes
        # after it was sent: outside the freshness window.
        m4 = send(4, base_time + 7)

        captured = {
            "header": dict(m2["header"]),
            "nonce": m2["nonce"],
            "ciphertext": m2["ciphertext"],
        }
        forged = {
            "header": {**m2["header"], "seq": 99},
            "nonce": m2["nonce"],
            "ciphertext": m2["ciphertext"],
        }

        plan = [
            ("deliver", "Sender", "Deliver message 1", m1, base_time + 0, True,
             "ACCEPTED",
             "Authentic and fresh, sequence 1 is new. Accepted."),
            ("deliver", "Sender", "Deliver message 2", m2, base_time + 1, True,
             "ACCEPTED",
             "Authentic and fresh, sequence 2 is new. Accepted."),
            ("replay", "Attacker", "Replay the captured copy of message 2", captured,
             base_time + 5, True, "REJECTED_DUPLICATE",
             "The copy is byte-identical, so the AES-GCM tag is still valid. "
             "Encryption alone cannot tell a replay from the original. The "
             "replay guard rejects it because sequence 2 was already accepted."),
            ("replay_unprotected", "Attacker",
             "Replay the same copy to a receiver with no replay check", captured,
             base_time + 5, False, "ACCEPTED_NO_REPLAY_CHECK",
             "Without replay protection the duplicate is accepted and would be "
             "processed twice (for example, a second transfer)."),
            ("forge_sequence", "Attacker",
             "Change the sequence number of the copy to 99 to slip past the check",
             forged, base_time + 5, True, "REJECTED_AUTHENTICATION",
             "The header is bound to the ciphertext as AEAD associated data. "
             "Changing the sequence number invalidates the tag, so the forged "
             "message is rejected before the replay check."),
            ("deliver", "Sender", "Deliver message 3", m3, base_time + 6, True,
             "ACCEPTED",
             "Legitimate traffic still flows: sequence 3 is new and fresh."),
            ("delayed", "Network", "Deliver message 4 two minutes late", m4,
             base_time + 7 + 120, True, "REJECTED_STALE",
             f"The message is authentic, but it was sent 120 s before it "
             f"arrived, outside the {cls.REPLAY_WINDOW_SECONDS} s freshness "
             "window. Old captured messages cannot be injected later."),
        ]

        steps = []
        for index, (kind, actor, action, packet, now, use_guard, expected, why) in enumerate(plan, 1):
            target_guard = guard if use_guard else unprotected
            outcome = receive(packet, target_guard, now, use_guard)
            steps.append({
                "step": index,
                "kind": kind,
                "actor": actor,
                "action": action,
                "sequence": packet["header"]["seq"],
                "ciphertext_fingerprint": _fingerprint(packet["ciphertext"]),
                "receiver_clock_offset_s": now - base_time,
                "message_age_s": now - packet["header"]["sent_at"],
                "replay_guard_enabled": use_guard,
                "aead_valid": outcome["aead_valid"],
                "decision": outcome["decision"],
                "accepted": outcome["accepted"],
                "expected_decision": expected,
                "matches_expected": outcome["decision"] == expected,
                "explanation": why,
            })

        return {
            "experiment": "replay_protection",
            "layer": "APPLICATION_MESSAGE",
            "algorithm": "AES-256-GCM",
            "protection": "Sequence number + freshness window, header bound as AEAD associated data",
            "freshness_window_seconds": cls.REPLAY_WINDOW_SECONDS,
            "virtual_clock": True,
            "steps": steps,
            "replay_identical_ciphertext": (
                steps[1]["ciphertext_fingerprint"] == steps[2]["ciphertext_fingerprint"]
            ),
            "all_checks_matched": all(s["matches_expected"] for s in steps),
            "tls_distinction": (
                "This is application-level replay protection for individual "
                "messages. Inside one TLS 1.3 connection, records are already "
                "protected by implicit per-record sequence numbers; a replayed "
                "or reordered record fails decryption and breaks the "
                "connection. TLS does not stop an application message from "
                "being re-sent in a new connection, and TLS 1.3 0-RTT early "
                "data can be replayed. This experiment did not run TLS."
            ),
            "limitations": (
                "Receiver state exists only for this request. A real system "
                "must persist the highest accepted sequence per sender and "
                "keep sender and receiver clocks loosely synchronised."
            ),
        }

    # ─────────────────────────────────────────────────────────────────────────
    # Nonce reuse
    # ─────────────────────────────────────────────────────────────────────────

    NONCE_PAIRS = {
        "payments": (
            "PAY-0042 transfer INR 50000 to ACC-7781",
            "PAY-0043 transfer INR 99000 to ACC-1204",
        ),
        "telemetry": (
            "SENSOR-7 reading: valve pressure 4.2 bar",
            "SENSOR-7 reading: door code accepted OK",
        ),
    }

    @classmethod
    def nonce_reuse_demo(cls, pair_id: str) -> dict:
        """
        EDUCATIONAL DEMO ONLY. Intentionally encrypts two synthetic messages
        with the same throwaway key and the same nonce to show the two-time
        pad failure. It must not be called from any production code path.
        """
        if pair_id not in cls.NONCE_PAIRS:
            raise ValueError("Unknown synthetic message pair.")

        text_a, text_b = cls.NONCE_PAIRS[pair_id]
        pt_a, pt_b = text_a.encode(), text_b.encode()

        key = AESGCM.generate_key(bit_length=256)
        aead = AESGCM(key)
        key_ref = uuid4().hex[:12]  # opaque reference, not derived from the key
        nonce = os.urandom(NONCE_BYTES)

        ledger = NonceLedger()

        # Unsafe path: the ledger only observes, encryption proceeds.
        ledger.observe(key_ref, nonce)
        ct_a = aead.encrypt(nonce, pt_a, None)
        reuse_detected = ledger.observe(key_ref, nonce)
        ct_b = aead.encrypt(nonce, pt_b, None)

        body_a, body_b = ct_a[:-TAG_BYTES], ct_b[:-TAG_BYTES]
        xor_ct = _xor(body_a, body_b)
        xor_pt = _xor(pt_a, pt_b)
        xor_relation = hmac.compare_digest(xor_ct, xor_pt)

        # Known-plaintext recovery: an observer who knows message A
        # recovers message B without the key.
        recovered_b = _xor(xor_ct, pt_a)
        recovery_verified = hmac.compare_digest(recovered_b, pt_b[: len(recovered_b)])

        # Safe path 1: the ledger in enforcing mode refuses the reuse.
        enforcing = NonceLedger(enforce=True)
        enforcing.observe(key_ref, nonce)
        try:
            enforcing.observe(key_ref, nonce)
            enforced_block = False
        except NonceReuseError:
            enforced_block = True

        # Safe path 2: a fresh nonce breaks the XOR relation.
        fresh_nonce = os.urandom(NONCE_BYTES)
        ct_b_fresh = aead.encrypt(fresh_nonce, pt_b, None)
        fresh_relation = hmac.compare_digest(
            _xor(body_a, ct_b_fresh[:-TAG_BYTES]), xor_pt
        )

        return {
            "experiment": "nonce_reuse",
            "algorithm": "AES-256-GCM",
            "pair_id": pair_id,
            "plaintext_a": text_a,
            "plaintext_b": text_b,
            "synthetic_data": True,
            "nonce_base64": _b64(nonce),
            "ciphertext_a_base64": _b64(ct_a),
            "ciphertext_b_base64": _b64(ct_b),
            "compared_bytes": len(xor_ct),
            "xor_of_ciphertexts_hex": xor_ct.hex(),
            "xor_of_plaintexts_hex": xor_pt.hex(),
            "xor_relation_verified": xor_relation,
            "known_plaintext_recovery_verified": recovery_verified,
            "recovered_plaintext_b": recovered_b.decode("utf-8", errors="replace"),
            "ledger_detected_reuse": reuse_detected,
            "enforcing_ledger_blocked_reuse": enforced_block,
            "fresh_nonce_breaks_relation": not fresh_relation,
            "all_checks_matched": (
                xor_relation
                and recovery_verified
                and reuse_detected
                and enforced_block
                and not fresh_relation
            ),
            "authenticity_note": (
                "Nonce reuse in GCM also exposes the authentication subkey "
                "to algebraic attacks, which can allow tag forgery. That "
                "consequence is explained here but was not demonstrated."
            ),
            "limitations": (
                "The ledger is an application-level control scoped to this "
                "request. Random 96-bit nonces make a collision unlikely but "
                "not impossible; NIST SP 800-38D limits random-nonce use to "
                "2^32 encryptions per key."
            ),
        }

    # ─────────────────────────────────────────────────────────────────────────
    # Tampering
    # ─────────────────────────────────────────────────────────────────────────

    TAMPER_MESSAGE = "Synthetic transfer INR 50000 to ACC-7781"
    TAMPER_AAD = b"QuantumVault-AI-Lab-v1"
    TAMPER_TARGETS = ("ciphertext", "tag", "nonce", "aad")

    @classmethod
    def tamper_region_sizes(cls) -> dict:
        return {
            "ciphertext": len(cls.TAMPER_MESSAGE.encode()),
            "tag": TAG_BYTES,
            "nonce": NONCE_BYTES,
            "aad": len(cls.TAMPER_AAD),
        }

    @classmethod
    def tamper_demo(cls, target: str, byte_index: int) -> dict:
        """Flip one bit of the chosen region, then attempt real decryption."""
        sizes = cls.tamper_region_sizes()
        if target not in sizes:
            raise ValueError("Unknown tamper target.")
        if not 0 <= byte_index < sizes[target]:
            raise ValueError(
                f"byte_index must be between 0 and {sizes[target] - 1} for {target}."
            )

        key = AESGCM.generate_key(bit_length=256)
        aead = AESGCM(key)
        nonce = os.urandom(NONCE_BYTES)
        message = cls.TAMPER_MESSAGE.encode()
        sealed = aead.encrypt(nonce, message, cls.TAMPER_AAD)
        body, tag = sealed[:-TAG_BYTES], sealed[-TAG_BYTES:]

        original_ok = hmac.compare_digest(
            aead.decrypt(nonce, sealed, cls.TAMPER_AAD), message
        )

        parts = {
            "ciphertext": bytearray(body),
            "tag": bytearray(tag),
            "nonce": bytearray(nonce),
            "aad": bytearray(cls.TAMPER_AAD),
        }
        original_byte = parts[target][byte_index]
        parts[target][byte_index] ^= 0x01
        tampered_byte = parts[target][byte_index]

        try:
            aead.decrypt(
                bytes(parts["nonce"]),
                bytes(parts["ciphertext"]) + bytes(parts["tag"]),
                bytes(parts["aad"]),
            )
            detected = False
        except InvalidTag:
            detected = True

        return {
            "experiment": "tampering",
            "algorithm": "AES-256-GCM",
            "message": cls.TAMPER_MESSAGE,
            "synthetic_data": True,
            "target": target,
            "byte_index": byte_index,
            "region_size_bytes": sizes[target],
            "region_sizes_bytes": sizes,
            "bit_flipped": 0,
            "original_byte_hex": f"{original_byte:02x}",
            "tampered_byte_hex": f"{tampered_byte:02x}",
            "untampered_decryption_verified": original_ok,
            "tampering_detected": detected,
            "plaintext_returned": False,
            "error": "InvalidTag: authentication tag mismatch" if detected else None,
            "all_checks_matched": original_ok and detected,
        }


class NonceReuseError(Exception):
    """Raised by an enforcing NonceLedger when a nonce repeats under a key."""


class NonceLedger:
    """Records (key reference, nonce) pairs and detects repeats."""

    def __init__(self, enforce: bool = False):
        self.enforce = enforce
        self._seen = set()

    def observe(self, key_ref: str, nonce: bytes) -> bool:
        """Return True if this nonce was already used with this key."""
        entry = (key_ref, bytes(nonce))
        if entry in self._seen:
            if self.enforce:
                raise NonceReuseError("Nonce reuse blocked.")
            return True
        self._seen.add(entry)
        return False
