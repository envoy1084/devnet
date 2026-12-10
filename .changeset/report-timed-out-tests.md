---
"devnet": patch
---

A Vitest test that times out now gets its devnet report, with the slot's log lines and the JSON-RPC calls since the test began. Before, `devnetTest` and `DevnetTest.layer` reported nothing for it. Vitest takes no annotation once a test timed out, so the report is written to `<logsDir>/reports/<file>/<test>.log`, and the path is printed, as for a failing hook.
