/**
 * `devnet doctor`: checks the machine for what devnet needs (Node, anvil, ports, writable directories, peers) and
 * what optional features need (Alto, Rundler, Docker, Playwright browsers). With a config, the declaration decides
 * which optional features are required.
 *
 * @since 0.0.1
 */
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import * as SemVer from "effect/SemVer"
import * as SemVerRange from "effect/SemVerRange"
import * as Fs from "node:fs"
import { createRequire } from "node:module"
import * as Net from "node:net"
import * as Os from "node:os"
import * as Path from "node:path"

import * as Binary from "../../effect/Binary.ts"
import type * as Devnet from "../../effect/Devnet.ts"
import * as Docker from "../../effect/Docker.ts"
import { needsDocker, nodePlatform } from "../../promise/internal/platform.ts"
import { cacheDirectoryOf } from "./cache.ts"
import { loadDeclaration } from "./declaration.ts"
import { CheckFailed } from "./errors.ts"
import { json, table } from "./report.ts"

/**
 * One check's outcome.
 *
 * @internal
 */
export interface Check {
  readonly name: string
  readonly status: "ok" | "warn" | "fail"
  readonly detail: string
  readonly hint?: string | undefined
}

const packageJson = createRequire(import.meta.url)("../../../package.json") as {
  readonly engines: { readonly node: string }
  readonly peerDependencies: Readonly<Record<string, string>>
  readonly peerDependenciesMeta?: Readonly<Record<string, { readonly optional?: boolean }>>
}

const matches = (range: string, version: string): boolean => {
  const parsedRange = SemVerRange.parse(range)
  const parsedVersion = SemVer.parse(version)
  if (Result.isFailure(parsedRange) || Result.isFailure(parsedVersion)) return false
  return SemVerRange.matches(parsedRange.success, parsedVersion.success)
}

const nodeCheck = (): Check => {
  const version = process.versions.node
  return matches(packageJson.engines.node, version)
    ? { name: "node", status: "ok", detail: version }
    : {
      name: "node",
      status: "fail",
      detail: `${version} is outside ${packageJson.engines.node}`,
      hint: "upgrade Node"
    }
}

const anvilCheck = Binary.resolve(Binary.anvil, { allowDownload: false }).pipe(
  Effect.map((anvil): Check => {
    const version = `${anvil.version.major}.${anvil.version.minor}.${anvil.version.patch}`
    return version === Binary.anvil.tested
      ? { name: "anvil", status: "ok", detail: `${version} at ${anvil.path}` }
      : {
        name: "anvil",
        status: "warn",
        detail: `${version} at ${anvil.path}; devnet is tested with ${Binary.anvil.tested}`,
        hint: Binary.anvil.hint
      }
  }),
  Effect.catch((error) =>
    Effect.succeed<Check>({ name: "anvil", status: "fail", detail: error.message, hint: Binary.anvil.hint })
  )
)

const portCheck = Effect.callback<Check>((resume) => {
  const server = Net.createServer()
  server.once("error", (error) => resume(Effect.succeed({ name: "ports", status: "fail", detail: error.message })))
  server.listen(0, "127.0.0.1", () => {
    const address = server.address() as Net.AddressInfo
    server.close(() =>
      resume(Effect.succeed({ name: "ports", status: "ok", detail: `bound 127.0.0.1:${address.port}` }))
    )
  })
})

// Probes the directory, or the nearest ancestor that exists: checking must not create the cache.
const writable = (name: string, directory: string): Check => {
  let existing = directory
  while (!Fs.existsSync(existing) && Path.dirname(existing) !== existing) existing = Path.dirname(existing)
  try {
    const probe = Path.join(existing, `.devnet-doctor-${process.pid}`)
    Fs.writeFileSync(probe, "")
    Fs.rmSync(probe)
    return { name, status: "ok", detail: directory }
  } catch (error) {
    return { name, status: "fail", detail: `${directory}: ${(error as Error).message}` }
  }
}

// A package whose exports hide `package.json` is found from its entry, walking up to its manifest.
const installedVersion = (name: string, from: string): string | undefined => {
  const require = createRequire(Path.join(from, "package.json"))
  let entry: string
  try {
    entry = require.resolve(name)
  } catch {
    return undefined
  }
  for (
    let directory = Path.dirname(entry);
    Path.dirname(directory) !== directory;
    directory = Path.dirname(directory)
  ) {
    const manifest = Path.join(directory, "package.json")
    if (!Fs.existsSync(manifest)) continue
    const parsed = JSON.parse(Fs.readFileSync(manifest, "utf8")) as {
      readonly name?: string
      readonly version?: string
    }
    if (parsed.name === name) return parsed.version
  }
  return undefined
}

const peerChecks = (cwd: string, required: ReadonlySet<string>): ReadonlyArray<Check> =>
  Object.entries(packageJson.peerDependencies).map(([name, range]): Check => {
    const optional = packageJson.peerDependenciesMeta?.[name]?.optional === true && !required.has(name)
    const version = installedVersion(name, cwd)
    if (version === undefined) {
      return optional
        ? { name, status: "ok", detail: "not installed (optional)" }
        : { name, status: "fail", detail: "not installed", hint: `install ${name}@"${range}"` }
    }
    return matches(range, version)
      ? { name, status: "ok", detail: version }
      : {
        name,
        status: optional ? "warn" : "fail",
        detail: `${version} is outside ${range}`,
        hint: `install ${name}@"${range}"`
      }
  })

const rundlerCheck = (severity: "warn" | "fail") =>
  Binary.resolve(Binary.rundler, { allowDownload: false }).pipe(
    Effect.map((rundler): Check => ({ name: "rundler", status: "ok", detail: rundler.path })),
    Effect.catch(() =>
      Effect.succeed<Check>({
        name: "rundler",
        status: severity,
        detail: "no binary on PATH or in the cache",
        hint: "devnet downloads Rundler 0.11.0 on first use; or set DEVNET_RUNDLER_BINARY"
      })
    )
  )

const dockerCheck = (severity: "warn" | "fail") =>
  Effect.scoped(
    Effect.map(Layer.build(Docker.layer()), (context) => {
      const docker = context.mapUnsafe.get(Docker.Docker.key) as Docker.Docker["Service"]
      return { name: "docker", status: "ok", detail: `${docker.socket} (API ${docker.apiVersion})` } satisfies Check
    })
  ).pipe(
    Effect.catch((error) =>
      Effect.succeed<Check>({
        name: "docker",
        status: severity,
        detail: error.message,
        hint: "start Docker (or Podman, Colima, OrbStack); only container chains and stacks need it"
      })
    )
  )

const playwrightCheck = (cwd: string): Effect.Effect<Check> =>
  Effect.promise(async (): Promise<Check> => {
    if (installedVersion("@playwright/test", cwd) === undefined) {
      return { name: "playwright browsers", status: "ok", detail: "@playwright/test not installed (optional)" }
    }
    try {
      const require = createRequire(Path.join(cwd, "package.json"))
      const playwright = require("@playwright/test") as { readonly chromium: { readonly executablePath: () => string } }
      const executable = playwright.chromium.executablePath()
      return Fs.existsSync(executable)
        ? { name: "playwright browsers", status: "ok", detail: executable }
        : {
          name: "playwright browsers",
          status: "warn",
          detail: "Chromium is not installed",
          hint: "pnpm exec playwright install chromium"
        }
    } catch (error) {
      return { name: "playwright browsers", status: "warn", detail: (error as Error).message }
    }
  })

// What a declaration's modules need: Docker for containers, the bundler packages for Alto.
const requirementsOf = (declaration: Devnet.Devnet.Any | undefined) => {
  const text = declaration === undefined
    ? ""
    : JSON.stringify(declaration.modules.map((module) => module.options) ?? [])
  return {
    docker: declaration !== undefined && needsDocker(declaration),
    alto: text.includes("\"alto\""),
    rundler: text.includes("\"rundler\"")
  }
}

/**
 * Runs every check.
 *
 * @internal
 */
export const runChecks = Effect.fnUntraced(function*(declaration: Devnet.Devnet.Any | undefined, cwd: string) {
  const needs = requirementsOf(declaration)
  const required = new Set(needs.alto ? ["@pimlico/alto"] : [])
  const checks: Array<Check> = [
    nodeCheck(),
    yield* anvilCheck,
    yield* portCheck,
    writable("temp directory", Os.tmpdir()),
    writable("cache directory", cacheDirectoryOf(undefined)),
    ...peerChecks(cwd, required),
    yield* rundlerCheck(needs.rundler ? "fail" : "warn"),
    yield* dockerCheck(needs.docker ? "fail" : "warn"),
    yield* playwrightCheck(cwd)
  ]
  return checks
}, Effect.provide(nodePlatform))

/**
 * The options of `devnet doctor`.
 *
 * @internal
 */
export interface DoctorOptions {
  readonly config: string | undefined
  readonly exportName: string
  readonly json: boolean
}

/**
 * Runs `devnet doctor`: prints every check, and fails when one failed.
 *
 * @internal
 */
export const doctor = Effect.fnUntraced(function*(options: DoctorOptions) {
  const declaration = options.config === undefined
    ? undefined
    : (yield* loadDeclaration("doctor", options)).declaration
  const checks = yield* runChecks(declaration, process.cwd())
  if (options.json) yield* Console.log(json(checks))
  else {
    yield* Console.log(
      table(
        ["check", "status", "detail"],
        checks.map((
          check
        ) => [check.name, check.status, check.hint === undefined ? check.detail : `${check.detail} (${check.hint})`])
      )
    )
  }
  const failed = checks.filter((check) => check.status === "fail")
  if (failed.length > 0) {
    return yield* new CheckFailed({
      check: "doctor",
      problems: failed.map((check) => `${check.name}: ${check.detail}`)
    })
  }
})
