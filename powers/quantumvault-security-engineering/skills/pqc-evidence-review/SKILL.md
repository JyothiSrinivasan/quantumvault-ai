---
name: pqc-evidence-review
description: Review procedure for post-quantum and classical cryptography changes in QuantumVault AI (AES-256-GCM, X25519, ML-KEM-768, educational hybrid, TLS 1.3 X25519MLKEM768, RSA/ECDSA/ML-DSA certificates, benchmarks, HNDL). Use when reviewing crypto_engine, tls_engine, benchmark_engine, security_experiments, hndl_engine, PKI scripts or crypto lab UI.
---

# PQC and cryptographic evidence review

Rules: `.kiro/steering/crypto-accuracy.md`. Specs: requirements 1–5, 7–10, 19.

## Checklist
1. **Library use:** primitives come from `cryptography` or OpenSSL; no hand-written cipher, KDF or KEM code.
2. **Secret boundary:** trace every return value, log call, audit `details` and DB column touched by the change. No private key, shared secret, derived key or decapsulated secret leaves the engine. Key identifiers and sizes only.
3. **Exact facts:** sizes (ML-KEM-768 pk 1184 B, ct 1088 B; X25519 32 B; GCM nonce 12 B, tag 16 B), algorithm names and NIST category wording match the steering file.
4. **Negotiated versus configured:** TLS results are parsed from handshake output; a missing field yields a failed or unverified state, never a default success.
5. **Outcome classification:** each experiment's expected outcome (CONNECTED, HOSTNAME_MISMATCH, UNTRUSTED_CA, GROUP_MISMATCH, SIGNATURE_MISMATCH, EVIDENCE_VERIFICATION_FAILED) has a test; unsupported environments (OpenSSL < 3.5, missing certificates) are reported as unavailable, not failed attacks.
6. **Authentication honesty:** hybrid key establishment with an RSA or ECDSA certificate is described as classical authentication.
7. **Loopback and allowlist:** no request field reaches a host, port, file path or OpenSSL argument.
8. **Subprocess hygiene:** timeouts on every OpenSSL call; the server process and temporary files are cleaned up in `finally`; the lab lock is released.
9. **Benchmarks:** separate measurement per operation (Req 10.1), ≥ 10 iterations, mean and standard deviation, comparisons only between verified runs with equal payload and iterations.
10. **HNDL:** hypothetical labelling everywhere; classification comes from deterministic rules.

## Output format
`[SEVERITY] path:line — finding — evidence — suggested correction — needs test/browser check? (yes/no)`
Severity: CRITICAL (secret exposure, false security claim), HIGH (wrong evidence or outcome), MEDIUM (missing test or label), LOW (wording).
End with: `PQC review: <n> findings; verified by reading: <list>; requires run: <list>`.
