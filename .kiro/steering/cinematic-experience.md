---
inclusion: fileMatch
fileMatchPattern: ["frontend/src/experience/**", "frontend/src/pages/ExperiencePage.jsx", "frontend/src/pages/DashboardPage.jsx", "frontend/src/components/Hero/**", "frontend/tests/experience/**"]
---

# Approved cinematic experience (frozen after Step 33)

- Feature freeze: only owner-approved defect fixes. Do not change artwork, animation timing, narration text, voice selection (on-device browser voice, Microsoft David preferred, rate 0.88, pitch 0.9), the audio clarity policy (background mix 0.12, hold for speech, 3 s chapter intro) or continuous automatic progression.
- The story flow (`storyFlow.js`) never calls an API. Privileged operations (discover, approve, reject, execute, record outcome, generate report) run only from explicit user controls through `runOp`, once, never while busy; after any error the page revalidates read-only.
- Outcome visuals (green strands, success cues, green seal) appear only for a backend-verified outcome.
- Every sound has a caption or visual indicator; reduced motion stops animation.
- Allowed additions (Step 34B.3): a hand-off from a chapter to its laboratory and a return link, without changing the chapter content.
