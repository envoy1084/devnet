import { assert, describe, layer } from "@effect/vitest"
import * as Chain from "devnet/effect/Chain"
import * as Container from "devnet/effect/Container"
import * as Devnet from "devnet/effect/Devnet"
import * as Docker from "devnet/effect/Docker"
import * as Stack from "devnet/effect/Stack"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import { anvilServices } from "../anvil.test-utils.ts"
import { dockerServices } from "./docker.test-utils.ts"

const data = Stack.make("data", { services: { db: Container.postgres({ database: "app" }) } })

class WithDatabase extends Devnet.make("with-db").add({ l1: Chain.ethereum() }).enable(
  Stack.module(data)({ chains: ["l1"] })
) {}

const psql = Effect.fnUntraced(function*(statement: string) {
  const docker = yield* Docker.Docker
  const [db] = yield* docker.listContainers({ "devnet.source": "postgres" })
  const result = yield* docker.exec(db!.Id, ["psql", "-U", "postgres", "-d", "app", "-tA", "-c", statement])
  assert.strictEqual(result.exitCode, 0, result.output.join("\n"))
  return result.output
})

describe("Postgres", () => {
  layer(Layer.provideMerge(Devnet.layer(WithDatabase), Layer.merge(dockerServices, anvilServices)), {
    timeout: "120 seconds",
    excludeTestServices: true
  })((it) => {
    it.effect("is restored with the chains: rows written after a snapshot are gone after the revert", () =>
      Effect.gen(function*() {
        const devnet = yield* Devnet.tag(WithDatabase)
        yield* psql("CREATE TABLE orders (id int)")
        const snapshot = yield* devnet.snapshot
        yield* psql("INSERT INTO orders VALUES (1)")
        assert.deepStrictEqual(yield* psql("SELECT count(*) FROM orders"), ["1"])

        yield* devnet.revert(snapshot)
        assert.deepStrictEqual(yield* psql("SELECT count(*) FROM orders"), ["0"])
      }))
  })
})
