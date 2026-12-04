# Third-party software, assets and attribution

QuantumVault AI's own **source code** is released under the [MIT License](../LICENSE): copyright 2026 Jyothi Srinivasan. The owner explicitly approved this licence and copyright notice in Step 41A.

That licence does **not** relicense third-party components, and it is not a licence for the AI-generated artwork (see below). Each third-party component keeps its own licence.

## Frontend dependencies

Licences were read from `frontend/package-lock.json` (Step 38).

| Package | Locked version | Licence |
|---|---|---|
| react, react-dom | 18.3.1 | MIT |
| react-router-dom | 6.30.6 | MIT |
| zustand | 4.5.7 | MIT |
| axios | 1.21.1 | MIT |
| @tanstack/react-query | 5.108.4 | MIT |
| recharts | 2.15.4 | MIT |
| three | 0.168.0 | MIT |
| @react-three/fiber | 8.18.0 | MIT |
| @react-three/drei | 9.122.0 | MIT |
| lucide-react | 0.447.0 | ISC |
| clsx | 2.1.1 | MIT |
| vite, @vitejs/plugin-react, tailwindcss, autoprefixer, eslint (development only) | see lockfile | MIT |

The lockfile scan found no GPL, LGPL, AGPL, MPL, EPL or CDDL licences. A few transitive packages use other permissive licences:

- `caniuse-lite`: CC-BY-4.0 (browser-support data used by the build tooling).
- `argparse`: Python-2.0.
- `@dimforge/rapier3d-compat`: Apache-2.0.
- Several `d3-*` packages: ISC or BSD-3-Clause.

Their notices ship inside `node_modules` and the bundled code.

## Backend runtime dependencies

These licences are from general knowledge, not read from the installed packages. Confirm them with the command in the [submission checklist](SUBMISSION_CHECKLIST.md).

| Package | Licence |
|---|---|
| fastapi, pydantic, pydantic-settings, sqlalchemy, aiosqlite, python-jose | MIT |
| uvicorn, httpx, jinja2, python-dotenv | BSD-3-Clause |
| cryptography | Apache-2.0 OR BSD-3-Clause |
| python-multipart | Apache-2.0 |
| reportlab | BSD-style (ReportLab open-source licence) |

## System software used at runtime (not redistributed in this repository)

- **OpenSSL 3.5**, Apache-2.0. Installed from Debian packages in the Docker image, or from Git for Windows locally.
- **Python 3.13**, PSF License, and **Debian 13** base image packages. Each keeps its own licence.
- **Ollama** and any model you pull: local development only, and not distributed. Each model has its own licence; review it before use.
- **Browser speech voices** (for example Microsoft David on Windows) are provided by the visitor's operating system through the Web Speech API. See [Audio and narration](#audio-and-narration) below.

## Project artwork: AI-generated, project-specific assets

**Assets:** `frontend/public/assets/dashboard/` contains:
- the dashboard hero artwork (`hero-poster`, `hero-backdrop`);
- the two section artworks (`section-agents`, `section-journey`);
- the ten laboratory artworks (`module-*`).

Each is provided as AVIF and WebP in two sizes.

**Provenance** (stated by the project owner, Step 38A):
- The artwork was **generated with OpenAI ChatGPT image generation**, specifically for QuantumVault AI.
- The visual concepts, creative direction and project-specific requirements were provided by the project creator, Jyothi Srinivasan.
- The generated images were then integrated into the application during development (sizes, formats and in-app framing).
- The artwork was **not** taken from commercial stock-image websites, films or third-party game assets.

**Rights and terms:**
- The artwork is **AI-generated**. Its use and redistribution are governed by the terms applicable to the image-generation service (OpenAI's terms of use at the time of generation) and by applicable law.
- The **MIT License in this repository applies to the project's source code**. It is not presented as a separate licence for the artwork.
- **No exclusive copyright is claimed for the artwork.** Copyright protection for AI-generated images varies by jurisdiction and may not apply.
- If you reuse the artwork outside this project, review the applicable generation-service terms yourself.

## Audio and narration

- **Background atmosphere:** generated procedurally in the browser with the Web Audio API. No recorded music or sound files are bundled.
- **Narration:** spoken by the visitor's operating-system or browser speech synthesis (Web Speech API). On Windows this is, for example, Microsoft David. No voice recordings are bundled (`frontend/public/assets/narration/` contains only a README).
- **Demo video** ([youtu.be/abPO1LsYkbQ](https://youtu.be/abPO1LsYkbQ)): narrated with Microsoft David Desktop (Windows text-to-speech), recorded from the owner's Windows machine; no other music, ambience or sound effects. **Redistribution rights for this voice are unconfirmed, not approved:** Microsoft Support stated it cannot provide formal licensing approval. The owner published the video at their own decision. The video is not part of this repository, and the MIT licence does not cover its narration.

## Standards and names

- ML-KEM (FIPS 203) and ML-DSA (FIPS 204) are NIST standards.
- `X25519MLKEM768` is the hybrid TLS 1.3 group implemented by OpenSSL 3.5.
- OWASP, MITRE ATLAS and NIST names are used for reference only. Their use implies no endorsement or compliance.
