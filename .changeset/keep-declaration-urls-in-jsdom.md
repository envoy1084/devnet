---
"devnet": patch
---

The Vitest plugin now loads a declaration that reads its files by `new URL("…", import.meta.url)` in a jsdom or
happy-dom project. Before, Vite's browser transform rewrote those URLs into served ones, and importing the
declaration failed with `The URL must be of scheme file`. The plugin keeps them file URLs in the declaration and the
modules it imports; the test's own modules are transformed as before.
