import { assert, describe, it } from "@effect/vitest"
import * as fs from "node:fs"

import { chainIdAt, config, run, start, workspace } from "./cli.test-utils.ts"

describe("devnet up", () => {
  it("writes the manifest and .env once ready, and removes them on Ctrl-C", async () => {
    const space = workspace()
    const manifest = space.file("manifest.json")
    const env = space.file(".env")
    const up = start(
      ["up", config("devnet"), "--manifest", manifest, "--env-path", env, "--env-prefix", "VITE_DEVNET_"],
      /Press Ctrl-C/,
      space.env
    )
    await up.ready

    const written = JSON.parse(fs.readFileSync(manifest, "utf8")) as {
      readonly chains: Readonly<Record<string, { readonly rpcUrl: string; readonly chainId: number }>>
    }
    assert.deepStrictEqual(Object.keys(written.chains), ["l1", "opChain"])
    assert.strictEqual(await chainIdAt(written.chains.opChain!.rpcUrl), 4242)
    const lines = fs.readFileSync(env, "utf8").split("\n")
    assert.include(lines, `VITE_DEVNET_OP_CHAIN_RPC_URL=${written.chains.opChain!.rpcUrl}`)
    assert.include(lines, "VITE_DEVNET_OP_CHAIN_CHAIN_ID=4242")

    // A second devnet on the same manifest fails at once instead of overwriting it.
    const second = await run(
      ["up", config("devnet"), "--manifest", manifest, "--env-path", space.file("other.env")],
      space.env
    )
    assert.strictEqual(second.code, 1)
    assert.include(second.stderr, "belongs to a devnet that is still running")

    up.child.kill("SIGINT")
    await up.exited
    assert.isFalse(fs.existsSync(manifest))
    assert.isFalse(fs.existsSync(env))
    assert.isUndefined(await chainIdAt(written.chains.l1!.rpcUrl))
    space.remove()
  })

  it("never replaces an env file it did not write", async () => {
    const space = workspace()
    fs.writeFileSync(space.file(".env"), "API_KEY=secret\n")
    const result = await run(
      ["up", config("devnet"), "--manifest", space.file("manifest.json"), "--env-path", space.file(".env")],
      space.env
    )
    assert.strictEqual(result.code, 1)
    assert.include(result.stderr, "was not written by devnet up")
    assert.strictEqual(fs.readFileSync(space.file(".env"), "utf8"), "API_KEY=secret\n")
    space.remove()
  })

  it("replaces a manifest a killed devnet left behind", async () => {
    const space = workspace()
    const manifest = space.file("manifest.json")
    fs.writeFileSync(manifest, JSON.stringify({ chains: { l1: { rpcUrl: "http://127.0.0.1:1" } } }))
    const up = start(
      ["up", config("devnet"), "--manifest", manifest, "--env-path", space.file(".env"), "--json"],
      /^}$/,
      space.env
    )
    await up.ready
    const written = JSON.parse(fs.readFileSync(manifest, "utf8")) as { readonly devnet: string }
    assert.strictEqual(written.devnet, "cli")
    up.child.kill("SIGINT")
    await up.exited
    space.remove()
  })
})
