import { Console, Effect, FileSystem, Option, Path, Schema, Stream } from "effect"
import { Command, Flag } from "effect/cli"
import { HttpClient, HttpClientResponse } from "effect/http"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import * as Crypto from "node:crypto"

import {
  type Expectations,
  formatSummary,
  type Outcome,
  requirementsFromLock,
  solcVersion,
  specBuildDependencies,
  staleExpectations,
  suite,
  summarize
} from "../bundler-spec/suite.ts"
import { CheckFailed, SetupError } from "../errors.ts"
import { Tools } from "../services/Tools.ts"

const workspace = "tmp/bundler-spec"
const expectationsFile = "packages/devnet/test/bundler-spec/expectations.json"
const serveScript = "packages/devnet/test/bundler-spec/serve.ts"

const Endpoints = Schema.Struct({ node: Schema.String, bundler: Schema.String, entryPoint: Schema.String })
const SolcList = Schema.Struct({
  releases: Schema.Record(Schema.String, Schema.String),
  builds: Schema.Array(Schema.Struct({ path: Schema.String, sha256: Schema.String }))
})

// The pinned suite, with only the submodules its single-bundler tests use.
const checkout = Effect.fn("bundlerSpec.checkout")(function*(directory: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tools = yield* Tools
  if (yield* fs.exists(path.join(directory, ".git"))) return
  yield* fs.makeDirectory(directory, { recursive: true })
  yield* tools.run("git", ["init", "--quiet", directory])
  yield* tools.run("git", ["-C", directory, "fetch", "--quiet", "--depth", "1", suite.repository, suite.commit])
  yield* tools.run("git", ["-C", directory, "checkout", "--quiet", "FETCH_HEAD"])
  yield* tools.run("git", ["-C", directory, "submodule", "update", "--init", "--depth", "1", "--", ...suite.submodules])
})

// Python 3.10 and the lock's packages, through uv.
const python = Effect.fn("bundlerSpec.python")(function*(directory: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tools = yield* Tools
  const interpreter = path.join(directory, ".venv", "bin", "python")
  if (yield* fs.exists(interpreter)) return interpreter
  const requirements = path.join(directory, ".devnet-requirements.txt")
  yield* fs.writeFileString(
    requirements,
    `${requirementsFromLock(yield* fs.readFileString(path.join(directory, "pdm.lock"))).join("\n")}\n`
  )
  // A cached environment whose interpreter is gone (CI caches the suite, not uv's Python) is replaced.
  yield* tools.run("uv", ["venv", "--quiet", "--clear", "--python", "3.10", path.join(directory, ".venv")])
  yield* tools.run("uv", ["pip", "install", "--quiet", "--python", interpreter, "--no-deps", "-r", requirements])
  return interpreter
})

// The spec's openrpc.json, built with only what its build script imports (its own devDependencies include Gatsby).
const openRpc = Effect.fn("bundlerSpec.openRpc")(function*(directory: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tools = yield* Tools
  const spec = path.join(directory, "spec")
  if (yield* fs.exists(path.join(spec, "openrpc.json"))) return
  const dependencies = path.resolve(workspace, "spec-dependencies")
  yield* fs.makeDirectory(dependencies, { recursive: true })
  yield* fs.writeFileString(
    path.join(dependencies, "package.json"),
    JSON.stringify({ private: true, type: "module", dependencies: specBuildDependencies }, null, 2)
  )
  yield* tools.run("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", "--prefix", dependencies])
  if (!(yield* fs.exists(path.join(spec, "node_modules")))) {
    yield* fs.symlink(path.join(dependencies, "node_modules"), path.join(spec, "node_modules"))
  }
  yield* tools.run("node", ["scripts/build.js"], { cwd: spec })
})

// solc from binaries.soliditylang.org, checked against its published SHA-256 (the suite's own installer uses a
// host that no longer resolves).
const solc = Effect.fn("bundlerSpec.solc")(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const directory = path.resolve(workspace, "solc")
  const binary = path.join(directory, `solc-v${solcVersion}`)
  if (yield* fs.exists(binary)) return directory
  const platform = process.platform === "darwin"
    ? "macosx-amd64"
    : process.platform === "linux"
    ? "linux-amd64"
    : undefined
  if (platform === undefined) {
    return yield* SetupError.make({ message: `bundler-spec: no solc build for ${process.platform}` })
  }
  const base = `https://binaries.soliditylang.org/${platform}`
  const list = yield* HttpClient.get(`${base}/list.json`).pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.flatMap((response) => response.json),
    Effect.flatMap(Schema.decodeUnknownEffect(SolcList))
  )
  const file = list.releases[solcVersion]
  const build = list.builds.find((candidate) => candidate.path === file)
  if (file === undefined || build === undefined) {
    return yield* SetupError.make({ message: `bundler-spec: solc ${solcVersion} is not in ${base}/list.json` })
  }
  const bytes = new Uint8Array(
    yield* HttpClient.get(`${base}/${file}`).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.arrayBuffer)
    )
  )
  const digest = `0x${Crypto.createHash("sha256").update(bytes).digest("hex")}`
  if (digest !== build.sha256) {
    return yield* SetupError.make({ message: `bundler-spec: ${file} has SHA-256 ${digest}, not ${build.sha256}` })
  }
  yield* fs.makeDirectory(directory, { recursive: true })
  yield* fs.writeFile(binary, bytes)
  yield* fs.chmod(binary, 0o755)
  return directory
})

// The devnet the suite runs against, until the scope closes (SIGTERM stops anvil with it).
const serve = Effect.fn("bundlerSpec.serve")(function*() {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const handle = yield* spawner.spawn(
    ChildProcess.make(process.execPath, ["--conditions=development", serveScript], { stderr: "inherit" })
  )
  const line = yield* handle.stdout.pipe(Stream.decodeText(), Stream.splitLines, Stream.runHead)
  if (Option.isNone(line)) return yield* SetupError.make({ message: "bundler-spec: the devnet did not start" })
  return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Endpoints))(line.value)
})

const run = Effect.fn("bundlerSpec.run")(function*(options: { readonly select: Option.Option<string> }) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const tools = yield* Tools
  const directory = path.resolve(workspace, suite.commit)
  yield* checkout(directory)
  const interpreter = yield* python(directory)
  yield* openRpc(directory)
  const solcDirectory = yield* solc()
  const endpoints = yield* serve()
  yield* Console.log(`bundler-spec: devnet at ${endpoints.node}, bundler at ${endpoints.bundler}`)

  const results = path.resolve(workspace, "results.json")
  yield* fs.remove(results, { force: true })
  // pytest exits 1 when a test fails; the results say which.
  yield* tools.run(interpreter, [
    "-m",
    "pytest",
    "-p",
    "devnet_spec_plugin",
    "--tb=short",
    "-q",
    "-W",
    "ignore::DeprecationWarning",
    "--url",
    endpoints.bundler,
    "--entry-point",
    endpoints.entryPoint,
    "--ethereum-node",
    endpoints.node,
    "tests/single",
    ...Option.match(options.select, { onNone: () => [], onSome: (expression) => ["-k", expression] })
  ], {
    cwd: directory,
    inherit: true,
    acceptExitCodes: [0, 1],
    env: {
      PYTHONPATH: path.resolve("scripts/bundler-spec"),
      SOLCX_BINARY_PATH: solcDirectory,
      DEVNET_SPEC_EXPECTATIONS: path.resolve(expectationsFile),
      DEVNET_SPEC_RESULTS: results
    }
  })

  const outcomes = JSON.parse(yield* fs.readFileString(results)) as Readonly<Record<string, Outcome>>
  const expectations = JSON.parse(yield* fs.readFileString(expectationsFile)) as Expectations
  const summary = summarize(outcomes)
  // A selection runs some tests only, so expectations for the others are not stale.
  const stale = Option.isSome(options.select) ? [] : staleExpectations(expectations, Object.keys(outcomes))
  const report = formatSummary(summary, endpoints.entryPoint)
  const target = process.env["GITHUB_STEP_SUMMARY"]
  yield* target === undefined ? Console.log(report) : fs.writeFileString(target, `${report}\n`, { flag: "a" })
  const problems = [...summary.problems, ...stale.map((id) => `stale expectation, matches no test: ${id}`)]
  if (problems.length > 0) return yield* CheckFailed.make({ check: "bundler-spec", problems })
  yield* Console.log("bundler-spec: ok")
}, Effect.scoped)

const runCommand = Command.make("run", {
  select: Flag.String("select").pipe(
    Flag.optional,
    Flag.withDescription("Only the tests a pytest -k expression selects")
  )
}).pipe(
  Command.withDescription(
    "Run eth-infinitism's bundler-spec-tests (pinned, EntryPoint v0.8) against the dev bundler on anvil; any failure fails the check"
  ),
  Command.withHandler(run)
)

export const bundlerSpec = Command.make("bundler-spec").pipe(
  Command.withDescription("eth-infinitism's bundler-spec-tests against the dev bundler"),
  Command.withSubcommands([runCommand])
)
