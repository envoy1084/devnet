/**
 * ERC-20 tokens for tests: mock tokens deployed at fixed addresses, or existing tokens adopted by address, with
 * helpers that set balances and allowances without transactions.
 *
 * A mock is `MockERC20`: Solady's ERC20 (EIP-2612 `permit` included) with open `mint` and `burn`, deployed by CREATE2
 * with a salt from its key, so its address depends only on the key, name, symbol and decimals. `fund` and `approve`
 * write its storage directly and keep `totalSupply` equal to the sum of balances; on an adopted token they use
 * devnet's funding strategies. `transfer`, `mint` and `burn` send real transactions, for tests that watch events.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import {
  type Account,
  type Address,
  type Client,
  encodeFunctionData,
  erc20Abi,
  type Hex,
  hexToBigInt,
  numberToHex,
  parseUnits
} from "viem"
import { getBalance, readContract } from "viem/actions"

import type * as ContractRef from "../effect/ContractRef.ts"
import type * as DevnetError from "../effect/DevnetError.ts"
import { use } from "../effect/internal/chainUse.ts"
import * as SetupModule from "../effect/SetupModule.ts"
import { setErc20Allowance } from "../viem/actions/balances.ts"
import { fundErc20 } from "../viem/actions/fundErc20.ts"
import { impersonate } from "../viem/actions/impersonation.ts"
import { send } from "../viem/actions/send.ts"
import { request } from "../viem/internal/request.ts"
import { mockErc20 } from "./internal/tokens/bytecode.ts"
import { allowanceSlot, balanceSlot, totalSupplySlot } from "./internal/tokens/slots.ts"

/**
 * A token: a mock to deploy (`decimals`, and a name and symbol, the key by default), or an existing token to adopt
 * (`address`; its `decimals` are read when omitted).
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type TokenSpec =
  | { readonly decimals: number; readonly name?: string | undefined; readonly symbol?: string | undefined }
  | { readonly address: Address; readonly decimals?: number | undefined }

/**
 * The ABI of the mock tokens.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const mockErc20Abi: typeof mockErc20.abi = mockErc20.abi

type AbiOf<S> = S extends { readonly address: Address } ? typeof erc20Abi : typeof mockErc20Abi

/**
 * What `tokens` leaves on a chain: each token as a contract under its key, and every token's decimals.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Data<T extends Readonly<Record<string, TokenSpec>>> =
  & { readonly [K in keyof T & string]: ContractRef.ContractRef<AbiOf<T[K]>, K> }
  & { readonly decimals: { readonly [K in keyof T & string]: number } }

/**
 * Amounts by token key, in the token's smallest unit.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Amounts<K extends string> = { readonly [S in K]?: bigint }

/**
 * The helpers of `tokens`, on each chain it lists.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export interface Api<K extends string> {
  /** Sets each balance exactly, without a transaction; `mine` mines a block afterwards. */
  readonly fund: (
    holder: Address,
    amounts: Amounts<K>,
    options?: { readonly mine?: boolean | undefined }
  ) => Promise<void>
  /** Sets each allowance `owner` gives `spender`, without a transaction. */
  readonly approve: (owner: Address, spender: Address, amounts: Amounts<K>) => Promise<void>
  /**
   * Sends `transfer` transactions: from a local account it signs, or from an address it impersonates (lending it
   * ether for gas and setting its balance back afterwards).
   */
  readonly transfer: (from: Account | Address, to: Address, amounts: Amounts<K>) => Promise<void>
  /** Mints with a transaction (a `Transfer` event); an adopted token is funded instead. */
  readonly mint: (to: Address, amounts: Amounts<K>) => Promise<void>
  /** Burns with a transaction; an adopted token is funded down instead. */
  readonly burn: (from: Address, amounts: Amounts<K>) => Promise<void>
  /** Every token's balance of `holder`. */
  readonly balances: (holder: Address) => Promise<{ readonly [S in K]: bigint }>
  /** A decimal amount in the token's smallest unit: `units("USDC", "1.5")` is `1500000n`. */
  readonly units: (token: K, value: string) => bigint
}

const helperNames = ["fund", "approve", "transfer", "mint", "burn", "balances", "units", "decimals"]

// The adopted form first: a struct ignores keys it does not list, so `{ address, decimals }` would also decode as
// a mock.
const Spec = Schema.Union([
  Schema.Struct({ address: Schema.String, decimals: Schema.optionalKey(Schema.Number) }),
  Schema.Struct({
    decimals: Schema.Number,
    name: Schema.optionalKey(Schema.String),
    symbol: Schema.optionalKey(Schema.String)
  })
])

const Options = Schema.Struct({ tokens: Schema.Record(Schema.String, Spec) })

type Specs = typeof Options.Type["tokens"]

const isAdopted = (spec: Specs[string]): spec is { readonly address: string; readonly decimals?: number } =>
  "address" in spec

const word = (value: bigint) => numberToHex(value, { size: 32 })

// A mock's writes are read-modify-write (`totalSupply`), so one token's helper calls run one at a time.
const queues = new WeakMap<object, Map<string, Promise<unknown>>>()
const serial = <A>(client: Client, token: Address, f: () => Promise<A>): Promise<A> => {
  let queue = queues.get(client)
  if (queue === undefined) {
    queue = new Map()
    queues.set(client, queue)
  }
  const key = token.toLowerCase()
  const result = (queue.get(key) ?? Promise.resolve()).then(f, f)
  queue.set(key, result.catch(() => undefined))
  return result
}

const makeApi = (client: Client, specs: Specs, data: Record<string, unknown>): Api<string> => {
  const tokens = data as Record<string, { readonly address: Address }> & {
    readonly decimals: Readonly<Record<string, number>>
  }
  const each = async (amounts: Amounts<string>, f: (key: string, token: Address, amount: bigint) => Promise<void>) => {
    for (const [key, amount] of Object.entries(amounts)) {
      if (amount === undefined) continue
      const token = tokens[key]?.address
      if (token === undefined) throw new Error(`devnet: tokens has no token "${key}"`)
      await serial(client, token, () => f(key, token, amount))
    }
  }
  const storageAt = async (token: Address, slot: Hex) =>
    hexToBigInt(await request<Hex>(client, "eth_getStorageAt", [token, slot, "latest"]))
  const setStorage = (token: Address, slot: Hex, value: bigint) =>
    request(client, "anvil_setStorageAt", [token, slot, word(value)])
  const balanceOf = (token: Address, holder: Address) =>
    readContract(client, { address: token, abi: erc20Abi, functionName: "balanceOf", args: [holder] })

  // A mock's balance, with `totalSupply` moved by the same amount.
  const setMockBalance = async (token: Address, holder: Address, amount: bigint) => {
    const previous = await storageAt(token, balanceSlot(holder))
    const supply = await storageAt(token, totalSupplySlot)
    await setStorage(token, balanceSlot(holder), amount)
    await setStorage(token, totalSupplySlot, supply - previous + amount)
  }
  const setBalanceOf = (key: string, token: Address, holder: Address, amount: bigint) =>
    isAdopted(specs[key]!)
      ? fundErc20(client, { token, to: holder, amount }).then(() => undefined)
      : setMockBalance(token, holder, amount)
  const sendFrom = async (from: Account | Address | undefined, token: Address, calldata: Hex) => {
    if (typeof from !== "string") {
      await send(client, { account: from, to: token, data: calldata })
      return
    }
    const impersonated = await impersonate(client, { address: from })
    const balance = await getBalance(client, { address: from })
    try {
      await request(client, "anvil_setBalance", [from, numberToHex(balance + BigInt(10) ** BigInt(18))])
      await send(client, { account: from, to: token, data: calldata })
    } finally {
      await request(client, "anvil_setBalance", [from, numberToHex(balance)])
      await impersonated.stop()
    }
  }

  return {
    fund: async (holder, amounts, options) => {
      await each(amounts, (key, token, amount) => setBalanceOf(key, token, holder, amount))
      if (options?.mine === true) await request(client, "anvil_mine", ["0x1", "0x0"])
    },
    approve: (owner, spender, amounts) =>
      each(amounts, (key, token, amount) =>
        isAdopted(specs[key]!)
          ? setErc20Allowance(client, { token, owner, spender, amount })
          : setStorage(token, allowanceSlot(owner, spender), amount).then(() => undefined)),
    transfer: (from, to, amounts) =>
      each(
        amounts,
        (_key, token, amount) =>
          sendFrom(from, token, encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, amount] }))
      ),
    mint: (to, amounts) =>
      each(amounts, async (key, token, amount) =>
        isAdopted(specs[key]!)
          ? setBalanceOf(key, token, to, (await balanceOf(token, to)) + amount)
          : sendFrom(
            undefined,
            token,
            encodeFunctionData({ abi: mockErc20Abi, functionName: "mint", args: [to, amount] })
          )),
    burn: (from, amounts) =>
      each(amounts, async (key, token, amount) =>
        isAdopted(specs[key]!)
          ? setBalanceOf(key, token, from, (await balanceOf(token, from)) - amount)
          : sendFrom(
            undefined,
            token,
            encodeFunctionData({ abi: mockErc20Abi, functionName: "burn", args: [from, amount] })
          )),
    balances: async (holder) =>
      Object.fromEntries(
        await Promise.all(Object.keys(specs).map(async (key) => [key, await balanceOf(tokens[key]!.address, holder)]))
      ),
    units: (key, value) => {
      const decimals = tokens.decimals[key]
      if (decimals === undefined) throw new Error(`devnet: tokens has no token "${key}"`)
      return parseUnits(value, decimals)
    }
  }
}

const factory = SetupModule.define()({
  name: "tokens",
  identifier: "devnet/tokens",
  version: "0.0.1",
  options: Options,
  setup: (ctx, options) =>
    Effect.gen(function*() {
      const data: Record<string, unknown> = {}
      const decimals: Record<string, number> = {}
      for (const [key, spec] of Object.entries(options.tokens)) {
        if (isAdopted(spec)) {
          const token = yield* ctx.at({ label: key, abi: erc20Abi, address: spec.address as Address })
          data[key] = token
          decimals[key] = spec.decimals ??
            (yield* use(ctx.client, (client) =>
              readContract(client, { address: token.address, abi: erc20Abi, functionName: "decimals" })))
          continue
        }
        data[key] = yield* ctx.deploy({
          label: key,
          abi: mockErc20Abi,
          bytecode: mockErc20.bytecode,
          args: [spec.name ?? key, spec.symbol ?? key, spec.decimals]
        })
        decimals[key] = spec.decimals
      }
      return { ...data, decimals }
    }) as Effect.Effect<Record<string, ContractRef.ContractRef | Record<string, number>>, DevnetError.DevnetError>,
  expose: (ctx, data, options) => makeApi(ctx.client, options.tokens, data as Record<string, unknown>)
})

/**
 * Deploys mock ERC-20s, or adopts existing ones, on the chains it lists; each token is under its key
 * (`devnet.l1.tokens.USDC`, and `devnet.l1.contracts.USDC`), with helpers to fund, approve and transfer.
 *
 * **Details**
 *
 * Keys name the tokens, so they cannot be the helpers' names (`fund`, `approve`, `transfer`, `mint`, `burn`,
 * `balances`, `units`, `decimals`). A mock's address depends on its key, name, symbol and decimals, never on other
 * modules or their order. Helpers on one token run one at a time, so concurrent `fund` calls stay consistent.
 *
 * **Gotchas**
 *
 * `fund` on an adopted token writes its balance slot (found by devnet's slot discovery) and leaves `totalSupply`
 * alone.
 *
 * **Example** (Two mock tokens on two chains)
 *
 * ```ts
 * import { createDevnet, defineDevnet, ethereum } from "devnet"
 * import { tokens } from "devnet/modules/tokens"
 *
 * const Local = defineDevnet({
 *   chains: { l1: ethereum(), app: ethereum() },
 *   modules: [tokens({ chains: ["l1", "app"], tokens: { USDC: { decimals: 6 }, DAI: { decimals: 18 } } })]
 * })
 * await using devnet = await createDevnet(Local)
 * await devnet.app.tokens.fund(alice, { USDC: devnet.app.tokens.units("USDC", "100") })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const tokens: {
  <const Chains extends string, const T extends Readonly<Record<string, TokenSpec>>>(options: {
    readonly chains: ReadonlyArray<Chains>
    readonly tokens: T
  }): SetupModule.SetupModule<"tokens", Data<T>, Api<keyof T & string>, never, Chains>
  readonly ref: SetupModule.Ref<"tokens", Data<Readonly<Record<string, TokenSpec>>>, Api<string>>
} = Object.assign(
  (options: { readonly chains: ReadonlyArray<string>; readonly tokens: Readonly<Record<string, TokenSpec>> }) => {
    const clash = Object.keys(options.tokens).find((key) => helperNames.includes(key))
    if (clash !== undefined) throw new Error(`devnet: tokens cannot have a token named "${clash}": it is a helper`)
    return factory(options as never)
  },
  { ref: factory.ref }
) as never
