import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as ChainClock from "devnet/effect/ChainClock"
import * as Devnet from "devnet/effect/Devnet"
import * as Snapshot from "devnet/effect/Snapshot"
import * as Source from "devnet/effect/Source"
import * as StateFile from "devnet/effect/StateFile"
import * as Tempo from "devnet/effect/Tempo"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import { type Address, type Client, erc20Abi } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { Account } from "viem/tempo"

import { anvilServices } from "../anvil.test-utils.ts"

const pathUsd = "0x20c0000000000000000000000000000000000000"
const alphaUsd = "0x20c0000000000000000000000000000000000001"
const holder = privateKeyToAccount(`0x${"f6".padStart(64, "0")}`).address

class Local extends Devnet.make("tempo-multi").add({
  east: Chain.tempo({ chainId: 4217 }),
  west: Chain.tempo({ chainId: 4218 }),
  l1: Chain.ethereum()
}) {}

type TempoClient = Client & {
  readonly fee: { readonly getUserToken: (parameters: unknown) => Promise<{ readonly address: Address } | null> }
  readonly accessKey: {
    readonly authorizeSync: (parameters: unknown) => Promise<unknown>
    readonly getMetadata: (parameters: unknown) => Promise<unknown>
  }
}

const balanceOf = (client: Client, token: Address, address: Address) =>
  (client as unknown as { readContract: (parameters: unknown) => Promise<bigint> }).readContract({
    address: token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [address]
  })

// What a slim dump has to carry over: fee-token balances, the user's fee token and an access key.
const tempoState = (chain: Chain.Handle<string, any>, owner: Address, accessKey: Address) =>
  chain.use(async (raw) => {
    const client = raw as unknown as TempoClient
    return {
      pathUsd: await balanceOf(client, pathUsd, holder),
      alphaUsd: await balanceOf(client, alphaUsd, holder),
      userToken: (await client.fee.getUserToken({ account: holder }))?.address.toLowerCase(),
      accessKey: await client.accessKey.getMetadata({ account: owner, accessKey })
    }
  })

describe("Several Tempo chains", () => {
  layer(Layer.provideMerge(Devnet.layer(Local), anvilServices), { timeout: "60 seconds", excludeTestServices: true })(
    (it) => {
      it.effect("run side by side with their own ids, consensus identities and balances", () =>
        Effect.gen(function*() {
          const east = yield* Devnet.chain(Local, "east")
          const west = yield* Devnet.chain(Local, "west")
          const identities = yield* Effect.all([Tempo.consensusIdentity(east), Tempo.consensusIdentity(west)])
          yield* Tempo.setFeeTokenBalance(east, { address: holder, amount: BigInt(5) })
          const balances = yield* Effect.all([
            east.use((client) => balanceOf(client, pathUsd, holder)),
            west.use((client) => balanceOf(client, pathUsd, holder))
          ])
          const ids = yield* Effect.all([east.use((c) => c.getChainId()), west.use((c) => c.getChainId())])

          assert.deepStrictEqual(ids, [4217, 4218])
          assert.notDeepEqual(identities[0], identities[1])
          assert.deepStrictEqual(balances, [BigInt(5), BigInt(0)])
        }))

      it.effect("move with the devnet clock, Ethereum included", () =>
        Effect.gen(function*() {
          const chains = yield* Effect.all([
            Devnet.chain(Local, "east"),
            Devnet.chain(Local, "west"),
            Devnet.chain(Local, "l1")
          ])
          const timestamps = Effect.forEach(chains, (chain: Chain.Handle<string, any>) =>
            chain.use(async (client) =>
              (await client.getBlock() as { readonly timestamp: bigint }).timestamp
            ))
          const before = yield* timestamps
          yield* ChainClock.advance(Local, "2 hours")
          const after = yield* timestamps

          after.forEach((time, index) => assert.isAtLeast(Number(time - before[index]!), 7200))
        }))

      it.effect("keep balances, fee tokens and access keys through a slim state file", () =>
        Effect.scoped(Effect.gen(function*() {
          yield* Effect.acquireRelease(
            Effect.orDie(Snapshot.take(Local)),
            (snapshot) => Effect.orDie(Snapshot.revert(Local, snapshot))
          )
          const east = yield* Devnet.chain(Local, "east")
          const owner = east.accounts[0]!
          const accessKey = Account.fromSecp256k1(`0x${"a7".padStart(64, "0")}`, { access: owner as never })
          const now = yield* east.use((client) => client.getBlock())
          yield* east.use((client) =>
            (client as unknown as TempoClient).accessKey.authorizeSync({
              accessKey,
              expiry: Number(now.timestamp) + 86_400
            })
          )
          yield* Tempo.fundFeeToken(east, { to: holder, amount: BigInt(1_000) })
          yield* Tempo.setFeeTokenBalance(east, { address: holder, amount: BigInt(77), token: alphaUsd })
          yield* Tempo.setFeeToken(east, { account: holder, token: alphaUsd })
          const expected = yield* tempoState(east, owner.address, accessKey.accessKeyAddress)
          const directory = yield* FileSystem.FileSystem.use((fs) => fs.makeTempDirectoryScoped())
          const file = yield* Effect.flatMap(
            StateFile.dump(east),
            (dumped) => StateFile.write(dumped, { directory, name: "east" })
          )

          class Loaded extends Devnet.make("tempo-loaded").add({
            east: Chain.tempo({ chainId: 4217, source: Source.state(file.path) })
          }) {}
          const actual = yield* Effect.flatMap(
            Devnet.chain(Loaded, "east"),
            (chain) => tempoState(chain, owner.address, accessKey.accessKeyAddress)
          ).pipe(Effect.provide(Devnet.layer(Loaded)))

          assert.deepStrictEqual(actual, expected)
          assert.strictEqual(expected.userToken, alphaUsd)
          assert.strictEqual(file.manifest.chain.family, "tempo")
          assert.strictEqual(file.manifest.chain.hardfork.toLowerCase(), "tempo:t14")
        })))
    }
  )
})
