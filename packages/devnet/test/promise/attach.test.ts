import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, type DevnetError, ethereum, isDevnetError } from "devnet"
import { attachDevnet, isolatedDevnet } from "devnet/promise/internal/attach"
import { parseEther } from "viem"

const keyless = "0x000000000000000000000000000000000000dEaD"
const shared = defineDevnet({ id: "shared", chains: { l1: ethereum() } })

const rejection = (promise: Promise<unknown>) =>
  promise.then(() => assert.fail("the call resolved"), (error: unknown) => error)

describe("attach and isolated facades", () => {
  it("a worker attaches from a cloned manifest, and stopping it leaves the devnet running", async () => {
    await using devnet = await createDevnet(shared, { handleSignals: false })
    await devnet.l1.setBalance({ address: keyless, value: parseEther("2") })
    const manifest = structuredClone(await devnet.manifest())

    const attached = await attachDevnet(shared, manifest)
    const balance = await attached.l1.client.getBalance({ address: keyless })
    const restart = await rejection(attached.l1.restart())
    await attached.stop()

    assert.strictEqual(balance, parseEther("2"))
    assert.strictEqual(attached.l1.rpcUrl, devnet.l1.rpcUrl)
    assert.strictEqual(isDevnetError(restart) && (restart as DevnetError).reason._tag, "Unsupported")
    assert.strictEqual((await devnet.l1.status())._tag, "Running")
    assert.strictEqual(await devnet.l1.client.getBalance({ address: keyless }), parseEther("2"))
  })

  it("an isolated devnet has its own nodes and state", async () => {
    await using devnet = await createDevnet(shared, { handleSignals: false })
    const manifest = await devnet.manifest()
    await using isolated = await isolatedDevnet(shared, manifest, { handleSignals: false })
    await devnet.l1.setBalance({ address: keyless, value: parseEther("5") })

    assert.notStrictEqual(isolated.l1.rpcUrl, devnet.l1.rpcUrl)
    assert.strictEqual(await isolated.l1.client.getBalance({ address: keyless }), BigInt(0))
  })
})
