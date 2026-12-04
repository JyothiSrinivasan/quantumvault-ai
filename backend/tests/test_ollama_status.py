"""
Step 32 - cached, time-bounded Ollama probe and /health compatibility.

No network: the probe's fetch function and clock are injected.
"""

import asyncio

import pytest

from app.services import ollama_status
from app.services.ollama_status import OllamaStatusProbe, model_listed


class FakeClock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def make_fetch(responses):
    """responses: list of (status, body) or Exception; the last one repeats."""
    calls = []

    async def fetch(url, timeout):
        calls.append((url, timeout))
        item = responses[min(len(calls) - 1, len(responses) - 1)]
        if isinstance(item, BaseException):
            raise item
        return item

    return fetch, calls


TAGS_LLAMA = {"models": [{"name": "llama3:latest", "model": "llama3:latest"}]}


def probe_with(responses, model="llama3:latest", **kw):
    fetch, calls = make_fetch(responses)
    clock = FakeClock()
    probe = OllamaStatusProbe(
        "http://localhost:11434/", model, fetch=fetch, clock=clock,
        wall_clock=lambda: "2026-01-01T00:00:00+00:00", **kw,
    )
    return probe, calls, clock


# --- model matching ---------------------------------------------------------

def test_model_listed_matches_name_and_implicit_latest():
    assert model_listed(TAGS_LLAMA, "llama3:latest") is True
    assert model_listed(TAGS_LLAMA, "llama3") is True
    assert model_listed(TAGS_LLAMA, "LLAMA3:latest") is True
    assert model_listed(TAGS_LLAMA, "qwen2.5:3b") is False
    assert model_listed({"models": [{"model": "qwen2.5:3b"}]}, "qwen2.5:3b") is True


def test_model_listed_unreadable_is_unknown_not_false():
    assert model_listed(None, "llama3") is None
    assert model_listed({"other": 1}, "llama3") is None
    assert model_listed({"models": "x"}, "llama3") is None
    assert model_listed({"models": [None, 3, {"name": ""}]}, "llama3") is False


# --- states -----------------------------------------------------------------

def test_model_installed_when_reachable_and_listed_but_inference_unverified():
    probe, calls, _ = probe_with([(200, TAGS_LLAMA)])
    s = asyncio.run(probe.status())
    assert s["state"] == "MODEL_INSTALLED"
    assert s["reachable"] is True and s["model_available"] is True
    # Listing tags never proves the model can generate.
    assert s["inference_verified"] is False
    assert s["model"] == "llama3:latest"
    assert s["cached"] is False and s["error"] is None
    assert calls == [("http://localhost:11434/api/tags", probe.timeout)]


def test_model_missing_is_distinct_from_unreachable():
    probe, _, _ = probe_with([(200, TAGS_LLAMA)], model="qwen2.5:3b")
    s = asyncio.run(probe.status())
    assert s["state"] == "MODEL_MISSING"
    assert s["reachable"] is True and s["model_available"] is False


def test_unreachable_reports_unknown_model_readiness():
    probe, _, _ = probe_with([ConnectionError("refused at 127.0.0.1")])
    s = asyncio.run(probe.status())
    assert s["state"] == "UNREACHABLE"
    assert s["reachable"] is False and s["model_available"] is None
    # No exception text or host details leak.
    assert s["error"] == "UNREACHABLE"
    assert "127.0.0.1" not in str(s)


def test_non_200_is_unreachable_with_status_code():
    probe, _, _ = probe_with([(503, None)])
    s = asyncio.run(probe.status())
    assert s["state"] == "UNREACHABLE" and s["error"] == "HTTP_503"


def test_unreadable_tags_is_model_unknown():
    probe, _, _ = probe_with([(200, None)])
    s = asyncio.run(probe.status())
    assert s["state"] == "MODEL_UNKNOWN"
    assert s["reachable"] is True and s["model_available"] is None


def test_probe_is_time_bounded():
    async def slow(url, timeout):
        await asyncio.sleep(5)
        return 200, TAGS_LLAMA

    probe = OllamaStatusProbe("http://x", "llama3", timeout_seconds=0.05, fetch=slow)
    s = asyncio.run(probe.status())
    assert s["state"] == "UNREACHABLE" and s["error"] == "TIMEOUT"


# --- caching ----------------------------------------------------------------

def test_success_is_cached_for_ttl():
    probe, calls, clock = probe_with([(200, TAGS_LLAMA)], ttl_seconds=45)

    async def run():
        first = await probe.status()
        clock.t += 30
        second = await probe.status()
        clock.t += 20
        third = await probe.status()
        return first, second, third

    first, second, third = asyncio.run(run())
    assert len(calls) == 2
    assert first["cached"] is False
    assert second["cached"] is True and second["cache_age_seconds"] == 30.0
    assert third["cached"] is False


def test_failure_uses_shorter_ttl():
    probe, calls, clock = probe_with(
        [ConnectionError(), (200, TAGS_LLAMA)], ttl_seconds=45, failure_ttl_seconds=15,
    )

    async def run():
        a = await probe.status()
        clock.t += 10
        b = await probe.status()
        clock.t += 6
        c = await probe.status()
        return a, b, c

    a, b, c = asyncio.run(run())
    assert a["state"] == "UNREACHABLE" and a["cache_ttl_seconds"] == 15
    assert b["cached"] is True
    assert c["state"] == "MODEL_INSTALLED" and c["cached"] is False
    assert len(calls) == 2


def test_concurrent_requests_share_one_probe():
    async def slowish(url, timeout):
        await asyncio.sleep(0.02)
        return 200, TAGS_LLAMA

    probe = OllamaStatusProbe("http://x", "llama3", fetch=slowish)

    async def run():
        return await asyncio.gather(*(probe.status() for _ in range(8)))

    results = asyncio.run(run())
    assert probe.probe_count == 1
    assert all(r["state"] == "MODEL_INSTALLED" for r in results)


def test_force_bypasses_cache():
    probe, calls, _ = probe_with([(200, TAGS_LLAMA)])

    async def run():
        await probe.status()
        await probe.status(force=True)

    asyncio.run(run())
    assert len(calls) == 2


# --- /health compatibility --------------------------------------------------

async def _get_health(times=1):
    """
    Call /health in-process through httpx's ASGI transport. This avoids
    Starlette's TestClient, whose httpx "app" shortcut is deprecated in
    current httpx releases. The lifespan is not run; only /health is used.
    """
    import httpx
    from app.main import app

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        return [(await client.get("/health")).json() for _ in range(times)]


def test_health_keeps_legacy_field_and_adds_ollama(monkeypatch):
    probe, calls, _ = probe_with([(200, TAGS_LLAMA)])
    monkeypatch.setattr(ollama_status, "_probe", probe)

    body, again = asyncio.run(_get_health(times=2))
    assert body["status"] == "ok"
    for key in ("python_version", "cryptography_version", "openssl_version"):
        assert key in body
    assert body["ollama_available"] is True
    assert body["ollama"]["state"] == "MODEL_INSTALLED"
    assert body["ollama"]["model_available"] is True
    assert body["ollama"]["inference_verified"] is False

    assert again["ollama"]["cached"] is True
    assert len(calls) == 1


def test_health_reports_unreachable_ollama(monkeypatch):
    probe, _, _ = probe_with([ConnectionError()])
    monkeypatch.setattr(ollama_status, "_probe", probe)

    (body,) = asyncio.run(_get_health())
    assert body["ollama_available"] is False
    assert body["ollama"]["reachable"] is False
    assert body["ollama"]["model_available"] is None
