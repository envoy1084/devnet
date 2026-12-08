import { assert, describe, layer } from "@effect/vitest"
import { use } from "devnet/effect/internal/chainUse"
import * as Verbs from "devnet/effect/internal/chainVerbs"
import * as Effect from "effect/Effect"
import { type Address, type Hex, numberToHex, parseEther } from "viem"

import { tokenAbi } from "../fixtures/contracts/token.ts"
import { genesisTimestamp, isolated, TestChain } from "./chain.test-utils.ts"

const keyless: Address = "0x000000000000000000000000000000000000dEaD"

layer(TestChain.layer, { excludeTestServices: true })((it) => {
  describe("balances", () => {
    it.effect("addBalance adds to the balance", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          yield* use(client, (c) => c.devnet.addBalance({ address: keyless, value: parseEther("2") }))
          yield* use(client, (c) => c.devnet.addBalance({ address: keyless, value: parseEther("1") }))
          const balance = yield* use(client, (c) => c.getBalance({ address: keyless }))

          assert.strictEqual(balance, parseEther("3"))
        })
      ))

    it.effect("dealErc20 and setErc20Allowance write the token's storage", () =>
      isolated(({ client, other, token }) =>
        Effect.gen(function*() {
          yield* use(client, (c) => c.devnet.dealErc20({ token, to: keyless, amount: BigInt(500) }))
          yield* use(client, (c) =>
            c.devnet.setErc20Allowance({ token, owner: keyless, spender: other, amount: BigInt(7) }))
          const balance = yield* use(client, (c) =>
            c.readContract({ address: token, abi: tokenAbi, functionName: "balanceOf", args: [keyless] }))
          const allowance = yield* use(client, (c) =>
            c.readContract({ address: token, abi: tokenAbi, functionName: "allowance", args: [keyless, other] }))

          assert.strictEqual(balance, BigInt(500))
          assert.strictEqual(allowance, BigInt(7))
        })
      ))
  })

  describe("impersonation", () => {
    const sendFrom = (client: TestChain["Service"]["client"], from: Address, to: Address) =>
      use(client, async (c) => {
        const hash = await c.sendTransaction({ account: from, to, value: BigInt(1) })
        return (await c.waitForTransactionReceipt({ hash })).status
      })

    it.effect("impersonate sends from a keyless address until its scope closes", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          yield* Verbs.setBalance(client, { address: keyless, value: parseEther("1") })
          const status = yield* Effect.scoped(
            Effect.flatMap(Verbs.impersonate(client, { address: keyless }), (whale) =>
              sendFrom(client, whale.address, other))
          )
          const after = yield* Effect.flip(sendFrom(client, keyless, other))

          assert.strictEqual(status, "success")
          assert.strictEqual(after.reason._tag, "RpcFailed")
          assert.strictEqual(client.transport.devnet.impersonations.size, 0)
        })
      ))

    it.effect("a nested impersonation stays active until the outer scope closes", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          yield* Verbs.setBalance(client, { address: keyless, value: parseEther("1") })
          const whileOuter = yield* Effect.scoped(Effect.gen(function*() {
            yield* Verbs.impersonate(client, { address: keyless })
            yield* Effect.scoped(Verbs.impersonate(client, { address: keyless }))
            return yield* sendFrom(client, keyless, other)
          }))
          const afterOuter = yield* Effect.flip(sendFrom(client, keyless, other))

          assert.strictEqual(whileOuter, "success")
          assert.strictEqual(afterOuter.reason._tag, "RpcFailed")
        })
      ))

    it.effect("setAutoImpersonate lets any address send", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          yield* Verbs.setBalance(client, { address: keyless, value: parseEther("1") })
          yield* use(client, (c) => c.devnet.setAutoImpersonate({ enabled: true }))
          const status = yield* sendFrom(client, keyless, other).pipe(
            Effect.ensuring(use(client, (c) => c.devnet.setAutoImpersonate({ enabled: false })).pipe(Effect.orDie))
          )

          assert.strictEqual(status, "success")
        })
      ))

    it.effect("impersonateSignature is accepted", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const signature = `0x${"11".repeat(65)}` as Hex
          const result = yield* use(client, (c) => c.devnet.impersonateSignature({ signature, address: keyless }))

          assert.isNull(result)
        })
      ))
  })

  describe("mining and time", () => {
    it.effect("mineAt mines one block at the exact timestamp", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const latest = yield* use(client, (c) => c.getBlock())
          const timestamp = latest.timestamp + BigInt(1000)
          yield* use(client, (c) => c.devnet.mineAt({ timestamp }))
          const mined = yield* use(client, (c) => c.getBlock())

          assert.strictEqual(mined.number, latest.number + BigInt(1))
          assert.strictEqual(mined.timestamp, timestamp)
        })
      ))

    it.effect("mineDetailed returns the mined blocks", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const latest = yield* use(client, (c) => c.getBlock())
          const blocks = yield* use(
            client,
            (c) => c.devnet.mineDetailed({ blocks: 2, timestamp: latest.timestamp + BigInt(100) })
          )

          assert.deepStrictEqual(blocks.map((block) => block.number), [
            latest.number + BigInt(1),
            latest.number + BigInt(2)
          ])
          assert.strictEqual(blocks[0]!.timestamp, latest.timestamp + BigInt(100))
        })
      ))

    it.effect("the mining mode round trips", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const interval = yield* use(client, (c) => c.devnet.getIntervalMining())
          yield* use(client, (c) => c.devnet.setMiningPaused({ paused: true }))
          const paused = yield* use(client, (c) => c.devnet.getMiningPaused())
          yield* use(client, (c) => c.devnet.setMiningPaused({ paused: false }))
          const resumed = yield* use(client, (c) => c.devnet.getMiningPaused())

          assert.isNull(interval)
          assert.isTrue(paused)
          assert.isFalse(resumed)
        })
      ))

    it.effect("the clock reads the pinned genesis and moves with setTime", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const genesis = yield* use(client, (c) => c.devnet.getGenesisTime())
          const offset = yield* use(client, (c) => c.devnet.setTime({ timestamp: genesisTimestamp }))
          const wallTime = yield* use(client, (c) => c.devnet.getLastBlockWallTime())

          assert.strictEqual(genesis, genesisTimestamp)
          assert.strictEqual(typeof offset, "bigint")
          assert.isTrue(wallTime > BigInt(0))
        })
      ))
  })

  describe("block environment", () => {
    it.effect("setNextBlockPrevRandao sets the next block's mix hash", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const value = `0x${"ab".repeat(32)}` as Hex
          yield* use(client, (c) => c.devnet.setNextBlockPrevRandao({ value }))
          yield* Verbs.mine(client)
          const block = yield* use(client, (c) => c.getBlock())

          assert.strictEqual(block.mixHash, value)
        })
      ))

    it.effect("setNextBlockParentBeaconBlockRoot is accepted", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const root = `0x${"cd".repeat(32)}` as Hex
          const result = yield* use(client, (c) => c.devnet.setNextBlockParentBeaconBlockRoot({ root }))

          assert.isNull(result)
        })
      ))

    it.effect("setChainId changes the node's chain id", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const original = yield* use(client, (c) => c.getChainId())
          yield* use(client, (c) => c.devnet.setChainId({ id: 4242 }))
          const changed = yield* use(client, (c) => c.getChainId()).pipe(
            Effect.ensuring(use(client, (c) => c.devnet.setChainId({ id: original })).pipe(Effect.orDie))
          )

          assert.strictEqual(changed, 4242)
        })
      ))
  })

  describe("pool", () => {
    // Pending transactions need automine off; the finalizer turns it back on for the next test.
    const manualMining = (client: TestChain["Service"]["client"]) =>
      Effect.acquireRelease(
        use(client, (c) => c.setAutomine(false)),
        () => use(client, (c) => c.setAutomine(true)).pipe(Effect.orDie)
      )

    it.effect("the pool actions read and empty pending transactions", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          yield* manualMining(client)
          const sender = client.account.address
          yield* use(client, (c) => c.sendTransaction({ to: other, value: BigInt(1) }))
          const content = yield* use(client, (c) => c.devnet.getTxpoolContentFrom({ address: sender }))
          yield* use(client, (c) => c.devnet.removePoolTransactions({ sender }))
          const afterRemove = yield* use(client, (c) => c.getTxpoolStatus())
          yield* use(client, (c) => c.sendTransaction({ to: other, value: BigInt(1) }))
          yield* use(client, (c) => c.devnet.dropAllTransactions())
          const afterDrop = yield* use(client, (c) => c.getTxpoolStatus())
          yield* use(client, (c) => c.sendTransaction({ to: other, value: BigInt(1) }))
          yield* use(client, (c) => c.devnet.clearTxpool())
          const afterClear = yield* use(client, (c) => c.getTxpoolStatus())

          assert.strictEqual(Object.keys(content.pending).length, 1)
          assert.strictEqual(afterRemove.pending, 0)
          assert.strictEqual(afterDrop.pending, 0)
          assert.strictEqual(afterClear.pending, 0)
        }).pipe(Effect.scoped)
      ))
  })

  describe("lifecycle", () => {
    it.effect("reorg replaces the last block with one holding the given transaction", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          yield* Verbs.mine(client)
          const before = yield* use(client, (c) => c.getBlock())
          yield* use(client, (c) =>
            c.devnet.reorg({
              depth: 1,
              transactions: [{
                transaction: { from: client.account.address, to: other, value: numberToHex(BigInt(1)) },
                block: 0
              }]
            }))
          const after = yield* use(client, (c) => c.getBlock())

          assert.strictEqual(after.number, before.number)
          assert.notStrictEqual(after.hash, before.hash)
          assert.strictEqual(after.transactions.length, 1)
        })
      ))

    it.effect("rollback removes the last block", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          yield* Verbs.mine(client, { blocks: 2 })
          const before = yield* use(client, (c) => c.getBlockNumber())
          yield* use(client, (c) => c.devnet.rollback())
          const after = yield* use(client, (c) => c.getBlockNumber())

          assert.strictEqual(after, before - BigInt(1))
        })
      ))

    it.effect("dumpState returns gzipped state", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const state = yield* use(client, (c) => c.devnet.dumpState({ preserveHistorical: false }))

          assert.isTrue(state.startsWith("0x1f8b"))
        })
      ))
  })
})
