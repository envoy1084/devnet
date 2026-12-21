import { DevnetError } from "devnet/effect"
import * as Effect from "effect/Effect"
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

  it("catchReason narrows to the new reasons", () => {
    const program = Effect.fail(error).pipe(
      Effect.catchReason("DevnetError", "UserOperationFailed", (reason) => Effect.succeed(reason.userOpHash))
    )
    expect(program).type.toBe<Effect.Effect<string | undefined, DevnetError.DevnetError>>()

    const port = Effect.fail(error).pipe(
      Effect.catchReason("DevnetError", "PortUnavailable", (reason) => Effect.succeed(reason.port))
    )
    expect(port).type.toBe<Effect.Effect<number, DevnetError.DevnetError>>()
  })

  it("Reason is assignable from every reason class", () => {
    expect<DevnetError.ModuleFailed>().type.toBeAssignableTo<DevnetError.Reason>()
    expect<DevnetError.ContainerFailed>().type.toBeAssignableTo<DevnetError.Reason>()
    expect<DevnetError.Aborted>().type.toBeAssignableTo<DevnetError.Reason>()
    expect<DevnetError.ExtensionFailed>().type.toBeAssignableTo<DevnetError.Reason>()
    expect<DevnetError.CaptureMismatch>().type.toBeAssignableTo<DevnetError.Reason>()
    expect<DevnetError.Reason["_tag"]>().type.toBe<
      | "BinaryNotFound"
      | "VersionUnsupported"
      | "BinaryDownloadFailed"
      | "StartupTimeout"
      | "ProcessCrashed"
      | "ReadinessFailed"
      | "PortUnavailable"
      | "InvalidConfig"
      | "FamilyUnavailable"
      | "ForkUnavailable"
      | "RpcFailed"
      | "TransportFailed"
      | "ContractReverted"
      | "TransactionRejected"
      | "ViemFailed"
      | "OperationTimeout"
      | "ModuleFailed"
      | "DeployFailed"
      | "AddressMismatch"
      | "CodeMismatch"
      | "ArtifactInvalid"
      | "StateInvalid"
      | "SnapshotNotFound"
      | "IsolationFailed"
      | "ClockDiverged"
      | "ClockBackwards"
      | "FundingFailed"
      | "UserOperationFailed"
      | "UserOperationReverted"
      | "BundlerFailed"
      | "RelayFailed"
      | "InvalidMessage"
      | "ContainerFailed"
      | "DockerUnavailable"
      | "PackageMissing"
      | "ResourceExhausted"
      | "Aborted"
      | "ExtensionFailed"
      | "CaptureMismatch"
      | "GatewayUnrecorded"
      | "PatchFailed"
      | "BundlerResyncFailed"
      | "Unsupported"
      | "Disposed"
      | "NotProvided"
    >()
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
