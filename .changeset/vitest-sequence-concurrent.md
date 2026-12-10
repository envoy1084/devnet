---
"devnet": patch
---

The Vitest plugin and `setupDevnet` now set `sequence.concurrent` to `false` in their project. A shared config with `sequence: { concurrent: true }` made every `DevnetTest.isolated` and `devnetTest` test but the first of a file fail with "concurrent tests on one devnet". Tests marked `test.concurrent` or `describe.concurrent` still fail, since tests on one slot run one at a time.
