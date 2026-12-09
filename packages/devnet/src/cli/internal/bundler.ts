/**
 * `devnet bundler`: an ERC-4337 bundler that stays up until interrupted. The dev bundler runs against any anvil URL;
 * Alto and Rundler run against a chain of a devnet `devnet up` started, attached from its manifest.
 *
 * @since 0.0.1
 */
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Fs from "node:fs"
import * as Path from "node:path"
import { getCode } from "viem/actions"

import * as Bundler from "../../effect/Bundler.ts"
import * as DevBundler from "../../effect/DevBundler.ts"
import * as Devnet from "../../effect/Devnet.ts"
import { entryPoints, versions } from "../../effect/internal/bundler/entryPoints.ts"
import { nodePlatform } from "../../promise/internal/platform.ts"
import { loadDeclaration } from "./declaration.ts"
import { invalidConfig } from "./errors.ts"
import { json } from "./report.ts"

/**
 * The options of `devnet bundler`.
 *
 * @internal
 */
export interface BundlerOptions {
  readonly backend: Bundler.Kind
  readonly rpc: string | undefined
  readonly config: string | undefined
  readonly exportName: string
  readonly manifest: string
  readonly chain: string | undefined
  readonly entryPoints: ReadonlyArray<DevBundler.EntryPointVersion> | undefined
  readonly host: string
  readonly port: number
  readonly bundling: DevBundler.Bundling
  readonly validation: DevBundler.Validation
  readonly json: boolean
}

const announce = Effect.fnUntraced(function*(
  options: BundlerOptions,
  started: {
    readonly url: string | undefined
    readonly entryPoints: ReadonlyArray<{ readonly version: string; readonly address: string }>
  }
) {
  if (options.json) {
    return yield* Console.log(json({ backend: options.backend, url: started.url, entryPoints: started.entryPoints }))
  }
  yield* Console.log(`${options.backend} bundler  ${started.url ?? "(no HTTP server)"}`)
  for (const entryPoint of started.entryPoints) {
    yield* Console.log(`  EntryPoint ${entryPoint.version}  ${entryPoint.address}`)
  }
  yield* Console.log("\nPress Ctrl-C to stop.")
})

const runDev = Effect.fnUntraced(function*(options: BundlerOptions, rpc: string) {
  const bundler = yield* DevBundler.make({
    rpc: { url: rpc },
    entryPoints: options.entryPoints ?? "detect",
    bundling: options.bundling,
    validation: options.validation,
    http: { host: options.host, port: options.port }
  })
  yield* announce(options, { url: bundler.url, entryPoints: bundler.entryPoints })
})

// Alto and Rundler need a devnet chain: the devnet `devnet up` described in its manifest, attached.
const runExternal = Effect.fnUntraced(function*(options: BundlerOptions) {
  const { declaration } = yield* loadDeclaration("bundler", options)
  const file = Path.resolve(options.manifest)
  if (!Fs.existsSync(file)) {
    return yield* invalidConfig("bundler", file, `does not exist; start the devnet with \`devnet up\` first`)
  }
  const manifest = JSON.parse(Fs.readFileSync(file, "utf8")) as Devnet.Manifest
  const layer = Layer.provide(Devnet.layerAttach(declaration, manifest), nodePlatform) as unknown as Layer.Layer<never>
  const context = yield* Layer.build(layer)
  const handle = Context.get(context as Context.Context<never>, Devnet.tag(declaration) as never) as {
    readonly chains: Readonly<Record<string, Bundler.BackendInput["chain"]>>
  }
  const name = options.chain ?? Object.keys(handle.chains)[0]!
  const chain = handle.chains[name]
  if (chain === undefined) {
    return yield* invalidConfig("bundler", "--chain", `"${name}" is not a chain of ${declaration.identifier}`)
  }
  const wanted = options.entryPoints ?? versions
  const deployed: Array<(typeof entryPoints)[DevBundler.EntryPointVersion]> = []
  for (const version of wanted) {
    const code = yield* Effect.promise(() => getCode(chain.client, { address: entryPoints[version].address }))
    if (code !== undefined && code !== "0x") deployed.push(entryPoints[version])
  }
  if (deployed.length === 0) {
    return yield* invalidConfig("bundler", name, "has no EntryPoint deployed; enable the aa module on it")
  }
  const declarationOf = options.backend === "alto" ? Bundler.alto() : Bundler.rundler()
  const backend = yield* Bundler.backendOf(declarationOf)
  const started = yield* backend.start({ chain, entryPoints: deployed, options: declarationOf.options }).pipe(
    Effect.provide(nodePlatform)
  )
  yield* announce(options, { url: started.url, entryPoints: started.entryPoints })
})

/**
 * Runs `devnet bundler` until the process is interrupted.
 *
 * @internal
 */
export const bundler = Effect.fnUntraced(function*(options: BundlerOptions) {
  if (options.backend === "dev") {
    if (options.rpc === undefined) {
      return yield* invalidConfig("bundler", "--rpc", "is required for the dev bundler (an anvil's URL)")
    }
    yield* runDev(options, options.rpc)
  } else yield* runExternal(options)
  return yield* Effect.never
}, Effect.scoped)
