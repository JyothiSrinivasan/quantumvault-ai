"""
Step 30A - controlled security experiments (replay, nonce reuse, tampering).

Run from the backend directory:
    python -m pytest tests/test_security_experiments.py -v

No network, no database: the audit service is replaced by a mock.
"""

import asyncio
import base64
import json
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.routers import security_lab
from app.security.guardrails import Guardrails
from app.services.security_experiments import (
    NonceLedger,
    NonceReuseError,
    ReplayGuard,
    SecurityExperiments,
)


def run(coro):
    return asyncio.run(coro)


def mock_audit():
    service = AsyncMock()
    service.record = AsyncMock(return_value=str(uuid4()))
    return service


FORBIDDEN_WORDS = ("private_key", "shared_secret", "derived_key", "keystream", "raw_key")


def assert_no_key_material(result):
    assert Guardrails.find_sensitive_fields(result) == []
    text = json.dumps(result).lower()
    for word in FORBIDDEN_WORDS:
        assert word not in text
    assert "-----begin" not in text


# ── Replay protection ────────────────────────────────────────────────────────

class TestReplayProtection:

    def test_every_step_matches_the_expected_decision(self):
        result = SecurityExperiments.replay_protection_demo()
        assert result["all_checks_matched"] is True
        assert [s["decision"] for s in result["steps"]] == [
            "ACCEPTED",
            "ACCEPTED",
            "REJECTED_DUPLICATE",
            "ACCEPTED_NO_REPLAY_CHECK",
            "REJECTED_AUTHENTICATION",
            "ACCEPTED",
            "REJECTED_STALE",
        ]

    def test_replayed_copy_is_authentic_but_rejected(self):
        steps = SecurityExperiments.replay_protection_demo()["steps"]
        replay = steps[2]
        assert replay["aead_valid"] is True
        assert replay["accepted"] is False
        # Byte-identical to the original message 2.
        assert replay["ciphertext_fingerprint"] == steps[1]["ciphertext_fingerprint"]

    def test_receiver_without_guard_accepts_the_replay(self):
        step = SecurityExperiments.replay_protection_demo()["steps"][3]
        assert step["replay_guard_enabled"] is False
        assert step["accepted"] is True

    def test_forged_sequence_fails_aead(self):
        step = SecurityExperiments.replay_protection_demo()["steps"][4]
        assert step["sequence"] == 99
        assert step["aead_valid"] is False
        assert step["decision"] == "REJECTED_AUTHENTICATION"

    def test_stale_message_is_authentic_but_outside_window(self):
        step = SecurityExperiments.replay_protection_demo()["steps"][6]
        assert step["aead_valid"] is True
        assert step["message_age_s"] > SecurityExperiments.REPLAY_WINDOW_SECONDS

    def test_distinguishes_application_layer_from_tls(self):
        result = SecurityExperiments.replay_protection_demo()
        assert result["layer"] == "APPLICATION_MESSAGE"
        assert "did not run TLS" in result["tls_distinction"]
        assert "0-RTT" in result["tls_distinction"]

    def test_guard_unit_behaviour(self):
        guard = ReplayGuard(30)
        h1 = {"sender": "a", "seq": 1, "sent_at": 100}
        assert guard.check(h1, 100) == (True, "ACCEPTED")
        guard.commit(h1)
        assert guard.check(h1, 101) == (False, "REJECTED_DUPLICATE")
        assert guard.check({"sender": "a", "seq": 2, "sent_at": 50}, 100) == (False, "REJECTED_STALE")
        # Future-dated beyond the window is also rejected.
        assert guard.check({"sender": "a", "seq": 3, "sent_at": 200}, 100) == (False, "REJECTED_STALE")
        # Separate senders have separate counters.
        assert guard.check({"sender": "b", "seq": 1, "sent_at": 100}, 100)[0] is True

    def test_no_key_material(self):
        assert_no_key_material(SecurityExperiments.replay_protection_demo())


# ── Nonce reuse ──────────────────────────────────────────────────────────────

class TestNonceReuse:

    @pytest.mark.parametrize("pair_id", sorted(SecurityExperiments.NONCE_PAIRS))
    def test_all_checks(self, pair_id):
        result = SecurityExperiments.nonce_reuse_demo(pair_id)
        assert result["all_checks_matched"] is True
        assert result["xor_relation_verified"] is True
        assert result["known_plaintext_recovery_verified"] is True
        assert result["ledger_detected_reuse"] is True
        assert result["enforcing_ledger_blocked_reuse"] is True
        assert result["fresh_nonce_breaks_relation"] is True

    def test_xor_values_are_consistent_with_returned_ciphertexts(self):
        result = SecurityExperiments.nonce_reuse_demo("payments")
        a = base64.b64decode(result["ciphertext_a_base64"])[:-16]
        b = base64.b64decode(result["ciphertext_b_base64"])[:-16]
        n = result["compared_bytes"]
        xor = bytes(x ^ y for x, y in zip(a[:n], b[:n]))
        assert xor.hex() == result["xor_of_ciphertexts_hex"]
        assert result["xor_of_ciphertexts_hex"] == result["xor_of_plaintexts_hex"]

    def test_recovered_text_equals_message_b(self):
        result = SecurityExperiments.nonce_reuse_demo("telemetry")
        assert result["plaintext_b"].startswith(result["recovered_plaintext_b"])

    def test_authenticity_consequence_is_not_claimed_as_demonstrated(self):
        result = SecurityExperiments.nonce_reuse_demo("payments")
        assert "not demonstrated" in result["authenticity_note"]

    def test_unknown_pair_rejected(self):
        with pytest.raises(ValueError):
            SecurityExperiments.nonce_reuse_demo("real_customer_data")

    def test_ledger(self):
        ledger = NonceLedger()
        assert ledger.observe("k1", b"\x00" * 12) is False
        assert ledger.observe("k1", b"\x00" * 12) is True
        assert ledger.observe("k2", b"\x00" * 12) is False  # different key
        enforcing = NonceLedger(enforce=True)
        enforcing.observe("k1", b"\x01" * 12)
        with pytest.raises(NonceReuseError):
            enforcing.observe("k1", b"\x01" * 12)

    def test_no_key_material(self):
        assert_no_key_material(SecurityExperiments.nonce_reuse_demo("payments"))


# ── Tampering ────────────────────────────────────────────────────────────────

class TestTampering:

    @pytest.mark.parametrize("target", SecurityExperiments.TAMPER_TARGETS)
    def test_every_region_and_boundary_is_detected(self, target):
        size = SecurityExperiments.tamper_region_sizes()[target]
        for index in {0, size // 2, size - 1}:
            result = SecurityExperiments.tamper_demo(target, index)
            assert result["untampered_decryption_verified"] is True
            assert result["tampering_detected"] is True
            assert result["plaintext_returned"] is False
            assert result["original_byte_hex"] != result["tampered_byte_hex"]
            assert result["all_checks_matched"] is True

    def test_out_of_range_index_rejected(self):
        size = SecurityExperiments.tamper_region_sizes()["tag"]
        with pytest.raises(ValueError):
            SecurityExperiments.tamper_demo("tag", size)
        with pytest.raises(ValueError):
            SecurityExperiments.tamper_demo("tag", -1)

    def test_unknown_target_rejected(self):
        with pytest.raises(ValueError):
            SecurityExperiments.tamper_demo("key", 0)

    def test_result_contains_no_plaintext_from_failed_decryption(self):
        result = SecurityExperiments.tamper_demo("ciphertext", 3)
        assert "recovered" not in json.dumps(result)
        assert_no_key_material(result)


# ── Router ───────────────────────────────────────────────────────────────────

class TestRouter:

    def test_replay_endpoint_records_audit_without_ciphertexts(self):
        audit = mock_audit()
        with patch.object(security_lab.audit_module, "audit_service", audit):
            body = run(security_lab.replay_demo())
        assert body["status"] == "SUCCESS"
        assert body["mode"] == "LIVE_LOCAL_SECURITY_EXPERIMENT"
        kwargs = audit.record.await_args.kwargs
        assert kwargs["event_type"] == "CRYPTO_SECURITY_EXPERIMENT"
        assert kwargs["outcome"] == "SUCCESS"
        assert "fingerprint" not in json.dumps(kwargs["details"])
        assert body["audit_log_id"] == audit.record.return_value

    def test_nonce_endpoint(self):
        audit = mock_audit()
        with patch.object(security_lab.audit_module, "audit_service", audit):
            body = run(security_lab.nonce_reuse_demo(security_lab.NonceReuseRequest(pair_id="telemetry")))
        assert body["status"] == "SUCCESS"
        details = audit.record.await_args.kwargs["details"]
        assert "ciphertext_a_base64" not in details
        assert details["experiment"] == "nonce_reuse"

    def test_tamper_endpoint_maps_range_error_to_422(self):
        audit = mock_audit()
        with patch.object(security_lab.audit_module, "audit_service", audit):
            with pytest.raises(HTTPException) as exc:
                run(security_lab.tamper_demo(security_lab.TamperRequest(target="nonce", byte_index=12)))
        assert exc.value.status_code == 422
        audit.record.assert_not_awaited()

    def test_missing_audit_service_is_503(self):
        with patch.object(security_lab.audit_module, "audit_service", None):
            with pytest.raises(HTTPException) as exc:
                run(security_lab.replay_demo())
        assert exc.value.status_code == 503

    def test_request_models_reject_unknown_fields_and_types(self):
        with pytest.raises(ValidationError):
            security_lab.TamperRequest(target="ciphertext", byte_index="3")
        with pytest.raises(ValidationError):
            security_lab.TamperRequest(target="key", byte_index=0)
        with pytest.raises(ValidationError):
            security_lab.NonceReuseRequest(pair_id="payments", plaintext_a="x")
