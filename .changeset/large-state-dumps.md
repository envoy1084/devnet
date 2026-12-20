---
"devnet": patch
---

Read responses of any size from devnet's own nodes. `anvil_dumpState` on a chain holding more than 10 MiB of state failed with viem's `ResponseBodyTooLargeError`; the chain transport, the capture fork, Docker engine setup and the Playwright wallet now send `maxResponseBodySize: false`.
