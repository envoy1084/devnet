---
"devnet": patch
---

The Vitest plugin's default `startupTimeout` now grows with the slot count: 60 seconds plus 15 for each slot after the
first. When the start times out, the error names each slot still starting and the startup steps it waits on
(`slot 1: waiting on setup:l1`, `slot 2: not begun, waits for slot 1`). The Playwright host reports the same.
