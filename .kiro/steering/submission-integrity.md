---
inclusion: auto
name: submission-integrity
description: Rules for honest claims. Use when writing or editing the README, Devpost text, blog, demo video script, Kiro usage evidence, traceability, status reports or any statement about what is implemented, tested or verified.
---

# Submission integrity

- Every claim needs evidence that matches its strength:
  - "implemented" = code exists; "tested" = owner-run test results; "verified" = observed in the running app (browser, ear, live endpoint); "deployed" = reachable public URL checked by the owner.
- Kiro usage: distinguish configured (file exists), activated (Kiro shows it loaded), used (an invocation happened, with date and context) and verified (the result was checked). A configuration file alone is not proof of use. Record evidence in `docs/kiro/kiro-usage-evidence.md`.
- Keep open requirements visible in traceability (for example Req 23.1–23.3 RBAC deferred, Demonstration_Mode undecided). Never delete a requirement to make the picture look complete; record the scope decision instead.
- Label simulations, recorded playback, conceptual illustrations, deterministic fallback and pre-recorded data as such.
- Compliance: framework mappings (OWASP LLM Top 10, MITRE ATLAS, NIST AI RMF, NIST FIPS 203/204) are informational; never claim compliance or certification.
- Record process deviations (for example a terminal command run without permission) in `tasks.md`.
