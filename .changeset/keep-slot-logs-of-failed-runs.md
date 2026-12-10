---
"devnet": patch
---

The Vitest plugin now keeps the slot logs of a run that did not pass, in `<logsDir>/<session>/`, and prints where they are. Before, it deleted them at the end of every run, so after a failure only the reports' last lines were left. A run whose tests all passed still deletes them.
