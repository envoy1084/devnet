import { assert, describe, it } from "@effect/vitest"
import * as Root from "devnet"
import { DevnetError } from "devnet/effect"
import * as Effect from "effect/Effect"

const binaryNotFound = new DevnetError.DevnetError({
  module: "Anvil",
  method: "start",
  chain: "l1",
  reason: new DevnetError.BinaryNotFound({ binary: "anvil", searched: ["explicit", "PATH"], cause: "ENOENT" })
})

describe("DevnetError", () => {
  it.effect("catchReason narrows to the matching reason", () =>
    Effect.gen(function*() {
      const binary = yield* Effect.fail(binaryNotFound).pipe(
        Effect.catchReason("DevnetError", "BinaryNotFound", (reason) => Effect.succeed(reason.binary))
      )
      assert.strictEqual(binary, "anvil")
    }))

  it.effect("catchReason leaves other reasons in the error channel", () =>
    Effect.gen(function*() {
      const error = yield* Effect.fail(binaryNotFound).pipe(
        Effect.catchReason("DevnetError", "Disposed", () => Effect.succeed("disposed")),
        Effect.flip
      )
      assert.strictEqual(error.reason._tag, "BinaryNotFound")
    }))

  it("prefixes the message with the chain and copies the reason cause", () => {
    assert.strictEqual(binaryNotFound.message, "[l1] anvil not found (searched: explicit, PATH)")
    assert.strictEqual(binaryNotFound.cause, "ENOENT")
    assert.strictEqual(binaryNotFound._tag, "DevnetError")
  })

  it("formats every reason", () => {
    const crashed = new DevnetError.ProcessCrashed({
      process: "anvil",
      phase: "Startup",
      pid: 4242,
      exitCode: 1,
      outputTail: []
    })
    assert.strictEqual(crashed.message, "anvil (pid 4242) exited with code 1 during startup")
    const timeout = new DevnetError.StartupTimeout({
      process: "anvil",
      timeoutMillis: 30000,
      check: "rpc eth_chainId",
      lastOutput: []
    })
    assert.strictEqual(timeout.message, "anvil not ready after 30000ms (waiting for rpc eth_chainId)")
    const version = new DevnetError.VersionUnsupported({ binary: "anvil", version: "1.9.0", required: ">=1.10.0" })
    assert.strictEqual(version.message, "anvil 1.9.0 is not supported (requires >=1.10.0)")
    const unsupported = new DevnetError.Unsupported({ capability: "dealErc20", engine: "remote" })
    assert.strictEqual(unsupported.message, "dealErc20 is not supported by remote")
  })

  it("is the same class from the Promise root", () => {
    assert.isTrue(Root.isDevnetError(binaryNotFound))
    assert.isTrue(binaryNotFound instanceof Root.DevnetError)
    assert.isTrue(binaryNotFound instanceof Error)
    assert.isFalse(Root.isDevnetError(new Error("boom")))
  })
})
