"""
QuantumVault AI — Environment Check Script
Task 1.1

Checks:
  1. Python version (must be 3.13.x)
  2. cryptography library version (must be 50.0.2)
  3. ML-KEM-768 API availability
  4. OpenSSL version
  5. OpenSSL >= 3.5 (hybrid TLS readiness)
  6. Ollama reachability
  7. qwen2.5:3b model availability

Writes results to environment_check.md at the workspace root.
Exits with code 1 if any P0 blocker is detected.
"""

import sys
import ssl
import json
import re
import urllib.request
import urllib.error
from datetime import datetime, timezone
from pathlib import Path

# ---------------------------------------------------------------------------
# 1. Python version
# ---------------------------------------------------------------------------
pv = sys.version_info
python_version_str = f"{pv.major}.{pv.minor}.{pv.micro}"
python_pass = pv.major == 3 and pv.minor == 13
python_status = "PASS" if python_pass else "FAIL"

# ---------------------------------------------------------------------------
# 2. cryptography version
# ---------------------------------------------------------------------------
REQUIRED_CRYPTO_VERSION = "50.0.2"
try:
    import cryptography
    crypto_version = cryptography.__version__
    crypto_pass = crypto_version == REQUIRED_CRYPTO_VERSION
    crypto_status = "PASS" if crypto_pass else "FAIL"
    crypto_detail = crypto_version
except ImportError as e:
    crypto_version = None
    crypto_pass = False
    crypto_status = "FAIL"
    crypto_detail = f"ImportError: {e}"

# ---------------------------------------------------------------------------
# 3. ML-KEM-768 API
# ---------------------------------------------------------------------------
mlkem_available = False
mlkem_detail = ""
try:
    from cryptography.hazmat.primitives.asymmetric import mlkem
    key = mlkem.MLKEM768PrivateKey.generate()
    mlkem_available = True
    mlkem_detail = "Available"
    mlkem_status = "PASS"
except ImportError as e:
    mlkem_detail = f"Error: {e}"
    mlkem_status = "FAIL"
except Exception as e:
    mlkem_detail = f"Error: {e}"
    mlkem_status = "FAIL"

# ---------------------------------------------------------------------------
# 4 & 5. OpenSSL version
# ---------------------------------------------------------------------------
openssl_version_str = ssl.OPENSSL_VERSION  # e.g. "OpenSSL 3.4.1 ..."

# Parse major.minor from "OpenSSL X.Y.Z ..."
openssl_match = re.search(r"OpenSSL\s+(\d+)\.(\d+)\.(\d+)", openssl_version_str)
if openssl_match:
    ossl_major = int(openssl_match.group(1))
    ossl_minor = int(openssl_match.group(2))
    ossl_patch = int(openssl_match.group(3))
else:
    ossl_major = ossl_minor = ossl_patch = 0

openssl_hybrid_ready = (ossl_major > 3) or (ossl_major == 3 and ossl_minor >= 5)
openssl_hybrid_status = "PASS" if openssl_hybrid_ready else "WARN"
openssl_hybrid_detail = (
    f"Yes — OpenSSL {ossl_major}.{ossl_minor}.{ossl_patch} >= 3.5"
    if openssl_hybrid_ready
    else f"No — OpenSSL {ossl_major}.{ossl_minor}.{ossl_patch} < 3.5; hybrid TLS demo will use Docker"
)

# ---------------------------------------------------------------------------
# 6 & 7. Ollama reachability and qwen2.5:3b model
# ---------------------------------------------------------------------------
ollama_reachable = False
ollama_detail = "No"
qwen25_3b_available = False
qwen25_3b_detail = "Ollama unreachable"

try:
    with urllib.request.urlopen("http://localhost:11434/api/tags", timeout=3) as resp:
        ollama_reachable = True
        ollama_detail = "Yes"
        raw = resp.read().decode("utf-8")
        data = json.loads(raw)
        # Models list: [{name: "qwen2.5:3b", ...}, ...]
        models = data.get("models", [])
        model_names = [m.get("name", "") for m in models]
        if any("qwen2.5:3b" in name for name in model_names):
            qwen25_3b_available = True
            qwen25_3b_detail = "Available"
        else:
            qwen25_3b_detail = "Not found"
except urllib.error.URLError as e:
    ollama_detail = "No"
    qwen25_3b_detail = "Ollama unreachable"
except Exception as e:
    ollama_detail = f"No (error: {e})"
    qwen25_3b_detail = "Ollama unreachable"

# ---------------------------------------------------------------------------
# Determine P0 blockers
# ---------------------------------------------------------------------------
p0_errors = []
if not python_pass:
    p0_errors.append(
        f"[P0 BLOCKER] Python version: expected 3.13.x, got {python_version_str}"
    )
if not crypto_pass:
    p0_errors.append(
        f"[P0 BLOCKER] cryptography version: expected {REQUIRED_CRYPTO_VERSION}, got {crypto_detail}"
    )
if not mlkem_available:
    p0_errors.append(
        f"[P0 BLOCKER] ML-KEM-768 API not available: {mlkem_detail}"
    )

# ---------------------------------------------------------------------------
# Build Markdown report
# ---------------------------------------------------------------------------
timestamp = datetime.now(timezone.utc).isoformat(timespec="seconds")

workspace_root = Path(__file__).resolve().parent.parent
output_path = workspace_root / "environment_check.md"

markdown = f"""# QuantumVault AI — Environment Check

Generated: {timestamp}

## Results

| Check | Status | Details |
|-------|--------|---------|
| Python version | {python_status} | {python_version_str} |
| cryptography library | {crypto_status} | {crypto_detail} |
| ML-KEM-768 API | {mlkem_status} | {mlkem_detail} |
| OpenSSL version | INFO | {openssl_version_str} |
| OpenSSL >= 3.5 (hybrid TLS) | {openssl_hybrid_status} | {openssl_hybrid_detail} |
| Ollama reachable | INFO | {ollama_detail} |
| qwen2.5:3b model | INFO | {qwen25_3b_detail} |

## Notes

- Hybrid TLS (Task 6.6) requires OpenSSL >= 3.5. Current version: {ossl_major}.{ossl_minor}.{ossl_patch}. If < 3.5, hybrid TLS demo will use Docker.
- Ollama is required for live AI agent responses. If unavailable, the system uses pre-computed fallback responses (labeled as examples).
"""

output_path.write_text(markdown, encoding="utf-8")

# ---------------------------------------------------------------------------
# Build stdout summary lines
# ---------------------------------------------------------------------------
summary_lines = [
    "=" * 60,
    "QuantumVault AI — Environment Check Summary",
    "=" * 60,
    f"  Python version        : {python_status}  ({python_version_str})",
    f"  cryptography library  : {crypto_status}  ({crypto_detail})",
    f"  ML-KEM-768 API        : {mlkem_status}  ({mlkem_detail})",
    f"  OpenSSL version       : INFO  ({openssl_version_str})",
    f"  OpenSSL >= 3.5        : {openssl_hybrid_status}  ({openssl_hybrid_detail})",
    f"  Ollama reachable      : INFO  ({ollama_detail})",
    f"  qwen2.5:3b model      : INFO  ({qwen25_3b_detail})",
    "=" * 60,
    f"Report written to: {output_path}",
    "",
]

if p0_errors:
    summary_lines.append("ERRORS — P0 blockers detected:")
    for err in p0_errors:
        summary_lines.append(f"  {err}")
    exit_code = 1
else:
    summary_lines.append("All P0 checks passed.")
    exit_code = 0

summary_text = "\n".join(summary_lines) + "\n"

# Print to stdout
print(summary_text)

# Also write stdout summary to a log file for capture
log_path = workspace_root / "environment_check_stdout.log"
log_path.write_text(
    summary_text + f"\nscript_exit_code: {exit_code}\n",
    encoding="utf-8"
)

sys.exit(exit_code)
