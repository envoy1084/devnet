import { assert, describe, it, layer } from "@effect/vitest"
import { fileSignatureCache } from "devnet/artifacts"
import { use } from "devnet/effect/internal/chainUse"
import { decodeLogs, decodeRevert, decodeRevertData, deployArtifact, getRevertData, signatureLookup } from "devnet/viem"
import * as Effect from "effect/Effect"
import * as fs from "node:fs/promises"
import * as Http from "node:http"
import { tmpdir } from "node:os"
import * as Path from "node:path"
import { type Address, type Client, encodeErrorResult, encodeFunctionData, parseAbi } from "viem"

import { clashAbi, clashBytecode, errorsAbi, errorsBytecode } from "../fixtures/contracts/errors.ts"
import { eventsAbi, eventsBytecode } from "../fixtures/contracts/events.ts"
import { isolated, TestChain } from "./chain.test-utils.ts"

type Errors = typeof errorsAbi
type ErrorsFunction = Extract<Errors[number], { readonly type: "function" }>["name"]

const deployErrors = (client: Client) =>
  use(client, async (c) => ({
    errors: (await deployArtifact(c, { artifact: { abi: errorsAbi, bytecode: errorsBytecode }, label: "Errors" }))
      .address,
    clash: (await deployArtifact(c, { artifact: { abi: clashAbi, bytecode: clashBytecode }, label: "Clash" })).address
  }))

// The error a reverting eth_call rejects with.
const failing = (client: Client, address: Address, functionName: ErrorsFunction, args: ReadonlyArray<unknown> = []) =>
  use(client, (c) =>
    c.request({
      method: "eth_call",
      params: [{ to: address, data: encodeFunctionData({ abi: errorsAbi, functionName, args } as never) }, "latest"]
    }).then(() => undefined, (error: unknown) => error))

// A 4byte-style server that answers one signature and counts its requests.
const signatureServer = Effect.acquireRelease(
  Effect.promise(() =>
    new Promise<{ readonly url: string; readonly requests: () => number; readonly server: Http.Server }>((resolve) => {
      let requests = 0
      const server = Http.createServer((request, response) => {
        requests++
        const selectors = new URL(request.url!, "http://localhost").searchParams.get("function")!.split(",")
        response.setHeader("content-type", "application/json")
        response.end(JSON.stringify({
          ok: true,
          result: {
            function: Object.fromEntries(
              selectors.map((selector) => [selector, selector === "0x85213218" ? [{ name: "Foreign(uint256)" }] : []])
            ),
            event: {}
          }
        }))
      })
      server.listen(0, "127.0.0.1", () =>
        resolve({
          url: `http://127.0.0.1:${(server.address() as { port: number }).port}/lookup`,
          requests: () => requests,
          server
        }))
    })
  ),
  ({ server }) => Effect.promise(() => new Promise<void>((resolve) => server.close(() => resolve())))
)

layer(TestChain.layer, { excludeTestServices: true })((it) => {
  describe("decodeRevert", () => {
    it.effect("decodes reasons, panics, empty reverts and registered custom errors", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const { errors } = yield* deployErrors(client)
          const decode = (functionName: ErrorsFunction, args: ReadonlyArray<unknown> = []) =>
            Effect.flatMap(failing(client, errors, functionName, args), (error) =>
              Effect.promise(() => decodeRevert(error, { client, address: errors })))

          assert.deepStrictEqual(yield* decode("requireReason"), { kind: "reason", reason: "Errors: nope" })
          assert.deepInclude(yield* decode("panicAssert"), { kind: "panic", code: BigInt(1) })
          assert.deepInclude(yield* decode("panicDivide", [BigInt(0)]), {
            kind: "panic",
            description: "division or modulo by zero"
          })
          assert.deepStrictEqual(yield* decode("empty"), { kind: "empty" })
          assert.deepInclude(yield* decode("custom", [BigInt(3), BigInt(5)]), {
            kind: "custom",
            errorName: "Insufficient",
            args: [BigInt(3), BigInt(5)],
            signature: "Insufficient(uint256,uint256)",
            contract: "Errors",
            source: "registry"
          })
        })
      ))

    it.effect("decodes a callee's error bubbled up through a caller without it, from the registry", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const { errors } = yield* deployErrors(client)
          const error = yield* failing(client, errors, "bubble", [errors])
          // The caller's address has no such error in a foreign ABI; the merged registry errors still have it.
          const decoded = yield* Effect.promise(() =>
            decodeRevert(error, { client, address: "0x0000000000000000000000000000000000000001" })
          )

          assert.deepInclude(decoded, { errorName: "Insufficient", contract: "Errors", source: "registry" })
        })
      ))

    it.effect("tells a selector clash apart by the reverting address", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const { clash, errors } = yield* deployErrors(client)
          const fromErrors = yield* Effect.flatMap(failing(client, errors, "clash"), (error) =>
            Effect.promise(() => decodeRevert(error, { client, address: errors })))
          const fromClash = yield* use(client, (c) =>
            c.request({
              method: "eth_call" as never,
              params: [
                { to: clash, data: encodeFunctionData({ abi: clashAbi, functionName: "clash" }) },
                "latest"
              ] as never
            }).then(() =>
              undefined, (error: unknown) => decodeRevert(error, { client, address: clash })))

          assert.deepInclude(fromErrors, { errorName: "burn", signature: "burn(uint256)" })
          assert.deepInclude(fromClash, { errorName: "collate_propagate_storage", contract: "Clash" })
        })
      ))

    it.effect("tries passed ABIs, then well-known errors, then a lookup only when given one", () =>
      Effect.scoped(Effect.gen(function*() {
        const server = yield* signatureServer
        const foreign = encodeErrorResult({
          abi: parseAbi(["error Foreign(uint256)"]),
          errorName: "Foreign",
          args: [BigInt(7)]
        })
        const wellKnown = encodeErrorResult({
          abi: parseAbi(["error OwnableUnauthorizedAccount(address account)"]),
          errorName: "OwnableUnauthorizedAccount",
          args: ["0x0000000000000000000000000000000000000001"]
        })
        const lookup = signatureLookup({ endpoint: server.url })

        assert.deepStrictEqual(decodeRevertData(foreign), { kind: "unknown", data: foreign })
        assert.deepInclude(decodeRevertData(foreign, { abis: [parseAbi(["error Foreign(uint256)"])] }), {
          source: "abis"
        })
        assert.deepInclude(decodeRevertData(wellKnown), {
          errorName: "OwnableUnauthorizedAccount",
          source: "well-known"
        })
        assert.deepInclude(yield* Effect.promise(() => decodeRevert(foreign, { lookup })), {
          errorName: "Foreign",
          args: [BigInt(7)],
          source: "lookup"
        })
        yield* Effect.promise(() => decodeRevert(foreign, { lookup }))
        assert.strictEqual(server.requests(), 1)
      })))

    it.effect("finds revert data in a viem error's cause chain, and nothing where there is none", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const { errors } = yield* deployErrors(client)
          const viemError = yield* use(client, (c) =>
            c.readContract({ address: errors, abi: errorsAbi, functionName: "custom", args: [BigInt(1), BigInt(2)] })
              .then(() =>
                undefined, (error: unknown) => error))

          assert.isString(getRevertData(viemError))
          assert.isUndefined(getRevertData(new Error("no data")))
          assert.isUndefined(
            yield* Effect.promise(() =>
              decodeRevert(new Error("no data"))
            )
          )
        })
      ))
  })

  describe("decodeLogs", () => {
    it.effect("decodes overloaded events with the emitter's label, and keeps anonymous ones raw", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const events = yield* use(client, (c) =>
            deployArtifact(c, { artifact: { abi: eventsAbi, bytecode: eventsBytecode }, label: "Events" }))
          const receipt = yield* use(client, async (c) =>
            c.waitForTransactionReceipt({ hash: await events.contract.write.emitAll() }))
          const logs = decodeLogs(client, receipt.logs)

          assert.deepStrictEqual(
            logs.map((log) =>
              log.eventName
            ),
            ["Transfer", "Transfer", "Note", undefined]
          )
          assert.strictEqual((logs[1]!.args as { readonly data: string }).data, "0x01")
          assert.isTrue(logs.every((log) =>
            log.label === "Events"
          ))
        })
      ))
  })
})

describe("fileSignatureCache", () => {
  it("merges what other writers wrote before each write", async () => {
    const directory = await fs.mkdtemp(Path.join(tmpdir(), "devnet-signatures-"))
    try {
      const path = Path.join(directory, "signatures.json")
      const first = fileSignatureCache({ path })
      const second = fileSignatureCache({ path })
      await first.set("0xAAAAAAAA", ["A()"])
      await second.set("0xbbbbbbbb", [])
      await first.set("0xcccccccc", ["C(uint256)"])

      assert.deepStrictEqual(await second.get("0xaaaaaaaa"), ["A()"])
      assert.deepStrictEqual(await first.get("0xbbbbbbbb"), [])
      assert.deepStrictEqual(await second.get("0xcccccccc"), ["C(uint256)"])
    } finally {
      await fs.rm(directory, { recursive: true, force: true })
    }
  })
})
