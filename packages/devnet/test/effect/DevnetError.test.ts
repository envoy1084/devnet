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

const fail = (reason: DevnetError.Reason) =>
  Effect.fail(new DevnetError.DevnetError({ module: "M", method: "m", reason }))

// At least one row per reason, so a reason added without a message test fails the count below.
const messages: ReadonlyArray<readonly [DevnetError.Reason, string]> = [
  [
    new DevnetError.BinaryNotFound({
      binary: "anvil",
      searched: ["explicit", "DEVNET_ANVIL_BINARY", "~/.foundry/bin", "PATH"],
      hint: "install it with: foundryup --install v1.10.1"
    }),
    "anvil not found (searched: explicit, DEVNET_ANVIL_BINARY, ~/.foundry/bin, PATH); install it with: foundryup --install v1.10.1"
  ],
  [
    new DevnetError.VersionUnsupported({
      binary: "anvil",
      version: "1.9.0",
      required: ">=1.10.1",
      hint: "install it with: foundryup --install v1.10.1"
    }),
    "anvil 1.9.0 is not supported (requires >=1.10.1); install it with: foundryup --install v1.10.1"
  ],
  [
    new DevnetError.BinaryDownloadFailed({
      binary: "rundler",
      version: "0.11.0",
      host: "github.com",
      stage: "Checksum",
      expected: "22a3c0ffee",
      actual: "9f1cdeadbeef"
    }),
    "rundler 0.11.0 checksum mismatch from github.com (expected 22a3…, got 9f1c…)"
  ],
  [
    new DevnetError.BinaryDownloadFailed({ binary: "anvil", version: "1.10.1", host: "github.com", stage: "Download" }),
    "anvil 1.10.1 download from github.com failed"
  ],
  [
    new DevnetError.StartupTimeout({
      process: "anvil",
      timeoutMillis: 30000,
      check: "all(log /Listening on/, rpc eth_chainId)",
      lastOutput: []
    }),
    "anvil not ready after 30000ms (waiting for all(log /Listening on/, rpc eth_chainId))"
  ],
  [
    new DevnetError.ProcessCrashed({ process: "anvil", phase: "Startup", pid: 4242, exitCode: 1, outputTail: [] }),
    "anvil (pid 4242) exited with code 1 during startup"
  ],
  [
    new DevnetError.ProcessCrashed({ process: "alto", phase: "Running", signal: "SIGKILL", outputTail: [] }),
    "alto exited on SIGKILL while running"
  ],
  [
    new DevnetError.ReadinessFailed({
      process: "anvil",
      check: "hardfork",
      description: "anvil_nodeInfo reports hardfork Bpo1, expected osaka"
    }),
    "anvil: anvil_nodeInfo reports hardfork Bpo1, expected osaka"
  ],
  [new DevnetError.PortUnavailable({ host: "127.0.0.1", port: 8545 }), "port 8545 on 127.0.0.1 is in use"],
  [
    new DevnetError.InvalidConfig({
      path: "anvil.extraArgs",
      description: "--port is already set by server.port (devnet default 0)"
    }),
    "anvil.extraArgs: --port is already set by server.port (devnet default 0)"
  ],
  [
    new DevnetError.FamilyUnavailable({ family: "monad", binary: "/usr/local/bin/anvil", version: "1.10.1" }),
    "family \"monad\" is not available in anvil 1.10.1 at /usr/local/bin/anvil"
  ],
  [
    new DevnetError.ForkUnavailable({ host: "eth-mainnet.g.alchemy.com" }),
    "fork RPC at eth-mainnet.g.alchemy.com is unreachable"
  ],
  [
    new DevnetError.RpcFailed({ method: "anvil_setBalance", code: -32602, description: "invalid params" }),
    "anvil_setBalance failed with -32602: invalid params"
  ],
  [
    new DevnetError.TransportFailed({ host: "127.0.0.1:58416", description: "connection refused" }),
    "request to 127.0.0.1:58416 failed: connection refused"
  ],
  [
    new DevnetError.ContractReverted({
      label: "Vault",
      functionName: "deposit",
      errorName: "ERC20InsufficientBalance",
      args: ["0xab", BigInt(0), BigInt(100)],
      trace: "USDC.transferFrom"
    }),
    "Vault.deposit reverted: ERC20InsufficientBalance(0xab, 0, 100) at USDC.transferFrom"
  ],
  [new DevnetError.ContractReverted({ address: "0x01" }), "0x01 reverted: without a reason"],
  [
    new DevnetError.TransactionRejected({ kind: "NonceTooLow", description: "nonce 3 is lower than the account's 5" }),
    "transaction rejected: nonce 3 is lower than the account's 5"
  ],
  [
    new DevnetError.ViemFailed({ errorName: "InvalidAddressError", description: "Address \"0x1\" is invalid." }),
    "InvalidAddressError: Address \"0x1\" is invalid."
  ],
  [
    new DevnetError.OperationTimeout({ operation: "waiting for the user operation receipt", timeoutMillis: 5000 }),
    "waiting for the user operation receipt timed out after 5000ms"
  ],
  [
    new DevnetError.ModuleFailed({ module: "tokens", chain: "l1", phase: "Setup", cause: new Error("revert") }),
    "module \"tokens\" failed during setup on chain l1"
  ],
  [
    new DevnetError.ModuleFailed({ module: "sidecar", chain: "l1", phase: "Start", cause: "boom" }),
    "module \"sidecar\" failed during start on chain l1"
  ],
  [
    new DevnetError.ModuleFailed({ module: "sidecar", phase: "Attach", cause: "boom" }),
    "module \"sidecar\" failed during attach"
  ],
  [new DevnetError.DeployFailed({ label: "vault", module: "app" }), "deploying \"vault\" (module app) failed"],
  [
    new DevnetError.AddressMismatch({ label: "kernelFactory", expected: "0xd7", actual: "0x12" }),
    "kernelFactory deployed at 0x12, expected 0xd7"
  ],
  [
    new DevnetError.CodeMismatch({ label: "permit2", address: "0x0000", expected: "0x2a", actual: "0x9f" }),
    "permit2 at 0x0000 has code hash 0x9f, expected 0x2a"
  ],
  [
    new DevnetError.ArtifactInvalid({
      path: "out/Vault.sol/Vault.json",
      description: "deployedBytecode has unlinked library NFTDescriptor"
    }),
    "out/Vault.sol/Vault.json: deployedBytecode has unlinked library NFTDescriptor"
  ],
  [
    new DevnetError.StateInvalid({
      path: "fixtures/base.state.json",
      field: "anvil",
      description: "expected 1.10.x, found 1.9.0"
    }),
    "fixtures/base.state.json: anvil expected 1.10.x, found 1.9.0"
  ],
  [
    new DevnetError.SnapshotNotFound({ chain: "l1", id: "0x3" }),
    "snapshot 0x3 of l1 does not exist: it was released, or a revert to an earlier snapshot or a reset dropped it"
  ],
  [
    new DevnetError.IsolationFailed({ participant: "bundler/app", operation: "Revert" }),
    "isolation participant bundler/app failed to revert"
  ],
  [
    new DevnetError.ClockDiverged({ chain: "op", expected: BigInt(1767225624), actual: BigInt(1767225612) }),
    "chain op is at 1767225612, expected 1767225624"
  ],
  [
    new DevnetError.UserOperationFailed({ userOpHash: "0x5c", code: -32500, reason: "AA21 didn't pay prefund" }),
    "user operation 0x5c rejected (-32500): AA21 didn't pay prefund"
  ],
  [
    new DevnetError.UserOperationReverted({ userOpHash: "0x5d", decoded: "Refused(7)" }),
    "user operation 0x5d reverted: Refused(7)"
  ],
  [
    new DevnetError.BundlerFailed({ bundler: "alto", operation: "restart after revert", description: "port in use" }),
    "alto: restart after revert failed: port in use"
  ],
  [
    new DevnetError.RelayFailed({ route: "l1->op", phase: "deliver", messageId: "0x7e", detail: "reverted" }),
    "route l1->op: message 0x7e failed at delivery: reverted"
  ],
  [
    new DevnetError.InvalidMessage({
      route: "op->op2",
      messageId: "0x01",
      check: "not-in-dependency-set",
      detail: "chain 903 is not declared"
    }),
    "route op->op2: message 0x01 is invalid (not-in-dependency-set): chain 903 is not declared"
  ],
  [
    new DevnetError.ContainerFailed({
      image: "ghcr.io/tempoxyz/tempo:1.4.0",
      phase: "running",
      exitCode: 137,
      logs: []
    }),
    "container ghcr.io/tempoxyz/tempo:1.4.0 exited (status 137) while running"
  ],
  [
    new DevnetError.ContainerFailed({
      image: "alpine:nope",
      phase: "pull",
      status: 404,
      logs: [],
      detail: "not found"
    }),
    "container alpine:nope failed while pulling: not found"
  ],
  [
    new DevnetError.DockerUnavailable({
      detail: "no-socket",
      tried: ["/var/run/docker.sock (missing)", "~/.docker/run/docker.sock (missing)"],
      hint: "start Docker, or set DOCKER_HOST"
    }),
    "Docker Engine not reachable (tried /var/run/docker.sock (missing), ~/.docker/run/docker.sock (missing)); start Docker, or set DOCKER_HOST"
  ],
  [
    new DevnetError.DockerUnavailable({ detail: "unsupported-host", tried: ["DOCKER_HOST=tcp://x:2375"] }),
    "the Docker host is not a unix socket (tried DOCKER_HOST=tcp://x:2375)"
  ],
  [
    new DevnetError.PackageMissing({ package: "@pimlico/alto", feature: "bundler: \"alto\"", range: "0.0.21" }),
    "@pimlico/alto is required for bundler: \"alto\"; install @pimlico/alto@0.0.21"
  ],
  [
    new DevnetError.ResourceExhausted({ resource: "Cost", limit: 8, requested: 3 }),
    "resource budget exhausted: requested cost 3, limit 8"
  ],
  [new DevnetError.Aborted({}), "aborted"],
  [new DevnetError.Aborted({ reason: new Error("test finished") }), "test finished"],
  [
    new DevnetError.ExtensionFailed({
      module: "devnet-uniswap-v3",
      tag: "SeedFailed",
      description: "pool USDC/WETH has no liquidity"
    }),
    "devnet-uniswap-v3: SeedFailed: pool USDC/WETH has no liquidity"
  ],
  [new DevnetError.Unsupported({ capability: "dealErc20", engine: "remote" }), "dealErc20 is not supported by remote"],
  [new DevnetError.Disposed({ devnet: "local" }), "devnet \"local\" is disposed"],
  [
    new DevnetError.NotProvided({ service: "Devnet.chain(Local, \"l1\")", devnet: "local", declaration: "Local" }),
    "Devnet.chain(Local, \"l1\") of devnet \"local\" is not provided: provide Devnet.layer(Local), or run the test in DevnetTest.layer(Local)"
  ],
  [
    new DevnetError.ClockBackwards({ chain: "l1", latest: BigInt(200), target: BigInt(100) }),
    "chain l1 is already at 200, past 100"
  ],
  [
    new DevnetError.FundingFailed({ token: "0xt", holder: "0xh", tried: ["anvil_dealERC20", "slot"] }),
    "could not fund 0xh with 0xt (tried anvil_dealERC20, slot)"
  ],
  [
    new DevnetError.CaptureMismatch({
      sample: "balanceOf",
      expected: { status: "success", data: "0x01" },
      actual: { status: "reverted", data: "0x" }
    }),
    "sample \"balanceOf\" gives reverted 0x on the capture, success 0x01 on its source"
  ],
  [
    new DevnetError.GatewayUnrecorded({ urls: ["https://gateway.test/{data}"], sender: "0xs", data: "0x01" }),
    "no recorded CCIP-Read answer for https://gateway.test/{data} from 0xs with data 0x01"
  ],
  [
    new DevnetError.PatchFailed({
      target: "@pimlico/alto",
      version: "0.0.21",
      file: "esm/rpc/server.js",
      expected: "aa",
      actual: "bb",
      hint: "reinstall it"
    }),
    "@pimlico/alto@0.0.21: esm/rpc/server.js has sha256 bb, expected aa; reinstall it"
  ],
  [
    new DevnetError.BundlerResyncFailed({ kind: "rundler", mode: "restart", detail: "not healthy" }),
    "rundler: restart after a revert failed: not healthy"
  ]
]

describe("DevnetError", () => {
  it("formats every reason's message", () => {
    assert.deepStrictEqual(messages.map(([reason]) => reason.message), messages.map(([, message]) => message))
    assert.strictEqual(new Set(messages.map(([reason]) => reason._tag)).size, 45)
  })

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

  it.effect("catchReasons dispatches several reasons and keeps a default branch", () =>
    Effect.gen(function*() {
      const handle = (reason: DevnetError.Reason) =>
        fail(reason).pipe(
          Effect.catchReasons("DevnetError", {
            PortUnavailable: (port) => Effect.succeed(`port ${port.port}`),
            SnapshotNotFound: (snapshot) => Effect.succeed(`snapshot ${snapshot.id}`)
          }, (other) => Effect.succeed(`other ${other._tag}`))
        )

      assert.strictEqual(yield* handle(new DevnetError.PortUnavailable({ host: "h", port: 1 })), "port 1")
      assert.strictEqual(yield* handle(new DevnetError.SnapshotNotFound({ chain: "l1", id: "0x1" })), "snapshot 0x1")
      assert.strictEqual(yield* handle(new DevnetError.Disposed({ devnet: "d" })), "other Disposed")
    }))

  it.effect("unwrapReason lifts reasons so catchTag sees them", () =>
    Effect.gen(function*() {
      const id = yield* fail(new DevnetError.SnapshotNotFound({ chain: "l1", id: "0x9" })).pipe(
        Effect.unwrapReason("DevnetError"),
        Effect.catchTag("SnapshotNotFound", (reason) => Effect.succeed(reason.id))
      )

      assert.strictEqual(id, "0x9")
    }))

  it("prefixes the message with the chain and copies the reason cause", () => {
    assert.strictEqual(binaryNotFound.message, "[l1] anvil not found (searched: explicit, PATH)")
    assert.strictEqual(binaryNotFound.cause, "ENOENT")
    assert.strictEqual(binaryNotFound._tag, "DevnetError")
  })

  it("is the same class from the Promise root", () => {
    assert.isTrue(Root.isDevnetError(binaryNotFound))
    assert.isTrue(binaryNotFound instanceof Root.DevnetError)
    assert.isTrue(binaryNotFound instanceof Error)
    assert.isFalse(Root.isDevnetError(new Error("boom")))
  })
})
