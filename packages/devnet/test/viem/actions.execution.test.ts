import { assert, describe, layer } from "@effect/vitest"
import { use } from "devnet/effect/internal/chainUse"
import * as Verbs from "devnet/effect/internal/chainVerbs"
import * as Effect from "effect/Effect"
import { decodeFunctionResult, encodeFunctionData, type Hash, parseEther } from "viem"

import { innerAbi, outerAbi } from "../fixtures/contracts/revert.ts"
import { tokenAbi } from "../fixtures/contracts/token.ts"
import { isolated, TestChain } from "./chain.test-utils.ts"

const keyless = "0x000000000000000000000000000000000000dEaD"

// The RPC methods a client sent while `effect` ran.
const sentDuring = Effect.fnUntraced(
  function*<A, E, R>(client: TestChain["Service"]["client"], effect: Effect.Effect<A, E, R>) {
    const log = client.transport.devnet.rpcLog
    const before = log.tail(1)[0]?.id ?? 0
    const result = yield* effect
    return [result, log.entries().filter((entry) => entry.id > before).map((entry) => entry.method)] as const
  }
)

layer(TestChain.layer, { excludeTestServices: true })((it) => {
  describe("introspection", () => {
    it.effect("metadata and nodeInfo describe the node", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const metadata = yield* use(client, (c) => c.devnet.metadata())
          const info = yield* use(client, (c) => c.devnet.nodeInfo())

          assert.match(metadata.clientVersion, /^anvil\/v\d+\.\d+\.\d+/)
          assert.strictEqual(metadata.chainId, client.chain.id)
          assert.isAtLeast(Object.keys(metadata.snapshots).length, 1)
          assert.strictEqual(info.environment.chainId, client.chain.id)
          assert.strictEqual(info.network, "ethereum")
          assert.strictEqual(info.currentBlockNumber, metadata.latestBlockNumber)
        })
      ))

    it.effect("the blob getters return null for unknown hashes", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const hash = `0x${"00".repeat(32)}` as Hash
          const blob = yield* use(client, (c) => c.devnet.getBlobByHash({ hash }))
          const blobs = yield* use(client, (c) => c.devnet.getBlobsByTransactionHash({ hash }))

          assert.isNull(blob)
          assert.isNull(blobs)
        })
      ))
  })

  describe("sends", () => {
    it.effect("sendTransactionSync returns a node-signed receipt in one request", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          yield* Verbs.setBalance(client, { address: keyless, value: parseEther("1") })
          const [receipt, sent] = yield* Effect.scoped(
            Effect.flatMap(Verbs.impersonate(client, { address: keyless }), (whale) =>
              sentDuring(
                client,
                use(client, (c) => c.devnet.sendTransactionSync({ from: whale.address, to: other, value: BigInt(1) }))
              ))
          )

          assert.strictEqual(receipt.status, "success")
          assert.strictEqual(receipt.from, keyless.toLowerCase())
          assert.deepStrictEqual(sent, ["eth_sendTransactionSync"])
        })
      ))

    // anvil 1.10.1 ignores the conditions; this fails once it enforces them, and the docs must change with it.
    it.effect("sendRawTransactionConditional sends without checking its conditions", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          const signed = yield* use(client, async (c) =>
            c.signTransaction(await c.prepareTransactionRequest({ to: other, value: BigInt(1) })))
          const hash = yield* use(client, (c) =>
            c.devnet.sendRawTransactionConditional({
              serializedTransaction: signed,
              conditions: { blockNumberMax: BigInt(0) }
            }))
          const receipt = yield* use(client, (c) =>
            c.waitForTransactionReceipt({ hash }))

          assert.strictEqual(receipt.status, "success")
        })
      ))

    it.effect("resend replaces a pending transaction", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          yield* Effect.acquireRelease(
            use(client, (c) => c.setAutomine(false)),
            () => use(client, (c) => c.setAutomine(true)).pipe(Effect.orDie)
          )
          const from = client.account.address
          const nonce = yield* use(client, (c) => c.getTransactionCount({ address: from }))
          const first = yield* use(client, (c) =>
            c.sendTransaction({ account: from, to: other, value: BigInt(1), nonce }))
          const second = yield* use(client, (c) =>
            c.devnet.resend({
              request: { from, to: other, value: BigInt(1), nonce },
              gasPrice: parseEther("0.0001", "gwei") * BigInt(1_000_000),
              gas: BigInt(21_000)
            }))
          const pending = yield* use(client, (c) =>
            c.devnet.getTxpoolContentFrom({ address: from }))

          assert.notStrictEqual(second, first)
          assert.strictEqual(pending.pending[String(nonce)]?.hash, second)
        }).pipe(Effect.scoped)
      ))
  })

  describe("simulation", () => {
    it.effect("callMany runs calls in order on the state the previous ones left", () =>
      isolated(({ client, other, token }) =>
        Effect.gen(function*() {
          const from = client.account.address
          const results = yield* use(client, (c) =>
            c.devnet.callMany({
              bundles: [{
                transactions: [
                  {
                    from,
                    to: token,
                    data: encodeFunctionData({ abi: tokenAbi, functionName: "approve", args: [other, BigInt(5)] })
                  },
                  {
                    from,
                    to: token,
                    data: encodeFunctionData({ abi: tokenAbi, functionName: "allowance", args: [from, other] })
                  }
                ]
              }]
            }))
          const allowance = decodeFunctionResult({
            abi: tokenAbi,
            functionName: "allowance",
            data: results[0]![1]!.value!
          })

          assert.strictEqual(results[0]!.length, 2)
          assert.strictEqual(allowance, BigInt(5))
        })
      ))

    it.effect("callBundle simulates signed transactions", () =>
      isolated(({ client, other }) =>
        Effect.gen(function*() {
          const signed = yield* use(
            client,
            async (c) => c.signTransaction(await c.prepareTransactionRequest({ to: other, value: BigInt(1) }))
          )
          const head = yield* use(client, (c) => c.getBlockNumber())
          const bundle = yield* use(
            client,
            (c) => c.devnet.callBundle({ transactions: [signed], blockNumber: head + BigInt(1) })
          )

          assert.strictEqual(bundle.results.length, 1)
          assert.strictEqual(bundle.results[0]!.gasUsed, BigInt(21_000))
          assert.strictEqual(bundle.totalGasUsed, BigInt(21_000))
        })
      ))
  })

  describe("tracing", () => {
    it.effect("traceCall shows the failing frame one call deep", () =>
      isolated(({ client, outer }) =>
        Effect.gen(function*() {
          const trace = yield* use(client, (c) =>
            c.devnet.traceCall({
              request: {
                from: client.account.address,
                to: outer,
                data: encodeFunctionData({ abi: outerAbi, functionName: "callDeny", args: [BigInt(7)] })
              }
            }))
          const inner = trace.calls![0]!

          assert.strictEqual(trace.error, "execution reverted")
          assert.strictEqual(inner.type, "STATICCALL")
          assert.strictEqual(inner.error, "execution reverted")
          assert.strictEqual(
            inner.input,
            encodeFunctionData({ abi: innerAbi, functionName: "deny", args: [BigInt(7)] })
          )
        })
      ))

    it.effect("traceTransaction returns the call tree of a mined transaction", () =>
      isolated(({ client, other, token }) =>
        Effect.gen(function*() {
          const hash = yield* use(client, (c) =>
            c.writeContract({ address: token, abi: tokenAbi, functionName: "approve", args: [other, BigInt(1)] }))
          yield* use(client, (c) =>
            c.waitForTransactionReceipt({ hash }))
          const trace = yield* use(client, (c) => c.devnet.traceTransaction({ hash }))

          assert.strictEqual(trace.type, "CALL")
          assert.strictEqual(trace.to, token.toLowerCase())
          assert.strictEqual(typeof trace.gasUsed, "bigint")
          assert.isUndefined(trace.error)
        })
      ))
  })
})
