---
"devnet": patch
---

A chain that listens on several `server.host` addresses without a fixed port now serves all of them on one port. anvil gave each address a port of its own, so a container reaching the chain through the bridge gateway was refused.
