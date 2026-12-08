/**
 * Where the Docker Engine listens: the sockets devnet tries, in order, and the docker context's endpoint. Unix sockets
 * only: a `tcp://`, `ssh://` or `npipe://` host is refused with a hint.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Crypto from "node:crypto"

import * as DevnetError from "../../DevnetError.ts"

/**
 * One place to look for the Engine, and what named it.
 *
 * @internal
 */
export interface Candidate {
  readonly path: string
  readonly source: string
}

/**
 * What discovery reads from the machine.
 *
 * @internal
 */
export interface Environment {
  readonly env: Readonly<Record<string, string | undefined>>
  readonly home: string
  readonly uid: number | undefined
}

const unsupported = (source: string, host: string) =>
  new DevnetError.DevnetError({
    module: "Docker",
    method: "layer",
    reason: new DevnetError.DockerUnavailable({
      detail: "unsupported-host",
      tried: [`${source}=${host}`],
      hint: "devnet supports unix sockets only; use a docker context with a unix:// endpoint"
    })
  })

// A host as `unix:///path` or a bare path; any other scheme is refused.
const socketOf = (host: string, source: string): Effect.Effect<string, DevnetError.DevnetError> => {
  if (host.startsWith("unix://")) return Effect.succeed(host.slice("unix://".length))
  if (/^[a-z]+:\/\//.test(host)) return Effect.fail(unsupported(source, host))
  return Effect.succeed(host)
}

/**
 * The docker context's endpoint: `DOCKER_CONTEXT`, else `currentContext` in `$DOCKER_CONFIG/config.json`; its
 * `contexts/meta/<sha256 of the name>/meta.json` names `Endpoints.docker.Host`. None for the `default` context.
 *
 * @internal
 */
export const contextHost = Effect.fnUntraced(function*(environment: Environment) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const directory = environment.env["DOCKER_CONFIG"] ?? path.join(environment.home, ".docker")
  let name = environment.env["DOCKER_CONTEXT"]
  if (name === undefined) {
    const config = yield* fs.readFileString(path.join(directory, "config.json")).pipe(Effect.orElseSucceed(() => "{}"))
    try {
      name = (JSON.parse(config) as { readonly currentContext?: string }).currentContext
    } catch {
      name = undefined
    }
  }
  if (name === undefined || name === "default") return undefined
  const digest = Crypto.createHash("sha256").update(name).digest("hex")
  const meta = yield* fs.readFileString(path.join(directory, "contexts", "meta", digest, "meta.json")).pipe(
    Effect.orElseSucceed(() => undefined)
  )
  if (meta === undefined) return undefined
  try {
    const host = (JSON.parse(meta) as { readonly Endpoints?: { readonly docker?: { readonly Host?: string } } })
      .Endpoints?.docker?.Host
    return host === undefined ? undefined : { name, host }
  } catch {
    return undefined
  }
})

/**
 * The sockets to try, in order. The option, or else `DOCKER_HOST`, is the only one when set; otherwise the docker
 * context, then the paths of the common runtimes (Docker Engine, Docker Desktop, OrbStack, Colima, Rancher Desktop,
 * rootless Docker, Podman), each once.
 *
 * @internal
 */
export const candidates = (input: {
  readonly option: string | undefined
  readonly environment: Environment
  readonly context: { readonly name: string; readonly host: string } | undefined
}): Effect.Effect<ReadonlyArray<Candidate>, DevnetError.DevnetError> =>
  Effect.gen(function*() {
    const { env, home, uid } = input.environment
    // A socket named by the option or DOCKER_HOST is the only one tried, as the docker CLI does.
    if (input.option !== undefined && input.option !== "auto") {
      return [{ path: yield* socketOf(input.option, "socket"), source: "the socket option" }]
    }
    const dockerHost = env["DOCKER_HOST"]
    if (dockerHost !== undefined && dockerHost !== "") {
      return [{ path: yield* socketOf(dockerHost, "DOCKER_HOST"), source: "DOCKER_HOST" }]
    }
    const list: Array<Candidate> = []
    if (input.context !== undefined) {
      list.push({
        path: yield* socketOf(input.context.host, `docker context ${input.context.name}`),
        source: `docker context ${input.context.name}`
      })
    }
    const runtime = env["XDG_RUNTIME_DIR"]
    const known: ReadonlyArray<readonly [string | undefined, string]> = [
      ["/var/run/docker.sock", "Docker Engine"],
      [`${home}/.docker/run/docker.sock`, "Docker Desktop"],
      [`${home}/.orbstack/run/docker.sock`, "OrbStack"],
      [`${home}/.colima/default/docker.sock`, "Colima"],
      [`${home}/.rd/docker.sock`, "Rancher Desktop"],
      [runtime === undefined ? undefined : `${runtime}/docker.sock`, "rootless Docker"],
      [runtime === undefined ? undefined : `${runtime}/podman/podman.sock`, "Podman"],
      [uid === undefined ? undefined : `/run/user/${uid}/docker.sock`, "rootless Docker"]
    ]
    for (const [path, source] of known) if (path !== undefined) list.push({ path, source })
    const seen = new Set<string>()
    return list.filter((candidate) => {
      if (seen.has(candidate.path)) return false
      seen.add(candidate.path)
      return true
    })
  })

/**
 * The runtime behind a socket, from its path and the Engine's `/version`.
 *
 * @internal
 */
export const runtimeOf = (
  socket: string,
  version: { readonly platform: string; readonly components: ReadonlyArray<string> }
): "docker-desktop" | "orbstack" | "colima" | "podman" | "rancher" | "engine" | "unknown" => {
  if (socket.includes(".orbstack")) return "orbstack"
  if (socket.includes(".colima")) return "colima"
  if (socket.includes(".rd/")) return "rancher"
  if (socket.includes("podman") || version.components.some((name) => /podman/i.test(name))) return "podman"
  if (/docker desktop/i.test(version.platform) || socket.includes(".docker/run")) return "docker-desktop"
  if (version.components.some((name) => name === "Engine")) return "engine"
  return "unknown"
}
