/**
 * Arbitrum messaging between an anvil L1 and a nitro-devnode L2 (plan 019's engine, which has no L1): deposits and
 * retryable tickets recorded by `DevnetArbBridge` on the L1 are executed on the L2 by the relayer's key, and
 * `ArbSys.sendTxToL1` messages are executed on the L1 through the bridge with `l2ToL1Sender()` set.
 *
 * Limits: an L2 call made for a retryable comes from the relayer's key, not the aliased L1 sender; there are no
 * retryable ticket ids, expiry or redeem; nitro has no snapshots.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, type Hex, pad, parseAbiItem, parseEther } from "viem"
import { waitForTransactionReceipt } from "viem/actions"

import * as DevnetError from "../../../../effect/DevnetError.ts"
import * as Route from "../../../../effect/Route.ts"
import { devnetArbBridge } from "../bytecode.ts"

/**
 * Where devnet installs `DevnetArbBridge` on the L1.
 *
 * @internal
 */
export const arbBridgeAddress: Address = "0x00000000000000000000000000000000000a4b17"

const messageDelivered = parseAbiItem(
  "event MessageDelivered(uint256 indexed messageIndex, uint8 kind, address indexed from, address indexed to, uint256 value, bytes data)"
)
const l2ToL1Tx = parseAbiItem(
  "event L2ToL1Tx(address caller, address indexed destination, uint256 indexed hash, uint256 indexed position, uint256 arbBlockNum, uint256 ethBlockNum, uint256 timestamp, uint256 callvalue, bytes data)"
)

/**
 * A deposit or retryable ticket from the L1.
 *
 * @since 0.0.1
 */
export interface InboxMessage {
  readonly messageIndex: bigint
  readonly kind: number
  readonly from: Address
  readonly to: Address
  readonly value: bigint
  readonly data: Hex
}

/**
 * An `ArbSys.sendTxToL1` message.
 *
 * @since 0.0.1
 */
export interface OutboxMessage {
  readonly caller: Address
  readonly destination: Address
  readonly callvalue: bigint
  readonly data: Hex
}

const failure = (route: string, detail: string, cause?: unknown) =>
  new DevnetError.DevnetError({
    module: "Relayer",
    method: "setup",
    reason: new DevnetError.RelayFailed({ route, phase: "plan", detail, cause })
  })

// The bridge on the L1 (its runtime code at a fixed address, the relayer in slot 0) and the relayer funded on the L2
// by the nitro dev key.
const setup = (
  route: string,
  l1Of: (context: Route.Context) => Route.Endpoint,
  l2Of: (context: Route.Context) => Route.Endpoint
) =>
  Effect.fnUntraced(function*(context: Route.Context) {
    const l1 = l1Of(context).handle
    const l2 = l2Of(context).handle
    const wrap = <A, E extends { readonly message: string }>(what: string) => (effect: Effect.Effect<A, E>) =>
      Effect.mapError(effect, (cause) => failure(route, `${what} failed: ${cause.message}`, cause))
    const installed = yield* l1.use((client) => client.getCode({ address: arbBridgeAddress })).pipe(
      wrap("reading the bridge")
    )
    if (installed === undefined || installed === "0x") {
      const hash = yield* l1.use((client) =>
        client.deployContract({
          abi: devnetArbBridge.abi,
          bytecode: devnetArbBridge.bytecode,
          account: context.relayer,
          chain: null
        })
      ).pipe(wrap("deploying the bridge"))
      const receipt = yield* l1.use((client) => waitForTransactionReceipt(client, { hash, pollingInterval: 50 }))
        .pipe(wrap("deploying the bridge"))
      const code = yield* l1.use((client) => client.getCode({ address: receipt.contractAddress! })).pipe(
        wrap("reading the bridge")
      )
      yield* l1.use((client) => client.setCode({ address: arbBridgeAddress, bytecode: code! })).pipe(
        wrap("installing the bridge")
      )
      yield* l1.use((client) =>
        client.setStorageAt({ address: arbBridgeAddress, index: 0, value: pad(context.relayer.address) })
      ).pipe(wrap("installing the bridge"))
    }
    const balance = yield* l2.use((client) => client.getBalance({ address: context.relayer.address })).pipe(
      wrap("reading a balance")
    )
    if (balance < parseEther("10")) {
      const funder = l2.accounts[0]!
      const hash = yield* l2.use((client) =>
        client.sendTransaction({ account: funder, to: context.relayer.address, value: parseEther("100"), chain: null })
      ).pipe(wrap("funding the relayer"))
      yield* l2.use((client) => waitForTransactionReceipt(client, { hash, pollingInterval: 100 })).pipe(
        wrap("funding the relayer")
      )
    }
  })

/**
 * The L1-to-L2 route: deposits and retryable tickets.
 *
 * @internal
 */
export const inboxRoute = <const L1 extends string, const L2 extends string>(
  options: { readonly l1: L1; readonly l2: L2 }
) =>
  Route.make<`${L1}->${L2}`, InboxMessage, L1 | L2>({
    id: `${options.l1}->${options.l2}`,
    source: options.l1,
    destination: options.l2,
    watch: { event: messageDelivered, address: arbBridgeAddress },
    decode: (log) => log.args as unknown as InboxMessage,
    setup: setup(`${options.l1}->${options.l2}`, (context) => context.source, (context) => context.destination),
    plan: (message) => Route.DeliveryPlan.Call({ to: message.to, value: message.value, data: message.data })
  })

/**
 * The L2-to-L1 route: `ArbSys.sendTxToL1` messages, executed through the bridge.
 *
 * @internal
 */
export const outboxRoute = <const L1 extends string, const L2 extends string>(
  options: { readonly l1: L1; readonly l2: L2 }
) =>
  Route.make<`${L2}->${L1}`, OutboxMessage, L1 | L2>({
    id: `${options.l2}->${options.l1}`,
    source: options.l2,
    destination: options.l1,
    watch: { event: l2ToL1Tx, address: "0x0000000000000000000000000000000000000064" },
    decode: (log) => log.args as unknown as OutboxMessage,
    plan: (message) =>
      Route.DeliveryPlan.Call({
        to: arbBridgeAddress,
        data: encodeFunctionData({
          abi: devnetArbBridge.abi,
          functionName: "executeL2ToL1",
          args: [message.caller, message.destination, message.callvalue, message.data]
        })
      })
  })
