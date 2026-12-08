/**
 * Requests to the Docker Engine API: one helper that sends JSON, decodes what it needs, and turns a non-2xx answer
 * into a `ContainerFailed` with the Engine's own message, or an unreachable socket into `DockerUnavailable`.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import type * as HttpClientResponse from "effect/http/HttpClientResponse"

import * as DevnetError from "../../DevnetError.ts"

/**
 * What a failed request was doing: the phase and subject a `ContainerFailed` names.
 *
 * @internal
 */
export interface Operation {
  readonly method: string
  readonly phase: DevnetError.ContainerFailed["phase"]
  readonly image?: string | undefined
  readonly container?: string | undefined
}

/**
 * The Engine answered with an error status.
 *
 * @internal
 */
export const statusFailure = (operation: Operation, status: number, detail: string): DevnetError.DevnetError =>
  new DevnetError.DevnetError({
    module: "Docker",
    method: operation.method,
    reason: new DevnetError.ContainerFailed({
      phase: operation.phase,
      image: operation.image,
      container: operation.container,
      status,
      logs: [],
      detail
    })
  })

/**
 * The socket did not answer.
 *
 * @internal
 */
export const unreachable = (socket: string, method: string, cause: unknown): DevnetError.DevnetError =>
  new DevnetError.DevnetError({
    module: "Docker",
    method,
    reason: new DevnetError.DockerUnavailable({
      detail: "ping-failed",
      socket,
      tried: [socket],
      hint: "is the Docker daemon running?",
      cause
    })
  })

/**
 * Sending requests to one Engine at one API version.
 *
 * @internal
 */
export interface Engine {
  readonly socket: string
  /** A request whose 2xx body is JSON (or empty), decoded as is; `accept` adds statuses that are not errors. */
  readonly json: <A = unknown>(
    operation: Operation,
    request: HttpClientRequest.HttpClientRequest,
    options?: { readonly accept?: ReadonlyArray<number> | undefined }
  ) => Effect.Effect<{ readonly status: number; readonly body: A }, DevnetError.DevnetError>
  /** A request whose 2xx response is read as a stream by the caller. */
  readonly response: (
    operation: Operation,
    request: HttpClientRequest.HttpClientRequest
  ) => Effect.Effect<HttpClientResponse.HttpClientResponse, DevnetError.DevnetError>
}

const messageOf = (text: string) => {
  try {
    const parsed = JSON.parse(text) as { readonly message?: unknown }
    return typeof parsed.message === "string" ? parsed.message : text.trim()
  } catch {
    return text.trim()
  }
}

/**
 * An Engine over `client`, prefixing every path with `/v<version>` (none before negotiation).
 *
 * @internal
 */
export const makeEngine = (client: HttpClient.HttpClient, socket: string, version: string | undefined): Engine => {
  const prefixed = client.pipe(
    HttpClient.mapRequest(
      HttpClientRequest.prependUrl(version === undefined ? "http://docker" : `http://docker/v${version}`)
    )
  )
  const response = (operation: Operation, request: HttpClientRequest.HttpClientRequest) =>
    prefixed.execute(request).pipe(
      Effect.mapError((cause) => unreachable(socket, operation.method, cause)),
      Effect.flatMap((answer) =>
        answer.status >= 200 && answer.status < 300
          ? Effect.succeed(answer)
          : Effect.flatMap(
            Effect.orElseSucceed(answer.text, () => ""),
            (text) => Effect.fail(statusFailure(operation, answer.status, messageOf(text)))
          )
      )
    )
  return {
    socket,
    response,
    json: (operation, request, options) =>
      prefixed.execute(request).pipe(
        Effect.mapError((cause) => unreachable(socket, operation.method, cause)),
        Effect.flatMap((answer) =>
          Effect.flatMap(Effect.orElseSucceed(answer.text, () => ""), (text) => {
            const ok = (answer.status >= 200 && answer.status < 300) || (options?.accept ?? []).includes(answer.status)
            if (!ok) return Effect.fail(statusFailure(operation, answer.status, messageOf(text)))
            try {
              return Effect.succeed({
                status: answer.status,
                body: (text === "" ? undefined : JSON.parse(text)) as never
              })
            } catch {
              return Effect.succeed({ status: answer.status, body: text as never })
            }
          })
        )
      )
  }
}
