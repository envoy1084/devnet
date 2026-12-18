import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, type DevnetError, ethereum, isDevnetError } from "devnet"
import { ClientClosedError } from "devnet/viem"
import { encodeFunctionData, type Hash, parseEther } from "viem"

import { outerAbi, outerBytecode } from "../fixtures/contracts/revert.ts"
import { sidecar } from "../fixtures/sidecarModule.fixture.ts"
import { status as httpStatus } from "./promise.test-utils.ts"

const keyless = "0x000000000000000000000000000000000000dEaD"
const unknownHash = `0x${"ab".repeat(32)}` as Hash
const single = defineDevnet({ id: "single", chains: { l1: ethereum() } })

const rejection = (promise: Promise<unknown>) =>
  promise.then(() => assert.fail("the call resolved"), (error: unknown) => error)

const reasonOf = (error: unknown) => (isDevnetError(error) ? (error as DevnetError).reason._tag : String(error))

describe("Promise handles", () => {
  describe("stop", () => {
    it("returns one promise, and later calls reject with Disposed", async () => {
      const devnet = await createDevnet(single, { handleSignals: false })
      const first = devnet.stop()
      const second = devnet.stop()
      await first

      assert.strictEqual(first, second)
      assert.strictEqual(reasonOf(await rejection(devnet.restart())), "Disposed")
      assert.strictEqual(reasonOf(await rejection(devnet.l1.mine())), "Disposed")
    })

    it("a call in flight rejects with Disposed", async () => {
      const devnet = await createDevnet(single, { handleSignals: false })
      // The handler is attached now: the call rejects while `stop` is still running.
      const waiting = rejection(devnet.l1.use((client) => client.waitForTransactionReceipt({ hash: unknownHash })))
      await devnet.stop()

      assert.strictEqual(reasonOf(await waiting), "Disposed")
    })

    it("the client refuses requests afterwards, without sending them", async () => {
      const devnet = await createDevnet(single, { handleSignals: false })
      const { client } = devnet.l1
      await devnet.stop()
      const logged = client.transport.devnet.rpcLog.entries().length

      assert.isTrue((await rejection(client.getBlockNumber())) instanceof ClientClosedError)
      assert.strictEqual(client.transport.devnet.rpcLog.entries().length, logged)
    })
  })

  describe("calls", () => {
    it("an aborted call rejects with exactly the signal's reason", async () => {
      await using devnet = await createDevnet(single, { handleSignals: false })
      const controller = new AbortController()
      const reason = new Error("not waiting any more")
      const waiting = rejection(
        devnet.l1.use((client) => client.waitForTransactionReceipt({ hash: unknownHash }), {
          signal: controller.signal
        })
      )
      controller.abort(reason)

      assert.strictEqual(await waiting, reason)
      assert.strictEqual(await devnet.l1.client.getChainId(), 31337)
    })

    it("a failure rejects with the core's DevnetError, decoded as on the Effect side", async () => {
      await using devnet = await createDevnet(single, { handleSignals: false })
      const { client } = devnet.l1
      const receipt = await client.waitForTransactionReceipt({
        hash: await client.deployContract({ abi: outerAbi, bytecode: outerBytecode })
      })
      const data = encodeFunctionData({ abi: outerAbi, functionName: "callFail", args: ["nope"] })
      const error = await rejection(devnet.l1.send({ to: receipt.contractAddress!, data, gas: BigInt(200_000) }))

      assert.strictEqual(reasonOf(error), "ContractReverted")
      assert.include((error as Error).message, "nope")
    })

    it("concurrent impersonations stay active until the last account is disposed", async () => {
      await using devnet = await createDevnet(single, { handleSignals: false })
      const { client } = devnet.l1
      await devnet.l1.setBalance({ address: keyless, value: parseEther("1") })
      {
        const [first, second] = await Promise.all([
          devnet.l1.impersonate({ address: keyless }),
          devnet.l1.impersonate({ address: keyless })
        ])
        await using whale = second
        await first[Symbol.asyncDispose]()
        const hash = await client.sendTransaction({ account: whale, to: devnet.accounts[0]!.address, value: 1n })
        assert.strictEqual((await client.waitForTransactionReceipt({ hash })).status, "success")
      }

      await rejection(client.sendTransaction({ account: keyless, to: devnet.accounts[0]!.address, value: 1n }))
      await devnet.l1.impersonate({ address: keyless })
    })
  })

  describe("modules", () => {
    it("a module's Promise fields are on its chains", async () => {
      await using devnet = await createDevnet(
        defineDevnet({ id: "mods", chains: { l1: ethereum() }, modules: [sidecar({ chains: ["l1"] })] }),
        { handleSignals: false }
      )

      assert.strictEqual(await httpStatus(devnet.l1.sidecar.url, "/health"), 200)
      // The baseline taken at startup covers the module's participant.
      assert.strictEqual(await devnet.l1.sidecar.snapshots(), 1)
    })
  })
})
