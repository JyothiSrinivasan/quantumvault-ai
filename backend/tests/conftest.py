"""
Shared pytest fixtures.

Step 35A: the TLS engine probes OpenSSL's capabilities (a subprocess) the
first time an experiment or migration runs. Unit tests must not depend on
the machine's OpenSSL, so by default the probe result is a fully capable
environment. Tests of the UNSUPPORTED behaviour set their own value.
"""

import pytest

from app.services.tls_engine import TLSEngine


FULL_CAPABILITIES = {
    "executable": "test-openssl",
    "available": True,
    "version": "3.5.0",
    "tls13": True,
    "mlkem768": True,
    "x25519mlkem768": True,
    "mldsa65": True,
}


@pytest.fixture(autouse=True)
def _tls_lab_capabilities_supported():
    previous = TLSEngine._capabilities
    TLSEngine._capabilities = dict(FULL_CAPABILITIES)
    try:
        yield
    finally:
        TLSEngine._capabilities = previous
