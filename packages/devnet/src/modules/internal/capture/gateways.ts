/**
 * Replaying recorded CCIP-Read (ERC-3668) gateway answers.
 *
 * The gateway URLs a captured contract names are in its own storage or code, so a local gateway route would need
 * the client to rewrite them anyway: the replay belongs in the client's `ccipRead.request`, which answers a recorded
 * lookup (by sender and calldata) itself and hands any other to the request it replaced.
 *
 * @since 0.0.1
 */
import type { Address, Client, Hex } from "viem"
import { ccipRequest } from "viem/utils"

/**
 * A gateway's answer to one lookup: the contract that asked, the calldata, the URLs it named, and the response.
 *
 * @since 0.0.1
 */
export interface GatewayAnswer {
  readonly sender: Address
  readonly data: Hex
  readonly urls: ReadonlyArray<string>
  readonly response: Hex
}

type Request = (parameters: Parameters<typeof ccipRequest>[0]) => Promise<Hex>

const keyOf = (parameters: { readonly sender: Address; readonly data: Hex }) =>
  `${parameters.sender.toLowerCase()}:${parameters.data.toLowerCase()}`

const answering = (table: ReadonlyMap<string, Hex>, next: Request): Request => (parameters) => {
  const response = table.get(keyOf(parameters))
  return response === undefined ? next(parameters) : Promise.resolve(response)
}

/**
 * viem's `ccipRead` option for a client of your own: recorded lookups are answered from `answers`, others go to
 * their gateways.
 *
 * @since 0.0.1
 */
export const ccipReadOf = (answers: ReadonlyArray<GatewayAnswer>): { readonly request: Request } => ({
  request: answering(new Map(answers.map((answer) => [keyOf(answer), answer.response])), ccipRequest)
})

// The table already installed on a client's `ccipRead` object, so loading the module again adds to it instead of
// wrapping the request once more.
const installed = new WeakMap<object, Map<string, Hex>>()

/**
 * Makes `client` (and every scoped or extended copy of it, which share its `ccipRead` object) answer `answers`
 * itself. A client without a `ccipRead` object of its own is left alone.
 *
 * @since 0.0.1
 */
export const replay = (client: Client, answers: ReadonlyArray<GatewayAnswer>): void => {
  const ccipRead = client.ccipRead as { request?: Request } | false | undefined
  if (typeof ccipRead !== "object" || answers.length === 0) return
  let table = installed.get(ccipRead)
  if (table === undefined) {
    table = new Map()
    installed.set(ccipRead, table)
    ccipRead.request = answering(table, ccipRead.request ?? ccipRequest)
  }
  for (const answer of answers) table.set(keyOf(answer), answer.response)
}
