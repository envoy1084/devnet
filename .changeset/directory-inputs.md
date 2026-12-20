---
"devnet": patch
---

Accept a directory as a setup module input: `inputs: { src: { directory, include } }` hashes the relative path and
contents of every file the `include` globs match, so a new or edited helper file rebuilds the module's cached layer.
