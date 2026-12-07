import { assert, describe, it } from "@effect/vitest"
import { use } from "devnet/effect/internal/chainUse"
import { rpcMethods } from "devnet/viem/internal/rpcMethods"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"

import { anvilServices } from "../anvil.test-utils.ts"
import { TestChain } from "./chain.test-utils.ts"

describe("DevnetRpcSchema", () => {
  // Guards renamed or removed methods on an anvil upgrade: a method anvil does not know fails with -32601, whatever
  // its parameters; bad parameters fail with -32602 instead.
  it.live("anvil knows every method of the schema", () =>
    Effect.gen(function*() {
      const { client } = yield* TestChain
      const unknown = yield* Effect.filter(rpcMethods, (method) =>
        Effect.map(
          Effect.exit(use(client, (c) => c.request({ method, params: ["0xzz"] } as never))),
          (exit) =>
            Exit.isFailure(exit) &&
            exit.cause.reasons.some((reason) =>
              reason._tag === "Fail" && reason.error.reason._tag === "RpcFailed" && reason.error.reason.code === -32601
            )
        ))

      assert.deepStrictEqual(unknown, [])
    }).pipe(Effect.provide(TestChain.layer), Effect.provide(anvilServices)))
})
