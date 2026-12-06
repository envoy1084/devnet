import { assert, describe, it } from "@effect/vitest"
import { fromPlatformError } from "devnet/effect/internal/platformError"
import * as PlatformError from "effect/PlatformError"

const systemError = (tag: PlatformError.SystemErrorTag) =>
  PlatformError.systemError({ _tag: tag, module: "ChildProcess", method: "spawn", pathOrDescriptor: "/bin/anvil" })

const context = { module: "Binary", method: "resolve", binary: "anvil", path: "/bin/anvil" }

describe("fromPlatformError", () => {
  it("maps a missing file to BinaryNotFound at that path", () => {
    const error = fromPlatformError(systemError("NotFound"), context)

    assert.strictEqual(error.reason._tag, "BinaryNotFound")
    assert.deepStrictEqual((error.reason as { readonly searched: ReadonlyArray<string> }).searched, ["/bin/anvil"])
    assert.strictEqual(error.message, "anvil not found (searched: /bin/anvil)")
  })

  it("maps a file that cannot be executed to BinaryNotFound with a hint", () => {
    const error = fromPlatformError(systemError("PermissionDenied"), context)

    assert.strictEqual(error.message, "anvil not found (searched: /bin/anvil); not executable")
  })

  it("maps other failures to a startup crash and keeps the platform error as the cause", () => {
    const platform = systemError("Busy")
    const error = fromPlatformError(platform, { ...context, chain: "l1" })

    assert.strictEqual(error.reason._tag, "ProcessCrashed")
    assert.strictEqual(error.cause, platform)
    assert.strictEqual(error.chain, "l1")
  })
})
