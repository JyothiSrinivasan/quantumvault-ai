"""
QuantumVault AI - Step 35A container start (public single-origin service).

    python -m scripts.start_public        (the image's CMD; run from backend/)

1. Create the temporary data directory (SQLite + lab PKI), owner-only.
2. Fail closed unless the public security configuration is valid
   (PUBLIC_MODE=true, VISITOR_SECRET, PUBLIC_ORIGIN).
3. Fail closed unless OpenSSL >= 3.5 with ML-KEM-768 and ML-DSA-65 is present.
4. Generate fresh laboratory keys and certificates (every start).
5. Replace this process with one uvicorn worker serving app.public_app.

Python rather than a shell script, so Windows line endings in a checkout
can never break the container entrypoint.
"""

import os
import sys
from pathlib import Path

from app.security import public_config
from app.services import openssl_capabilities as ossl
from scripts import generate_lab_pki


DEFAULT_DATA_DIR = "/tmp/quantumvault"


def uvicorn_command(port):
    return [
        sys.executable, "-m", "uvicorn", "app.public_app:app",
        "--host", "0.0.0.0",
        "--port", str(port),
        # Render terminates TLS at its proxy; only that proxy can reach the
        # container, and the guest middleware counts TRUSTED_PROXY_HOPS.
        "--proxy-headers", "--forwarded-allow-ips", "*",
        # One process: rate limits and concurrency counters are per process.
        "--workers", "1",
        "--no-server-header",
        "--timeout-keep-alive", "5",
    ]


def prepare(env=None, out=print):
    env = os.environ if env is None else env

    data_dir = Path(env.get("QV_DATA_DIR") or DEFAULT_DATA_DIR)
    os.umask(0o077)
    data_dir.mkdir(parents=True, exist_ok=True)

    config = public_config.load_from_env()
    problem = (
        public_config.config_error(config)
        if config.public_mode
        else "PUBLIC_MODE=true is required for the public service."
    )
    if problem:
        raise SystemExit(f"Refusing to start: {problem}")

    capabilities = ossl.probe(ossl.discover_openssl(env))
    gap = ossl.requirement_gap(capabilities, needs_hybrid=True, needs_mldsa=True)
    if gap:
        raise SystemExit(f"Refusing to start: {gap}")
    out(f"OpenSSL {capabilities['version']}: ML-KEM-768 and ML-DSA-65 available.")

    try:
        generate_lab_pki.generate(force=True, env=env, capabilities=capabilities, out=out)
    except generate_lab_pki.PKIError as exc:
        raise SystemExit(f"Refusing to start: lab PKI generation failed: {exc}")

    port = env.get("PORT") or "10000"
    if not port.isdigit() or not 1 <= int(port) <= 65535:
        raise SystemExit("Refusing to start: PORT must be a TCP port number.")
    return uvicorn_command(port)


def main():
    command = prepare()
    sys.stdout.flush()
    os.execv(command[0], command)


if __name__ == "__main__":
    main()
