/**
 * How many devnets a test run can keep busy at once: one per worker slot, as many slots as the machine's cores
 * carry.
 *
 * @since 0.0.1
 */
import * as Os from "node:os"

import type * as Devnet from "../../effect/Devnet.ts"
import type { ChainConfig } from "../../effect/internal/chainConfig.ts"
import * as Source from "../../effect/Source.ts"

/**
 * The options that size the budget: the cores to count (all of them by default) and the cores kept for the main
 * process (1 by default).
 *
 * @internal
 */
export interface BudgetOptions {
  readonly cores?: number | undefined
  readonly reserve?: number | undefined
}

/**
 * What one slot costs in cores: half a core for the worker running the tests, a quarter for each local chain and half
 * for each fork.
 *
 * **Details**
 *
 * Measured on the stress fixture (two chains and `aa`) in a container limited to 4 CPUs: a slot's worker used 0.45
 * to 0.5 of a core and each anvil about 0.03, since both mostly wait on each other's requests; the main process used
 * 0.35. Three slots ran the suite in 14 s, one in 31 to 34 s. The chain costs keep a margin for suites that mine or
 * trace heavily; forks were not measured.
 *
 * @internal
 */
export const slotCost = (chains: ReadonlyArray<{ readonly forked: boolean }>): number =>
  chains.reduce((total, chain) => total + (chain.forked ? 0.5 : 0.25), 0.5)

/**
 * The worker budget: `floor((cores − reserve) / slotCost)`, at least one and at most `cores`.
 *
 * @internal
 */
export const workerBudget = (input: {
  readonly chains: ReadonlyArray<{ readonly forked: boolean }>
  readonly cores: number
  readonly reserve: number
}): number => {
  const fits = Math.floor((input.cores - input.reserve) / slotCost(input.chains))
  return Math.min(Math.max(fits, 1), Math.max(input.cores, 1))
}

/**
 * The worker budget of a declaration on this machine.
 *
 * @internal
 */
export const budgetOf = (devnet: Devnet.Devnet.Any, options: BudgetOptions = {}): number =>
  workerBudget({
    chains: Object.values(devnet.chains as Readonly<Record<string, ChainConfig>>).map((chain) => ({
      forked: Source.isFork(chain.source)
    })),
    cores: options.cores ?? Os.availableParallelism(),
    reserve: options.reserve ?? 1
  })
