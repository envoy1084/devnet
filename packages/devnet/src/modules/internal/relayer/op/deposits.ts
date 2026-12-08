/**
 * The OP Stack deposits route: an L1 portal's `TransactionDeposited` log becomes the `0x7E` deposit op-node would
 * derive, included on the L2 as is; its id is the L2 transaction hash.
 *
 * @since 0.0.1
 */
import { parseAbiItem } from "viem"

import * as Route from "../../../../effect/Route.ts"
import {
  type DepositFields,
  depositFromLog,
  type DepositLog,
  serializeDeposit
} from "../../../../viem/actions/opStack.ts"
import { l1Contract } from "./contracts.ts"

const transactionDeposited = parseAbiItem(
  "event TransactionDeposited(address indexed from, address indexed to, uint256 indexed version, bytes opaqueData)"
)

/**
 * The deposits route from an L1 to an OP Stack L2.
 *
 * @internal
 */
export const depositsRoute = <const From extends string, const To extends string, const Id extends string>(options: {
  readonly from: From
  readonly to: To
  readonly id: Id
}): Route.Route<Id, DepositFields, From | To> =>
  Route.make<Id, DepositFields, From | To>({
    id: options.id,
    source: options.from,
    destination: options.to,
    watch: {
      event: transactionDeposited,
      address: (context) => l1Contract(context.destination, context.source, "portal")
    },
    decode: (log) => depositFromLog(log as unknown as DepositLog),
    messageId: (deposit) => serializeDeposit(deposit).hash,
    plan: (deposit) => Route.DeliveryPlan.RawTransaction({ serialized: serializeDeposit(deposit).serialized })
  })
