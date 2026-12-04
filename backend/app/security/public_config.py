"""
QuantumVault AI - Step 34B.1 guest access and public deployment configuration.

All values come from environment variables. Defaults keep the local
development behaviour unchanged (PUBLIC_MODE=false):
  - visitor cookies are issued, but records are not isolated per visitor;
  - abuse limits and the CSRF token requirement are off;
  - API docs and the live local LLM stay enabled.

PUBLIC_MODE=true switches isolation, CSRF tokens and abuse limits on (they
cannot be switched off individually in public mode) and fails closed when
VISITOR_SECRET or PUBLIC_ORIGIN is missing or weak.
"""

import os
import secrets
from dataclasses import dataclass
from urllib.parse import urlsplit


class PublicConfigError(RuntimeError):
    """Required public-mode security configuration is missing or unsafe."""


MIN_SECRET_LENGTH = 32

LOOPBACK_HOSTS = {"localhost", "127.0.0.1"}

WEAK_SECRETS = {
    "change-me-in-production",
    "changeme",
    "change-me",
    "secret",
    "password",
    "test",
    "visitor-secret",
}


def _bool(name, default):
    value = os.getenv(name)
    if value is None or not value.strip():
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _int(name, default, low, high):
    value = os.getenv(name)
    try:
        number = int(value) if value is not None and value.strip() else default
    except ValueError:
        number = default
    return max(low, min(high, number))


@dataclass(frozen=True)
class PublicConfig:
    public_mode: bool = False
    visitor_secret: str = ""
    public_origin: str = ""
    visitor_ttl_seconds: int = 24 * 3600

    # Derived switches. In public mode they are forced on.
    isolation_enabled: bool = False
    csrf_token_required: bool = False
    limits_enabled: bool = False

    docs_enabled: bool = True
    llm_enabled: bool = True

    # Applied in every mode.
    max_body_bytes: int = 1_048_576

    # Number of trusted reverse proxies in front of the app (Render: 1).
    trusted_proxy_hops: int = 0

    # Abuse limits (token buckets). These are flood protection, not quotas.
    global_requests_per_minute: int = 1200
    ip_requests_per_minute: int = 300
    ip_mutations_per_minute: int = 60
    visitor_requests_per_minute: int = 120
    visitor_mutations_per_minute: int = 30
    visitor_expensive_per_10_minutes: int = 30
    ip_expensive_per_10_minutes: int = 60
    ip_new_visitors_per_10_minutes: int = 120
    max_concurrent_expensive: int = 2
    max_tracked_keys: int = 10_000


def load_from_env():
    public = _bool("PUBLIC_MODE", False)

    secret = os.getenv("VISITOR_SECRET", "").strip()
    if not public and not secret:
        # Local development: a per-process secret. Cookies simply become
        # invalid after a restart and a fresh guest identity is issued.
        secret = secrets.token_urlsafe(48)

    return PublicConfig(
        public_mode=public,
        visitor_secret=secret,
        public_origin=os.getenv("PUBLIC_ORIGIN", "").strip().rstrip("/"),
        visitor_ttl_seconds=_int("VISITOR_TTL_SECONDS", 24 * 3600, 600, 7 * 24 * 3600),
        isolation_enabled=public,
        csrf_token_required=public,
        limits_enabled=public or _bool("ABUSE_LIMITS_ENABLED", False),
        docs_enabled=_bool("DOCS_ENABLED", not public),
        llm_enabled=_bool("LLM_ENABLED", True),
        max_body_bytes=_int("MAX_REQUEST_BODY_BYTES", 1_048_576, 1024, 10_485_760),
        trusted_proxy_hops=_int("TRUSTED_PROXY_HOPS", 1 if public else 0, 0, 5),
        max_concurrent_expensive=_int("MAX_CONCURRENT_EXPENSIVE", 2, 1, 16),
    )


def config_error(config):
    """Return a description of unsafe public configuration, or None."""
    if not config.public_mode:
        return None

    problems = []

    secret = config.visitor_secret or ""
    if len(secret) < MIN_SECRET_LENGTH or secret.lower() in WEAK_SECRETS or len(set(secret)) < 8:
        problems.append(
            f"VISITOR_SECRET must be a random value of at least {MIN_SECRET_LENGTH} characters."
        )

    origin = config.public_origin or ""
    parts = urlsplit(origin)
    # Plain http is accepted only for a loopback origin (local Docker test of
    # the public image); every real deployment must be https.
    scheme_ok = parts.scheme == "https" or (
        parts.scheme == "http" and parts.hostname in LOOPBACK_HOSTS
    )
    try:
        parts.port  # raises ValueError for an unparsable port
        port_ok = True
    except ValueError:
        port_ok = False
    if (
        not scheme_ok or not port_ok or not parts.netloc or parts.path or parts.query
        or parts.fragment or parts.username is not None or parts.password is not None
    ):
        problems.append("PUBLIC_ORIGIN must be the deployment's https:// origin, without a path.")

    if not (config.isolation_enabled and config.csrf_token_required and config.limits_enabled):
        problems.append("Visitor isolation, CSRF tokens and abuse limits must be enabled in public mode.")

    return " ".join(problems) or None


def validate(config):
    problem = config_error(config)
    if problem:
        raise PublicConfigError(problem)


_config = load_from_env()


def get_config():
    return _config


def set_config(config):
    """Replace the active configuration (tests and controlled startup only)."""
    global _config
    _config = config
    return _config
