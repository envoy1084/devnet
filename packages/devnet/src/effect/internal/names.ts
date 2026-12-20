/**
 * @since 0.0.1
 */
import * as Source from "../Source.ts"
import { type ChainConfig, type ChainRecord, isChainConfig } from "./chainConfig.ts"
import type { AnyModule } from "./moduleTypes.ts"
import { isReservedChainName, isReservedModuleName } from "./reserved.ts"

const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/

const opFamilies: ReadonlyArray<string> = ["opStack", "base"]

/**
 * A declaration that breaks a rule the types also check: thrown when the devnet is declared, with the same text
 * the type error prints, so a declaration built dynamically fails as early and as clearly.
 *
 * @since 0.0.1
 */
export class DeclarationError extends Error {
  override readonly name = "DeclarationError"
}

const fail = (message: string): never => {
  throw new DeclarationError(message)
}

const checkParent = (all: ChainRecord, name: string, chain: ChainConfig) => {
  if (chain.parent === undefined) return
  if (!opFamilies.includes(chain.family)) {
    fail(`devnet: chain "${name}" (${chain.family}) cannot have a parent; only opStack and base chains settle on one`)
  }
  const parent = all[chain.parent]
  if (parent === undefined) fail(`devnet: chain "${name}" has parent "${chain.parent}", which is not declared`)
  if (parent!.family !== "ethereum") {
    fail(
      `devnet: chain "${name}" (${chain.family}) needs an ethereum-family parent; "${chain.parent}" is ${
        parent!.family
      }`
    )
  }
}

/**
 * Checks chains added to a declaration: names, reserved names, duplicates, parents and explicit chain ids.
 *
 * @internal
 */
export const validateChains = (existing: ChainRecord, added: ChainRecord): ChainRecord => {
  for (const [name, chain] of Object.entries(added)) {
    if (!identifier.test(name)) {
      fail(`devnet: chain name "${name}" must start with a letter or "_" and contain only letters, digits and "_"`)
    }
    if (isReservedChainName(name)) {
      fail(`devnet: chain name "${name}" is reserved by the devnet handle; rename the chain`)
    }
    if (Object.hasOwn(existing, name)) fail(`devnet: chain "${name}" is already declared`)
    if (!isChainConfig(chain)) fail(`devnet: chain "${name}" is not a chain declaration; use ethereum(), opStack(), …`)
    const engine = chain.backend?.engine ?? "anvil"
    if (chain.forkOnly && engine === "anvil" && !Source.isFork(chain.source)) {
      fail(
        `devnet: chain "${name}" is ${chain.viemChain.name}, which anvil can only fork: pass source: fork({ url }) ` +
          "(Source.fork in devnet/effect)"
      )
    }
    const engineChainId = chain.backend?.chainId
    if (engineChainId !== undefined && chain.chainId !== engineChainId) {
      fail(`devnet: chain "${name}" runs on ${engine}, whose chain id is always ${engineChainId}; drop chainId`)
    }
  }
  const all = { ...existing, ...added }
  for (const [name, chain] of Object.entries(added)) checkParent(all, name, chain)
  const owners = new Map<number, string>()
  for (const [name, chain] of Object.entries(all)) {
    // An engine's fixed id cannot be changed, so two chains on it share it.
    if (chain.chainId === undefined || chain.backend?.chainId !== undefined) continue
    const owner = owners.get(chain.chainId)
    if (owner !== undefined) {
      fail(`devnet: chains "${owner}" and "${name}" both use chain id ${chain.chainId}; give one another chainId`)
    }
    owners.set(chain.chainId, name)
  }
  return all
}

// Optional dependencies may be missing: setup sees `undefined` for them.
const dependencyNames = (module: AnyModule): ReadonlyArray<string> =>
  (module.dependsOn as ReadonlyArray<{ readonly name: string; readonly optional?: boolean | undefined }>)
    .filter((ref) => ref.optional !== true)
    .map((ref) => ref.name)

/**
 * Checks modules enabled on a declaration: names, duplicates, chains, dependencies and capabilities. Rules that
 * compare two modules are reported on the later one.
 *
 * @internal
 */
export const validateModules = (
  chains: ChainRecord,
  existing: ReadonlyArray<AnyModule>,
  added: ReadonlyArray<AnyModule>
): ReadonlyArray<AnyModule> => {
  const all = [...existing, ...added]
  const seen = new Set(existing.map((module) => module.name))
  for (const module of added) {
    const name = module.name
    if (isReservedModuleName(name)) fail(`devnet: module name "${name}" collides with a chain handle member`)
    if (seen.has(name)) {
      // Only a setup module can be renamed, so only its message names `.as`.
      fail(
        module._tag === "SetupModule"
          ? `devnet: module name "${name}" is used twice; rename the second with .as(newName)`
          : `devnet: module name "${name}" is used twice`
      )
    }
    seen.add(name)
    for (const chain of module.chains) {
      if (!Object.hasOwn(chains, chain)) {
        fail(`devnet: module "${name}" lists chain "${chain}", which is not declared in chains`)
      }
    }
  }
  for (const module of added) {
    for (const chain of module.chains) {
      for (const dependency of dependencyNames(module)) {
        const target = all.find((other) => other.name === dependency && other.chains.includes(chain))
        if (target === undefined) {
          fail(`devnet: module "${module.name}" depends on "${dependency}", which is not enabled on chain "${chain}"`)
        }
        if (module._tag === "SetupModule" && target!._tag === "ProcessModule") {
          fail(`devnet: setup module "${module.name}" cannot depend on process module "${dependency}"`)
        }
      }
      if (module._tag === "ProcessModule") {
        const family = chains[chain]!.definition
        for (const capability of module.requires) {
          if (!(family.capabilities as ReadonlyArray<string>).includes(capability)) {
            fail(
              `devnet: module "${module.name}" needs capability "${capability}", which chain "${chain}" (${family.name}) does not have`
            )
          }
        }
      }
    }
  }
  return all
}

/**
 * The chain id of every chain: explicit ids first, then each fresh chain gets its family's default id, bumped past
 * ids already taken, in declaration order. A fork without an explicit id keeps the upstream id (`undefined` here).
 *
 * @internal
 */
export const resolveChainIds = (chains: ChainRecord): Readonly<Record<string, number | undefined>> => {
  const used = new Set<number>()
  for (const chain of Object.values(chains)) if (chain.chainId !== undefined) used.add(chain.chainId)
  const resolved: Record<string, number | undefined> = {}
  for (const [name, chain] of Object.entries(chains)) {
    if (chain.chainId !== undefined || Source.isFork(chain.source)) {
      resolved[name] = chain.chainId
      continue
    }
    let id = chain.definition.defaults.chainId
    while (used.has(id)) id++
    used.add(id)
    resolved[name] = id
  }
  return resolved
}

/**
 * A name in upper snake case: `opMainnet` → `OP_MAINNET`, `aa-bundler` → `AA_BUNDLER`.
 *
 * @internal
 */
export const upperSnake = (name: string): string =>
  name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").toUpperCase()
