/**
 * A devnet for eth-infinitism's bundler-spec-tests: anvil with the `aa` module's EntryPoint v0.8 and the dev bundler
 * under `DevBundler.specTestProfile`. Prints `{ node, bundler, entryPoint }` as one JSON line, then serves until it is
 * stopped (SIGINT or SIGTERM). Run by `node scripts/bin.ts bundler-spec run`.
 */
import { createDevnet, defineDevnet, ethereum } from "devnet"
import * as Bundler from "devnet/effect/Bundler"
import * as DevBundler from "devnet/effect/DevBundler"
import { aa, entryPointAddresses } from "devnet/modules/aa"

const devnet = await createDevnet(
  defineDevnet({
    id: "bundler-spec",
    // The suite signs EIP-7702 authorizations for chain 1337, and expects each transaction mined at once.
    chains: { l1: ethereum({ chainId: 1337, anvil: { mining: { mode: "auto" } } }) },
    modules: [aa({ chains: ["l1"], entryPoints: ["0.8"], bundler: Bundler.dev(DevBundler.specTestProfile) })]
  })
)

console.log(JSON.stringify({
  node: devnet.l1.rpcUrl,
  bundler: devnet.l1.aa.bundler!.url,
  entryPoint: entryPointAddresses["0.8"]
}))
