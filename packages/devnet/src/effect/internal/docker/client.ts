/**
 * The Engine endpoints behind the `Docker` service: images, containers, exec, archives, networks and volumes. Each
 * failure is a `ContainerFailed` naming the phase and the Engine's message.
 *
 * @since 0.0.1
 */
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import type * as FileSystem from "effect/FileSystem"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import type * as Path from "effect/Path"
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Stream from "effect/Stream"

import * as DevnetError from "../../DevnetError.ts"
import type * as Docker from "../../Docker.ts"
import { tar } from "./archive.ts"
import { demux, split } from "./demux.ts"
import type { Engine, Operation } from "./engine.ts"
import { localName, parseReference } from "./reference.ts"
import { authHeader, resolveAuth } from "./registryAuth.ts"

type Endpoints = Omit<Docker.Docker["Service"], "socket" | "apiVersion" | "info" | "labels">

const encode = encodeURIComponent

/**
 * The Engine's `filters` parameter for labels: `key=value`, or just `key`.
 *
 * @internal
 */
export const labelFilter = (filter: Docker.LabelFilter): string =>
  JSON.stringify({
    label: Object.entries(filter).map(([key, value]) => (value === true ? key : `${key}=${value}`))
  })

const pullFailure = (image: string, detail: string, cause?: unknown) =>
  new DevnetError.DevnetError({
    module: "Docker",
    method: "pull",
    reason: new DevnetError.ContainerFailed({ phase: "pull", image, logs: [], detail, cause })
  })

const decodeLines = (bytes: ReadonlyArray<Uint8Array>) => {
  const decoder = new TextDecoder()
  return bytes.map((chunk) => decoder.decode(chunk)).join("").split("\n").filter((line) => line !== "")
}

/**
 * The endpoints over an Engine; registry auth reads the docker config and may run a credential helper.
 *
 * @internal
 */
export const makeEndpoints = Effect.fnUntraced(function*(engine: Engine) {
  const services = yield* Effect.context<FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner>()
  const inFlight = new Map<string, Deferred.Deferred<void, DevnetError.DevnetError>>()

  const download = Effect.fnUntraced(function*(image: string, options: Docker.PullOptions) {
    const reference = parseReference(image)
    const auth = yield* resolveAuth(reference.registry, options.auth).pipe(Effect.provideContext(services))
    const query: Record<string, string> = reference.digest === undefined
      ? { fromImage: reference.name, tag: reference.tag ?? "latest" }
      : { fromImage: `${reference.name}@${reference.digest}` }
    if (options.platform !== undefined) query["platform"] = options.platform
    let request = HttpClientRequest.post("/images/create").pipe(HttpClientRequest.setUrlParams(query))
    if (auth !== undefined) request = HttpClientRequest.setHeader(request, "X-Registry-Auth", authHeader(auth))
    const response = yield* engine.response({ method: "pull", phase: "pull", image }, request)
    // Progress is NDJSON; a failure after the 200 status arrives as a line with `error`.
    yield* response.stream.pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.mapError((cause) => pullFailure(image, "the pull stream broke", cause)),
      Stream.runForEach((line) => {
        if (line.trim() === "") return Effect.void
        let parsed: { readonly error?: string; readonly errorDetail?: { readonly message?: string } }
        try {
          parsed = JSON.parse(line)
        } catch {
          return Effect.void
        }
        return parsed.error === undefined
          ? Effect.void
          : Effect.fail(pullFailure(image, parsed.errorDetail?.message ?? parsed.error))
      })
    )
  })

  const present = (image: string) =>
    Effect.map(
      engine.json({ method: "pull", phase: "pull", image }, HttpClientRequest.get(`/images/${encode(image)}/json`), {
        accept: [404]
      }),
      (answer) => answer.status === 200
    )

  const pull: Endpoints["pull"] = Effect.fnUntraced(function*(image, options = {}) {
    const policy = options.policy ?? "missing"
    const local = localName(parseReference(image))
    if (policy !== "always" && (yield* present(local))) return
    if (policy === "never") return yield* pullFailure(image, "not present, and the pull policy is never")
    const key = `${local}|${options.platform ?? ""}`
    const running = inFlight.get(key)
    if (running !== undefined) return yield* Deferred.await(running)
    // Concurrent pulls of one image share this one; a failure is not remembered, so the next caller pulls again.
    const deferred = Deferred.makeUnsafe<void, DevnetError.DevnetError>()
    inFlight.set(key, deferred)
    yield* download(image, options).pipe(
      Effect.onExit((exit) =>
        Effect.sync(() => inFlight.delete(key)).pipe(Effect.andThen(Deferred.done(deferred, Exit.asVoid(exit))))
      )
    )
  })

  const containerOperation = (method: string, phase: Operation["phase"], container: string): Operation => ({
    method,
    phase,
    container
  })

  const exec: Endpoints["exec"] = Effect.fnUntraced(function*(id, command) {
    const operation = containerOperation("exec", "exec", id)
    const created = yield* engine.json<{ readonly Id: string }>(
      operation,
      HttpClientRequest.post(`/containers/${encode(id)}/exec`).pipe(
        HttpClientRequest.bodyJsonUnsafe({ AttachStdout: true, AttachStderr: true, Cmd: command })
      )
    )
    const response = yield* engine.response(
      operation,
      HttpClientRequest.post(`/exec/${created.body.Id}/start`).pipe(
        HttpClientRequest.bodyJsonUnsafe({ Detach: false, Tty: false })
      )
    )
    const chunks = yield* response.stream.pipe(
      Stream.runCollect,
      Effect.mapError((cause) =>
        new DevnetError.DevnetError({
          module: "Docker",
          method: "exec",
          reason: new DevnetError.ContainerFailed({ phase: "exec", container: id, logs: [], cause })
        })
      )
    )
    let pending: Uint8Array = new Uint8Array()
    const payloads: Array<Uint8Array> = []
    for (const chunk of chunks) {
      const [rest, frames] = split(pending, chunk)
      pending = rest
      for (const frame of frames) payloads.push(frame.bytes)
    }
    const inspected = yield* engine.json<{ readonly ExitCode: number | null }>(
      operation,
      HttpClientRequest.get(`/exec/${created.body.Id}/json`)
    )
    return { exitCode: inspected.body.ExitCode ?? -1, output: decodeLines(payloads) }
  })

  return {
    pull,
    createContainer: (body, options) =>
      Effect.map(
        engine.json<{ readonly Id: string }>(
          { method: "createContainer", phase: "create", image: body.Image },
          HttpClientRequest.post("/containers/create").pipe(
            HttpClientRequest.setUrlParams(options?.name === undefined ? {} : { name: options.name }),
            HttpClientRequest.bodyJsonUnsafe(body)
          )
        ),
        (answer) => answer.body.Id
      ),
    startContainer: (id) =>
      Effect.asVoid(
        engine.json(
          containerOperation("startContainer", "start", id),
          HttpClientRequest.post(`/containers/${encode(id)}/start`),
          {
            accept: [304]
          }
        )
      ),
    stopContainer: (id, options) =>
      Effect.asVoid(
        engine.json(
          containerOperation("stopContainer", "running", id),
          HttpClientRequest.post(`/containers/${encode(id)}/stop`).pipe(
            HttpClientRequest.setUrlParams({ t: String(options?.timeoutSeconds ?? 5) })
          ),
          { accept: [304, 404] }
        )
      ),
    waitContainer: (id, options) =>
      Effect.map(
        engine.json<{ readonly StatusCode: number }>(
          containerOperation("waitContainer", "running", id),
          HttpClientRequest.post(`/containers/${encode(id)}/wait`).pipe(
            HttpClientRequest.setUrlParams({ condition: options?.condition ?? "not-running" })
          )
        ),
        (answer) => answer.body.StatusCode
      ),
    inspectContainer: (id) =>
      Effect.map(
        engine.json<Docker.ContainerInspect>(
          containerOperation("inspectContainer", "running", id),
          HttpClientRequest.get(`/containers/${encode(id)}/json`)
        ),
        (answer) => answer.body
      ),
    removeContainer: (id, options) =>
      Effect.asVoid(
        engine.json(
          containerOperation("removeContainer", "running", id),
          HttpClientRequest.delete(`/containers/${encode(id)}`).pipe(
            HttpClientRequest.setUrlParams({
              force: options?.force === false ? "0" : "1",
              v: options?.volumes === false ? "0" : "1"
            })
          ),
          { accept: [404] }
        )
      ),
    copyFiles: (id, files) =>
      Effect.asVoid(
        engine.json(
          containerOperation("copyFiles", "create", id),
          HttpClientRequest.put(`/containers/${encode(id)}/archive`).pipe(
            HttpClientRequest.setUrlParams({ path: "/" }),
            HttpClientRequest.bodyUint8Array(tar(files), "application/x-tar")
          )
        )
      ),
    exec,
    createNetwork: (name, labels) =>
      Effect.map(
        engine.json<{ readonly Id: string }>(
          { method: "createNetwork", phase: "network" },
          HttpClientRequest.post("/networks/create").pipe(
            HttpClientRequest.bodyJsonUnsafe({ Name: name, Labels: labels, Driver: "bridge" })
          )
        ),
        (answer) => answer.body.Id
      ),
    inspectNetwork: (idOrName) =>
      Effect.map(
        engine.json<Docker.NetworkInspect>(
          { method: "inspectNetwork", phase: "network" },
          HttpClientRequest.get(`/networks/${encode(idOrName)}`)
        ),
        (answer) => answer.body
      ),
    removeNetwork: (idOrName) =>
      Effect.asVoid(
        engine.json(
          { method: "removeNetwork", phase: "network" },
          HttpClientRequest.delete(`/networks/${encode(idOrName)}`),
          {
            accept: [404]
          }
        )
      ),
    createVolume: (name, labels) =>
      Effect.map(
        engine.json<{ readonly Name: string }>(
          { method: "createVolume", phase: "volume" },
          HttpClientRequest.post("/volumes/create").pipe(
            HttpClientRequest.bodyJsonUnsafe({ Name: name, Labels: labels })
          )
        ),
        (answer) => answer.body.Name
      ),
    removeVolume: (name) =>
      Effect.asVoid(
        engine.json({ method: "removeVolume", phase: "volume" }, HttpClientRequest.delete(`/volumes/${encode(name)}`), {
          accept: [404]
        })
      ),
    listContainers: (filter) =>
      Effect.map(
        engine.json<ReadonlyArray<Docker.ContainerSummary>>(
          { method: "listContainers", phase: "running" },
          HttpClientRequest.get("/containers/json").pipe(
            HttpClientRequest.setUrlParams({ all: "1", filters: labelFilter(filter) })
          )
        ),
        (answer) => answer.body
      ),
    listNetworks: (filter) =>
      Effect.map(
        engine.json<ReadonlyArray<Docker.NetworkSummary>>(
          { method: "listNetworks", phase: "network" },
          HttpClientRequest.get("/networks").pipe(HttpClientRequest.setUrlParams({ filters: labelFilter(filter) }))
        ),
        (answer) => answer.body
      ),
    listVolumes: (filter) =>
      Effect.map(
        engine.json<{ readonly Volumes: ReadonlyArray<Docker.VolumeSummary> | null }>(
          { method: "listVolumes", phase: "volume" },
          HttpClientRequest.get("/volumes").pipe(HttpClientRequest.setUrlParams({ filters: labelFilter(filter) }))
        ),
        (answer) => answer.body.Volumes ?? []
      ),
    logs: (id, options) =>
      Stream.unwrap(
        Effect.map(
          engine.response(
            containerOperation("logs", "running", id),
            HttpClientRequest.get(`/containers/${encode(id)}/logs`).pipe(
              HttpClientRequest.setUrlParams({
                stdout: "1",
                stderr: "1",
                follow: options?.follow === true ? "1" : "0",
                tail: options?.tail === undefined ? "all" : String(options.tail)
              })
            )
          ),
          (response) =>
            demux(response.stream).pipe(
              Stream.mapError((cause) =>
                new DevnetError.DevnetError({
                  module: "Docker",
                  method: "logs",
                  reason: new DevnetError.ContainerFailed({
                    phase: "running",
                    container: id,
                    logs: [],
                    detail: "the log stream broke",
                    cause
                  })
                })
              )
            )
        )
      )
  } satisfies Endpoints
})
