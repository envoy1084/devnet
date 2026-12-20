---
"devnet": patch
---

Start Vitest projects faster. Importing devnet no longer derives the Tempo node's dev keys (about 110 ms in the main process and in every test file's worker). The plugin starts every slot at once; slots after the first wait only for the first slot's setup modules, so a cold cache still runs setup once. A cached setup reads and checks only the layer it loads, and state files compress on the thread pool, so slots no longer take turns. A startup timeout now names slot 2 by the startup steps it waits on instead of "not begun, waits for slot 1".
