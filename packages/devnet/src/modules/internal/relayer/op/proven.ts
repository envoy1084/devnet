/**
 * The OP Stack withdrawals route, proven tier: a devnet proposer. When the relayer starts, it registers
 * `DevnetDisputeGame` with the L1's dispute game factory under a devnet game type and makes that type the respected
 * one. Relaying a withdrawal then creates a game for the L2 output root at the L2 head, so viem's
 * `proveWithdrawal`, `finalizeWithdrawal` and `getWithdrawalStatus` run unchanged against the real portal.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { type Address, encodeAbiParameters, encodeFunctionData, type Hex, keccak256, parseAbi, zeroHash } from "viem"
import { waitForTransactionReceipt } from "viem/actions"

import * as DevnetError from "../../../../effect/DevnetError.ts"
import type * as Relayer from "../../../../effect/Relayer.ts"
import * as Route from "../../../../effect/Route.ts"
import { devnetDisputeGame } from "../bytecode.ts"
import { execute } from "../deliver.ts"
import { l1Contract } from "./contracts.ts"
import { messagePassed, messagePasser, type Withdrawal } from "./withdrawals.ts"

/**
 * The game type of devnet proposals: not a super-root type, so the portal reads the game's own root claim.
 *
 * @internal
 */
export const devnetGameType = 4242

const factoryAbi = parseAbi([
  "function owner() view returns (address)",
  "function gameImpls(uint32) view returns (address)",
  "function setImplementation(uint32 _gameType, address _impl)",
  "function create(uint32 _gameType, bytes32 _rootClaim, bytes _extraData) payable returns (address)",
  "function games(uint32 _gameType, bytes32 _rootClaim, bytes _extraData) view returns (address proxy_, uint64 timestamp_)",
  "function gameCount() view returns (uint256)",
  "function gameAtIndex(uint256 _index) view returns (uint32 gameType_, uint64 timestamp_, address proxy_)"
])
const portalAbi = parseAbi(["function anchorStateRegistry() view returns (address)"])
const registryAbi = parseAbi([
  "function superchainConfig() view returns (address)",
  "function respectedGameType() view returns (uint32)",
  "function setRespectedGameType(uint32 _gameType)"
])
const guardianAbi = parseAbi(["function guardian() view returns (address)"])

const failure = (route: string, detail: string, cause?: unknown) =>
  new DevnetError.DevnetError({
    module: "Relayer",
    method: "propose",
    reason: new DevnetError.RelayFailed({ route, phase: "plan", detail, cause })
  })

const target = (route: string, context: Route.Context) => ({
  route,
  messageId: zeroHash,
  destination: context.destination.handle,
  relayer: context.relayer,
  timeoutMillis: 10_000
})

// The factory knows the devnet game and the registry respects its type; idempotent.
const setup = (route: string) =>
  Effect.fnUntraced(function*(context: Route.Context) {
    const l1 = context.destination.handle
    const factory = l1Contract(context.source, context.destination, "disputeGameFactory")
    const portal = l1Contract(context.source, context.destination, "portal")
    const read = <A>(f: (client: typeof l1.client) => Promise<A>) =>
      l1.use(f).pipe(
        Effect.mapError((cause) => failure(route, `reading the L1 contracts failed: ${cause.message}`, cause))
      )
    const registered = yield* read((client) =>
      client.readContract({ address: factory, abi: factoryAbi, functionName: "gameImpls", args: [devnetGameType] })
    )
    if (BigInt(registered) === BigInt(0)) {
      const hash = yield* l1.use((client) =>
        client.deployContract({
          abi: devnetDisputeGame.abi,
          bytecode: devnetDisputeGame.bytecode,
          args: [devnetGameType],
          account: context.relayer,
          chain: null
        })
      ).pipe(
        Effect.mapError((cause) => failure(route, `deploying the devnet dispute game failed: ${cause.message}`, cause))
      )
      const receipt = yield* read((client) => waitForTransactionReceipt(client, { hash, pollingInterval: 50 }))
      const owner = yield* read((client) =>
        client.readContract({ address: factory, abi: factoryAbi, functionName: "owner" })
      )
      yield* execute(
        target(route, context),
        Route.DeliveryPlan.Impersonated({
          from: owner,
          to: factory,
          data: encodeFunctionData({
            abi: factoryAbi,
            functionName: "setImplementation",
            args: [devnetGameType, receipt.contractAddress!]
          })
        })
      )
    }
    const registry = yield* read((client) =>
      client.readContract({ address: portal, abi: portalAbi, functionName: "anchorStateRegistry" })
    )
    const respected = yield* read((client) =>
      client.readContract({ address: registry, abi: registryAbi, functionName: "respectedGameType" })
    )
    if (respected === devnetGameType) return
    const config = yield* read((client) =>
      client.readContract({ address: registry, abi: registryAbi, functionName: "superchainConfig" })
    )
    const guardian = yield* read((client) =>
      client.readContract({ address: config, abi: guardianAbi, functionName: "guardian" })
    )
    yield* execute(
      target(route, context),
      Route.DeliveryPlan.Impersonated({
        from: guardian,
        to: registry,
        data: encodeFunctionData({ abi: registryAbi, functionName: "setRespectedGameType", args: [devnetGameType] })
      })
    )
  })

/**
 * The output root of an L2 block: version 0, its state root, the message passer's storage root and its hash.
 *
 * @internal
 */
export const outputRoot = Effect.fnUntraced(function*(route: string, l2: Route.Endpoint, blockNumber: bigint) {
  const read = <A>(f: (client: typeof l2.handle.client) => Promise<A>) =>
    l2.handle.use(f).pipe(Effect.mapError((cause) => failure(route, `reading the L2 failed: ${cause.message}`, cause)))
  const block = yield* read((client) => client.getBlock({ blockNumber }))
  const proof = yield* read((client) => client.getProof({ address: messagePasser, storageKeys: [], blockNumber }))
  return keccak256(encodeAbiParameters(
    [{ type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }],
    [zeroHash, block.stateRoot, proof.storageHash, block.hash!]
  ))
})

// The game creation for the L2 head (or `blockNumber`); none when that game exists already.
const proposal = Effect.fnUntraced(function*(route: string, context: Route.Context, blockNumber: bigint | undefined) {
  const l2Block = blockNumber ?? (yield* context.source.handle.use((client) => client.getBlockNumber()).pipe(
    Effect.mapError((cause) => failure(route, `reading the L2 head failed: ${cause.message}`, cause))
  ))
  const rootClaim = yield* outputRoot(route, context.source, l2Block)
  const factory = l1Contract(context.source, context.destination, "disputeGameFactory")
  const extraData = encodeAbiParameters([{ type: "uint256" }], [l2Block])
  const [existing] = yield* context.destination.handle.use((client) =>
    client.readContract({
      address: factory,
      abi: factoryAbi,
      functionName: "games",
      args: [devnetGameType, rootClaim, extraData]
    })
  ).pipe(Effect.mapError((cause) => failure(route, `reading the factory failed: ${cause.message}`, cause)))
  const plan = BigInt(existing) === BigInt(0)
    ? Route.DeliveryPlan.Call({
      to: factory,
      data: encodeFunctionData({
        abi: factoryAbi,
        functionName: "create",
        args: [devnetGameType, rootClaim, extraData]
      })
    })
    : Route.DeliveryPlan.Sequence([])
  return { plan, rootClaim, l2Block, factory }
})

const propose = (route: string) =>
  Effect.fnUntraced(function*(context: Route.Context, blockNumber: bigint | undefined) {
    const { factory, l2Block, plan, rootClaim } = yield* proposal(route, context, blockNumber)
    yield* execute(target(route, context), plan)
    const l1 = context.destination.handle
    const [game] = yield* l1.use((client) =>
      client.readContract({
        address: factory,
        abi: factoryAbi,
        functionName: "games",
        args: [devnetGameType, rootClaim, encodeAbiParameters([{ type: "uint256" }], [l2Block])]
      })
    ).pipe(Effect.mapError((cause) => failure(route, `reading the game failed: ${cause.message}`, cause)))
    const count = yield* l1.use((client) =>
      client.readContract({ address: factory, abi: factoryAbi, functionName: "gameCount" })
    )
      .pipe(Effect.mapError((cause) => failure(route, `reading the game count failed: ${cause.message}`, cause)))
    // The game's index: the newest one when it was just created, else found by its address.
    let gameIndex = count - BigInt(1)
    for (let index = count - BigInt(1); index >= BigInt(0); index--) {
      const [, , proxy] = yield* l1.use((client) =>
        client.readContract({ address: factory, abi: factoryAbi, functionName: "gameAtIndex", args: [index] })
      ).pipe(Effect.mapError((cause) => failure(route, `reading a game failed: ${cause.message}`, cause)))
      if (proxy.toLowerCase() === game.toLowerCase()) {
        gameIndex = index
        break
      }
    }
    return { gameIndex, game: game as Address, rootClaim, l2BlockNumber: l2Block } satisfies Relayer.Proposal
  })

/**
 * The proven-tier withdrawals route: delivering a withdrawal proposes the L2 output root at the head; proving and
 * finalizing stay with the user (viem's actions).
 *
 * @internal
 */
export const provenWithdrawalsRoute = <const From extends string, const To extends string, const Id extends string>(
  options: { readonly from: From; readonly to: To; readonly id: Id }
): Route.Route<Id, Withdrawal, From | To> =>
  Route.make<Id, Withdrawal, From | To>({
    id: options.id,
    source: options.from,
    destination: options.to,
    watch: { event: messagePassed, address: messagePasser },
    decode: (log) => log.args as unknown as Withdrawal,
    messageId: (withdrawal) => withdrawal.withdrawalHash as Hex,
    setup: setup(options.id),
    plan: (_withdrawal, context) => Effect.map(proposal(options.id, context, undefined), (proposed) => proposed.plan),
    propose: propose(options.id)
  })
