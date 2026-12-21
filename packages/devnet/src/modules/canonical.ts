/**
 * The singletons real code assumes on every chain: the CREATE2 deployer, Multicall3, Permit2, WETH, the Safe
 * singleton factory and ERC-6492's UniversalSigValidator, at their canonical addresses.
 *
 * Each is written in place (etched) when its address is empty: no transaction, no block, so time does not move.
 * That is safe because none of them has constructor storage, and Permit2's EIP-712 domain recomputes itself on
 * another chain id. Where code already exists (a fork), its hash is checked. WETH is Solady's (MIT), ABI- and
 * event-compatible with WETH9, which is GPL and does not ship with devnet.
 *
 * @stability unstable
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { type Address, getContractAddress, type Hex, keccak256 } from "viem"

import type * as ContractRef from "../effect/ContractRef.ts"
import * as DevnetError from "../effect/DevnetError.ts"
import { request, use } from "../effect/internal/chainUse.ts"
import { saltOf } from "../effect/internal/deployer.ts"
import type { SetupContext } from "../effect/internal/setupContextTypes.ts"
import * as SetupModule from "../effect/SetupModule.ts"
import { multicall3Abi, permit2Abi, universalSigValidatorAbi } from "./internal/canonical/abis.ts"
import {
  create2Deployer,
  multicall3,
  permit2,
  safeSingletonFactory,
  universalSigValidator,
  weth
} from "./internal/canonical/bytecode.ts"

/**
 * The singletons `canonical` can install.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Singleton =
  | "create2Deployer"
  | "multicall3"
  | "permit2"
  | "weth"
  | "safeSingletonFactory"
  | "universalSigValidator"

const singletons: ReadonlyArray<Singleton> = [
  "create2Deployer",
  "multicall3",
  "permit2",
  "weth",
  "safeSingletonFactory",
  "universalSigValidator"
]

/**
 * Where WETH goes on OP Stack chains: their predeploy address.
 *
 * @stability unstable
 * @category constants
 * @since 0.0.1
 */
export const opStackWeth: Address = "0x4200000000000000000000000000000000000006"

/**
 * What `canonical` leaves on a chain, for the singletons it includes: contracts for those with an ABI, addresses
 * for the two deployer factories, and whether each was installed or already there.
 *
 * @stability unstable
 * @category models
 * @since 0.0.1
 */
export type Data<I extends Singleton = Singleton> =
  & Pick<{
    readonly multicall3: ContractRef.ContractRef<typeof multicall3Abi, "multicall3">
    readonly permit2: ContractRef.ContractRef<typeof permit2Abi, "permit2">
    readonly weth: ContractRef.ContractRef<typeof weth.abi, "weth">
    readonly universalSigValidator: ContractRef.ContractRef<typeof universalSigValidatorAbi, "universalSigValidator">
    readonly create2Deployer: Address
    readonly safeSingletonFactory: Address
  }, I>
  & { readonly installed: { readonly [K in I]: "installed" | "existing" } }

const Options = Schema.Struct({
  include: Schema.optionalKey(Schema.Array(Schema.Literals(singletons))),
  install: Schema.optionalKey(Schema.Literals(["etch", "presigned"])),
  onExisting: Schema.optionalKey(Schema.Literals(["verify", "keep"])),
  weth: Schema.optionalKey(Schema.Struct({ address: Schema.optionalKey(Schema.String) }))
})

const codeMismatch = (label: string, address: Address, expected: Hex, actual: Hex) =>
  new DevnetError.DevnetError({
    module: "canonical",
    method: "setup",
    reason: new DevnetError.CodeMismatch({ label, address, expected, actual })
  })

const presignedFailed = (label: string, description: string) =>
  new DevnetError.DevnetError({
    module: "canonical",
    method: "setup",
    reason: new DevnetError.DeployFailed({ label, module: "canonical", cause: new Error(description) })
  })

type Context = SetupContext<unknown>

const codeAt = (ctx: Context, address: Address) =>
  Effect.map(request<Hex>(ctx.client, "eth_getCode", [address, "latest"]), (code) => (code === "0x" ? undefined : code))

// The canonical deploy transaction itself: chain-less (pre-EIP-155), from a key nobody holds, so the address is the
// same on every chain. Its signer needs ether for the fixed gas price, and must never have sent before.
const sendPresigned = Effect.fnUntraced(function*(
  ctx: Context,
  label: string,
  presigned: { readonly sender: string; readonly transaction: string }
) {
  const nonce = yield* request<Hex>(ctx.client, "eth_getTransactionCount", [presigned.sender, "latest"])
  if (BigInt(nonce) !== BigInt(0)) {
    return yield* presignedFailed(label, `its signer ${presigned.sender} has already sent a transaction`)
  }
  yield* request(ctx.client, "anvil_setBalance", [presigned.sender, "0xde0b6b3a7640000"])
  const hash = yield* request<Hex>(ctx.client, "eth_sendRawTransaction", [presigned.transaction])
  const receipt = yield* use(ctx.client, (client) => client.waitForTransactionReceipt({ hash }))
  if (receipt.status !== "success") return yield* presignedFailed(label, `its deploy transaction ${hash} reverted`)
})

// Where WETH lands outside OP chains: the address a CREATE2 deploy with `canonical`'s salt for "weth" would give.
const wethCreate2: Address = getContractAddress({
  opcode: "CREATE2",
  from: create2Deployer.address,
  salt: saltOf("canonical", "weth"),
  bytecode: weth.bytecode
})

const setup = Effect.fnUntraced(function*(ctx: Context, options: typeof Options.Type) {
  const include = options.include ?? singletons
  const onExisting = options.onExisting ?? "verify"
  const install = options.install ?? "etch"
  const data: Record<string, unknown> = {}
  const installed: Record<string, "installed" | "existing"> = {}

  // Etches `runtime` at `address` when it is empty; otherwise checks the code there (or keeps it, with "keep").
  const place = Effect.fnUntraced(function*(
    label: Singleton,
    address: Address,
    runtime: Hex,
    presigned?: { readonly sender: string; readonly transaction: string }
  ) {
    const existing = yield* codeAt(ctx, address)
    const expected = keccak256(runtime)
    if (existing !== undefined) {
      if (onExisting === "verify" && keccak256(existing) !== expected) {
        return yield* codeMismatch(label, address, expected, keccak256(existing))
      }
      installed[label] = "existing"
      return
    }
    if (install === "presigned" && presigned !== undefined) yield* sendPresigned(ctx, label, presigned)
    else yield* request(ctx.client, "anvil_setCode", [address, runtime])
    const placed = yield* codeAt(ctx, address)
    if (placed === undefined || keccak256(placed) !== expected) {
      return yield* codeMismatch(label, address, expected, placed === undefined ? "0x" : keccak256(placed))
    }
    installed[label] = "installed"
  })

  if (include.includes("create2Deployer")) {
    yield* place("create2Deployer", create2Deployer.address, create2Deployer.runtime, create2Deployer.presigned)
    data.create2Deployer = create2Deployer.address
  }
  if (include.includes("multicall3")) {
    yield* place("multicall3", multicall3.address, multicall3.runtime, multicall3.presigned)
    data.multicall3 = yield* ctx.at({ label: "multicall3", abi: multicall3Abi, address: multicall3.address })
  }
  if (include.includes("permit2")) {
    yield* place("permit2", permit2.address, permit2.runtime)
    data.permit2 = yield* ctx.at({ label: "permit2", abi: permit2Abi, address: permit2.address })
  }
  if (include.includes("safeSingletonFactory")) {
    yield* place("safeSingletonFactory", safeSingletonFactory.address, safeSingletonFactory.runtime)
    data.safeSingletonFactory = safeSingletonFactory.address
  }
  if (include.includes("universalSigValidator")) {
    yield* place("universalSigValidator", universalSigValidator.address, universalSigValidator.runtime)
    data.universalSigValidator = yield* ctx.at({
      label: "universalSigValidator",
      abi: universalSigValidatorAbi,
      address: universalSigValidator.address
    })
  }
  if (include.includes("weth")) {
    const fixed = options.weth?.address as Address | undefined ??
      (ctx.chain.family === "opStack" || ctx.chain.family === "base" ? opStackWeth : undefined)
    // Elsewhere at its CREATE2 address (salted by the module and label), written in place like the others: WETH has
    // no constructor storage, so the code is the same as a deploy's and no block is mined.
    const address = fixed ?? wethCreate2
    yield* place("weth", address, weth.runtime)
    data.weth = yield* ctx.at({ label: "weth", abi: weth.abi, address })
  }
  return { ...data, installed }
})

const factory = SetupModule.define()({
  name: "canonical",
  identifier: "devnet/canonical",
  version: "0.0.1",
  options: Options,
  setup: (ctx, options) => setup(ctx as Context, options) as Effect.Effect<Data, DevnetError.DevnetError>,
  expose: (ctx, data) => {
    // viem reads Multicall3 (`client.multicall`) and the ERC-6492 verifier (`verifyHash`, `verifyMessage`) from the
    // chain: point them at the installed ones.
    const contracts = () => (ctx.client.chain as { contracts?: Record<string, unknown> }).contracts ??= {}
    if (data.multicall3 !== undefined) contracts().multicall3 = { address: multicall3.address }
    if (data.universalSigValidator !== undefined) {
      contracts().erc6492Verifier = { address: universalSigValidator.address }
    }
    return {}
  }
})

/**
 * Installs the canonical singletons on a chain: the CREATE2 deployer, Multicall3, Permit2, WETH, the Safe
 * singleton factory and ERC-6492's UniversalSigValidator, or those in `include`.
 *
 * **Details**
 *
 * An empty address gets the singleton's runtime code written in place: no transaction and no block. With
 * `install: "presigned"`, Multicall3 and the CREATE2 deployer are deployed by their canonical pre-EIP-155
 * transactions instead (anvil accepts them; each mines a block). Code already at an address must have the singleton's
 * code hash (`CodeMismatch` otherwise); `onExisting: "keep"` accepts any code. WETH is at `0x4200…0006` on OP Stack
 * and Base chains and elsewhere at the address its CREATE2 deploy would give (or at `weth.address`). The
 * UniversalSigValidator (`0x164a…35E9`, as on mainnet, Base and OP Mainnet) checks ECDSA, ERC-1271 and ERC-6492
 * signatures, those of accounts not deployed yet included. The chain's viem `contracts` gain `multicall3` and
 * `erc6492Verifier`, so `client.multicall` and `client.verifyHash` use the installed ones.
 *
 * **Example** (Singletons on two chains)
 *
 * ```ts
 * import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"
 * import { canonical } from "devnet/modules/canonical"
 *
 * const Local = defineDevnet({
 *   chains: { l1: ethereum(), op: opStack({ parent: "l1" }) },
 *   modules: [canonical({ chains: ["l1", "op"] })]
 * })
 * await using devnet = await createDevnet(Local)
 * await devnet.op.canonical.multicall3.read.getChainId()
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 0.0.1
 */
export const canonical: {
  <const Chains extends string, const I extends Singleton = Singleton>(options: {
    readonly chains: ReadonlyArray<Chains>
    readonly include?: ReadonlyArray<I> | undefined
    readonly install?: "etch" | "presigned" | undefined
    readonly onExisting?: "verify" | "keep" | undefined
    readonly weth?: { readonly address?: Address | undefined } | undefined
  }): SetupModule.SetupModule<"canonical", Data<I>, {}, never, Chains>
  readonly ref: SetupModule.Ref<"canonical", Data, {}>
} = Object.assign((options: never) => factory(options), { ref: factory.ref }) as never
