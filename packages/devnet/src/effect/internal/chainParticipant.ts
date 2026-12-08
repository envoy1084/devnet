/**
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import type { Hash, Hex } from "viem"

import type * as Chain from "../Chain.ts"
import * as DevnetError from "../DevnetError.ts"
import type * as Isolation from "../Isolation.ts"

/**
 * A snapshot of one chain. Its `id` changes on every revert: anvil's snapshot ids are single-use, so a revert takes
 * a new snapshot at once and the token keeps working.
 *
 * @internal
 */
export interface ChainToken {
  id: Hex
  readonly automine: boolean
  readonly intervalMining: number | null
  readonly paused: boolean
  readonly head: { readonly number: bigint; readonly hash: Hash }
}

const request = <A>(chain: Chain.Handle, method: string, params: ReadonlyArray<unknown> = []) =>
  chain.use((client) => client.request({ method: method as never, params: params as never }) as Promise<A>)

const notFound = (chain: Chain.Handle, id: string) =>
  new DevnetError.DevnetError({
    module: "Snapshot",
    method: "revert",
    chain: chain.name,
    reason: new DevnetError.SnapshotNotFound({ chain: chain.name, id })
  })

const failed = (chain: Chain.Handle, operation: "Verify", detail: string) =>
  new DevnetError.DevnetError({
    module: "Snapshot",
    method: operation.charAt(0).toLowerCase() + operation.slice(1),
    chain: chain.name,
    reason: new DevnetError.IsolationFailed({ participant: `chain/${chain.name}`, operation, detail })
  })

const miningState = (chain: Chain.Handle) =>
  Effect.all({
    automine: request<boolean>(chain, "anvil_getAutomine"),
    intervalMining: request<number | null>(chain, "anvil_getIntervalMining"),
    paused: request<boolean>(chain, "anvil_getMiningPaused")
  }, { concurrency: "unbounded" })

/**
 * The isolation participant of one chain, over `evm_snapshot` and `evm_revert`.
 *
 * **Details**
 *
 * A revert restores what anvil does not: the mining mode (automine, interval mining, paused) and the block timestamp
 * interval. It then checks that the head is the snapshot's, so a chain reset behind devnet's back fails loudly
 * instead of running the next test on the wrong state. Snapshots behave as a stack: reverting to one drops the later
 * ones, and reverting to a dropped one fails with `SnapshotNotFound` without a request.
 *
 * @internal
 */
export const chainParticipant = (
  chain: Chain.Handle,
  interval: number | "wall-clock"
): Isolation.Participant & {
  readonly snapshot: Effect.Effect<ChainToken, DevnetError.DevnetError>
  readonly live: () => ReadonlyArray<ChainToken>
  /** Forgets every snapshot, after the node was restarted or reloaded and anvil forgot them too. */
  readonly clear: () => void
} => {
  // Oldest first; reverting to one drops every later one, as anvil does.
  const live: Array<ChainToken> = []

  const snapshot = Effect.gen(function*() {
    const mining = yield* miningState(chain)
    const head = yield* chain.use((client) => client.getBlock())
    const id = yield* request<Hex>(chain, "evm_snapshot")
    const token: ChainToken = { id, ...mining, head: { number: head.number, hash: head.hash } }
    live.push(token)
    return token
  }).pipe(Effect.withSpan("Snapshot.chain.snapshot", { attributes: { "devnet.chain": chain.name } }))

  const revert = Effect.fnUntraced(
    function*(value: unknown) {
      const token = value as ChainToken
      const position = live.indexOf(token)
      if (position === -1) return yield* notFound(chain, token.id)
      const reverted = yield* request<boolean>(chain, "evm_revert", [token.id])
      live.splice(position + 1)
      if (!reverted) {
        live.splice(position)
        return yield* notFound(chain, token.id)
      }
      // A new snapshot first, so the repairs below are never part of it.
      token.id = yield* request<Hex>(chain, "evm_snapshot")

      const current = yield* miningState(chain)
      if (current.paused !== token.paused) yield* request(chain, "anvil_setMiningPaused", [token.paused])
      if (current.automine !== token.automine) yield* request(chain, "evm_setAutomine", [token.automine])
      if (current.intervalMining !== token.intervalMining) {
        yield* request(chain, "evm_setIntervalMining", [token.intervalMining ?? 0])
      }
      yield* interval === "wall-clock"
        ? request(chain, "anvil_removeBlockTimestampInterval")
        : request(chain, "anvil_setBlockTimestampInterval", [interval])

      // Impersonation is node state, not snapshot state: whatever a test left impersonated stops here.
      const impersonated = [...chain.transport.impersonations.keys()]
      chain.transport.impersonations.clear()
      for (const address of impersonated) yield* request(chain, "anvil_stopImpersonatingAccount", [address])

      const head = yield* chain.use((client) => client.getBlock())
      if (head.hash !== token.head.hash) {
        return yield* failed(
          chain,
          "Verify",
          `the head is block ${head.number} (${head.hash}), not the snapshot's ${token.head.number}`
        )
      }
    },
    Effect.withSpan("Snapshot.chain.revert", { attributes: { "devnet.chain": chain.name } })
  )

  return {
    identifier: `chain/${chain.name}`,
    kind: "chain",
    chains: [chain.name],
    snapshot,
    revert,
    live: () => [...live],
    clear: () => void live.splice(0)
  }
}

/**
 * The sponsor a Tempo chain's client signs fees with (`Tempo.withFeePayer`): client state, so a revert restores the
 * sponsor of the snapshot's time like any other state.
 *
 * @internal
 */
export const feePayerParticipant = (chain: Chain.Handle): Isolation.Participant => ({
  identifier: `tempo/${chain.name}`,
  kind: "custom",
  chains: [chain.name],
  snapshot: Effect.sync(() => chain.transport.feePayer.current),
  revert: (token) =>
    Effect.sync(() => {
      chain.transport.feePayer.current = token as typeof chain.transport.feePayer.current
    })
})
