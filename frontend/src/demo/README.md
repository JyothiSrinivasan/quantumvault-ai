# QuantumVault AI — Demo Data

This directory contains genuine pre-recorded experiment results used in Demonstration Mode
(when `VITE_DEMO_MODE=true`).

## Important Rules

- ALL data in this directory MUST come from actual experiment runs against the live backend.
- NO fabricated or hardcoded data.
- When new data is recorded, commit it to the repository.
- Each file is labeled with its source experiment in the metadata field.

## Files (populated in Milestone 7)

| File | Description | Source |
|------|-------------|--------|
| `benchmark_results.json` | X25519 and ML-KEM-768 benchmark results | `POST /crypto/benchmark` × 6 operations |
| `crypto_analyst_output.json` | Cryptography Analyst agent response | Live Ollama run |
| `threat_analyst_output.json` | Threat Intelligence Analyst response | Live Ollama run |
| `performance_analyst_output.json` | Performance Analyst response | Live Ollama run |
| `migration_advisor_output.json` | Migration Advisor response | Live Ollama run |
| `workflow_session.json` | Complete workflow session example | Full workflow run |

## Demo Mode Behavior

When `VITE_DEMO_MODE=true`:
- Each panel loads its data from the corresponding JSON file above.
- Each panel displays a **"Demo — Pre-recorded Results"** banner in amber.
- The banner text reads: "Showing genuine pre-recorded results from a real experiment. Live backend not connected."
- No API calls are made to the backend.
