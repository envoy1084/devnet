import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import { getUserOperationHash } from "viem/account-abstraction"

import { decode, encode, hashOf, nonceOf } from "devnet/effect/internal/bundler/codec"
import { entryPoints } from "devnet/effect/internal/bundler/entryPoints"
import { codeOf } from "devnet/effect/internal/bundler/errors"
import { answer } from "devnet/effect/internal/bundler/rpc"

const sender = "0x00000000000000000000000000000000000000a1"
const rpcOp = {
  sender,
  nonce: "0x10000000000000000000000000000000000000000000000002",
  callData: "0x1234",
  callGasLimit: "0x186a0",
  verificationGasLimit: "0x30d40",
  preVerificationGas: "0xc350",
  maxFeePerGas: "0x3b9aca00",
  maxPriorityFeePerGas: "0x3b9aca00",
  signature: "0xff"
}

describe("bundler codec", () => {
  it.effect("decodes and encodes a v0.7 operation unchanged", () =>
    Effect.gen(function*() {
      const op = yield* decode({ ...rpcOp, factory: sender, factoryData: "0x01" }, entryPoints["0.7"])

      assert.strictEqual(op.callGasLimit, BigInt(100_000))
      assert.deepInclude(encode(op) as Record<string, unknown>, { ...rpcOp, factory: sender, factoryData: "0x01" })
    }))

  it.effect("fills absent gas fields with zero only when estimating", () =>
    Effect.gen(function*() {
      const { callGasLimit: _, ...partial } = rpcOp
      const estimating = yield* decode(partial, entryPoints["0.7"], { estimating: true })
      const sending = yield* Effect.flip(decode(partial, entryPoints["0.7"]))

      assert.strictEqual(estimating.callGasLimit, BigInt(0))
      assert.strictEqual(sending.code, -32602)
    }))

  it.effect("refuses malformed fields with -32602", () =>
    Effect.gen(function*() {
      const malformed = [
        { ...rpcOp, sender: "0x12" },
        { ...rpcOp, nonce: "seven" },
        { ...rpcOp, paymaster: "nope" },
        42
      ]
      const codes = yield* Effect.forEach(
        malformed,
        (bad) => Effect.flip(decode(bad, entryPoints["0.7"])).pipe(Effect.map((error) => error.code))
      )

      assert.deepStrictEqual(codes, [-32602, -32602, -32602, -32602])
    }))

  it.effect("hashes as viem does, on every version", () =>
    Effect.gen(function*() {
      const raw = [
        { version: "0.6", op: { ...rpcOp, initCode: "0x", paymasterAndData: "0x" } },
        { version: "0.7", op: rpcOp },
        { version: "0.8", op: rpcOp },
        { version: "0.9", op: rpcOp }
      ] as const
      const decoded = yield* Effect.forEach(raw, ({ op, version }) =>
        Effect.map(decode(op, entryPoints[version]), (op) => ({ op, version })))

      assert.deepStrictEqual(
        decoded.map(({ op, version }) =>
          hashOf(op, entryPoints[version], 31337)
        ),
        decoded.map(({ op, version }) =>
          getUserOperationHash({
            userOperation: op,
            entryPointAddress: entryPoints[version].address,
            entryPointVersion: version,
            chainId: 31337
          } as never)
        )
      )
    }))

  it.effect("splits the nonce into key and sequence", () =>
    Effect.gen(function*() {
      const op = yield* decode(rpcOp, entryPoints["0.7"])
      assert.deepStrictEqual(nonceOf(op), { key: BigInt("0x1000000000000000000000000000000000"), sequence: BigInt(2) })
    }))

  it("gives each AAxx reason its ERC-7769 code", () => {
    assert.strictEqual(codeOf("AA24 signature error"), -32507)
    assert.strictEqual(codeOf("AA34 signature error"), -32507)
    assert.strictEqual(codeOf("AA22 expired or not due"), -32503)
    assert.strictEqual(codeOf("AA31 paymaster deposit too low"), -32501)
    assert.strictEqual(codeOf("AA21 didn't pay prefund"), -32500)
  })
})

describe("bundler rpc", () => {
  const handle = (method: string, params: ReadonlyArray<unknown>) =>
    method === "echo" ? Effect.succeed({ params, big: BigInt(255) }) : Effect.die(new Error("no"))

  it.effect("answers a batch in order, with bigints as quantities", () =>
    Effect.gen(function*() {
      const answers = yield* answer(handle, [
        { jsonrpc: "2.0", id: 1, method: "echo", params: [1] },
        { jsonrpc: "2.0", id: 2, method: "echo", params: [2] }
      ])

      assert.deepStrictEqual(answers, [
        { jsonrpc: "2.0", id: 1, result: { params: [1], big: "0xff" } },
        { jsonrpc: "2.0", id: 2, result: { params: [2], big: "0xff" } }
      ])
    }))

  it.effect("answers a malformed request with -32600 and a defect with -32603", () =>
    Effect.gen(function*() {
      const malformed = yield* answer(handle, { jsonrpc: "2.0", id: 3, params: [] })
      const defect = yield* answer(handle, { jsonrpc: "2.0", id: 4, method: "boom" })

      assert.strictEqual((malformed as { readonly error: { readonly code: number } }).error.code, -32600)
      assert.strictEqual((defect as { readonly error: { readonly code: number } }).error.code, -32603)
    }))
})
