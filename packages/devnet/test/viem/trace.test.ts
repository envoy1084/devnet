import { assert, describe, layer } from "@effect/vitest"
import { use } from "devnet/effect/internal/chainUse"
import {
  createDevnetClient,
  deepestRevert,
  deployArtifact,
  devnetTransport,
  formatTrace,
  getTrace,
  localChain,
  send,
  traceCall,
  traceTransaction,
  TraceUnavailableError
} from "devnet/viem"
import { traceRequest } from "devnet/viem/actions/tracing"
import * as Effect from "effect/Effect"
import { type BaseError, type Client, encodeFunctionData, getAddress } from "viem"
import { foundry } from "viem/chains"

import { callerAbi, callerBytecode } from "../fixtures/contracts/caller.ts"
import { counterAbi, counterBytecode } from "../fixtures/contracts/counter.ts"
import { errorsAbi, errorsBytecode } from "../fixtures/contracts/errors.ts"
import { isolated, TestChain } from "./chain.test-utils.ts"

const deployAll = (client: Client) =>
  use(client, async (c) => ({
    counter: await deployArtifact(c, {
      artifact: { abi: counterAbi, bytecode: counterBytecode },
      args: [BigInt(0)],
      label: "Counter"
    }),
    caller: await deployArtifact(c, { artifact: { abi: callerAbi, bytecode: callerBytecode }, label: "Caller" }),
    errors: await deployArtifact(c, { artifact: { abi: errorsAbi, bytecode: errorsBytecode }, label: "Errors" })
  }))

layer(TestChain.layer, { excludeTestServices: true })((it) => {
  describe("traces", () => {
    it.effect("decodes every kind of call with labels, functions and events", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const { caller, counter } = yield* deployAll(client)
          const trace = yield* use(client, async (c) => {
            const { hash } = await send(c, {
              to: caller.address,
              data: encodeFunctionData({ abi: callerAbi, functionName: "run", args: [counter.address] })
            })
            return traceTransaction(c, { hash })
          })
          const text = formatTrace(trace, { gas: false })

          assert.strictEqual(trace.label, "Caller")
          assert.strictEqual(trace.call?.functionName, "run")
          assert.deepStrictEqual(trace.calls?.map((frame) => frame.type), [
            "CALL",
            "DELEGATECALL",
            "STATICCALL",
            "CREATE",
            "CREATE2"
          ])
          assert.strictEqual(trace.calls?.[0]?.logs?.[0]?.decoded?.eventName, "Incremented")
          assert.include(text, "Counter::increment()")
          assert.include(text, "Counter::set(5) [delegatecall]")
          assert.include(text, "Counter::count() [staticcall]")
          assert.include(text, "[create2]")
          assert.include(text, "emit Created(")
        })
      ))

    it.effect("finds the callee frame a bubbled revert came from", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const { errors } = yield* deployAll(client)
          const trace = yield* use(client, (c) =>
            traceCall(c, {
              request: {
                to: errors.address,
                data: encodeFunctionData({ abi: errorsAbi, functionName: "bubble", args: [errors.address] })
              }
            }))
          const deepest = deepestRevert(trace)!

          assert.notStrictEqual(deepest, trace)
          assert.strictEqual(deepest.call?.functionName, "custom")
          assert.deepInclude(deepest.revert, { kind: "custom", errorName: "Insufficient" })
          assert.isUndefined(deepestRevert({ ...trace, error: undefined }))
        })
      ))

    it.effect("prints a trace the same way every time", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const { errors } = yield* deployAll(client)
          const trace = yield* use(client, (c) =>
            traceCall(c, {
              request: {
                to: errors.address,
                data: encodeFunctionData({ abi: errorsAbi, functionName: "bubble", args: [errors.address] })
              }
            }))

          assert.strictEqual(
            formatTrace(trace, { gas: false }),
            [
              `Errors::bubble(${getAddress(errors.address)})`,
              "├─ Errors::custom(1, 2)",
              "│  └─ ← [Revert] Insufficient(1, 2)",
              "└─ ← [Revert] Insufficient(1, 2)"
            ].join("\n")
          )
          assert.strictEqual(formatTrace(trace, { gas: false, maxDepth: 0 }).split("\n")[1], "├─ …")
          assert.match(formatTrace(trace).split("\n")[0]!, /^\[\d+\] Errors::bubble/)
        })
      ))

    it.effect("traceOnFailure keeps viem's error class and attaches the trace", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const { errors } = yield* deployAll(client)
          const traced = createDevnetClient({
            chain: localChain(foundry, { id: client.chain.id, rpcUrl: client.transport.devnet.rpcUrl }),
            transport: devnetTransport(client.transport.devnet, { traceOnFailure: true }),
            family: "ethereum"
          })
          const read = (c: Client) =>
            (c as typeof traced).readContract({
              address: errors.address,
              abi: errorsAbi,
              functionName: "custom",
              args: [BigInt(1), BigInt(2)]
            }).then(() => undefined, (error: unknown) => error as BaseError)
          const plain = yield* Effect.promise(() => read(client))
          const withTrace = yield* Effect.promise(() => read(traced))
          // A send is filled first (eth_fillTransaction), which runs the call.
          const sent = yield* Effect.promise(() =>
            send(traced, {
              account: client.account,
              to: errors.address,
              data: encodeFunctionData({ abi: errorsAbi, functionName: "custom", args: [BigInt(1), BigInt(2)] })
            }).then(() => undefined, (error: unknown) => error)
          )

          assert.strictEqual(withTrace?.constructor, plain?.constructor)
          assert.deepInclude(getTrace(sent)?.revert, { kind: "custom", errorName: "Insufficient" })
          assert.isUndefined(getTrace(plain))
          assert.deepInclude(getTrace(withTrace)?.revert, { kind: "custom", errorName: "Insufficient" })
        })
      ))

    it.effect("fails with TraceUnavailableError for a tracer anvil does not have", () =>
      isolated(({ client }) =>
        Effect.gen(function*() {
          const error = yield* Effect.promise(() =>
            traceRequest(client, "debug_traceCall", [{ to: client.account.address }, "latest", {
              tracer: "erc7562Tracer"
            }]).then(() => undefined, (cause: unknown) => cause)
          )

          assert.instanceOf(error, TraceUnavailableError)
        })
      ))
  })
})
