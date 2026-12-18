# devnet/effect/Rundler

Alchemy's Rundler 0.11 as the `aa` module's bundler (`Bundler.rundler(options)`): the release binary,
sha256-pinned and downloaded on first use (or `DEVNET_RUNDLER_BINARY`), one process per EntryPoint behind one URL.

**Details**

Rundler bundles on demand only with a single builder, so devnet runs one Rundler per EntryPoint, each with its own
signer key, in manual bundling mode, behind a router. Signer keys go in the environment, never on the command line;
RPC and metrics bind `127.0.0.1`. Rundler keeps 64 blocks of chain history, so a chain shorter than 100 blocks is
mined up to block 100 before it starts. With `onRevert: "restart"` it keeps 16, since a revert restarts it: each
start loads the history over one new connection per request.

**Gotchas**

Rundler checks validity windows against the wall clock, not the chain's, and has no option to change it: an
operation whose window is set on devnet's chain time can be refused with "User Operation expired or has an invalid
time range". Alto with `timeSource: "chain"` has no such limit.

In safe mode, Rundler 0.11 accepts a `CREATE2` during deployment only from the factory named in the operation. A
Kernel 3.3 account deploys through ZeroDev's FactoryStaker, which calls Kernel's factory, which runs the `CREATE2`,
so its first operation is refused with "account uses banned opcode: CREATE2". `safeMode: false` lands it.

```ts
import { Rundler } from "devnet/effect"
```

Since 0.0.1. Stability: unstable.

[API reference](../README.md) · [Guides](../../README.md) · [Constants](#constants) · [Constructors](#constructors) · [Models](#models)

## Constants

### generatedFlags

Since 0.0.1. Stability: unstable.

The flags devnet generates, which `extraArgs` may not repeat.

```ts
declare const generatedFlags: ReadonlyArray<string>
```

## Constructors

### args

Since 0.0.1. Stability: unstable.

Rundler's command line: the `node` command on the `dev` network, RPC (with the debug namespace) and metrics on
`127.0.0.1`, then `extraArgs`. Fails on an extra argument that repeats a generated flag.

```ts
declare function args(input: ArgsInput): ReadonlyArray<string>
```

**Example** (One EntryPoint)

```ts
import { Rundler } from "devnet/effect"

const args = Rundler.args({
  nodeUrl: "http://127.0.0.1:8545",
  entryPoints: ["v0.7"],
  rpcPort: 3000,
  metricsPort: 3001,
  options: { safeMode: false }
})
args.includes("--unsafe") // => true
```

### env

Since 0.0.1. Stability: unstable.

Rundler's environment: the chain id (Rundler has no flag for it), the signer keys (one per EntryPoint), redacted,
and `RUST_LOG`.

```ts
declare function env(
  input: {
    readonly chainId: number
    readonly signerKeys: ReadonlyArray<Redacted.Redacted<string>>
    readonly options: Options
  }
): Readonly<Record<string, string | Redacted.Redacted<string>>>
```

## Models

### ArgsInput

Since 0.0.1. Stability: unstable.

What `args` builds Rundler's command line from.

```ts
interface ArgsInput {
  readonly nodeUrl: string
  readonly entryPoints: ReadonlyArray<string>
  readonly rpcPort: number
  readonly metricsPort: number
  readonly host?: string | undefined
  readonly options: Options
}
```

**Members**

- `entryPoints`: Rundler's names, such as `"v0.7"`.
- `host`: The address RPC and metrics bind; `127.0.0.1` by default, `0.0.0.0` inside a container.

### Options

Since 0.0.1. Stability: unstable.

How Rundler runs.

```ts
interface Options {
  readonly version?: "0.11.0" | undefined
  readonly binary?: { readonly path: string } | undefined
  readonly runtime?: "binary" | "docker" | undefined
  readonly safeMode?: boolean | undefined
  readonly onRevert?: "restart" | "clear" | undefined
  readonly maxVerificationGas?: bigint | undefined
  readonly logLevel?: "error" | "warn" | "info" | "debug" | "trace" | undefined
  readonly extraArgs?: ReadonlyArray<string> | undefined
}
```

**Members**

- `version`: The only supported version in this release.
- `binary`: A Rundler binary to use instead of `DEVNET_RUNDLER_BINARY` or the download.
- `runtime`: `"binary"` (default) runs the binary as a local process; `"docker"` runs the pinned image, through
  `Container.layerSidecar` and the `Docker` service, reaching the chain from the container.
- `safeMode`: ERC-7562 validation (`true` by default; anvil 1.10's JS tracer runs it). `false` passes `--unsafe`.
- `onRevert`: After the devnet reverts: `"clear"` (default) clears their pools and puts each signer's nonce back where Rundler
  expects it; `"restart"` starts new Rundlers. Either restarts a Rundler that the revert takes back more blocks than
  its history.
- `maxVerificationGas`: The gas limit Rundler allows a verification; 10,000,000 by default.
- `logLevel`: `RUST_LOG`; `"info"` by default.
- `extraArgs`: Extra arguments, appended after devnet's; one that repeats a generated flag is refused.
