---
"devnet": patch
---

With `Bundler.alto()` or `Bundler.rundler()`, a test after a reverted test no longer waits forever for its user operation's receipt when it runs in a Vitest worker (`DevnetTest.isolated` on a slot). The bundler now catches up with a revert before the first request that reaches its URL, from any process, instead of while that request's operation waits to be bundled.
