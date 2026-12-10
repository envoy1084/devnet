---
"devnet": patch
---

`alto()` now fails at start with `VersionUnsupported` when your project overrides Alto's `fastify`, `@fastify/cors` or `@fastify/websocket` to another major, instead of starting an Alto that crashes. The error names the override to remove, such as `"@pimlico/alto>fastify"`.
