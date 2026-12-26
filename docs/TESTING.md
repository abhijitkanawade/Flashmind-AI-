# Test results (27 December 2026)

- `npm test`: 10 of 10 passed.
- `tests/e2e.py` in headless Chromium at 360, 768 and 1366 px wide: 27 of 27 checks passed, no console errors.
  Covers layout, chat and history, PDF/text upload with sources, summary and quiz, research export,
  agent approval, memory, themes, reload and control names.

**Not tested:** real AI, embedding and search services (tests use a fake, no keys were available);
microphone and read-aloud; the live CDN copy of the PDF reader (a local copy of the same version was
used); a real Android device; the Android print-to-PDF dialog; a Vercel deployment.
The accessibility check covers control names only; it is not a full audit.
