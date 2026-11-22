import { DevnetError } from "devnet/effect"
import { describe, expect, it } from "tstyche"

declare const error: DevnetError.DevnetError
declare const unknown: unknown

describe("DevnetError", () => {
  it("narrows reasons by tag", () => {
    if (error.reason._tag === "BinaryNotFound") {
      expect(error.reason).type.toBe<DevnetError.BinaryNotFound>()
      expect(error.reason.searched).type.toBe<ReadonlyArray<string>>()
    }
  })

  it("refines unknown values", () => {
    if (DevnetError.isDevnetError(unknown)) {
      expect(unknown).type.toBe<DevnetError.DevnetError>()
    }
  })

  it("rejects reasons outside the union", () => {
    expect(DevnetError.DevnetError).type.not.toBeConstructableWith({
      module: "Anvil",
      method: "start",
      reason: new Error("not a reason")
    })
  })
})
