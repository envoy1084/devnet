import type { CapabilitiesOf, ChainConfig, ChainRecord, FamilyName, OpFamily } from "./chainConfig.ts"
import type { AnyModule, AnySetupModule, DepsOf, LabelsOf, ModuleChainsOf, NameOf, RequiresOf } from "./moduleTypes.ts"
import type { ReservedChainName, ReservedModuleName } from "./reserved.ts"
import type { DevnetTypeError } from "./typeError.ts"

type ParentProblem<All extends ChainRecord, K extends string, C> = C extends ChainConfig<infer F, number, infer P>
  ? P extends string ? P extends keyof All ? F extends OpFamily ? All[P]["family"] extends "ethereum" ? never
        : `devnet: chain "${K}" (${F}) needs an ethereum-family parent; "${P}" is ${All[P]["family"]}`
      : never
    : `devnet: chain "${K}" has parent "${P}", which is not declared`
  : never
  : never

/**
 * Checks a record of chains: reserved names, names already declared, and parents.
 *
 * @since 0.0.1
 */
export type CheckChains<All extends ChainRecord, Existing, A extends ChainRecord> = {
  readonly [K in keyof A]: K extends ReservedChainName
    ? DevnetTypeError<`devnet: chain name "${K}" is reserved by the devnet handle; rename the chain`>
    : K extends keyof Existing ? DevnetTypeError<`devnet: chain "${K & string}" is already declared`>
    : [ParentProblem<All, K & string, A[K]>] extends [never] ? A[K]
    : { readonly parent: DevnetTypeError<ParentProblem<All, K & string, A[K]>> }
}

type NamesOnChain<All, C extends string> = All extends AnyModule ? C extends ModuleChainsOf<All> ? NameOf<All> : never
  : never

type MissingDependencies<All, M, N extends string> = ModuleChainsOf<M> extends infer C
  ? C extends string ? DepsOf<M> extends infer D ? D extends string ? D extends NamesOnChain<All, C> ? never
        : `devnet: module "${N}" depends on "${D}", which is not enabled on chain "${C}"`
      : never
    : never
  : never
  : never

type UnknownChains<Chains extends ChainRecord, M, N extends string> = Exclude<
  ModuleChainsOf<M>,
  keyof Chains & string
> extends infer U ? U extends string ? `devnet: module "${N}" lists chain "${U}", which is not declared in chains`
  : never
  : never

type MissingCapabilities<Chains extends ChainRecord, M, N extends string> = ModuleChainsOf<M> extends infer C
  ? C extends keyof Chains & string
    ? Chains[C]["family"] extends infer F extends FamilyName
      ? Exclude<RequiresOf<M>, CapabilitiesOf<F>> extends infer Cap
        ? Cap extends string ?
          `devnet: module "${N}" needs capability "${Cap}", which chain "${C}" (${F}) does not have`
        : never
      : never
    : never
  : never
  : never

/** The elements of `A` before index `I`, so order-dependent rules flag only the later module. */
type Prefix<A extends ReadonlyArray<unknown>, I, Acc extends ReadonlyArray<unknown> = []> = `${Acc["length"]}` extends I
  ? Acc
  : A extends readonly [infer H, ...infer T] ? Prefix<T, I, [...Acc, H]>
  : Acc

// Only a setup module can be renamed, so only its message names `.as`.
type DuplicateName<Earlier, M, N extends string> = N extends NameOf<Earlier>
  ? M extends AnySetupModule ? `devnet: module name "${N}" is used twice; rename the second with .as(newName)`
  : `devnet: module name "${N}" is used twice`
  : never

type ReservedName<N extends string> = N extends ReservedModuleName
  ? `devnet: module name "${N}" collides with a chain handle member`
  : never

type LabelClash<Earlier, M, N extends string> = Earlier extends AnySetupModule ? NameOf<Earlier> extends N ? never
  : Extract<ModuleChainsOf<Earlier>, ModuleChainsOf<M>> extends infer C extends string ? [C] extends [never] ? never
    : Extract<LabelsOf<Earlier>, LabelsOf<M>> extends infer L extends string ? [L] extends [never] ? never
      : `devnet: contract label "${L}" on chain "${C}" is exported by "${NameOf<Earlier>}" and "${N}"`
    : never
  : never
  : never

type ModuleProblem<Chains extends ChainRecord, All, Earlier, M> = NameOf<M> extends infer N extends string ?
    | ReservedName<N>
    | DuplicateName<Earlier, M, N>
    | UnknownChains<Chains, M, N>
    | MissingDependencies<All, M, N>
    | MissingCapabilities<Chains, M, N>
    | LabelClash<Earlier, M, N>
  : never

/**
 * Checks a tuple of modules against the declared chains and every enabled module. An invalid module is
 * replaced by `{ name: DevnetTypeError<message> }`, so the diagnostic names the module and the rule.
 * Duplicate names and contract labels are reported on the later module only.
 *
 * @since 0.0.1
 */
export type CheckModules<Chains extends ChainRecord, All, A extends ReadonlyArray<unknown>, Existing = never> = {
  readonly [I in keyof A]: [ModuleProblem<Chains, All, Existing | Prefix<A, I>[number], A[I]>] extends [never] ? A[I]
    : { readonly name: DevnetTypeError<ModuleProblem<Chains, All, Existing | Prefix<A, I>[number], A[I]>> }
}
