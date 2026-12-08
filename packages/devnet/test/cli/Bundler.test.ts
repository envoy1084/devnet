import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum } from "devnet"
import { aa } from "devnet/modules/aa"

import { start, workspace } from "./cli.test-utils.ts"

const rpc = async (url: string, method: string) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: [] })
  })
  return ((await response.json()) as { readonly result: unknown }).result
}

describe("devnet bundler", () => {
  it("serves the dev bundler for an anvil's deployed EntryPoints", async () => {
    await using devnet = await createDevnet(
      defineDevnet({
        id: "cli-bundler",
        chains: { l1: ethereum() },
        modules: [aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"] })]
      }),
      { handleSignals: false }
    )
    const space = workspace()
    const bundler = start(["bundler", "--rpc", devnet.l1.rpcUrl, "--json"], /^}$/, space.env)
    await bundler.ready
    const announced = JSON.parse(bundler.lines.join("\n")) as {
      readonly url: string
      readonly entryPoints: ReadonlyArray<{ readonly version: string; readonly address: string }>
    }
    assert.deepStrictEqual(announced.entryPoints.map((entryPoint) => entryPoint.version), ["0.7"])
    assert.deepStrictEqual(await rpc(announced.url, "eth_supportedEntryPoints"), [announced.entryPoints[0]!.address])
    assert.strictEqual(await rpc(announced.url, "eth_chainId"), "0x7a69")
    bundler.child.kill("SIGINT")
    await bundler.exited
    space.remove()
  })
})
