import { assert, describe, it } from "@effect/vitest"
import * as DevnetError from "devnet/effect/DevnetError"
import * as Logs from "devnet/effect/Logs"
import * as Readiness from "devnet/effect/Readiness"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Ref from "effect/Ref"
import * as Stream from "effect/Stream"

import { fixtureTarget, provideNode } from "../processes.test-utils.ts"

const live = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  self.pipe(Effect.scoped, Effect.provide(FetchHttpClient.layer), provideNode)

const exit = (url: string) =>
  Effect.promise(() => fetch(new URL("/exit", url), { method: "POST" }).then((r) => r.text()))

describe("Readiness", () => {
  it.live("logLine matches a line printed before the check subscribed", () =>
    Effect.gen(function*() {
      const { logs, target } = yield* fixtureTarget("rpcServer")
      yield* Stream.runHead(logs.lines)

      yield* Readiness.run(Readiness.logLine("Listening on", { stream: "stdout" }), target, { timeout: "4 seconds" })
    }).pipe(live))

  it.live("rpc polls until the result arrives", () =>
    Effect.gen(function*() {
      const { target } = yield* fixtureTarget("rpcServer", ["--ready-after", "3"])

      yield* Readiness.run(Readiness.rpc({ expect: (id) => id === "0x7a69" }), target, { timeout: "4 seconds" })
    }).pipe(live))

  it.live("rpc expect rejects a wrong chain id and the timeout names the check", () =>
    Effect.gen(function*() {
      const { target } = yield* fixtureTarget("rpcServer", ["--chain-id", "0x1"])

      const error = yield* Effect.flip(
        Readiness.run(Readiness.rpc({ expect: (id) => id === "0x7a69" }), target, { timeout: "300 millis" })
      )

      assert.strictEqual(error.reason._tag, "StartupTimeout")
      const reason = error.reason as DevnetError.StartupTimeout
      assert.strictEqual(reason.check, "rpc eth_chainId")
      assert.strictEqual(reason.timeoutMillis, 300)
      assert.match(reason.lastOutput[0]!, /^Listening on 127\.0\.0\.1:\d+$/)
    }).pipe(live))

  it.live("http waits for the health status", () =>
    Effect.gen(function*() {
      const { target } = yield* fixtureTarget("rpcServer", ["--ready-after", "4"])

      yield* Readiness.run(Readiness.http({ path: "/health" }), target, { timeout: "4 seconds" })
    }).pipe(live))

  it.live("all requires every check", () =>
    Effect.gen(function*() {
      const { target } = yield* fixtureTarget("rpcServer")

      const error = yield* Effect.flip(
        Readiness.run(Readiness.all(Readiness.rpc(), Readiness.logLine("never printed")), target, {
          timeout: "300 millis"
        })
      )

      assert.strictEqual(error.reason._tag, "StartupTimeout")
      assert.strictEqual(
        (error.reason as DevnetError.StartupTimeout).check,
        "all(rpc eth_chainId, log /never printed/)"
      )
    }).pipe(live))

  it.live("any succeeds with one ready check", () =>
    Effect.gen(function*() {
      const { target } = yield* fixtureTarget("rpcServer")

      yield* Readiness.run(Readiness.any(Readiness.logLine("never printed"), Readiness.rpc()), target, {
        timeout: "4 seconds"
      })
    }).pipe(live))

  it.live("a process exit during the wait fails fast with ProcessCrashed and the output tail", () =>
    Effect.gen(function*() {
      const { target, url } = yield* fixtureTarget("rpcServer", ["--ready-after", "1000000", "--exit-code", "7"])
      const endpoint = yield* url

      const waiting = yield* Effect.forkChild(
        Effect.flip(Readiness.run(Readiness.rpc(), target, { timeout: "1 hour" }))
      )
      yield* exit(endpoint)
      const error = yield* Fiber.join(waiting)

      assert.strictEqual(error.reason._tag, "ProcessCrashed")
      const reason = error.reason as DevnetError.ProcessCrashed
      assert.strictEqual(reason.exitCode, 7)
      assert.strictEqual(reason.phase, "Startup")
      assert.match(reason.outputTail[0]!, /^Listening on/)
    }).pipe(live))

  it.live("a custom check failure is final", () =>
    Effect.gen(function*() {
      const { target } = yield* fixtureTarget("rpcServer")
      const attempts = yield* Ref.make(0)
      const hardfork = Readiness.custom("hardfork", (target) =>
        Effect.andThen(
          Ref.update(attempts, (count) => count + 1),
          Effect.fail(
            new DevnetError.DevnetError({
              module: "Test",
              method: "hardfork",
              reason: new DevnetError.ReadinessFailed({
                process: target.process,
                check: "hardfork",
                description: "anvil_nodeInfo reports hardfork Bpo1, expected osaka"
              })
            })
          )
        ))

      const error = yield* Effect.flip(Readiness.run(hardfork, target, { timeout: "4 seconds" }))

      assert.strictEqual(error.reason._tag, "ReadinessFailed")
      assert.strictEqual(yield* Ref.get(attempts), 1)
    }).pipe(live))

  it.effect("run uses the live clock under TestClock", () =>
    Effect.gen(function*() {
      const { target } = yield* fixtureTarget("rpcServer", ["--ready-after", "3"])

      yield* Readiness.run(Readiness.rpc(), target, { timeout: "4 seconds" })
    }).pipe(live))

  it.effect("a log line check fails when the logs close first", () =>
    Effect.gen(function*() {
      const logs = yield* Effect.scoped(Logs.make({ source: "gone" }))
      const target: Readiness.Target = {
        process: "gone",
        chain: undefined,
        logs,
        endpoint: () => Effect.die("unused"),
        exited: Effect.never
      }

      const error = yield* Effect.flip(Readiness.run(Readiness.logLine("ready"), target, { timeout: "4 seconds" }))

      assert.strictEqual(error.reason._tag, "ReadinessFailed")
    }).pipe(Effect.provide(FetchHttpClient.layer)))

  it("describe renders nested checks", () => {
    const check = Readiness.all(
      Readiness.logLine(/Listening on/),
      Readiness.any(Readiness.http({ path: "/health" }), Readiness.rpc({ method: "net_version" })),
      Readiness.custom("hardfork", () => Effect.void)
    )

    assert.strictEqual(
      Readiness.describe(check),
      "all(log /Listening on/, any(http /health 200, rpc net_version), hardfork)"
    )
    assert.isTrue(Readiness.isReadiness(check))
    assert.isFalse(Readiness.isReadiness({ _tag: "Rpc" }))
  })
})
