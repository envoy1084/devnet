---
"devnet": patch
---

When a Vitest or Playwright slot fails to start, the global setup error now shows every cause and the last output of the process that crashed, such as a bundler's stack trace, and names the folder of the slot logs. The failed slot's log file keeps the same text.
