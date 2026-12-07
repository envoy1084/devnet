import { assert, describe, it } from "@effect/vitest"
import * as Family from "devnet/effect/Family"
import { use } from "devnet/effect/internal/chainUse"
import { createDevnetClient, devnetTransport, localChain, makeTransportHandle, mirrorChain } from "devnet/viem"
import * as Effect from "effect/Effect"
import * as Redacted from "effect/Redacted"
import { privateKeyToAccount } from "viem/accounts"
import { base, mainnet, optimism } from "viem/chains"
import { tempoLocalnet } from "viem/tempo/chains"

import { anvilServices, startAnvil } from "../anvil.test-utils.ts"

describe("createDevnetClient", () => {
  it.live("reads the block number fresh after every mine", () =>
    Effect.gen(function*() {
      const anvil = yield* startAnvil()
      const handle = makeTransportHandle({ rpcUrl: anvil.rpcUrl, chain: "l1", chainId: anvil.chainId })
      const client = createDevnetClient({
        chain: localChain(mainnet, { id: anvil.chainId, rpcUrl: anvil.rpcUrl }),
        transport: devnetTransport(handle)
      })

      const before = yield* use(client, (c) => c.getBlockNumber())
      yield* use(client, (c) => c.mine({ blocks: 1 }))
      const after = yield* use(client, (c) => c.getBlockNumber())

      assert.strictEqual(before, BigInt(0))
      assert.strictEqual(after, BigInt(1))
      assert.strictEqual(client.mode, "anvil")
      assert.isFunction(client.devnet.mineAt)
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))

  it.live("an OP Stack client sends and reads an EIP-1559 transaction through the OP formatters", () =>
    Effect.gen(function*() {
      const anvil = yield* startAnvil({ chain: "op", family: Family.opStack, chainId: 901 })
      const account = privateKeyToAccount(Redacted.value(anvil.accounts[0]!.privateKey))
      const client = createDevnetClient({
        chain: localChain(optimism, { id: 901, rpcUrl: anvil.rpcUrl }),
        transport: devnetTransport(
          makeTransportHandle({ rpcUrl: anvil.rpcUrl, chain: "op", chainId: 901, family: "opStack" })
        ),
        family: "opStack",
        account
      })

      const receipt = yield* use(
        client,
        (c) => c.sendTransactionSync({ to: anvil.accounts[1]!.address, value: BigInt(1) })
      )

      assert.strictEqual(receipt.status, "success")
      assert.strictEqual(receipt.type, "eip1559")
      assert.isFunction(client.estimateL1Gas)
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))

  it.live("a Tempo client has Tempo actions and keeps client.devnet when adding tempo", () =>
    Effect.gen(function*() {
      const anvil = yield* startAnvil({ chain: "t", family: Family.tempo, hardfork: "T13" })
      const client = createDevnetClient({
        chain: localChain(tempoLocalnet, { id: anvil.chainId, rpcUrl: anvil.rpcUrl }),
        transport: devnetTransport(
          makeTransportHandle({ rpcUrl: anvil.rpcUrl, chain: "t", chainId: anvil.chainId, family: "tempo" })
        ),
        family: "tempo"
      })

      const blockNumber = yield* use(client, (c) => c.getBlockNumber())

      assert.strictEqual(blockNumber, BigInt(0))
      assert.isObject(client.faucet)
      assert.isFunction(client.devnet.tempo.getLatest)
      assert.isFunction(client.devnet.mineAt)
    }).pipe(Effect.scoped, Effect.provide(anvilServices)))
})

describe("localChain", () => {
  it("keeps the template's formatters and only the contracts at fixed addresses", () => {
    const chain = localChain(base, {
      id: 8453,
      rpcUrl: "http://127.0.0.1:1",
      wsUrl: "ws://127.0.0.1:1",
      sourceId: 31337
    })

    assert.strictEqual(chain.formatters, base.formatters)
    assert.strictEqual(chain.serializers, base.serializers)
    assert.isTrue(chain.testnet)
    assert.strictEqual(chain.sourceId, 31337)
    assert.deepStrictEqual(chain.rpcUrls.default, { http: ["http://127.0.0.1:1"], webSocket: ["ws://127.0.0.1:1"] })
    assert.isDefined(chain.contracts?.l2ToL1MessagePasser)
    assert.isUndefined(chain.contracts?.portal)
    assert.isUndefined(chain.contracts?.multicall3)
  })

  it("adds the contracts it is given", () => {
    const multicall3 = { address: "0xca11bde05977b3631167028862be2a173976ca11" } as const

    assert.deepStrictEqual(localChain(mainnet, { id: 1, rpcUrl: "http://x", contracts: { multicall3 } }).contracts, {
      multicall3
    })
  })
})

describe("mirrorChain", () => {
  it("re-keys contracts of the parent chain and drops contracts created after the fork block", () => {
    const chain = mirrorChain(base, { rpcUrl: "http://127.0.0.1:1", sourceId: 31337, forkBlock: BigInt(10_000) })

    assert.strictEqual(chain.id, 8453)
    assert.strictEqual(chain.formatters, base.formatters)
    assert.deepStrictEqual(Object.keys(chain.contracts?.portal ?? {}), [])
    assert.isUndefined(chain.contracts?.portal)
    assert.isDefined(chain.contracts?.multicall3)
    assert.deepStrictEqual(
      mirrorChain(base, { rpcUrl: "http://127.0.0.1:1", sourceId: 31337 }).contracts?.portal,
      { 31337: base.contracts.portal[1] }
    )
  })
})
