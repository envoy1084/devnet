---
"devnet": patch
---

Add `Module.serve(app, { host, port })`: serves an Effect HTTP app in this process until the scope closes and returns
its URL, so a process module's `start` can serve a gateway or a mock API that stops with the devnet.
