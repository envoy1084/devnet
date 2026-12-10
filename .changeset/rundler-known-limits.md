---
"devnet": patch
---

Document two Rundler limits and their workarounds. In safe mode, Rundler 0.11 refuses the first operation of a Kernel 3.3 account with "account uses banned opcode: CREATE2", because Kernel deploys through its FactoryStaker. Use `rundler({ safeMode: false })`, Alto, or the dev bundler. Rundler checks validity windows against the wall clock and has no option to use chain time. Run tests that move the chain's clock on Alto or the dev bundler.

Rundler's two refusals now end with a devnet note naming the cause and the workaround: the Kernel `CREATE2` refusal points to `rundler({ safeMode: false })`, and an expired validity window says Rundler uses the wall clock.
