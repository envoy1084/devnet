/**
 * Superchain interop: a `SentMessage` of one L2's `L2ToL2CrossDomainMessenger` is relayed to its destination L2 with
 * `relayMessage(identifier, topics ‖ data)` and the access list that warms the `CrossL2Inbox` checksum. anvil does not
 * check identifiers (a forged one is accepted on chain), so the relayer validates them: the source chain is in the
 * dependency set, the log exists at the identifier's block and index, and its timestamp and payload match.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import {
  type Address,
  concat,
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  type Hex,
  keccak256,
  parseAbi,
  parseAbiItem,
  parseTransaction,
  toFunctionSelector
} from "viem"

import type * as Chain from "../../../../effect/Chain.ts"
import * as DevnetError from "../../../../effect/DevnetError.ts"
import * as Route from "../../../../effect/Route.ts"
import { InvalidInteropMessageError } from "../../../../viem/errors.ts"

const messenger: Address = "0x4200000000000000000000000000000000000023"
const inbox: Address = "0x4200000000000000000000000000000000000022"

const sentMessage = parseAbiItem(
  "event SentMessage(uint256 indexed destination, address indexed target, uint256 indexed messageNonce, address sender, bytes message)"
)
const messengerAbi = parseAbi([
  "struct Identifier { address origin; uint256 blockNumber; uint256 logIndex; uint256 timestamp; uint256 chainId; }",
  "function relayMessage(Identifier _id, bytes _sentMessage) payable returns (bytes)"
])
const inboxAbi = parseAbi([
  "struct Identifier { address origin; uint256 blockNumber; uint256 logIndex; uint256 timestamp; uint256 chainId; }",
  "function calculateChecksum(Identifier _id, bytes32 _msgHash) pure returns (bytes32)"
])

const messageAlreadyRelayed = toFunctionSelector("error MessageAlreadyRelayed()")
const requiredMessageNotSuccessful = toFunctionSelector("error RequiredMessageNotSuccessful(bytes32)")

/**
 * Where an interop log is, as `CrossL2Inbox` identifies it.
 *
 * @since 0.0.1
 */
export interface Identifier {
  readonly origin: Address
  readonly blockNumber: bigint
  readonly logIndex: bigint
  readonly timestamp: bigint
  readonly chainId: bigint
}

/**
 * An interop message: its identifier, the event's topics and data, and the messenger's message hash.
 *
 * @since 0.0.1
 */
export interface InteropMessage {
  readonly identifier: Identifier
  readonly payload: Hex
  readonly messageHash: Hex
}

type Check = InvalidInteropMessageError["check"]

/**
 * Checks an identifier against the source chain; the failed check, or none.
 *
 * @internal
 */
export const verify = async (
  message: { readonly identifier: Identifier; readonly payload: Hex },
  source: (chainId: bigint) => Chain.Handle | undefined
): Promise<{ readonly check: Check; readonly detail: string } | undefined> => {
  const { identifier } = message
  const chain = source(identifier.chainId)
  if (chain === undefined) {
    return {
      check: "not-in-dependency-set",
      detail: `chain ${identifier.chainId} is not in the relayer's dependency set`
    }
  }
  const client = chain.client
  const logs = await client.getLogs({
    address: identifier.origin,
    fromBlock: identifier.blockNumber,
    toBlock: identifier.blockNumber
  })
  const log = logs.find((entry) => BigInt(entry.logIndex) === identifier.logIndex)
  if (log === undefined) {
    return {
      check: "log-missing",
      detail: `no log ${identifier.logIndex} of ${identifier.origin} in block ${identifier.blockNumber}`
    }
  }
  if (keccak256(concat([...log.topics, log.data] as Array<Hex>)) !== keccak256(message.payload)) {
    return { check: "payload-mismatch", detail: "the log's topics and data differ from the relayed payload" }
  }
  const block = await client.getBlock({ blockNumber: identifier.blockNumber })
  if (block.timestamp !== identifier.timestamp) {
    return { check: "timestamp-mismatch", detail: `block ${identifier.blockNumber} has timestamp ${block.timestamp}` }
  }
  return undefined
}

/**
 * A transport guard that refuses `relayMessage` transactions whose identifier fails `verify`, so a test relaying a
 * forged message itself sees `InvalidMessage` instead of anvil accepting it.
 *
 * @internal
 */
export const strictGuard =
  (source: (chainId: bigint) => Chain.Handle | undefined) =>
  async (call: { readonly method: string; readonly params?: unknown }): Promise<void> => {
    const params = call.params as ReadonlyArray<unknown> | undefined
    let request: { readonly to?: string | null | undefined; readonly data?: Hex | undefined } | undefined
    if (call.method === "eth_sendTransaction") request = params?.[0] as typeof request
    if (call.method === "eth_sendRawTransaction" || call.method === "eth_sendRawTransactionSync") {
      try {
        request = parseTransaction(params?.[0] as Hex)
      } catch {
        return
      }
    }
    if (request?.to?.toLowerCase() !== messenger || request.data === undefined) return
    let decoded: ReturnType<typeof decodeFunctionData<typeof messengerAbi>>
    try {
      decoded = decodeFunctionData({ abi: messengerAbi, data: request.data })
    } catch {
      return
    }
    if (decoded.functionName !== "relayMessage") return
    const [identifier, payload] = decoded.args as unknown as readonly [Identifier, Hex]
    const failed = await verify({ identifier, payload }, source)
    if (failed !== undefined) {
      throw new InvalidInteropMessageError({
        check: failed.check,
        messageHash: keccak256(payload),
        detail: failed.detail
      })
    }
  }

const failure = (route: string, messageId: Hex, check: Check, detail: string) =>
  new DevnetError.DevnetError({
    module: "Relayer",
    method: "validate",
    reason: new DevnetError.InvalidMessage({ route, messageId, check, detail })
  })

/**
 * The interop route from one L2 to another.
 *
 * @internal
 */
export const interopRoute = <const From extends string, const To extends string, const Id extends string>(options: {
  readonly from: From
  readonly to: To
  readonly id: Id
  readonly dependencySet: ReadonlyArray<string>
}): Route.Route<Id, InteropMessage, From | To> =>
  Route.make<Id, InteropMessage, From | To>({
    id: options.id,
    source: options.from,
    destination: options.to,
    watch: { event: sentMessage, address: messenger },
    decode: Effect.fnUntraced(function*(log: Route.WatchedLog, context: Route.Context) {
      if (BigInt(log.args["destination"] as bigint) !== BigInt(context.destination.chainId)) return undefined
      const block = yield* context.source.handle.use((client) => client.getBlock({ blockNumber: log.blockNumber }))
      const args = log.args as {
        readonly destination: bigint
        readonly target: Address
        readonly messageNonce: bigint
        readonly sender: Address
        readonly message: Hex
      }
      return {
        identifier: {
          origin: log.address,
          blockNumber: log.blockNumber,
          logIndex: BigInt(log.logIndex),
          timestamp: block.timestamp,
          chainId: BigInt(context.source.chainId)
        },
        payload: concat([...log.topics, log.data] as Array<Hex>),
        messageHash: keccak256(encodeAbiParameters(
          [
            { type: "uint256" },
            { type: "uint256" },
            { type: "uint256" },
            { type: "address" },
            { type: "address" },
            { type: "bytes" }
          ],
          [args.destination, BigInt(context.source.chainId), args.messageNonce, args.sender, args.target, args.message]
        ))
      } satisfies InteropMessage
    }),
    messageId: (message) => message.messageHash,
    validate: (message, context) =>
      Effect.flatMap(
        Effect.promise(() =>
          verify(message, (chainId) => {
            const name = options.dependencySet.find((chain) => BigInt(context.chain(chain).chainId) === chainId)
            return name === undefined ? undefined : context.chain(name).handle
          })
        ),
        (failed) =>
          failed === undefined
            ? Effect.void
            : Effect.fail(failure(options.id, message.messageHash, failed.check, failed.detail))
      ),
    plan: (message, context) =>
      Effect.map(
        context.destination.handle.use((client) =>
          client.readContract({
            address: inbox,
            abi: inboxAbi,
            functionName: "calculateChecksum",
            args: [message.identifier, keccak256(message.payload)]
          })
        ),
        (checksum) =>
          Route.DeliveryPlan.Call({
            to: messenger,
            data: encodeFunctionData({
              abi: messengerAbi,
              functionName: "relayMessage",
              args: [message.identifier, message.payload]
            }),
            accessList: [{ address: inbox, storageKeys: [checksum] }]
          })
      ),
    onRevert: (revert) => {
      if (revert.selector === messageAlreadyRelayed) return { delivered: true }
      if (revert.selector === requiredMessageNotSuccessful && revert.data !== undefined) {
        return { park: `0x${revert.data.slice(10, 74)}` as Hex }
      }
      return undefined
    }
  })
