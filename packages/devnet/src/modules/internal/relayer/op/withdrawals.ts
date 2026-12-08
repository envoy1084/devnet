/**
 * The OP Stack withdrawals route, replay tier: an L2 `MessagePassed` log is finalized on the L1 the way the portal
 * would, without a proof. The relayer impersonates the portal: it takes the ETH out of the lockbox, sets the portal's
 * `l2Sender` to the withdrawal's sender, calls the target, marks the withdrawal finalized and resets `l2Sender`, so
 * the L1 messenger and bridges accept the call as they would from a proven withdrawal.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import {
  type Address,
  encodeAbiParameters,
  encodeFunctionData,
  type Hex,
  keccak256,
  pad,
  parseAbi,
  parseAbiItem
} from "viem"

import * as Route from "../../../../effect/Route.ts"
import { l1Contract } from "./contracts.ts"

/**
 * The L2 message passer predeploy.
 *
 * @internal
 */
export const messagePasser: Address = "0x4200000000000000000000000000000000000016"

/**
 * The event every OP Stack withdrawal starts with.
 *
 * @internal
 */
export const messagePassed = parseAbiItem(
  "event MessagePassed(uint256 indexed nonce, address indexed sender, address indexed target, uint256 value, uint256 gasLimit, bytes data, bytes32 withdrawalHash)"
)

// OptimismPortal2 6.x storage, verified when a withdrawal is planned.
const l2SenderSlot = pad("0x32")
const finalizedSlot = BigInt(51)
const defaultL2Sender = pad("0x000000000000000000000000000000000000dEaD")

const portalAbi = parseAbi(["function ethLockbox() view returns (address)"])
const lockboxAbi = parseAbi(["function unlockETH(uint256 _value)"])

/**
 * A withdrawal, as the L2 message passer emitted it.
 *
 * @since 0.0.1
 */
export interface Withdrawal {
  readonly nonce: bigint
  readonly sender: Address
  readonly target: Address
  readonly value: bigint
  readonly gasLimit: bigint
  readonly data: Hex
  readonly withdrawalHash: Hex
}

/**
 * The storage slot of `finalizedWithdrawals[hash]` in the portal.
 *
 * @internal
 */
export const finalizedWithdrawalSlot = (hash: Hex): Hex =>
  keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [hash, finalizedSlot]))

const plan = Effect.fnUntraced(function*(withdrawal: Withdrawal, context: Route.Context) {
  const portal = l1Contract(context.source, context.destination, "portal")
  const l1 = context.destination.handle
  const current = yield* l1.use((client) => client.getStorageAt({ address: portal, slot: l2SenderSlot }))
  if (current?.toLowerCase() !== defaultL2Sender.toLowerCase()) {
    return yield* Effect.fail(
      new Error(
        `the portal at ${portal} does not hold 0x…dEaD in slot 50 (l2Sender); its layout is not OptimismPortal2 6.x`
      )
    )
  }
  const lockbox = yield* l1.use((client) =>
    client.readContract({ address: portal, abi: portalAbi, functionName: "ethLockbox" })
  ).pipe(Effect.orElseSucceed(() => undefined))
  const unlock = withdrawal.value > BigInt(0) && lockbox !== undefined && BigInt(lockbox) !== BigInt(0)
    ? [Route.DeliveryPlan.Impersonated({
      from: portal,
      to: lockbox,
      data: encodeFunctionData({ abi: lockboxAbi, functionName: "unlockETH", args: [withdrawal.value] })
    })]
    : []
  return Route.DeliveryPlan.Sequence([
    ...unlock,
    Route.DeliveryPlan.Impersonated({
      from: portal,
      to: withdrawal.target,
      data: withdrawal.data,
      value: withdrawal.value,
      // The portal forwards the withdrawal's gas limit; the relayer adds room for the call around it.
      gas: withdrawal.gasLimit + BigInt(200_000),
      storage: {
        before: [{ address: portal, slot: l2SenderSlot, value: pad(withdrawal.sender) }],
        after: [
          { address: portal, slot: l2SenderSlot, value: defaultL2Sender },
          { address: portal, slot: finalizedWithdrawalSlot(withdrawal.withdrawalHash), value: pad("0x01") }
        ]
      }
    })
  ])
})

/**
 * The replay-tier withdrawals route from an OP Stack L2 to its L1.
 *
 * @internal
 */
export const withdrawalsRoute = <const From extends string, const To extends string, const Id extends string>(options: {
  readonly from: From
  readonly to: To
  readonly id: Id
}): Route.Route<Id, Withdrawal, From | To> =>
  Route.make<Id, Withdrawal, From | To>({
    id: options.id,
    source: options.from,
    destination: options.to,
    watch: { event: messagePassed, address: messagePasser },
    decode: (log) => log.args as unknown as Withdrawal,
    messageId: (withdrawal) => withdrawal.withdrawalHash,
    plan: (withdrawal, context) => plan(withdrawal, context)
  })
