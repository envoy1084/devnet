import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeServices from "@effect/platform-node/NodeServices"
import * as Config from "effect/Config"
import * as Digest from "effect/crypto/Digest"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import { run } from "./internal/command.ts"
import { rootDirectory } from "./internal/workspace.ts"

const version = "1.10.0"

const releases: Readonly<Record<string, { readonly asset: string; readonly sha256: string }>> = {
  "darwin-x64": {
    asset: `foundry_v${version}_darwin_amd64.tar.gz`,
    sha256: "2eb2cec0fac81589761342753dc9829504e303730724798cf34f26155dff6492"
  },
  "darwin-arm64": {
    asset: `foundry_v${version}_darwin_arm64.tar.gz`,
    sha256: "884b2c0c1e5d73f903897a496e7516814fe68b27d2b7df1088e60e4a5ba9ef1a"
  },
  "linux-x64": {
    asset: `foundry_v${version}_linux_amd64.tar.gz`,
    sha256: "90729233bd9a683b872783ae2e3217fb56876fa2a3c37185f13e39dca8525041"
  },
  "linux-arm64": {
    asset: `foundry_v${version}_linux_arm64.tar.gz`,
    sha256: "1ab8802cd11919914ee36ac57c6ca19b27a4b9b0a749f6fe2b9771f78fc83ec0"
  }
}

class PlatformUnsupported extends Data.TaggedError("PlatformUnsupported")<{ readonly platform: string }> {
  override get message() {
    return `No pinned anvil ${version} release for ${this.platform}`
  }
}

class ChecksumMismatch extends Data.TaggedError("ChecksumMismatch")<{
  readonly asset: string
  readonly expected: string
  readonly actual: string
}> {
  override get message() {
    return `${this.asset} checksum mismatch (expected ${this.expected}, got ${this.actual})`
  }
}

const installDirectory = Effect.gen(function*() {
  const path = yield* Path.Path
  const configured = yield* Config.option(Config.String("ANVIL_INSTALL_DIR"))
  return Option.getOrElse(configured, () => path.join(import.meta.dirname, "..", ".devnet", "bin"))
})

const program = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const digest = yield* Digest.Digest
  const platform = `${process.platform}-${process.arch}`
  const release = releases[platform]
  if (release === undefined) {
    return yield* new PlatformUnsupported({ platform })
  }
  const root = yield* rootDirectory
  const configured = yield* installDirectory
  const directory = path.resolve(root, configured)
  const binary = path.join(directory, "anvil")
  if (yield* fs.exists(binary)) {
    yield* Effect.log(`anvil already installed at ${binary}`)
  } else {
    const url = `https://github.com/foundry-rs/foundry/releases/download/v${version}/${release.asset}`
    yield* Effect.log(`Downloading ${url}`)
    const httpClient = yield* HttpClient.HttpClient
    const response = yield* HttpClient.filterStatusOk(httpClient).get(url)
    const buffer = yield* response.arrayBuffer
    const bytes = new Uint8Array(buffer)
    const actual = yield* digest.digestHex(Digest.sha256, bytes)
    if (actual !== release.sha256) {
      return yield* new ChecksumMismatch({ asset: release.asset, expected: release.sha256, actual })
    }
    yield* fs.makeDirectory(directory, { recursive: true })
    const tarball = path.join(directory, release.asset)
    yield* fs.writeFile(tarball, bytes)
    yield* run("tar", ["-xzf", tarball, "-C", directory, "anvil"])
    yield* fs.remove(tarball)
    yield* Effect.log(`Installed anvil ${version} at ${binary}`)
  }
  const githubPath = yield* Config.option(Config.String("GITHUB_PATH"))
  if (Option.isSome(githubPath)) {
    yield* fs.writeFileString(githubPath.value, `${directory}\n`, { flag: "a" })
  }
  yield* run(binary, ["--version"])
})

program.pipe(
  Effect.provide([NodeServices.layer, FetchHttpClient.layer, Digest.layerWebCrypto]),
  NodeRuntime.runMain
)
