import * as Bundler from "devnet/effect/Bundler"
import * as Devnet from "devnet/effect/Devnet"
import * as Snapshot from "devnet/effect/Snapshot"
import * as Effect from "effect/Effect"
import { privateKeyToAccount } from "viem/accounts"

/** The bundler backends every scenario runs against. */
export const kinds = ["dev", "alto", "rundler"] as const
export type Kind = (typeof kinds)[number]

/** What happened to an operation: included (and successful), or refused by the bundler. */
export type Outcome = "included" | "refused"

/** The bundler declaration of a backend. */
export const bundlerOf = (kind: Kind) =>
  kind === "dev" ? Bundler.dev() : kind === "alto" ? Bundler.alto() : Bundler.rundler()

type Local = Devnet.Devnet.Any

const recipient = "0x00000000000000000000000000000000000000ab"
const owner = (seed: number) => privateKeyToAccount(`0x${seed.toString(16).padStart(64, "0")}`)

const outcome = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  self.pipe(Effect.as<Outcome>("included"), Effect.orElseSucceed((): Outcome => "refused"))

// Every scenario runs between a snapshot and a revert, so scenarios and backends never see each other's state.
const isolated = <A, E, R>(local: Local, self: Effect.Effect<A, E, R>) =>
  Effect.scoped(Effect.andThen(
    Effect.acquireRelease(Effect.orDie(Snapshot.take(local)), (snapshot) =>
      Effect.orDie(Snapshot.revert(local, snapshot))),
    self
  ))

const sendWith = Effect.fnUntraced(function*(local: Local, make: (l1: any) => Effect.Effect<any, any>) {
  const l1 = (yield* Devnet.chain(local, "l1")) as any
  const account = yield* make(l1)
  const { receipt } = yield* l1.aa.sendUserOperation({
    account,
    calls: [{ to: recipient, value: BigInt(0) }],
    sponsor: true
  })
  if (receipt.success !== true) return yield* Effect.fail("reverted")
})

/** Each scenario, by name: what it does on one devnet, and what it returns. */
export const scenarios: Record<string, (local: Local, seed: number) => Effect.Effect<Outcome, never, any>> = {
  "SimpleAccount on EntryPoint 0.6": (local, seed) =>
    outcome(sendWith(local, (l1) => l1.aa.accounts.simple({ owner: owner(seed), entryPoint: "0.6" }))),
  "SimpleAccount on EntryPoint 0.7": (local, seed) =>
    outcome(sendWith(local, (l1) => l1.aa.accounts.simple({ owner: owner(seed), entryPoint: "0.7" }))),
  "SimpleAccount on EntryPoint 0.8": (local, seed) =>
    outcome(sendWith(local, (l1) => l1.aa.accounts.simple({ owner: owner(seed), entryPoint: "0.8" }))),
  "SimpleAccount on EntryPoint 0.9": (local, seed) =>
    outcome(sendWith(local, (l1) => l1.aa.accounts.simple({ owner: owner(seed), entryPoint: "0.9" }))),
  "Simple7702 on EntryPoint 0.8": (local, seed) =>
    outcome(sendWith(local, (l1) => l1.aa.accounts.simple7702({ owner: owner(seed), entryPoint: "0.8" }))),
  "Kernel 3.3": (local, seed) => outcome(sendWith(local, (l1) => l1.aa.accounts.kernel({ owner: owner(seed) }))),
  "Safe 1.4.1": (local, seed) =>
    outcome(sendWith(local, (l1) => l1.aa.accounts.safe({ owners: [owner(seed)], entryPoint: "0.7" }))),
  "two operations from one sender, in nonce order": (local, seed) =>
    outcome(Effect.gen(function*() {
      const l1 = (yield* Devnet.chain(local, "l1")) as any
      const account = yield* l1.aa.accounts.simple({ owner: owner(seed), entryPoint: "0.7" })
      for (const _ of [1, 2]) {
        const { receipt } = yield* l1.aa.sendUserOperation({ account, calls: [{ to: recipient }], sponsor: true })
        if (receipt.success !== true) return yield* Effect.fail("reverted")
      }
    })),
  "an operation with a bad signature": (local, seed) =>
    outcome(Effect.gen(function*() {
      const l1 = (yield* Devnet.chain(local, "l1")) as any
      const account = yield* l1.aa.accounts.simple({ owner: owner(seed), entryPoint: "0.7" })
      const client = l1.aa.bundler.client({ account, sponsor: true })
      yield* l1.use(async () => {
        const prepared = await client.prepareUserOperation({ calls: [{ to: recipient, value: BigInt(0) }] })
        return client.sendUserOperation({ ...prepared, signature: `0x${"11".repeat(65)}` })
      })
    })),
  "the same operation again after a revert": (local, seed) =>
    outcome(Effect.gen(function*() {
      const snapshot = yield* Snapshot.take(local)
      yield* sendWith(local, (l1) => l1.aa.accounts.simple({ owner: owner(seed), entryPoint: "0.7" }))
      yield* Snapshot.revert(local, snapshot as never)
      yield* sendWith(local, (l1) => l1.aa.accounts.simple({ owner: owner(seed), entryPoint: "0.7" }))
    }))
}

/** Runs a scenario in isolation. */
export const run = (local: Local, name: string, seed: number) => isolated(local, scenarios[name]!(local, seed))

/**
 * Where a backend differs from "included", and why. Everything not listed is expected to be included everywhere.
 */
export const expected: Readonly<Record<string, Partial<Record<Kind, Outcome>>>> = {
  "an operation with a bad signature": { dev: "refused", alto: "refused", rundler: "refused" },
  // viem writes a 7702 operation's factory as the 2-byte marker 0x7702, which Rundler 0.11 refuses as invalid params.
  "Simple7702 on EntryPoint 0.8": { rundler: "refused" },
  // Rundler 0.11 attributes the CREATE2 of Kernel's FactoryStaker deployment to the account ("banned opcode").
  "Kernel 3.3": { rundler: "refused" }
}
