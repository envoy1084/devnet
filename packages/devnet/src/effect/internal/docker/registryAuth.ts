/**
 * Credentials for pulling from a registry, as `X-Registry-Auth` carries them: given explicitly, or read like the
 * docker CLI does, from `config.json` `auths`, then a credential helper (`credHelpers`, `credsStore`). Anonymous when
 * none applies. Secrets stay `Redacted`.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Redacted from "effect/Redacted"
import * as Stream from "effect/Stream"
import * as Os from "node:os"

import type { RegistryAuth } from "../../Docker.ts"

interface DockerConfig {
  readonly auths?: Readonly<Record<string, { readonly auth?: string; readonly identitytoken?: string }>>
  readonly credHelpers?: Readonly<Record<string, string>>
  readonly credsStore?: string
}

// Docker Hub's credentials live under its v1 index URL.
const keysOf = (registry: string) =>
  registry === "docker.io"
    ? ["https://index.docker.io/v1/", "index.docker.io", "docker.io", "registry-1.docker.io"]
    : [registry, `https://${registry}`]

const fromHelper = Effect.fnUntraced(function*(helper: string, server: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const handle = yield* spawner.spawn(
    ChildProcess.make(`docker-credential-${helper}`, ["get"], {
      stdin: { stream: Stream.make(new TextEncoder().encode(server)) },
      extendEnv: true,
      forceKillAfter: "5 seconds"
    })
  )
  const output = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString)
  if ((yield* handle.exitCode) !== 0) return undefined
  const parsed = JSON.parse(output) as { readonly Username?: string; readonly Secret?: string }
  if (parsed.Secret === undefined || parsed.Secret === "") return undefined
  return parsed.Username === "<token>"
    ? { identitytoken: Redacted.make(parsed.Secret) }
    : { username: parsed.Username ?? "", password: Redacted.make(parsed.Secret), serveraddress: server }
}, Effect.scoped)

/**
 * The credentials for `registry`, if any.
 *
 * @internal
 */
export const resolveAuth = Effect.fnUntraced(function*(registry: string, explicit: RegistryAuth | undefined) {
  if (explicit !== undefined) return explicit
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const directory = process.env["DOCKER_CONFIG"] ?? path.join(Os.homedir(), ".docker")
  const text = yield* fs.readFileString(path.join(directory, "config.json")).pipe(Effect.orElseSucceed(() => "{}"))
  let config: DockerConfig
  try {
    config = JSON.parse(text) as DockerConfig
  } catch {
    return undefined
  }
  for (const key of keysOf(registry)) {
    const entry = config.auths?.[key]
    if (entry?.identitytoken !== undefined) return { identitytoken: Redacted.make(entry.identitytoken) }
    if (entry?.auth !== undefined) {
      const decoded = Buffer.from(entry.auth, "base64").toString()
      const colon = decoded.indexOf(":")
      return {
        username: decoded.slice(0, colon),
        password: Redacted.make(decoded.slice(colon + 1)),
        serveraddress: registry
      } satisfies RegistryAuth
    }
  }
  const helper = config.credHelpers?.[registry] ?? config.credsStore
  if (helper === undefined) return undefined
  const server = keysOf(registry)[0]!
  return yield* fromHelper(helper, server).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logDebug(`devnet: docker-credential-${helper} gave no credentials for ${registry}`, cause),
        undefined
      )
    )
  )
})

/**
 * The `X-Registry-Auth` header value.
 *
 * @internal
 */
export const authHeader = (auth: RegistryAuth): string => {
  const json = "identitytoken" in auth
    ? { identitytoken: Redacted.value(auth.identitytoken) }
    : { username: auth.username, password: Redacted.value(auth.password), serveraddress: auth.serveraddress }
  return Buffer.from(JSON.stringify(json)).toString("base64url")
}
