/**
 * Balances: add ether, set ERC-20 balances and allowances.
 *
 * @stability unstable
 * @since 0.0.1
 */
import { type Address, type Client, numberToHex } from "viem"

import { request } from "../internal/request.ts"

/**
 * Adds `value` wei to an address's balance.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function addBalance(
  client: Client,
  parameters: { readonly address: Address; readonly value: bigint }
): Promise<void> {
  return request(client, "anvil_addBalance", [parameters.address, numberToHex(parameters.value)])
}

/**
 * Sets an address's balance of an ERC-20 token.
 *
 * **Details**
 *
 * anvil finds the token's balance storage slot itself.
 *
 * **Gotchas**
 *
 * Tokens whose balances are not a plain mapping (rebasing tokens, some proxies) fail with "no slot found".
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function dealErc20(
  client: Client,
  parameters: { readonly token: Address; readonly to: Address; readonly amount: bigint }
): Promise<void> {
  // anvil 1.10.1 takes the holder first.
  return request(client, "anvil_dealERC20", [parameters.to, parameters.token, numberToHex(parameters.amount)])
}

/**
 * Sets the ERC-20 allowance `owner` gives `spender`.
 *
 * @stability unstable
 * @category actions
 * @since 0.0.1
 */
export function setErc20Allowance(
  client: Client,
  parameters: { readonly token: Address; readonly owner: Address; readonly spender: Address; readonly amount: bigint }
): Promise<void> {
  // anvil 1.10.1 takes the owner and spender first.
  return request(client, "anvil_setERC20Allowance", [
    parameters.owner,
    parameters.spender,
    parameters.token,
    numberToHex(parameters.amount)
  ])
}
