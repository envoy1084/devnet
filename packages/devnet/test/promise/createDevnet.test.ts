import { assert, describe, it } from "@effect/vitest"
import { createDevnet, defineDevnet, ethereum, fork, isDevnetError, opStack, withChainIds } from "devnet"

import { dataDirectory, isRefused, occupiedPort, processesMentioning, silentUpstream } from "./promise.test-utils.ts"

describe("createDevnet", () => {
  it("starts the chains, with each at the top level and in chains, and stops them all", async () => {
    const data = dataDirectory()
    let urls: Array<string> = []
    {
      await using devnet = await createDevnet(
        defineDevnet({ id: "local", chains: { l1: ethereum(), op: opStack({ parent: "l1", chainId: 901 }) } }),
        { dataDir: data.directory, handleSignals: false }
      )
      urls = [devnet.l1.rpcUrl, devnet.op.rpcUrl]
      const ids = await Promise.all([devnet.l1.client.getChainId(), devnet.op.client.getChainId()])

      assert.strictEqual(devnet.op, devnet.chains.op)
      assert.deepStrictEqual(ids, [31337, 901])
      assert.deepStrictEqual(Object.keys(devnet), ["id", "chains", "accounts", "clientDefaults", "l1", "op"])
      assert.strictEqual(devnet.id, "local")
      assert.strictEqual(devnet.accounts[0]!.address, devnet.l1.client.account.address)
      assert.isAbove(processesMentioning(data.directory).length, 0)
    }

    assert.deepStrictEqual(await Promise.all(urls.map(isRefused)), [true, true])
    assert.deepStrictEqual(processesMentioning(data.directory), [])
    data.remove()
  })

  it("starts a declaration withChainIds derived on its new chain id", async () => {
    const data = dataDirectory()
    const local = defineDevnet({ id: "local", chains: { l1: ethereum() } })
    {
      await using devnet = await createDevnet(withChainIds(local, { l1: 1 }), {
        dataDir: data.directory,
        handleSignals: false
      })

      assert.strictEqual(devnet.id, "local@l1-1")
      assert.deepStrictEqual([await devnet.l1.client.getChainId(), devnet.l1.chainId], [1, 1])
    }
    data.remove()
  })

  it("rejects a startup failure itself and leaves no process", async () => {
    const data = dataDirectory()
    const occupied = await occupiedPort()
    const devnet = defineDevnet({
      chains: { l1: ethereum(), busy: ethereum({ anvil: { server: { port: occupied.port } } }) }
    })

    const error = await createDevnet(devnet, { dataDir: data.directory, handleSignals: false }).then(
      () => assert.fail("createDevnet resolved"),
      (error: unknown) => error
    )

    assert.isTrue(isDevnetError(error))
    assert.deepStrictEqual(processesMentioning(data.directory), [])
    await occupied.release()
    data.remove()
  })

  it("an abort during startup rejects with the signal's reason and stops what started", async () => {
    const data = dataDirectory()
    const upstream = await silentUpstream()
    const controller = new AbortController()
    const reason = new Error("test gave up")
    const devnet = defineDevnet({ chains: { l1: ethereum(), main: ethereum({ source: fork({ url: upstream.url }) }) } })

    const started = createDevnet(devnet, { dataDir: data.directory, handleSignals: false, signal: controller.signal })
    await upstream.requested
    controller.abort(reason)
    const error = await started.then(() => assert.fail("createDevnet resolved"), (error: unknown) => error)

    assert.strictEqual(error, reason)
    assert.deepStrictEqual(processesMentioning(data.directory), [])
    await upstream.release()
    data.remove()
  })

  it("an already aborted signal rejects before anything starts", async () => {
    const upstream = await silentUpstream()
    const reason = new Error("aborted before")
    const devnet = defineDevnet({ chains: { main: ethereum({ source: fork({ url: upstream.url }) }) } })

    const error = await createDevnet(devnet, { signal: AbortSignal.abort(reason), handleSignals: false }).then(
      () => assert.fail("createDevnet resolved"),
      (error: unknown) => error
    )

    assert.strictEqual(error, reason)
    assert.strictEqual(upstream.requests(), 0)
    await upstream.release()
  })
})
