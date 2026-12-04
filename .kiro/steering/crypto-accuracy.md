---
inclusion: fileMatch
fileMatchPattern: ["backend/app/services/crypto_engine.py", "backend/app/services/tls_engine.py", "backend/app/services/benchmark_engine.py", "backend/app/services/security_experiments.py", "backend/app/services/hndl_engine.py", "backend/app/models/schemas.py", "frontend/src/components/CryptoLab/**", "frontend/src/components/TlsLab/**", "frontend/src/components/BenchLab/**", "frontend/src/components/HndlLab/**", "scripts/**"]
---

# Cryptographic accuracy rules

- Use established libraries only (`cryptography`, OpenSSL). Never implement primitives.
- Never return, log, store or display private keys, raw shared secrets, derived keys or ML-KEM decapsulated secrets. Show key identifiers, algorithm names and sizes instead (Req 2.4–2.6, 3.2, 19).
- Facts that must stay exact: ML-KEM-768 public key 1184 B, ciphertext 1088 B; X25519 public key 32 B; AES-GCM nonce 12 B, tag 16 B. ML-KEM-768 targets NIST category 3 under module-lattice hardness assumptions; never call it unbreakable (Req 3.5).
- Distinguish three things in code and UI: the Python educational hybrid (X25519 + ML-KEM via HKDF, "not TLS"), the real TLS 1.3 X25519MLKEM768 handshake, and certificate authentication (still classical RSA/ECDSA unless ML-DSA is used).
- TLS evidence must come from the observed handshake output (negotiated group, signature, cipher suite, peer verification, HTTP status). Configured values are not evidence of negotiation.
- HNDL is always labelled a hypothetical educational simulation; never claim a cryptographically relevant quantum computer exists (Req 9.6).
- Benchmarks: real measurements only; compare only same payload, iterations and verified runs; label "primitive benchmark, not TLS latency" and show measurement limitations (Req 10).
- The TLS lab binds to 127.0.0.1 with allowlisted experiments. Never accept a host, port or arbitrary OpenSSL argument from a request.
