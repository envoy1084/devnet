import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, type DevnetError, ethereum, isDevnetError } from "devnet"
import { parseEther } from "viem"

const keyless = "0x000000000000000000000000000000000000dEaD"
const local = defineDevnet({ id: "promise-isolation", chains: { l1: ethereum() } })

const rejection = (promise: Promise<unknown>) =>
  promise.then(() => assert.fail("the call resolved"), (error: unknown) => error)

describe("Promise isolation", () => {
  it("isolate reverts when its block ends, and reset returns to the baseline", async () => {
    await using devnet = await createDevnet(local, { handleSignals: false })
    const balance = () => devnet.l1.client.getBalance({ address: keyless })
    {
      await using isolation = await devnet.isolate()
      await devnet.l1.setBalance({ address: keyless, value: parseEther("1") })
      assert.strictEqual(await balance(), parseEther("1"))
      assert.strictEqual(isolation.snapshot._tag, "Snapshot")
    }
    assert.strictEqual(await balance(), BigInt(0))

    await devnet.l1.setBalance({ address: keyless, value: parseEther("2") })
    const snapshot = await devnet.snapshot()
    await devnet.l1.setBalance({ address: keyless, value: parseEther("3") })
    await devnet.revert(snapshot)
    assert.strictEqual(await balance(), parseEther("2"))
    await devnet.reset()
    assert.strictEqual(await balance(), BigInt(0))
  })

  it("rejects a snapshot from another instance of the same declaration", async () => {
    await using first = await createDevnet(local, { handleSignals: false })
    await using second = await createDevnet(local, { handleSignals: false })
    const foreign = await first.snapshot()
    const own = await second.snapshot()
    await second.l1.setBalance({ address: keyless, value: parseEther("1") })

    const error = await rejection(second.revert(foreign))

    assert.strictEqual(isDevnetError(error) && error.reason._tag, "SnapshotNotFound")
    assert.strictEqual(await second.l1.client.getBalance({ address: keyless }), parseEther("1"))
    await second.revert(structuredClone(own))
    assert.strictEqual(await second.l1.client.getBalance({ address: keyless }), BigInt(0))
  })

  it("an aborted reset rejects with the signal's reason; after stop, revert rejects with Disposed", async () => {
    const devnet = await createDevnet(local, { handleSignals: false })
    const snapshot = await devnet.l1.snapshot()
    const reason = new Error("not now")
    const aborted = await rejection(devnet.reset({ signal: AbortSignal.abort(reason) }))
    await devnet.stop()
    const disposed = await rejection(devnet.l1.revert(snapshot))

    assert.strictEqual(aborted, reason)
    assert.strictEqual(isDevnetError(disposed) && (disposed as DevnetError).reason._tag, "Disposed")
  })
})
