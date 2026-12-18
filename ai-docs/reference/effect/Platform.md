# devnet/effect/Platform

The services a devnet needs from the machine it runs on, as layers: Node's processes, files and HTTP, the binary
resolver, ports, the process backend and sidecars, and Docker for declarations that run containers. They are what
`createDevnet` provides; with them, `Devnet.layer` needs nothing else.

**Example** (A program on a devnet)

```ts
import { NodeRuntime } from "@effect/platform-node"
import { Chain, Devnet, Platform } from "devnet/effect"
import { Console, Effect, Layer } from "effect"

class Local extends Devnet.make("local").add({ l1: Chain.ethereum() }) {}

const program = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Local, "l1")
  yield* Console.log(l1.chainId)
})

program.pipe(
  Effect.provide(Devnet.layer(Local).pipe(Layer.provide(Platform.layerFor(Local)))),
  NodeRuntime.runMain
)
```

```ts
import { Platform } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Guards](#guards) · [Layers](#layers) · [Models](#models)

## Guards

### needsDocker

Since 0.0.1. Stability: unstable.

Whether a declaration runs anything in Docker: a container chain, a stack, or Rundler from its image.

```ts
declare function needsDocker(devnet: Devnet.Devnet.Any): boolean
```

## Layers

### layerFor

Since 0.0.1. Stability: unstable.

The platform `createDevnet` would give a declaration: `layerNodeDocker` when it needs Docker, `layerNode` otherwise.

```ts
declare function layerFor(devnet: Devnet.Devnet.Any): Layer.Layer<NodePlatform | Docker.Docker, DevnetError.DevnetError>
```

### layerNode

Since 0.0.1. Stability: unstable.

Node's platform for a devnet: processes, files, HTTP, the binary resolver, ports, the process backend and sidecars.

```ts
declare const layerNode: Layer.Layer<NodePlatform>
```

### layerNodeDocker

Since 0.0.1. Stability: experimental.

`layerNode` with Docker: chains and sidecars that ask for containers run in them. Building it fails with
`DockerUnavailable` when no Docker Engine answers.

```ts
declare const layerNodeDocker: Layer.Layer<NodePlatform | Docker.Docker, DevnetError.DevnetError>
```

## Models

### NodePlatform

Since 0.0.1. Stability: unstable.

The services the Node platform layers provide.

```ts
type NodePlatform =
  | Sidecar.Sidecar
  | Backend.Backend
  | Binary.Binary
  | Ports.Ports
  | NodeServices.NodeServices
  | HttpClient.HttpClient
  | Digest.Digest
```
