// A program that owns an anvil through the library, as a test runner would: it starts anvil, prints
// "anvil-pid <n>" and waits. Its pid files go to DEVNET_STATE_DIR. With --run-main it runs under NodeRuntime.runMain,
// so SIGINT and SIGTERM stop it through its finalizers.
import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Backend from "devnet/effect/Backend"
import * as Binary from "devnet/effect/Binary"
import * as Ports from "devnet/effect/Ports"
import * as Readiness from "devnet/effect/Readiness"
import * as Digest from "effect/crypto/Digest"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Layer from "effect/Layer"

const services = Layer.provideMerge(
  Layer.mergeAll(Backend.layerProcess, Binary.layer),
  Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer, Digest.layerWebCrypto, Ports.layer)
)

const program = Effect.gen(function*() {
  const binary = yield* Binary.resolve(Binary.anvil, { explicit: process.env["DEVNET_ANVIL_BINARY"] })
  const backend = yield* Backend.Backend
  const node = yield* backend.start({
    engine: "anvil",
    name: "anvil",
    chain: "l1",
    binary,
    args: ["--port", "0", "--host", "127.0.0.1", "--threads", "1"],
    port: { _tag: "Discover" },
    readiness: Readiness.logLine(/^Listening on /)
  })
  console.log(`anvil-pid ${node.pid}`)
  return yield* Effect.never
}).pipe(Effect.scoped, Effect.provide(services))

if (process.argv.includes("--run-main")) {
  NodeRuntime.runMain(program)
} else {
  Effect.runFork(program)
}
