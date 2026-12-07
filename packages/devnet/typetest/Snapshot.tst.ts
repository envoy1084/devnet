import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import type * as DevnetError from "devnet/effect/DevnetError"
import type { DevnetServiceId } from "devnet/effect/internal/surface"
import * as Snapshot from "devnet/effect/Snapshot"
import * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }) {}

describe("Snapshot", () => {
  it("requires only the devnet's service", () => {
    expect(Snapshot.take(Local)).type.toBe<
      Effect.Effect<Snapshot.Snapshot, DevnetError.DevnetError, DevnetServiceId<"local">>
    >()
    expect(Snapshot.reset(Local)).type.toBe<Effect.Effect<void, DevnetError.DevnetError, DevnetServiceId<"local">>>()
  })

  it("isolated keeps the inner effect's types in both forms", () => {
    const inner = Effect.succeed(1 as const)

    expect(Snapshot.isolated(inner, Local)).type.toBe<
      Effect.Effect<1, DevnetError.DevnetError, DevnetServiceId<"local">>
    >()
    expect(inner.pipe(Snapshot.isolated(Local))).type.toBe<
      Effect.Effect<1, DevnetError.DevnetError, DevnetServiceId<"local">>
    >()
  })
})
