/**
 * The Docker Engine, reached over its unix socket with no dependency beyond `effect` and the HTTP client of
 * `@effect/platform-node`: socket discovery, API version negotiation, and the Engine endpoints devnet's containers,
 * stacks and compose projects use.
 *
 * Nothing loads or touches a socket unless a declaration asks for a container: a devnet without one never builds
 * this layer.
 *
 * @stability experimental
 * @since 0.0.1
 */
import * as NodeHttpClient from "@effect/platform-node/NodeHttpClient"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Layer from "effect/Layer"
import type * as Path from "effect/Path"
import * as Result from "effect/Result"
import * as Os from "node:os"

import * as DevnetError from "./DevnetError.ts"
import { makeEngine } from "./internal/docker/engine.ts"
import { candidates, contextHost, runtimeOf } from "./internal/docker/socket.ts"
import { negotiate } from "./internal/docker/version.ts"

/**
 * What the Engine says about itself, and which runtime serves it.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Info {
  readonly serverVersion: string
  /** The newest API version the server speaks. */
  readonly serverApiVersion: string
  readonly os: string
  readonly arch: string
  readonly runtime: "docker-desktop" | "orbstack" | "colima" | "podman" | "rancher" | "engine" | "unknown"
}

/**
 * How devnet finds and talks to the Engine.
 *
 * @stability experimental
 * @category models
 * @since 0.0.1
 */
export interface Options {
  /** A socket path or `unix://` URL; `"auto"` (the default) searches. */
  readonly socket?: "auto" | string | undefined
  /** Pins the API version, skipping negotiation (`DOCKER_API_VERSION` pins too). */
  readonly apiVersion?: string | undefined
}

/**
 * The Docker Engine devnet talks to.
 *
 * @stability experimental
 * @category services
 * @since 0.0.1
 */
export class Docker extends Context.Service<Docker, {
  /** The socket path in use. */
  readonly socket: string
  /** The API version in use. */
  readonly apiVersion: string
  readonly info: Info
}>()("devnet/effect/Docker") {}

const unavailable = (tried: ReadonlyArray<string>) =>
  new DevnetError.DevnetError({
    module: "Docker",
    method: "layer",
    reason: new DevnetError.DockerUnavailable({
      detail: "no-socket",
      tried,
      hint: "start Docker (Docker Desktop, OrbStack, Colima, Podman), or set DOCKER_HOST or the socket option"
    })
  })

interface VersionBody {
  readonly Version?: string
  readonly ApiVersion?: string
  readonly MinAPIVersion?: string
  readonly Os?: string
  readonly Arch?: string
  readonly Platform?: { readonly Name?: string }
  readonly Components?: ReadonlyArray<{ readonly Name?: string }>
}

/**
 * The Engine over an HTTP client of your choice for a socket path (Bun: `(socket) =>
 * BunHttpClient.layerOptions({ unix: socket })`).
 *
 * **Details**
 *
 * The socket is the first that exists and answers `GET /_ping`, in this order: `socket`, `DOCKER_HOST`, the current
 * docker context, `/var/run/docker.sock`, then the sockets of Docker Desktop, OrbStack, Colima, Rancher Desktop,
 * rootless Docker and Podman. The API version is the server's, at most 1.47; a server older than 1.41 fails with
 * `DockerUnavailable`. Only unix sockets are supported.
 *
 * @stability experimental
 * @category layers
 * @since 0.0.1
 */
export const layerClient = (
  makeClient: (socket: string) => Layer.Layer<HttpClient.HttpClient>,
  options: Options = {}
): Layer.Layer<Docker, DevnetError.DevnetError, FileSystem.FileSystem | Path.Path> =>
  Layer.effect(
    Docker,
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const environment = { env: process.env, home: Os.homedir(), uid: process.getuid?.() }
      const context = yield* contextHost(environment)
      const list = yield* candidates({ option: options.socket, environment, context })
      const tried: Array<string> = []
      for (const candidate of list) {
        if (!(yield* fs.exists(candidate.path).pipe(Effect.orElseSucceed(() => false)))) {
          tried.push(`${candidate.path} (${candidate.source}: missing)`)
          continue
        }
        const client = yield* Layer.build(makeClient(candidate.path)).pipe(
          Effect.map((built) => Context.get(built, HttpClient.HttpClient))
        )
        const discovery = makeEngine(client, candidate.path, undefined)
        const operation = { method: "layer", phase: "start" } as const
        const pinged = yield* Effect.result(discovery.json(operation, HttpClientRequest.get("/_ping")))
        if (pinged._tag === "Failure") {
          tried.push(`${candidate.path} (${candidate.source}: no answer)`)
          continue
        }
        const version = (yield* discovery.json<VersionBody>(operation, HttpClientRequest.get("/version"))).body
        const negotiated = negotiate(
          { apiVersion: version.ApiVersion ?? "1.41", minApiVersion: version.MinAPIVersion },
          options.apiVersion ?? process.env["DOCKER_API_VERSION"]
        )
        if (Result.isFailure(negotiated)) {
          return yield* new DevnetError.DevnetError({
            module: "Docker",
            method: "layer",
            reason: new DevnetError.DockerUnavailable({
              detail: "api-too-old",
              socket: candidate.path,
              tried: [candidate.path],
              hint: negotiated.failure
            })
          })
        }
        return Docker.of({
          socket: candidate.path,
          apiVersion: negotiated.success,
          info: {
            serverVersion: version.Version ?? "unknown",
            serverApiVersion: version.ApiVersion ?? "unknown",
            os: version.Os ?? "unknown",
            arch: version.Arch ?? "unknown",
            runtime: runtimeOf(candidate.path, {
              platform: version.Platform?.Name ?? "",
              components: (version.Components ?? []).map((component) => component.Name ?? "")
            })
          }
        })
      }
      return yield* unavailable(tried)
    })
  )

/**
 * The Engine over Node's undici client.
 *
 * **Example** (Where is Docker?)
 *
 * ```ts
 * import { NodeServices } from "@effect/platform-node"
 * import { Effect } from "effect"
 * import { Docker } from "devnet/effect"
 *
 * const program = Effect.gen(function*() {
 *   const docker = yield* Docker.Docker
 *   console.log(docker.socket, docker.apiVersion, docker.info.runtime)
 * }).pipe(Effect.provide(Docker.layer()), Effect.provide(NodeServices.layer))
 * ```
 *
 * @stability experimental
 * @category layers
 * @since 0.0.1
 */
export const layer = (
  options?: Options
): Layer.Layer<Docker, DevnetError.DevnetError, FileSystem.FileSystem | Path.Path> =>
  layerClient((socket) => NodeHttpClient.layerUndiciOptions({ connect: { socketPath: socket } }), options)
