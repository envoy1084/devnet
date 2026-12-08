import { use } from "devnet/effect/internal/chainUse"
import {
  type ClientFor,
  createDevnetClient,
  devnetTransport,
  type LocalChain,
  localChain,
  makeTransportHandle
} from "devnet/viem"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import type { Abi, Address, Hex } from "viem"
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts"
import { foundry } from "viem/chains"

import { anvilServices, startAnvil } from "../anvil.test-utils.ts"
import { outerAbi, outerBytecode } from "../fixtures/contracts/revert.ts"
import { tokenAbi, tokenBytecode } from "../fixtures/contracts/token.ts"

/** The genesis timestamp of the test chain, in seconds. */
export const genesisTimestamp = BigInt(1_700_000_000)

/** The test chain: its client, signing with the first dev account, the deployed fixtures and a second dev account. */
export interface TestChainService {
  readonly client: ClientFor<"ethereum", false, LocalChain<typeof foundry, number>, PrivateKeyAccount>
  /** The `Token` fixture. */
  readonly token: Address
  /** The `Outer` fixture, which calls an `Inner` that reverts. */
  readonly outer: Address
  readonly other: Address
}

const makeTestChain = Effect.gen(function*() {
  const anvil = yield* startAnvil({ options: { chain: { genesisTimestamp }, mining: { mode: "auto" } } })
  const client = createDevnetClient({
    chain: localChain(foundry, { id: anvil.chainId, rpcUrl: anvil.rpcUrl }),
    transport: devnetTransport(makeTransportHandle({ rpcUrl: anvil.rpcUrl, chain: "l1", chainId: anvil.chainId })),
    family: "ethereum",
    account: privateKeyToAccount(Redacted.value(anvil.accounts[0]!.privateKey))
  })
  const deploy = (abi: Abi, bytecode: Hex) =>
    use(client, async (c) => c.waitForTransactionReceipt({ hash: await c.deployContract({ abi, bytecode }) }))
  const token = yield* deploy(tokenAbi, tokenBytecode)
  const outer = yield* deploy(outerAbi, outerBytecode)
  const chain: TestChainService = {
    client,
    token: token.contractAddress!,
    outer: outer.contractAddress!,
    other: anvil.accounts[1]!.address
  }
  return chain
})

/** One anvil per test file, with automine, a pinned genesis time and the fixtures deployed. */
export class TestChain extends Context.Service<TestChain, TestChainService>()("test/TestChain") {
  static readonly layer = Layer.effect(TestChain, makeTestChain).pipe(Layer.provide(anvilServices))
}

/** Runs `body` between a snapshot and a revert of the test chain, so its state never leaks into the next test. */
export const isolated = Effect.fnUntraced(
  function*<A, E, R>(body: (chain: TestChain["Service"]) => Effect.Effect<A, E, R>) {
    const chain = yield* TestChain
    const { client } = chain
    yield* Effect.acquireRelease(
      use(client, (c) => c.snapshot()).pipe(Effect.orDie),
      (id) => use(client, (c) => c.revert({ id })).pipe(Effect.orDie)
    )
    return yield* body(chain)
  },
  Effect.scoped
)
