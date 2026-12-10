---
"devnet": patch
---

A slot no longer fails to start with "Unexpected end of JSON input" when it finds a lock whose owner file another process is still writing: it waits for that lock as it does for any held lock.
