import { assert, describe, it } from "@effect/vitest"
import * as Logs from "devnet/effect/Logs"
import * as Redaction from "devnet/effect/Redaction"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Stream from "effect/Stream"

import { provideNode, spawnFixture } from "../processes.test-utils.ts"

const encoder = new TextEncoder()
const bytes = (...chunks: ReadonlyArray<string>) => Stream.fromIterable(chunks.map((chunk) => encoder.encode(chunk)))

describe("Logs", () => {
  describe("pump", () => {
    it.effect("splits lines across chunk boundaries and CRLF endings", () =>
      Effect.gen(function*() {
        const logs = yield* Logs.make({ source: "anvil" })

        yield* Logs.pump(logs, bytes("Listen", "ing on 1", "27.0.0.1:1\r", "\nsecond\n", "partial"), {
          stream: "stdout"
        })

        assert.deepStrictEqual(yield* Logs.tailText(logs), ["Listening on 127.0.0.1:1", "second", "partial"])
      }))

    it.effect("strips terminal colours", () =>
      Effect.gen(function*() {
        const logs = yield* Logs.make({ source: "anvil" })

        yield* Logs.pump(logs, bytes("\u001b[32mListening\u001b[0m on \u001b]8;;x\u0007link\n"), { stream: "stdout" })

        assert.deepStrictEqual(yield* Logs.tailText(logs), ["Listening on link"])
      }))

    it.effect("truncates lines longer than MaxLineLength", () =>
      Effect.gen(function*() {
        const logs = yield* Logs.make({ source: "anvil" })

        yield* Logs.append(logs, "abcdefghij")

        assert.deepStrictEqual(yield* Logs.tailText(logs), ["abcd…"])
      }).pipe(Effect.provideService(Logs.MaxLineLength, 4)))

    it.effect("redacts secrets before storing them", () =>
      Effect.gen(function*() {
        const logs = yield* Logs.make({ source: "anvil", redaction: Redaction.make(["s3cr3t-key"]) })
        const live = yield* Effect.forkChild(Stream.runHead(logs.lines))

        yield* Logs.pump(logs, bytes("fork https://rpc.example.com/v2/s3cr3t-key failed for s3cr3t-key\n"), {
          stream: "stderr"
        })

        const stored = (yield* Logs.tail(logs))[0]!
        const streamed = yield* Fiber.join(live)
        assert.strictEqual(stored.line, "fork https://rpc.example.com failed for <redacted>")
        assert.strictEqual(streamed._tag === "Some" ? streamed.value.line : undefined, stored.line)
      }))
  })

  describe("append", () => {
    it.effect("keeps the last capacity lines with gap-free sequence numbers", () =>
      Effect.gen(function*() {
        const logs = yield* Logs.make({ source: "alto", chain: "app", capacity: 3 })

        yield* Effect.forEach(["a", "b", "c", "d", "e"], (line) => Logs.append(logs, line), { discard: true })

        const lines = yield* Logs.tail(logs)
        assert.deepStrictEqual(lines.map((line) => line.line), ["c", "d", "e"])
        assert.deepStrictEqual(lines.map((line) => line.sequence), [2, 3, 4])
        assert.deepStrictEqual(lines.map((line) => line.stream), ["system", "system", "system"])
        assert.strictEqual(lines[0]!.chain, "app")
        assert.deepStrictEqual(yield* Logs.tailText(logs, 1), ["e"])
      }))

    it.effect("orders concurrent appends by sequence", () =>
      Effect.gen(function*() {
        const logs = yield* Logs.make({ source: "anvil" })

        yield* Effect.forEach(
          Array.from({ length: 100 }, (_, index) => `${index}`),
          (line) => Logs.append(logs, line),
          {
            concurrency: "unbounded",
            discard: true
          }
        )

        const sequences = (yield* Logs.tail(logs)).map((line) => line.sequence)
        assert.deepStrictEqual(sequences, Array.from({ length: 100 }, (_, index) => index))
      }))
  })

  describe("tail", () => {
    it.effect("works after the owning scope closed", () =>
      Effect.gen(function*() {
        const logs = yield* Effect.scoped(
          Effect.tap(Logs.make({ source: "anvil" }), (logs) => Logs.append(logs, "last"))
        )

        assert.deepStrictEqual(yield* Logs.tailText(logs), ["last"])
      }))
  })

  describe("lines", () => {
    it.effect("replays history to a late subscriber, then follows", () =>
      Effect.gen(function*() {
        const logs = yield* Logs.make({ source: "anvil" })
        yield* Logs.append(logs, "before 1")
        yield* Logs.append(logs, "before 2")

        const subscriber = yield* Effect.forkChild(Stream.runCollect(Stream.take(logs.lines, 4)))
        yield* Logs.append(logs, "after 1")
        yield* Logs.append(logs, "after 2")

        const seen = yield* Fiber.join(subscriber)
        assert.deepStrictEqual(seen.map((line) => line.line), ["before 1", "before 2", "after 1", "after 2"])
      }))

    it.effect("a subscriber that never reads does not block appends", () =>
      Effect.gen(function*() {
        const logs = yield* Logs.make({ source: "anvil", capacity: 10 })
        yield* Effect.forkChild(Stream.runForEach(logs.lines, () => Effect.never))

        yield* Effect.forEach(Array.from({ length: 40_000 }, (_, index) => `${index}`), (line) =>
          Logs.append(logs, line), {
          discard: true
        })

        assert.deepStrictEqual(yield* Logs.tailText(logs, 1), ["39999"])
      }))

    it.effect("ends when the owning scope closes", () =>
      Effect.gen(function*() {
        const received = yield* Deferred.make<void>()

        const subscriber = yield* Effect.scoped(Effect.gen(function*() {
          const logs = yield* Logs.make({ source: "anvil" })
          yield* Logs.append(logs, "only")
          const fiber = yield* Effect.forkDetach(
            Stream.runCollect(Stream.tap(logs.lines, () => Deferred.succeed(received, undefined)))
          )
          yield* Deferred.await(received)
          return fiber
        }))

        assert.deepStrictEqual((yield* Fiber.join(subscriber)).map((line) => line.line), ["only"])
      }))
  })

  describe("merge", () => {
    it.effect("interleaves the live lines of several logs", () =>
      Effect.gen(function*() {
        const anvil = yield* Logs.make({ source: "anvil" })
        const alto = yield* Logs.make({ source: "alto" })
        yield* Logs.append(anvil, "a")
        yield* Logs.append(alto, "b")

        const merged = yield* Stream.runCollect(Stream.take(Logs.merge([anvil, alto]), 2))

        assert.deepStrictEqual(merged.map((line) => line.source).sort(), ["alto", "anvil"])
      }))
  })

  it.live("pump captures a real process's interleaved stdout and stderr", () =>
    Effect.gen(function*() {
      const logs = yield* Logs.make({ source: "printLines" })
      const child = yield* spawnFixture("printLines", ["200"])

      yield* Effect.all([
        Logs.pump(logs, child.stdout, { stream: "stdout" }),
        Logs.pump(logs, child.stderr, { stream: "stderr" })
      ], { concurrency: "unbounded", discard: true })
      const exit = yield* child.exitStatus

      const lines = yield* Logs.tail(logs)
      assert.deepStrictEqual(exit, { _tag: "Exited", code: ChildProcessSpawner.ExitCode(0) })
      assert.strictEqual(lines.length, 200)
      assert.deepStrictEqual(lines.map((line) => line.sequence), Array.from({ length: 200 }, (_, index) => index))
      // Each line names the stream the fixture printed it on.
      assert.deepStrictEqual(lines.filter((line) => line.line.split(" ")[0] !== line.stream), [])
      assert.deepStrictEqual(
        lines.map((line) => Number(line.line.split(" ")[1])).sort((a, b) => a - b),
        Array.from({ length: 200 }, (_, index) => index)
      )
    }).pipe(Effect.scoped, provideNode))
})
