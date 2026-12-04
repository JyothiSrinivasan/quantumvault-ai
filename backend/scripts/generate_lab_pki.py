"""
QuantumVault AI - Step 35A reproducible laboratory PKI generation.

Creates, for each authentication profile used by the TLS laboratory, a
fresh private CA and a server certificate for `localhost`:

    rsa         RSA-2048 CA and server   -> QUANTUMVAULT_TLS_LAB_DIR  (default backend/tls_lab)
    ecdsa_p256  ECDSA P-256              -> QUANTUMVAULT_PKI_LAB_DIR/ecdsa_p256
    mldsa65     ML-DSA-65 (OpenSSL 3.5+) -> QUANTUMVAULT_PKI_LAB_DIR/mldsa65

Each directory receives exactly the files the laboratory reads:
`ca.crt`, `server.crt`, `server.key`.

Safety properties:
  - Keys are generated where the laboratory runs (the container generates
    them at every start); nothing is packaged or committed.
  - The CA private key exists only in a temporary directory and is deleted
    after signing, so the lab CA can never sign anything else.
  - Certificates are short-lived (default 30 days) and named "local test only".
  - Nothing is installed into any system or user trust store; the lab
    client trusts the CA only through `-CAfile`.
  - Existing files are kept unless --force is given (protects the owner's
    existing local Windows lab certificates).
  - Commands are argument lists (no shell); no key material is printed.

Usage (from backend/):
    python -m scripts.generate_lab_pki            # create missing profiles
    python -m scripts.generate_lab_pki --force    # regenerate all profiles
"""

import argparse
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from app.services.openssl_capabilities import discover_openssl, probe


BACKEND_DIR = Path(__file__).resolve().parents[1]
LAB_FILES = ("ca.crt", "server.crt", "server.key")
DEFAULT_DAYS = 30
COMMAND_TIMEOUT_SECONDS = 60

# A self-contained OpenSSL configuration, so the system openssl.cnf (whose
# default v3_ca section differs between distributions) is never used.
LAB_OPENSSL_CONFIG = (
    "[req]\n"
    "distinguished_name = lab_dn\n"
    "prompt = no\n"
    "\n"
    "[lab_dn]\n"
    "CN = QuantumVault Lab\n"
    "\n"
    "[lab_ca]\n"
    "basicConstraints = critical,CA:TRUE\n"
    "keyUsage = critical,keyCertSign,cRLSign\n"
    "subjectKeyIdentifier = hash\n"
)

SERVER_EXTENSIONS = (
    "basicConstraints=critical,CA:FALSE\n"
    "keyUsage=critical,digitalSignature\n"
    "extendedKeyUsage=serverAuth\n"
    "subjectAltName=DNS:localhost\n"
)

PROFILES = {
    "rsa": {
        "label": "RSA-2048",
        "newkey": ["-newkey", "rsa:2048"],
        "digest": ["-sha256"],
        "requires_mldsa": False,
    },
    "ecdsa_p256": {
        "label": "ECDSA P-256",
        "newkey": ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256"],
        "digest": ["-sha256"],
        "requires_mldsa": False,
    },
    "mldsa65": {
        "label": "ML-DSA-65",
        # ML-DSA signs the message directly; no separate digest option.
        "newkey": ["-newkey", "ML-DSA-65"],
        "digest": [],
        "requires_mldsa": True,
    },
}


class PKIError(RuntimeError):
    pass


def target_directories(env=None):
    env = os.environ if env is None else env
    tls_lab = Path(env.get("QUANTUMVAULT_TLS_LAB_DIR") or BACKEND_DIR / "tls_lab")
    pki_lab = Path(env.get("QUANTUMVAULT_PKI_LAB_DIR") or BACKEND_DIR / "pki_lab")
    return {
        "rsa": tls_lab,
        "ecdsa_p256": pki_lab / "ecdsa_p256",
        "mldsa65": pki_lab / "mldsa65",
    }


def build_commands(openssl, profile_id, work, days=DEFAULT_DAYS, serial=None):
    """Argument lists that create the CA, the server key/CSR, sign it and
    verify the chain. Pure: nothing is executed here."""
    profile = PROFILES[profile_id]
    work = Path(work)
    serial = serial or "0x" + secrets.token_hex(16)
    ca_key, ca_crt = work / "ca.key", work / "ca.crt"
    server_key, server_csr, server_crt = work / "server.key", work / "server.csr", work / "server.crt"
    ext = work / "server.ext"
    config = work / "lab.cnf"
    return [
        [
            openssl, "req", "-x509", *profile["newkey"], "-nodes",
            "-config", str(config), "-extensions", "lab_ca",
            "-keyout", str(ca_key), "-out", str(ca_crt), "-days", str(days),
            "-subj", f"/CN=QuantumVault Lab {profile['label']} CA (local test only)",
            *profile["digest"],
        ],
        [
            openssl, "req", "-new", *profile["newkey"], "-nodes",
            "-config", str(config),
            "-keyout", str(server_key), "-out", str(server_csr),
            "-subj", "/CN=localhost",
        ],
        [
            openssl, "x509", "-req", "-in", str(server_csr),
            "-CA", str(ca_crt), "-CAkey", str(ca_key), "-set_serial", serial,
            "-days", str(days), "-extfile", str(ext), "-out", str(server_crt),
            *profile["digest"],
        ],
        [openssl, "verify", "-CAfile", str(ca_crt), str(server_crt)],
    ]


def _run(command):
    try:
        subprocess.run(
            command,
            check=True,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            timeout=COMMAND_TIMEOUT_SECONDS,
            shell=False,
        )
    except subprocess.CalledProcessError as exc:
        # The first stderr line only; OpenSSL never prints key material here.
        detail = (exc.stderr or b"").decode("utf-8", "replace").strip().splitlines()[:1]
        raise PKIError(f"OpenSSL '{command[1]}' failed: {' '.join(detail) or 'no detail'}") from None
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise PKIError(f"OpenSSL '{command[1]}' could not run: {type(exc).__name__}") from None


def _secure_dir(path):
    path.mkdir(parents=True, exist_ok=True)
    if os.name == "posix":
        os.chmod(path, 0o700)


def generate_profile(openssl, profile_id, target, days=DEFAULT_DAYS, run=_run):
    _secure_dir(target)
    # Temporary work directory beside the target (same filesystem), removed
    # afterwards together with the CA private key and CSR.
    with tempfile.TemporaryDirectory(prefix=".pki-", dir=target) as work:
        work = Path(work)
        (work / "server.ext").write_text(SERVER_EXTENSIONS, encoding="ascii")
        (work / "lab.cnf").write_text(LAB_OPENSSL_CONFIG, encoding="ascii")
        for command in build_commands(openssl, profile_id, work, days):
            run(command)
        for name in LAB_FILES:
            if not (work / name).is_file():
                raise PKIError(f"{profile_id}: {name} was not produced.")
        for name in LAB_FILES:
            destination = target / name
            shutil.move(str(work / name), str(destination))
            if os.name == "posix":
                os.chmod(destination, 0o600 if name.endswith(".key") else 0o644)


def generate(force=False, days=DEFAULT_DAYS, env=None, openssl=None, capabilities=None, run=_run, out=print):
    openssl = openssl or discover_openssl(env)
    capabilities = capabilities if capabilities is not None else probe(openssl)
    if not capabilities.get("available"):
        raise PKIError("OpenSSL executable unavailable.")

    results = {}
    for profile_id, target in target_directories(env).items():
        profile = PROFILES[profile_id]
        if profile["requires_mldsa"] and not capabilities.get("mldsa65"):
            results[profile_id] = "UNSUPPORTED (OpenSSL 3.5+ with ML-DSA-65 required)"
            continue
        if not force and all((target / name).is_file() for name in LAB_FILES):
            results[profile_id] = "KEPT (already present; use --force to regenerate)"
            continue
        generate_profile(openssl, profile_id, target, days, run)
        results[profile_id] = f"GENERATED ({profile['label']}, valid {days} days)"

    for profile_id, status in results.items():
        out(f"{profile_id}: {status}")
    return results


def main(argv=None):
    parser = argparse.ArgumentParser(description="Generate QuantumVault TLS laboratory PKI.")
    parser.add_argument("--force", action="store_true", help="regenerate existing profiles")
    parser.add_argument("--days", type=int, default=DEFAULT_DAYS, help="certificate lifetime (1-365)")
    args = parser.parse_args(argv)
    if not 1 <= args.days <= 365:
        parser.error("--days must be between 1 and 365")
    try:
        generate(force=args.force, days=args.days)
    except PKIError as exc:
        print(f"Lab PKI generation failed: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
