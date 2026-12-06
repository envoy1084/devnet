import { assert, describe, it } from "@effect/vitest"
import * as Anvil from "devnet/effect/Anvil"
import * as Backend from "devnet/effect/Backend"
import * as Family from "devnet/effect/Family"
import * as Source from "devnet/effect/Source"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"

import { liveServices } from "../processes.test-utils.ts"

const services = Layer.provideMerge(Backend.layerProcess, liveServices)
const sink = "0x00000000000000000000000000000000000d0d0d"

const rpc = (url: string, method: string, params: ReadonlyArray<unknown> = []) =>
  Effect.promise(() =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })
    }).then((response) => response.json() as Promise<{ readonly result: unknown }>)
  ).pipe(Effect.map((response) => response.result))

interface Block {
  readonly number: string
  readonly timestamp: string
  readonly baseFeePerGas: string
  readonly transactions: ReadonlyArray<unknown>
}

const block = (url: string, tag: string) =>
  Effect.map(rpc(url, "eth_getBlockByNumber", [tag, false]), (b) => b as Block)

const start = Effect.fnUntraced(function*(overrides: Partial<Anvil.Config> = {}) {
  const fs = yield* FileSystem.FileSystem
  const directory = yield* fs.makeTempDirectoryScoped()
  return yield* Anvil.start({
    chain: "l1",
    family: Family.ethereum,
    hardfork: "mainnet",
    chainId: 31337,
    source: Source.empty(),
    options: {},
    timestampInterval: 12,
    directory: `${directory}/l1`,
    ...overrides
  })
})

// Sends one transaction from each account at once and returns the block number of every receipt.
const burst = (anvil: Anvil.Instance) =>
  Effect.forEach(
    anvil.accounts,
    (account) =>
      Effect.map(
        rpc(anvil.rpcUrl, "eth_sendTransactionSync", [{ from: account.address, to: sink, value: "0x1" }]),
        (receipt) => BigInt((receipt as { readonly blockNumber: string }).blockNumber)
      ),
    { concurrency: "unbounded" }
  )

describe("Anvil determinism", () => {
  // Coalescing groups a burst into one block on an idle machine but is best-effort under load; exact block contents
  // come from manual mining, which this checks.
  it.live("with manual mining, a 30-transaction burst lands in the block mined next", () =>
    Effect.gen(function*() {
      const anvil = yield* start({ options: { accounts: { count: 30 }, mining: { mode: "manual" } } })

      for (let run = 1; run <= 10; run++) {
        yield* Effect.forEach(
          anvil.accounts,
          (account) => rpc(anvil.rpcUrl, "eth_sendTransaction", [{ from: account.address, to: sink, value: "0x1" }]),
          { concurrency: "unbounded" }
        )
        yield* rpc(anvil.rpcUrl, "anvil_mine", ["0x1"])
        const mined = yield* block(anvil.rpcUrl, "latest")

        assert.strictEqual(BigInt(mined.number), BigInt(run), `run ${run}`)
        assert.strictEqual(mined.transactions.length, 30, `run ${run}`)
      }
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("block timestamps are the genesis time plus the interval per block", () =>
    Effect.gen(function*() {
      const anvil = yield* start()

      yield* rpc(anvil.rpcUrl, "anvil_mine", ["0x5"])
      const timestamps = yield* Effect.forEach([1, 2, 3, 4, 5], (n) =>
        Effect.map(block(anvil.rpcUrl, `0x${n.toString(16)}`), (b) => BigInt(b.timestamp)))

      assert.deepStrictEqual(
        timestamps,
        [1, 2, 3, 4, 5].map((n) =>
          Anvil.defaults.genesisTimestamp + BigInt(12 * n)
        )
      )
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("the base fee stays zero across a burst", () =>
    Effect.gen(function*() {
      const anvil = yield* start({ options: { accounts: { count: 30 } } })

      yield* burst(anvil)
      yield* rpc(anvil.rpcUrl, "anvil_mine", ["0x1"])

      assert.strictEqual(BigInt((yield* block(anvil.rpcUrl, "0x1")).baseFeePerGas), BigInt(0))
      assert.strictEqual(BigInt((yield* block(anvil.rpcUrl, "latest")).baseFeePerGas), BigInt(0))
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("16 concurrent starts get 16 distinct ports and all answer", () =>
    Effect.gen(function*() {
      const anvils = yield* Effect.forEach(Array.from({ length: 16 }), () => start(), { concurrency: "unbounded" })

      const chainIds = yield* Effect.forEach(anvils, (anvil) => rpc(anvil.rpcUrl, "eth_chainId"), {
        concurrency: "unbounded"
      })

      assert.strictEqual(new Set(anvils.map((anvil) => anvil.port)).size, 16)
      assert.isTrue(chainIds.every((id) => id === "0x7a69"))
    }).pipe(Effect.scoped, Effect.provide(services)))

  it.live("manual mining mines only on request", () =>
    Effect.gen(function*() {
      const anvil = yield* start({ options: { mining: { mode: "manual" } } })
      const from = anvil.accounts[0]!.address

      const hash = yield* rpc(anvil.rpcUrl, "eth_sendTransaction", [{ from, to: sink, value: "0x1" }])
      const pending = yield* rpc(anvil.rpcUrl, "eth_getTransactionReceipt", [hash])
      yield* rpc(anvil.rpcUrl, "anvil_mine", ["0x1"])
      const mined = yield* rpc(anvil.rpcUrl, "eth_getTransactionReceipt", [hash])

      assert.isNull(pending)
      assert.strictEqual((mined as { readonly blockNumber: string }).blockNumber, "0x1")
    }).pipe(Effect.scoped, Effect.provide(services)))
})
