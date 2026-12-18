# devnet/effect/Compose

Docker Compose projects, run through the `docker compose` CLI for the length of a scope.

A `Compose` declaration names compose files and the ports to read back. `run` starts the project under a name of
its own, with devnet's labels added to everything it creates, waits until its services are running and healthy,
reads the published ports, streams the containers' output, and takes the project down when the scope closes.

```ts
import { Compose } from "devnet/effect"
```

Since 0.0.1. Stability: experimental.

[API reference](../README.md) · [Guides](../../README.md) · [Constructors](#constructors) · [Guards](#guards) · [Models](#models) · [Running](#running)

## Constructors

### make

Since 0.0.1. Stability: experimental.

Declares a compose project. Nothing runs until `run`.

```ts
declare function make<const Id extends string, const Ports extends string = never>(
  identifier: Id,
  options: Options<Ports>
): Compose<Id, Ports>
```

**Example** (A project with a web port)

```ts
import { Compose } from "devnet/effect"

const app = Compose.make("app", { files: ["./compose.yaml"], ports: { web: ["web", 8080] } })
```

## Guards

### isCompose

Since 0.0.1. Stability: experimental.

Checks whether a value is a `Compose` declaration.

```ts
declare function isCompose(u: unknown): u is Any
```

## Models

### Any

Since 0.0.1. Stability: experimental.

Any compose declaration.

```ts
type Any = Compose<string, string>
```

### Compose

Since 0.0.1. Stability: experimental.

A compose declaration: data, started by `run`.

```ts
interface Compose<Id extends string, Ports extends string> extends Pipeable.Pipeable, Omit<Options<Ports>, "ports"> {
  readonly [TypeId]: typeof TypeId
  readonly identifier: Id
  readonly ports: Readonly<Record<Ports, readonly [service: string, containerPort: number]>>
}
```

### Handle

Since 0.0.1. Stability: experimental.

A running compose project, valid until the scope that ran it closes.

```ts
interface Handle<Ports extends string> {
  readonly project: string
  readonly ports: Readonly<Record<Ports, { readonly host: string; readonly port: number; readonly url: string }>>
  readonly logs: Logs.Logs
}
```

**Members**

- `project`: The project name, unique to this run.
- `logs`: The output of the project's containers.

### Options

Since 0.0.1. Stability: experimental.

What `make` takes.

```ts
interface Options<Ports extends string> {
  readonly files: NonEmptyReadonlyArray<string>
  readonly projectDirectory?: string | undefined
  readonly profiles?: ReadonlyArray<string> | undefined
  readonly services?: ReadonlyArray<string> | undefined
  readonly env?: Readonly<Record<string, string | Redacted.Redacted<string>>> | undefined
  readonly envFile?: string | undefined
  readonly ports?: Readonly<Record<Ports, readonly [service: string, containerPort: number]>> | undefined
  readonly waitTimeout?: Duration.Input | undefined
  readonly pull?: "missing" | "always" | "never" | undefined
  readonly allowHostNetwork?: boolean | undefined
}
```

**Members**

- `files`: The compose files, in order.
- `projectDirectory`: The project directory; the first file's directory by default.
- `services`: The services to start; all by default.
- `env`: Added to the CLI's environment, for variable substitution in the files.
- `ports`: Port name → the service and its container port, read back after the start.
- `waitTimeout`: How long `up --wait` may take; 120 seconds by default.
- `allowHostNetwork`: Allows services with `network_mode: host`, refused by default: they bypass the isolation of a project.

## Running

### run

Since 0.0.1. Stability: experimental.

Starts a compose project in the current scope and waits until its services are up.

**Details**

- The project name is unique to the run; devnet's labels are added to every service, network and volume through
  an override file, so `Docker.sweep` removes what a killed run left behind.
- `network_mode: host` fails with `Unsupported` unless `allowHostNetwork` is set.
- `up --wait` waits for running and healthy services; a failure is `ContainerFailed` (phase `compose-up`) with the
  CLI's output and the services' last lines.
- Closing the scope runs `down -v --remove-orphans`; its failure is logged, never raised.

**Gotchas**

Needs the `docker` CLI with the compose plugin (`DockerUnavailable` with detail `compose-missing` otherwise).

```ts
declare function run(): <Id extends string, Ports extends string>(
  self: Compose<Id, Ports>
) => Effect.Effect<
  Handle<Ports>,
  DevnetError.DevnetError,
  Docker.Docker | ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path | Scope.Scope
>
declare function run<Id extends string, Ports extends string>(
  self: Compose<Id, Ports>
): Effect.Effect<
  Handle<Ports>,
  DevnetError.DevnetError,
  Docker.Docker | ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path | Scope.Scope
>
```
