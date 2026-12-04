
"""QuantumVault AI - Controlled TLS security laboratory."""
import tempfile
import os
import re
import socket
import subprocess
import threading
import time

from pathlib import Path
from datetime import datetime, timezone
from time import perf_counter_ns


from app.services import openssl_capabilities as ossl


class TLSUnsupportedError(RuntimeError):
    """The environment cannot run this experiment (for example OpenSSL < 3.5).
    Reported as UNSUPPORTED, never as a security rejection. The message is
    always one of openssl_capabilities.SAFE_MESSAGES."""


class TLSEngine:

    # Step 35A: portable discovery (QUANTUMVAULT_OPENSSL, then Git for
    # Windows' openssl.exe on Windows, then `openssl` on PATH).
    OPENSSL = ossl.discover_openssl()

    # Step 35A: lab certificate directories can be moved (container: /tmp),
    # defaults unchanged for local development.
    LAB_DIR = Path(
        os.environ.get("QUANTUMVAULT_TLS_LAB_DIR")
        or Path(__file__).resolve().parents[2] / "tls_lab"
    )
    PKI_DIR = Path(
        os.environ.get("QUANTUMVAULT_PKI_LAB_DIR")
        or Path(__file__).resolve().parents[2] / "pki_lab"
    )

    _capabilities = None
    _capabilities_lock = threading.Lock()

    AUTHENTICATION_PROFILES = {
        "rsa": {
            "label": "RSA-2048",
            "directory": LAB_DIR,
            "signature_algorithm": "rsa_pss_rsae_sha256",
            "incompatible_signature": "mldsa65",
            "authentication_type": "CLASSICAL",
        },
        "ecdsa_p256": {
            "label": "ECDSA P-256",
            "directory": PKI_DIR / "ecdsa_p256",
            "signature_algorithm": "ecdsa_secp256r1_sha256",
            "incompatible_signature": "rsa_pss_rsae_sha256",
            "authentication_type": "CLASSICAL",
        },
        "mldsa65": {
            "label": "ML-DSA-65",
            "directory": PKI_DIR / "mldsa65",
            "signature_algorithm": "mldsa65",
            "incompatible_signature": "rsa_pss_rsae_sha256",
            "authentication_type": "POST_QUANTUM",
        },
    }

    HOST = "127.0.0.1"

    TIMEOUT = 10

    LOCK = threading.Lock()

    EXPERIMENTS = {
        "classical": {
            "server_group": "X25519",
            "client_group": "X25519",
            "expected_hostname": "localhost",
            "trusted_ca": True,
            "expected_outcome": "CONNECTED",
        },
        "hybrid": {
            "server_group": "X25519MLKEM768",
            "client_group": "X25519MLKEM768",
            "expected_hostname": "localhost",
            "trusted_ca": True,
            "expected_outcome": "CONNECTED",
        },
        "hostname_mismatch": {
            "server_group": "X25519MLKEM768",
            "client_group": "X25519MLKEM768",
            "expected_hostname": "fake-bank.local",
            "trusted_ca": True,
            "expected_outcome": "HOSTNAME_MISMATCH",
        },
        "untrusted_ca": {
            "server_group": "X25519MLKEM768",
            "client_group": "X25519MLKEM768",
            "expected_hostname": "localhost",
            "trusted_ca": False,
            "expected_outcome": "UNTRUSTED_CA",
        },
        "group_mismatch": {
            "server_group": "X25519MLKEM768",
            "client_group": "X25519",
            "expected_hostname": "localhost",
            "trusted_ca": True,
            "expected_outcome": "GROUP_MISMATCH",
        },
        "signature_mismatch": {
            "server_group": "X25519MLKEM768",
            "client_group": "X25519MLKEM768",
            "expected_hostname": "localhost",
            "trusted_ca": True,
            "expected_outcome": "SIGNATURE_MISMATCH",
        },
    }

    @classmethod
    def capabilities(cls, refresh=False):
        """Cached OpenSSL capability probe (three short read-only commands)."""
        with cls._capabilities_lock:
            if refresh or cls._capabilities is None:
                result = ossl.probe(cls.OPENSSL)
                # Only conclusive results are cached. A failed or partial
                # probe (timeout, transient OS error, missing executable,
                # a 3.5+ build whose algorithm list did not answer) is
                # re-checked, so one slow moment cannot label every later
                # experiment UNSUPPORTED until a restart.
                if not ossl.is_conclusive(result):
                    return result
                cls._capabilities = result
            return cls._capabilities

    @classmethod
    def unsupported_reason(cls, experiment_id, authentication="rsa"):
        """Fixed reason why this experiment cannot run here, or None."""
        experiment = cls.EXPERIMENTS[experiment_id]
        groups = (experiment["server_group"] + experiment["client_group"]).upper()
        return ossl.requirement_gap(
            cls.capabilities(),
            needs_hybrid="MLKEM" in groups,
            needs_mldsa=authentication == "mldsa65",
        )

    @classmethod
    def validate_environment(cls, authentication="rsa"):

        if authentication not in cls.AUTHENTICATION_PROFILES:
            raise ValueError(
                "Unsupported authentication profile."
            )

        if not cls.OPENSSL or not Path(cls.OPENSSL).is_file():
            raise RuntimeError(
                "OpenSSL executable unavailable."
            )

        profile = cls.AUTHENTICATION_PROFILES[
            authentication
        ]

        lab_dir = profile["directory"]

        for filename in (
            "ca.crt",
            "server.crt",
            "server.key",
        ):

            if not (lab_dir / filename).is_file():
                raise RuntimeError(
                    "TLS laboratory certificate files unavailable."
                )

        return lab_dir

    @classmethod
    def allocate_port(cls):

        with socket.socket(
            socket.AF_INET, socket.SOCK_STREAM
        ) as sock:

            sock.bind((cls.HOST, 0))
            return sock.getsockname()[1]

    @classmethod
    def wait_for_server(cls, process, port):

        deadline = time.monotonic() + 5

        while time.monotonic() < deadline:

            if process.poll() is not None:
                raise RuntimeError("TLS server exited unexpectedly.")

            try:
                with socket.create_connection(
                    (cls.HOST, port),
                    timeout=0.2,
                ):
                    return

            except OSError:
                time.sleep(0.1)

        raise RuntimeError("TLS server startup timed out.")

    @staticmethod
    def extract_field(pattern, output):

        match = re.search(
            pattern,
            output,
            flags=re.IGNORECASE | re.MULTILINE,
        )

        return match.group(1).strip() if match else None

    @classmethod
    def extract_evidence(cls, output):

        group = cls.extract_field(
            r"^Negotiated TLS1\.3 group:\s*(\S+)",
            output,
        )

        if not group:

            group = cls.extract_field(
                r"^Peer Temp Key:\s*([^,\r\n]+)",
                output,
            )

        protocol = cls.extract_field(
            r"^Protocol version:\s*(\S+)",
            output,
        )

        cipher = cls.extract_field(
            r"^Ciphersuite:\s*(\S+)",
            output,
        )

        signature = cls.extract_field(
            r"^Signature type:\s*(\S+)",
            output,
        )

        peername = cls.extract_field(
            r"^Verified peername:\s*([^\r\n]+)",
            output,
        )

        http_status = cls.extract_field(
            r"^HTTP/\d\.\d\s+(\d{3})",
            output,
        )

        certificate_verified = bool(
            re.search(
                r"^Verification:\s*OK\s*$",
                output,
                flags=re.IGNORECASE | re.MULTILINE,
            )
        )

        return {
            "protocol": protocol,
            "negotiated_group": group,
            "cipher_suite": cipher,
            "signature_algorithm": signature,
            "verified_peername": peername,
            "certificate_verified": certificate_verified,
            "http_status": (
                int(http_status) if http_status else None
            ),
        }

    @staticmethod
    def extract_server_diagnostics(output):

        text = output.lower()

        findings = []

        if (
            "no suitable signature algorithm" in text
            or "no shared signature algorithms" in text
        ):
            findings.append(
                "NO_COMPATIBLE_SIGNATURE"
            )

        if (
            "no suitable key share" in text
            or "no shared groups" in text
        ):
            findings.append(
                "NO_COMPATIBLE_KEY_SHARE"
            )

        return findings

    @classmethod
    def classify_outcome(
        cls,
        output,
        return_code,
        evidence,
        experiment,
        expected_signature="rsa_pss_rsae_sha256",
        server_diagnostics=None,
    ):

        text = output.lower()

        diagnostics = server_diagnostics or []

        if return_code != 0:

            if "hostname mismatch" in text:
                return "HOSTNAME_MISMATCH"

            if (
                "unable to get local issuer certificate" in text
                or
                "unable to verify the first certificate" in text
            ):
                return "UNTRUSTED_CA"

            if (
                "NO_COMPATIBLE_SIGNATURE"
                in diagnostics
            ):
                return "SIGNATURE_MISMATCH"

            if (
                "NO_COMPATIBLE_KEY_SHARE"
                in diagnostics
            ):
                return "GROUP_MISMATCH"

            return "UNEXPECTED_FAILURE"

        negotiated_group = (
            evidence["negotiated_group"] or ""
        ).lower()

        expected_group = experiment["server_group"].lower()

        negotiated_signature = (
            evidence["signature_algorithm"] or ""
        ).lower()

        verified = (
            evidence["protocol"] == "TLSv1.3"
            and negotiated_group == expected_group
            and negotiated_signature
            == expected_signature.lower()
            and evidence["cipher_suite"]
            == "TLS_AES_256_GCM_SHA384"
            and evidence["certificate_verified"]
            and evidence["verified_peername"]
            == experiment["expected_hostname"]
            and evidence["http_status"] == 200
        )

        if verified:
            return "CONNECTED"

        return "EVIDENCE_VERIFICATION_FAILED"

    @classmethod
    def run(cls, experiment_id, authentication="rsa"):

        if experiment_id not in cls.EXPERIMENTS:
            raise ValueError("Unsupported TLS experiment.")

        if not cls.LOCK.acquire(blocking=False):
            raise RuntimeError("TLS laboratory is busy.")

        server = None
        server_error_log = None

        try:

            # Step 35A: an environment that cannot run this experiment
            # (e.g. OpenSSL < 3.5 for a hybrid group mismatch) must not be
            # executed and then misread as the expected rejection.
            reason = cls.unsupported_reason(
                experiment_id,
                authentication,
            )

            if reason:
                raise TLSUnsupportedError(reason)

            lab_dir = cls.validate_environment(
                authentication
            )

            profile = cls.AUTHENTICATION_PROFILES[
                authentication
            ]

            experiment = cls.EXPERIMENTS[
                experiment_id
            ]

            server_signature = profile[
                "signature_algorithm"
            ]

            client_signature = (
                profile["incompatible_signature"]
                if experiment_id == "signature_mismatch"
                else server_signature
            )

            port = cls.allocate_port()

            server_command = [
                cls.OPENSSL,
                "s_server",
                "-accept",
                f"{cls.HOST}:{port}",
                "-cert",
                "server.crt",
                "-key",
                "server.key",
                "-tls1_3",
                "-groups",
                experiment["server_group"],
                "-sigalgs",
                server_signature,
                "-ciphersuites",
                "TLS_AES_256_GCM_SHA384",
                "-www",
                "-num_tickets",
                "0",
            ]

            server_error_log = tempfile.TemporaryFile(
                mode="w+b"
            )

            server = subprocess.Popen(
                server_command,
                cwd=lab_dir,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=server_error_log,
                shell=False,
            )

            cls.wait_for_server(server, port)

            client_command = [
                cls.OPENSSL,
                "s_client",
                "-connect",
                f"{cls.HOST}:{port}",
                "-servername",
                "localhost",
                "-tls1_3",
                "-groups",
                experiment["client_group"],
                "-sigalgs",
                client_signature,
                "-ciphersuites",
                "TLS_AES_256_GCM_SHA384",
                "-verify_hostname",
                experiment["expected_hostname"],
                "-verify_return_error",
                "-brief",
                "-ign_eof",
            ]

            if experiment["trusted_ca"]:

                client_command.extend([
                    "-CAfile",
                    "ca.crt",
                    "-no-CApath",
                    "-no-CAstore",
                ])

            else:

                client_command.extend([
                    "-no-CAfile",
                    "-no-CApath",
                    "-no-CAstore",
                ])

            request = (
                b"GET / HTTP/1.0\r\n"
                b"Host: localhost\r\n"
                b"Connection: close\r\n\r\n"
            )

            start = perf_counter_ns()

            completed = subprocess.run(
                client_command,
                input=request,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                cwd=lab_dir,
                timeout=cls.TIMEOUT,
                shell=False,
            )

            elapsed_ms = (
                perf_counter_ns() - start
            ) / 1_000_000

            output = (
                completed.stderr + b"\n" + completed.stdout
            ).decode("utf-8", errors="replace")

            evidence = cls.extract_evidence(output)

            server_diagnostics = []

            if server_error_log is not None:

                server_error_log.seek(0)

                server_output = server_error_log.read(
                    65536
                ).decode(
                    "utf-8",
                    errors="replace",
                )

                server_diagnostics = (
                    cls.extract_server_diagnostics(
                        server_output
                    )
                )

            

            actual_outcome = cls.classify_outcome(
                output,
                completed.returncode,
                evidence,
                experiment,
                server_signature,
                server_diagnostics,
            )

            passed = (
                actual_outcome
                == experiment["expected_outcome"]
            )

            return {
                "status": "SUCCESS" if passed else "FAILURE",
                "mode": "LIVE_LOCAL_TLS_EXPERIMENT",
                "experiment": experiment_id,
                "authentication_profile": authentication,

                "authentication_algorithm": profile[
                    "label"
                ],

                "configured_authentication_type": profile[
                    "authentication_type"
                ],

                "server_signature_algorithm": (
                    server_signature
                ),

                "client_signature_algorithm": (
                    client_signature
                ),

                "certificate_sizes_bytes": {
                    "root_ca_pem": (
                        lab_dir / "ca.crt"
                    ).stat().st_size,

                    "server_certificate_pem": (
                        lab_dir / "server.crt"
                    ).stat().st_size,
                },
                "test_passed": passed,
                "expected_outcome": experiment[
                    "expected_outcome"
                ],
                "actual_outcome": actual_outcome,
                "server_group": experiment["server_group"],
                "client_group": experiment["client_group"],
                "expected_hostname": experiment[
                    "expected_hostname"
                ],
                "trusted_ca_configured": experiment[
                    "trusted_ca"
                ],
                "exit_code": completed.returncode,
                "connection_execution_ms": round(
                    elapsed_ms, 6
                ),
                "evidence": evidence,
                "server_diagnostics": (
                    server_diagnostics
                ),
                "created_at": datetime.now(
                    timezone.utc
                ).isoformat(),
                "measurement_note": (
                    "Real local OpenSSL client execution time. "
                    "Includes process startup, TLS connection "
                    "and application exchange. "
                    "Not isolated handshake latency."
                ),
                "security_note": (
                    "Configured certificate profile: ML-DSA-65 "
                    "(a post-quantum signature algorithm). "
                    "The observed evidence is the handshake "
                    "signature type reported by OpenSSL; the "
                    "certificate chain's signature algorithms "
                    "are not separately recorded. "
                    if authentication == "mldsa65"
                    else
                    "The configured authentication "
                    "algorithm remains classical, even when "
                    "key establishment is hybrid. "
                ) + (
                    "Authentication must be confirmed "
                    "using negotiated TLS evidence. "
                    "Only approved evidence fields "
                    "are returned."
                ),
            }

        except subprocess.TimeoutExpired:

            raise RuntimeError(
                "TLS experiment execution timed out."
            ) from None

        finally:

            try:

                if server is not None:

                    if server.poll() is None:

                        server.terminate()

                        try:
                            server.wait(timeout=3)

                        except subprocess.TimeoutExpired:
                            server.kill()
                            server.wait(timeout=3)

            finally:

                try:

                    if server_error_log is not None:
                        server_error_log.close()

                finally:

                    cls.LOCK.release()
