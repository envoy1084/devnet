/**
 * Local blockchain environments for viem: the Promise API.
 *
 * Declare a devnet once with `defineDevnet` (chains by name, modules), start it with `createDevnet`, and use its
 * chains' plain viem clients. The package root is the runtime boundary: it runs the Effect core behind Promises, so
 * nothing here needs Effect. The same API, as effects and layers, lives under `devnet/effect`.
 *
 * **Example** (A devnet for one test)
 *
 * ```ts
 * import { createDevnet, defineDevnet, ethereum, opStack } from "devnet"
 *
 * const Local = defineDevnet({ chains: { l1: ethereum(), op: opStack({ parent: "l1" }) } })
 *
 * await using devnet = await createDevnet(Local)
 * await devnet.op.client.getBlockNumber()
 * ```
 *
 * @stability unstable
 * @since 0.0.1
 */

/**
 * @stability unstable
 * @since 0.0.1
 */
export * from "./effect/DevnetError.ts"

export {
  /**
   * A declaration that breaks a naming, parent or module rule, thrown when it is built.
   *
   * @stability unstable
   * @category errors
   * @since 0.0.1
   */
  DeclarationError,
  /**
   * Declares a devnet from a record: `id` (`"devnet"` by default), `chains` by name, `modules`, `anvil`, `accounts`
   * and `genesisTimestamp` (`"now"` starts every fresh chain at the wall clock).
   *
   * **Details**
   *
   * Chain names become members of the handle (`devnet.l1`), so names the handle uses (`stop`, `then`, `chains`, …)
   * are type errors, as are an undeclared `parent` and a module on an undeclared chain. A declaration built at run
   * time throws `DeclarationError` with the same message. It is the same value as the Effect builder's.
   *
   * **Example** (The record form equals the Effect builder)
   *
   * ```ts import.meta.vitest
   * import { defineDevnet, ethereum, opStack } from "devnet"
   * import { Chain, Devnet } from "devnet/effect"
   *
   * const record = defineDevnet({ id: "local", chains: { l1: ethereum(), op: opStack({ parent: "l1" }) } })
   * const builder = Devnet.make("local").add({ l1: Chain.ethereum() }).add({ op: Chain.opStack({ parent: "l1" }) })
   *
   * Devnet.fingerprint(record) === Devnet.fingerprint(builder) // => true
   * ```
   *
   * @stability unstable
   * @category constructors
   * @since 0.0.1
   */
  define as defineDevnet,
  /**
   * A devnet declaration, as `defineDevnet` returns it.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type Devnet,
  /**
   * A running devnet described for another process.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type Manifest,
  /**
   * Derives a declaration that runs some chains on other chain ids, with the same chains, modules and options (or
   * another `cache`).
   *
   * **Details**
   *
   * The result has its own identifier (`id`, by default the original's with the new ids, such as `local@l1-1`), so its
   * Vitest slots, cached layers and dev accounts derived by label are its own. Chains not named keep their ids; two
   * chains on one id throw `DeclarationError`. `cache` replaces the original's, such as `{ kind: "full" }` for an
   * indexer that needs block history.
   *
   * **Example** (A copy on chain id 1)
   *
   * ```ts import.meta.vitest
   * import { defineDevnet, ethereum, withChainIds } from "devnet"
   *
   * const Local = defineDevnet({ id: "local", chains: { l1: ethereum() } })
   * const OnMainnetId = withChainIds(Local, { l1: 1 })
   *
   * OnMainnetId.identifier // => "local@l1-1"
   * OnMainnetId.chains.l1.chainId // => 1
   * withChainIds(Local, { l1: 1 }, { cache: { kind: "full" } }).options.cache // => { kind: "full" }
   * ```
   *
   * @stability unstable
   * @category constructors
   * @since 0.0.1
   */
  withChainIds
} from "./effect/Devnet.ts"

export {
  /**
   * Declares a Base chain, settling on `parent`.
   *
   * @stability unstable
   * @category chains
   * @since 0.0.1
   */
  base,
  /**
   * Declares a Celo chain.
   *
   * @stability unstable
   * @category chains
   * @since 0.0.1
   */
  celo,
  /**
   * Declares a chain of a custom family, or of Ethereum's rules with another viem chain.
   *
   * @stability unstable
   * @category chains
   * @since 0.0.1
   */
  custom,
  /**
   * A chain declaration.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type Declaration as ChainDeclaration,
  /**
   * Declares an Ethereum chain: the family's default chain id unless another chain uses it, mainnet's hardfork, an
   * empty genesis at a pinned time.
   *
   * @stability unstable
   * @category chains
   * @since 0.0.1
   */
  ethereum,
  /**
   * Declares a Monad chain.
   *
   * @stability unstable
   * @category chains
   * @since 0.0.1
   */
  monad,
  /**
   * Declares an OP Stack chain, settling on `parent`, an Ethereum chain of the same devnet.
   *
   * @stability unstable
   * @category chains
   * @since 0.0.1
   */
  opStack,
  /**
   * Declares a real chain from a preset: its chain id, pinned hardfork and viem chain.
   *
   * @stability unstable
   * @category chains
   * @since 0.0.1
   */
  preset,
  /**
   * Declares a Tempo chain.
   *
   * @stability unstable
   * @category chains
   * @since 0.0.1
   */
  tempo
} from "./effect/Chain.ts"

export {
  /**
   * The chains devnet knows by name (Unichain, Ink, …), to pass to `preset`.
   *
   * @stability unstable
   * @category chains
   * @since 0.0.1
   */
  presets
} from "./effect/Family.ts"

export {
  /**
   * A fresh chain from anvil's genesis (the default source).
   *
   * @stability unstable
   * @category sources
   * @since 0.0.1
   */
  empty,
  /**
   * A fork of a live chain; its URL and headers stay secret in logs and errors.
   *
   * @stability unstable
   * @category sources
   * @since 0.0.1
   */
  fork,
  /**
   * A chain from a genesis file or object.
   *
   * @stability unstable
   * @category sources
   * @since 0.0.1
   */
  genesis,
  /**
   * A chain from a saved state.
   *
   * @stability unstable
   * @category sources
   * @since 0.0.1
   */
  state
} from "./effect/Source.ts"

export {
  /**
   * Whole ether, for anvil's account balances.
   *
   * @stability unstable
   * @category units
   * @since 0.0.1
   */
  Ether,
  /**
   * Milliseconds.
   *
   * @stability unstable
   * @category units
   * @since 0.0.1
   */
  Millis,
  /**
   * Seconds.
   *
   * @stability unstable
   * @category units
   * @since 0.0.1
   */
  Seconds,
  /**
   * Wei.
   *
   * @stability unstable
   * @category units
   * @since 0.0.1
   */
  Wei
} from "./effect/Units.ts"

export {
  /**
   * Defines a reusable setup module: a factory taking its options and chains.
   *
   * @stability unstable
   * @category constructors
   * @since 0.0.1
   */
  defineModule,
  /**
   * The context of `expose`.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type ExposeContext,
  /**
   * Declares a setup module: `setup` prepares each of its chains once, `expose` gives typed helpers.
   *
   * @stability unstable
   * @category constructors
   * @since 0.0.1
   */
  module,
  /**
   * The context of a Promise `setup`.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type ModuleContext,
  /**
   * The outputs of the modules in a `dependsOn` list.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type Outputs as ModuleOutputs
} from "./promise/module.ts"

export {
  /**
   * Marks a dependency as optional: `ctx.modules.<name>` is `undefined` where it is not enabled.
   *
   * @stability unstable
   * @category combinators
   * @since 0.0.1
   */
  optional
} from "./effect/SetupModule.ts"

export {
  /**
   * A rehydrated contract: viem's contract instance with its label.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type Contract,
  /**
   * A contract a setup module deployed or adopted: its address, ABI and label.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type ContractRef,
  /**
   * Checks whether a value is a contract reference.
   *
   * @stability unstable
   * @category guards
   * @since 0.0.1
   */
  isContractRef
} from "./effect/ContractRef.ts"

export {
  /**
   * The client settings devnet uses (no cache, 50 ms polling), for clients you create yourself.
   *
   * @stability unstable
   * @category viem
   * @since 0.0.1
   */
  clientDefaults
} from "./viem/client.ts"

export {
  /**
   * Uses a devnet another process started (`devnet up`, a test runner's global setup), from its manifest.
   *
   * @stability unstable
   * @category constructors
   * @since 0.0.1
   */
  attachDevnet
} from "./promise/internal/attach.ts"

export {
  /**
   * Starts a devnet and returns its handle once every chain and module is ready.
   *
   * @stability unstable
   * @category constructors
   * @since 0.0.1
   */
  createDevnet,
  /**
   * The options of `createDevnet`.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type CreateDevnetOptions,
  /**
   * The handle of a running devnet.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type DevnetHandle
} from "./promise/createDevnet.ts"

export {
  /**
   * The trailing options of every async member (`{ signal }`).
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type CallOptions,
  /**
   * A chain of a running devnet.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type ChainHandle,
  /**
   * A snapshot that reverts when disposed, from `devnet.isolate()`.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type Isolation,
  /**
   * A chain's EIP-5792 wallet for one account, from `chain.wallet(account, options)`.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type Wallet
} from "./promise/types.ts"

export {
  /**
   * A snapshot of a devnet, from `devnet.snapshot()`: plain data, safe to clone.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  type Snapshot
} from "./effect/Snapshot.ts"
