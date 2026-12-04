"""
QuantumVault AI - Step 35A portable OpenSSL discovery and capability probe.

Discovery order (first match wins):
  1. QUANTUMVAULT_OPENSSL (explicit path; validated by the probe);
  2. on Windows, Git for Windows' openssl.exe (the existing local setup);
  3. `openssl` on PATH (Linux container: /usr/bin/openssl).

The probe runs three read-only commands once (`version`,
`list -kem-algorithms`, `list -signature-algorithms`) with a timeout and
reports what the executable can actually do. The TLS laboratory uses it so
that an environment that cannot run an experiment is reported as
UNSUPPORTED, never as a security rejection (Req 5.5, 16.7).

Command-line check (used by the Docker build and container start):
    python -m app.services.openssl_capabilities --require-pqc
"""

import json
import os
import re
import shutil
import subprocess
import sys


WINDOWS_GIT_OPENSSL = r"C:\Program Files\Git\usr\bin\openssl.exe"

MIN_PQC_VERSION = (3, 5, 0)
MIN_TLS13_VERSION = (1, 1, 1)
PROBE_TIMEOUT_SECONDS = 5

UNAVAILABLE = "OpenSSL executable unavailable."
NO_TLS13 = "The TLS laboratory requires OpenSSL with TLS 1.3 support."
NO_HYBRID = (
    "This experiment requires OpenSSL 3.5 or newer with ML-KEM-768 "
    "(X25519MLKEM768). It is unsupported on this server."
)
NO_MLDSA = (
    "This authentication profile requires OpenSSL 3.5 or newer with ML-DSA-65. "
    "It is unsupported on this server."
)

# Every message the laboratory may show to visitors (fixed strings only).
SAFE_MESSAGES = frozenset({UNAVAILABLE, NO_TLS13, NO_HYBRID, NO_MLDSA})

_VERSION_RE = re.compile(r"\bOpenSSL\s+(\d+)\.(\d+)\.(\d+)")


def discover_openssl(env=None, platform=None, is_file=os.path.isfile, which=shutil.which):
    """Return the OpenSSL executable path to use, or "" if none is found."""
    env = os.environ if env is None else env
    platform = sys.platform if platform is None else platform

    configured = (env.get("QUANTUMVAULT_OPENSSL") or "").strip()
    if configured:
        return configured
    if platform.startswith("win") and is_file(WINDOWS_GIT_OPENSSL):
        return WINDOWS_GIT_OPENSSL
    return which("openssl") or ""


def parse_version(text):
    """(major, minor, patch) from `openssl version` output, else None
    (LibreSSL and unreadable output are not accepted)."""
    match = _VERSION_RE.search(text or "")
    return tuple(int(part) for part in match.groups()) if match else None


def _normalised(text):
    return re.sub(r"[^a-z0-9]", "", (text or "").lower())


def evaluate(version_text, kem_text, signature_text, executable=""):
    version = parse_version(version_text)
    available = version is not None
    pqc_version = available and version >= MIN_PQC_VERSION
    kems = _normalised(kem_text)
    signatures = _normalised(signature_text)
    mlkem768 = bool(pqc_version and "mlkem768" in kems)
    return {
        "executable": executable,
        "available": available,
        "version": ".".join(str(part) for part in version) if version else None,
        "tls13": bool(available and version >= MIN_TLS13_VERSION),
        "mlkem768": mlkem768,
        # OpenSSL 3.5 enables the X25519MLKEM768 TLS group in its default
        # provider whenever ML-KEM-768 is present; the live hybrid
        # experiment is the evidence that it actually negotiates.
        "x25519mlkem768": mlkem768,
        "mldsa65": bool(pqc_version and "mldsa65" in signatures),
    }


def probe(executable, run=subprocess.run, is_file=os.path.isfile, timeout=PROBE_TIMEOUT_SECONDS):
    """Run the read-only capability commands. Never raises."""
    if not executable or not is_file(executable):
        return evaluate("", "", "", executable or "")

    def output(*args):
        try:
            completed = run(
                [executable, *args],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=timeout,
                shell=False,
            )
        except (OSError, subprocess.SubprocessError, ValueError):
            return ""
        if completed.returncode != 0:
            return ""
        data = completed.stdout
        return data.decode("utf-8", errors="replace") if isinstance(data, bytes) else str(data or "")

    return evaluate(
        output("version"),
        output("list", "-kem-algorithms"),
        output("list", "-signature-algorithms"),
        executable,
    )


def is_conclusive(capabilities):
    """True when a probe result is safe to cache: the executable answered,
    and either it is older than 3.5 (no PQC possible) or both PQC algorithm
    lists confirmed support. A 3.5+ result with missing algorithms may come
    from a timed-out `list` command, so it is re-checked instead of cached."""
    if not capabilities.get("available"):
        return False
    version = parse_version(f"OpenSSL {capabilities.get('version') or ''}")
    if version is None:
        return False
    if version < MIN_PQC_VERSION:
        return True
    return bool(capabilities.get("mlkem768") and capabilities.get("mldsa65"))


def requirement_gap(capabilities, needs_hybrid=False, needs_mldsa=False):
    """Fixed reason why an experiment cannot run here, or None."""
    if not capabilities.get("available"):
        return UNAVAILABLE
    if not capabilities.get("tls13"):
        return NO_TLS13
    if needs_hybrid and not capabilities.get("x25519mlkem768"):
        return NO_HYBRID
    if needs_mldsa and not capabilities.get("mldsa65"):
        return NO_MLDSA
    return None


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    capabilities = probe(discover_openssl())
    print(json.dumps(capabilities, sort_keys=True))
    if "--require-pqc" in argv:
        gap = requirement_gap(capabilities, needs_hybrid=True, needs_mldsa=True)
        if gap:
            print(f"OpenSSL capability check failed: {gap}", file=sys.stderr)
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
