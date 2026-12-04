"""
QuantumVault AI - cached, time-bounded Ollama availability probe (Step 32).

Distinguishes facts that the original startup-only probe merged:
  - reachable:          the Ollama HTTP API answered GET /api/tags with 200;
  - model_available:    the configured model (settings.ollama_model) is
                        installed, i.e. listed in that response. None when
                        Ollama is unreachable or the list is unreadable;
  - inference_verified: always False. Listing a model does not show that
                        it can generate; live inference is evidenced only by
                        agent runs (AGENT_EXECUTION records, mode per run).

Load bounds:
  - one HTTP request per cache window (single-flight under an asyncio lock);
  - each request is limited by a short timeout;
  - failures are cached for a shorter window so recovery shows up quickly.

Only the model name, booleans, timestamps and a short error code are
returned. No tag lists, hostnames or exception text leave this module.
"""

from __future__ import annotations

import asyncio
import time
from datetime import datetime, timezone
from typing import Awaitable, Callable

DEFAULT_TTL_SECONDS = 45.0
DEFAULT_FAILURE_TTL_SECONDS = 15.0
DEFAULT_TIMEOUT_SECONDS = 2.0

# fetch(url, timeout) -> (status_code, parsed_json_or_None)
Fetch = Callable[[str, float], Awaitable[tuple[int, object]]]


async def _httpx_fetch(url: str, timeout: float) -> tuple[int, object]:
    import httpx

    async with httpx.AsyncClient(timeout=timeout) as client:
        response = await client.get(url)
        try:
            body = response.json()
        except ValueError:
            body = None
        return response.status_code, body


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _normalise(name: str) -> str:
    """Ollama treats an untagged model name as ':latest'."""
    name = name.strip().lower()
    return name if ":" in name else f"{name}:latest"


def model_listed(tags_body: object, model: str) -> bool | None:
    """
    True/False when the tag list is readable, None when it is not.
    Accepts both the `name` and `model` fields Ollama returns per entry.
    """
    if not isinstance(tags_body, dict) or not isinstance(tags_body.get("models"), list):
        return None
    wanted = _normalise(model)
    for entry in tags_body["models"]:
        if not isinstance(entry, dict):
            continue
        for key in ("name", "model"):
            value = entry.get(key)
            if isinstance(value, str) and value.strip() and _normalise(value) == wanted:
                return True
    return False


class OllamaStatusProbe:
    def __init__(
        self,
        host: str,
        model: str,
        ttl_seconds: float = DEFAULT_TTL_SECONDS,
        failure_ttl_seconds: float = DEFAULT_FAILURE_TTL_SECONDS,
        timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS,
        fetch: Fetch | None = None,
        clock: Callable[[], float] = time.monotonic,
        wall_clock: Callable[[], str] = _utc_now_iso,
    ):
        self.host = host.rstrip("/")
        self.model = model
        self.ttl = ttl_seconds
        self.failure_ttl = failure_ttl_seconds
        self.timeout = timeout_seconds
        self._fetch = fetch or _httpx_fetch
        self._clock = clock
        self._wall = wall_clock
        self._lock: asyncio.Lock | None = None
        self._result: dict | None = None
        self._checked_mono: float | None = None
        self.probe_count = 0

    def _fresh(self) -> bool:
        if self._result is None or self._checked_mono is None:
            return False
        window = self.ttl if self._result["reachable"] else self.failure_ttl
        return (self._clock() - self._checked_mono) < window

    def _view(self, cached: bool) -> dict:
        age = max(0.0, self._clock() - (self._checked_mono or self._clock()))
        return {
            **self._result,
            "cached": cached,
            "cache_age_seconds": round(age, 1),
            "cache_ttl_seconds": self.ttl if self._result["reachable"] else self.failure_ttl,
        }

    async def _probe(self) -> dict:
        self.probe_count += 1
        reachable = False
        model_available: bool | None = None
        error: str | None = None
        try:
            status, body = await asyncio.wait_for(
                self._fetch(f"{self.host}/api/tags", self.timeout),
                timeout=self.timeout + 0.5,
            )
            if status == 200:
                reachable = True
                model_available = model_listed(body, self.model)
                if model_available is None:
                    error = "TAGS_UNREADABLE"
            else:
                error = f"HTTP_{int(status)}"
        except asyncio.TimeoutError:
            error = "TIMEOUT"
        except Exception:
            error = "UNREACHABLE"

        if not reachable:
            state = "UNREACHABLE"
        elif model_available is True:
            # Installed, not "ready": no generation request is made, so
            # inference itself is never verified by this probe.
            state = "MODEL_INSTALLED"
        elif model_available is False:
            state = "MODEL_MISSING"
        else:
            state = "MODEL_UNKNOWN"

        return {
            "state": state,
            "reachable": reachable,
            "model": self.model,
            "model_available": model_available,
            # The probe reads the tag list only; it never runs the model.
            "inference_verified": False,
            "checked_at": self._wall(),
            "error": error,
        }

    async def status(self, force: bool = False) -> dict:
        if not force and self._fresh():
            return self._view(cached=True)
        if self._lock is None:
            self._lock = asyncio.Lock()
        async with self._lock:
            # Another request may have refreshed the cache while we waited.
            if not force and self._fresh():
                return self._view(cached=True)
            self._result = await self._probe()
            self._checked_mono = self._clock()
            return self._view(cached=False)


_probe: OllamaStatusProbe | None = None


def get_probe() -> OllamaStatusProbe:
    """Process-wide probe built from settings on first use."""
    global _probe
    if _probe is None:
        from app.config import settings

        _probe = OllamaStatusProbe(settings.ollama_host, settings.ollama_model)
    return _probe
