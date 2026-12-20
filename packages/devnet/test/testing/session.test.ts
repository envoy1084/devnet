import { assert, describe, it } from "@effect/vitest"
import { module } from "devnet"
import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import * as SetupModule from "devnet/effect/SetupModule"
import { callControl } from "devnet/internal/testing/control"
import { decodeDescriptor, pickSlot } from "devnet/internal/testing/descriptor"
import { startSession } from "devnet/internal/testing/session"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Result from "effect/Result"
import { parseEther } from "viem"

import { anvilServices } from "../anvil.test-utils.ts"
import { tokenAbi, tokenBytecode } from "../fixtures/contracts/token.ts"

const holder = "0x00000000000000000000000000000000000016c2"

class Local extends Devnet.make("session").add({ l1: Chain.ethereum() }) {}
let setups = 0
const token = module({
  name: "token",
  version: "1",
  chains: ["l1"],
  setup: async (ctx) => {
    setups++
    return { token: await ctx.deploy({ label: "token", abi: tokenAbi, bytecode: tokenBytecode }) }
  }
})
class WithSetup extends Devnet.make("session-setup").add({ l1: Chain.ethereum() }).enable(token) {}
class Changed extends Devnet.make("session").add({ l1: Chain.ethereum({ chainId: 4242 }) }) {}

const withSession = <A, E, R>(
  f: (session: Effect.Success<ReturnType<typeof startSession>>) => Effect.Effect<A, E, R>
) =>
  Effect.scoped(Effect.gen(function*() {
    const logsDir = yield* FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped())
    return yield* f(yield* startSession(Local, { slots: 2, logsDir, startupTimeout: 60_000 }))
  })).pipe(Effect.provide(anvilServices))

const balanceOn = (url: string) =>
  Effect.promise(async () => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [holder, "latest"] })
    })
    return BigInt(((await response.json()) as { readonly result: string }).result)
  })

describe("test sessions", () => {
  it.live("start slots with their own nodes and a descriptor that survives structuredClone", () =>
    withSession((session) =>
      Effect.gen(function*() {
        const descriptor = session.descriptor()
        const cloned = decodeDescriptor(structuredClone(descriptor))
        const second = Result.getOrThrow(pickSlot(cloned, "2"))

        assert.deepStrictEqual(cloned, descriptor)
        assert.strictEqual(descriptor.fingerprint, Devnet.fingerprint(Local))
        assert.notStrictEqual(descriptor.slots[0]!.manifest.chains.l1!.rpcUrl, second.manifest.chains.l1!.rpcUrl)
        assert.isTrue(Result.isFailure(pickSlot(cloned, "3")))
        assert.isTrue(Result.isFailure(pickSlot(cloned, undefined)))
      })
    ))

  it.live("snapshots, reverts and resets a slot through the control channel, with the token only", () =>
    withSession((session) =>
      Effect.gen(function*() {
        const { control, slots } = session.descriptor()
        const url = slots[0]!.manifest.chains.l1!.rpcUrl
        const l1 = session.slots()[0]!.handle.chains.l1 as unknown as Chain.Handle
        const { id } = yield* Effect.promise(() => callControl(control, "devnet_snapshot", { slot: 1 }))
        yield* l1.setBalance({ address: holder, value: parseEther("3") })
        const written = yield* balanceOn(url)
        yield* Effect.promise(() => callControl(control, "devnet_revert", { slot: 1, id, release: true }))
        const reverted = yield* balanceOn(url)
        yield* l1.setBalance({ address: holder, value: parseEther("4") })
        yield* Effect.promise(() => callControl(control, "devnet_baseline", { slot: 1 }))
        const reset = yield* balanceOn(url)
        const refused = yield* Effect.promise(() =>
          callControl({ ...control, token: "0".repeat(64) }, "devnet_snapshot", { slot: 1 }).then(
            () => "accepted",
            (error: Error) => error.message
          )
        )
        const released = yield* Effect.promise(() =>
          callControl(control, "devnet_revert", { slot: 1, id }).then(() => "reverted", (error: Error) => error.message)
        )

        assert.strictEqual(written, parseEther("3"))
        assert.strictEqual(reverted, BigInt(0))
        assert.strictEqual(reset, BigInt(0))
        assert.include(refused, "HTTP 401")
        assert.include(released, "no snapshot")
      })
    ))

  it.live("runs setup once on an empty cache, and every slot starts from the layer the first one wrote", () =>
    Effect.scoped(Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const logsDir = yield* fs.makeTempDirectoryScoped()
      const cache = yield* fs.makeTempDirectoryScoped()
      const before = setups
      const session = yield* startSession(WithSetup, { slots: 3, logsDir, startupTimeout: 60_000 }).pipe(
        Effect.provideService(SetupModule.CacheDirectory, cache),
        Effect.provideService(SetupModule.CacheMode, "use")
      )
      const tokens = session.descriptor().slots.map((slot) =>
        (slot.manifest.chains.l1!.modules.token!.setup as { readonly data: unknown }).data
      )

      assert.strictEqual(setups - before, 1)
      assert.lengthOf(tokens, 3)
      assert.deepStrictEqual(tokens[1], tokens[0])
      assert.deepStrictEqual(tokens[2], tokens[0])
    })).pipe(Effect.provide(anvilServices)))

  it.live("rebuilds for a changed declaration, and stops every node with its scope", () =>
    Effect.gen(function*() {
      const urls = yield* withSession((session) =>
        Effect.gen(function*() {
          const before = session.descriptor()
          yield* session.rebuild(Changed)
          const after = session.descriptor()
          const chainId = yield* (session.slots()[0]!.handle.chains.l1 as unknown as Chain.Handle).use((client) =>
            client.getChainId()
          )

          assert.notStrictEqual(after.fingerprint, before.fingerprint)
          assert.strictEqual(chainId, 4242)
          return after.slots.map((slot) => slot.manifest.chains.l1!.rpcUrl)
        })
      )
      const reachable = yield* Effect.forEach(urls, (url) =>
        Effect.promise(() => fetch(url, { method: "POST", body: "{}" }).then(() => true, () => false)))

      assert.deepStrictEqual(reachable, [false, false])
    }))
})
