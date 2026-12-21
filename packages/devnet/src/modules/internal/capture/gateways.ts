/**
 * Replaying recorded CCIP-Read (ERC-3668) gateway answers.
 *
 * The gateway URLs a captured contract names are in its own storage or code, so a local gateway route would need
 * the client to rewrite them anyway: the replay belongs in the client's `ccipRead.request`, which answers a recorded
 * lookup (by URL, sender and calldata) itself and fails any other, or hands it to the request it replaced when the
 * network is allowed.
 *
 * @since 0.0.1
 */
import type { Address, Client, Hex } from "viem"
import { ccipRequest } from "viem/utils"

import * as DevnetError from "../../../effect/DevnetError.ts"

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

/**
 * How lookups are matched: `anySender` lists gateway URLs that answer by calldata alone, so a recorded answer from
 * one matches a lookup from any sender; `network` lets a lookup with no recorded answer reach its gateways.
 *
 * @since 0.0.6
 */
export interface ReplayRules {
  readonly anySender: ReadonlyArray<string>
  readonly network: boolean
}

type Request = (parameters: Parameters<typeof ccipRequest>[0]) => Promise<Hex>

interface Table {
  readonly answers: Map<string, Hex>
  network: boolean
}

const keyOf = (url: string, sender: Address | undefined, data: Hex) =>
  `${url}\n${sender?.toLowerCase() ?? "*"}\n${data.toLowerCase()}`

const add = (table: Table, answers: ReadonlyArray<GatewayAnswer>, rules: ReplayRules) => {
  // Several captures on one chain share the table: one that fails closed keeps it closed.
  table.network = table.network && rules.network
  for (const answer of answers) {
    for (const url of answer.urls) {
      // An answer from a gateway that answers by calldata alone is keyed without its sender.
      const sender = rules.anySender.includes(url) ? undefined : answer.sender
      table.answers.set(keyOf(url, sender, answer.data), answer.response)
    }
  }
}

const answering = (table: Table, next: Request): Request => (parameters) => {
  const { data, sender, urls } = parameters
  for (const url of urls) {
    const response = table.answers.get(keyOf(url, sender, data)) ?? table.answers.get(keyOf(url, undefined, data))
    if (response !== undefined) return Promise.resolve(response)
  }
  if (table.network) return next(parameters)
  return Promise.reject(
    new DevnetError.DevnetError({
      module: "capture",
      method: "ccipRead",
      reason: new DevnetError.GatewayUnrecorded({ urls: [...urls], sender, data })
    })
  )
}

const tableOf = (answers: ReadonlyArray<GatewayAnswer>, rules: ReplayRules): Table => {
  const table: Table = { answers: new Map(), network: true }
  add(table, answers, rules)
  return table
}

/**
 * viem's `ccipRead` option for a client of your own: recorded lookups are answered from `answers`, others fail with
 * `GatewayUnrecorded`, or go to their gateways when `rules.network` allows it.
 *
 * @since 0.0.1
 */
export const ccipReadOf = (
  answers: ReadonlyArray<GatewayAnswer>,
  rules: ReplayRules
): { readonly request: Request } => ({ request: answering(tableOf(answers, rules), ccipRequest) })

// The table already installed on a client's `ccipRead` object, so loading the module again adds to it instead of
// wrapping the request once more.
const installed = new WeakMap<object, Table>()

/**
 * Makes `client` (and every scoped or extended copy of it, which share its `ccipRead` object) answer `answers`
 * itself, under `rules`. A client without a `ccipRead` object of its own is left alone.
 *
 * @since 0.0.1
 */
export const replay = (client: Client, answers: ReadonlyArray<GatewayAnswer>, rules: ReplayRules): void => {
  const ccipRead = client.ccipRead as { request?: Request } | false | undefined
  if (typeof ccipRead !== "object") return
  const table = installed.get(ccipRead)
  if (table !== undefined) return add(table, answers, rules)
  const fresh = tableOf(answers, rules)
  installed.set(ccipRead, fresh)
  ccipRead.request = answering(fresh, ccipRead.request ?? ccipRequest)
}
