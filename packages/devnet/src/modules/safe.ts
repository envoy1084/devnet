/**
 * Safe's contracts of v1.3.0 and v1.4.1 at their canonical addresses, without ERC-4337: the singleton and its L2
 * variant, the proxy factory, MultiSend, MultiSendCallOnly, the compatibility fallback handler, SignMessageLib and
 * CreateCall.
 *
 * Each is deployed by replaying its mainnet CREATE2 deploy, not written in place: the singletons' constructors write
 * storage. A module of its own, apart from `canonical`, because typing the Safe ABIs is costly: only programs that
 * import it check them.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { type Address, type Hex, keccak256 } from "viem"

import type * as ContractRef from "../effect/ContractRef.ts"
import * as DevnetError from "../effect/DevnetError.ts"
import { request } from "../effect/internal/chainUse.ts"
import type { SetupContext } from "../effect/internal/setupContextTypes.ts"
import * as SetupModule from "../effect/SetupModule.ts"
import { create2Deployer, safeSingletonFactory } from "./internal/canonical/bytecode.ts"
import type * as SafeAbis from "./internal/safe/data/abis.ts"

/**
 * The Safe versions `safe` can deploy.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Version = "1.3.0" | "1.4.1"

const versions: ReadonlyArray<Version> = ["1.3.0", "1.4.1"]

// Each contract's export in the generated data, by version and role; its ABI is exported as `<name>Abi`.
const exports = {
  "1.3.0": {
    singleton: "safeSingleton130",
    l2Singleton: "safeL2Singleton130",
    proxyFactory: "safeProxyFactory130",
    multiSend: "safeMultiSend130",
    multiSendCallOnly: "safeMultiSendCallOnly130",
    fallbackHandler: "safeFallbackHandler130",
    signMessageLib: "safeSignMessageLib130",
    createCall: "safeCreateCall130"
  },
  "1.4.1": {
    singleton: "safeSingleton141",
    l2Singleton: "safeL2Singleton141",
    proxyFactory: "safeProxyFactory141",
    multiSend: "safeMultiSend141",
    multiSendCallOnly: "safeMultiSendCallOnly141",
    fallbackHandler: "safeFallbackHandler141",
    signMessageLib: "safeSignMessageLib141",
    createCall: "safeCreateCall141"
  }
} as const

const labels = {
  singleton: "safe-singleton",
  l2Singleton: "safe-l2-singleton",
  proxyFactory: "safe-proxy-factory",
  multiSend: "safe-multi-send",
  multiSendCallOnly: "safe-multi-send-call-only",
  fallbackHandler: "safe-fallback-handler",
  signMessageLib: "safe-sign-message-lib",
  createCall: "safe-create-call"
} as const

type Role = keyof typeof labels

/**
 * One Safe version's contracts, at their canonical addresses, each labelled `<id>@<version>`
 * (`safe-singleton@1.4.1`): the singleton and its L2 variant (which also logs each execution), the proxy factory,
 * MultiSend, MultiSendCallOnly, the compatibility fallback handler, SignMessageLib and CreateCall.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Contracts<V extends Version = Version> = {
  readonly [R in Role]: ContractRef.ContractRef<
    typeof SafeAbis[`${typeof exports[V][R]}Abi`],
    `${typeof labels[R]}@${V}`
  >
}

/**
 * What `safe` leaves on a chain: the contracts of each version it deployed.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Data<V extends Version = Version> = { readonly [K in V]: Contracts<K> }

const Options = Schema.Struct({
  versions: Schema.optionalKey(Schema.Array(Schema.Literals(versions))),
  onExisting: Schema.optionalKey(Schema.Literals(["verify", "keep"]))
})

const fail = (reason: DevnetError.DevnetError["reason"]) =>
  new DevnetError.DevnetError({ module: "safe", method: "setup", reason })

type Context = SetupContext<unknown>

const codeAt = (ctx: Context, address: Address) =>
  Effect.map(request<Hex>(ctx.client, "eth_getCode", [address, "latest"]), (code) => (code === "0x" ? undefined : code))

// Replays each contract's mainnet CREATE2 deploy through its factory (the Safe singleton factory for 1.4.1, the
// CREATE2 deployer for 1.3.0), whose runtime is written in place first when it is missing. An address that already
// has code keeps it, after its code hash is checked (unless `onExisting` is "keep").
const deploy = Effect.fnUntraced(function*(ctx: Context, version: Version, onExisting: "verify" | "keep") {
  const [deployments, abis] = yield* Effect.promise(() =>
    Promise.all([import("./internal/safe/data/deployments.ts"), import("./internal/safe/data/abis.ts")])
  )
  const factory = version === "1.3.0" ? create2Deployer : safeSingletonFactory
  if ((yield* codeAt(ctx, factory.address)) === undefined) {
    yield* request(ctx.client, "anvil_setCode", [factory.address, factory.runtime])
  }
  const contracts: Record<string, unknown> = {}
  for (const role of Object.keys(labels) as ReadonlyArray<Role>) {
    const name = exports[version][role]
    const entry = deployments[name]
    const label = `${labels[role]}@${version}`
    const address = entry.address as Address
    const existing = yield* codeAt(ctx, address)
    if (existing === undefined) {
      const sent = yield* ctx.send({ to: entry.factory as Address, data: entry.calldata as Hex })
      if (sent.receipt.status !== "success") {
        return yield* fail(
          new DevnetError.DeployFailed({ label, module: "safe", cause: new Error(`its deploy ${sent.hash} reverted`) })
        )
      }
    }
    const code = existing ?? (yield* codeAt(ctx, address))
    const actual = code === undefined ? "0x" : keccak256(code)
    if ((existing === undefined || onExisting === "verify") && actual !== entry.codeHash) {
      return yield* fail(new DevnetError.CodeMismatch({ label, address, expected: entry.codeHash as Hex, actual }))
    }
    contracts[role] = yield* ctx.at({ label, abi: abis[`${name}Abi`], address })
  }
  return contracts
})

const setup = Effect.fnUntraced(function*(ctx: Context, options: typeof Options.Type) {
  const data: Record<string, unknown> = {}
  for (const version of new Set(options.versions ?? versions)) {
    data[version] = yield* deploy(ctx, version, options.onExisting ?? "verify")
  }
  return data
})

const factory = SetupModule.define()({
  name: "safe",
  identifier: "devnet/safe",
  version: "0.0.1",
  options: Options,
  setup: (ctx, options) => setup(ctx as Context, options) as Effect.Effect<Data, DevnetError.DevnetError>,
  expose: () => ({})
})

/**
 * Deploys Safe's contracts of each version in `versions` (both by default) on a chain, without ERC-4337.
 *
 * **Details**
 *
 * Each version's singleton, L2 singleton, proxy factory, MultiSend, MultiSendCallOnly, compatibility fallback
 * handler, SignMessageLib and CreateCall are deployed at their canonical addresses by replaying their mainnet CREATE2
 * deploys, through the Safe singleton factory (1.4.1) or the CREATE2 deployer (1.3.0), whose code is written in place
 * when it is missing. They are typed as `safe["1.4.1"].singleton` and so on. Code already at an address must have the
 * contract's code hash (`CodeMismatch` otherwise); `onExisting: "keep"` accepts any code. `chain.safeWallet` deploys
 * Safes from them.
 *
 * **Gotchas**
 *
 * The contracts are deployed by transactions: one block each, mined during setup.
 *
 * **Example** (Safe 1.4.1 on a chain)
 *
 * ```ts
 * import { createDevnet, defineDevnet, ethereum } from "devnet"
 * import { safe } from "devnet/modules/safe"
 *
 * const Local = defineDevnet({
 *   chains: { l1: ethereum() },
 *   modules: [safe({ chains: ["l1"], versions: ["1.4.1"] })]
 * })
 * await using devnet = await createDevnet(Local)
 * await devnet.l1.safe["1.4.1"].singleton.read.VERSION()
 * // => "1.4.1"
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const safe: {
  <const Chains extends string, const V extends Version = Version>(options: {
    readonly chains: ReadonlyArray<Chains>
    readonly versions?: ReadonlyArray<V> | undefined
    readonly onExisting?: "verify" | "keep" | undefined
  }): SetupModule.SetupModule<"safe", Data<V>, {}, never, Chains>
  readonly ref: SetupModule.Ref<"safe", Data, {}>
} = Object.assign((options: never) => factory(options), { ref: factory.ref }) as never
