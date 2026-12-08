/**
 * First-party services: Postgres, isolated per test through template databases, and Otterscan pointed at a chain.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"

import type * as Container from "../../Container.ts"
import * as DevnetError from "../../DevnetError.ts"
import type * as Docker from "../../Docker.ts"
import type * as Isolation from "../../Isolation.ts"

/**
 * The pinned Postgres image.
 *
 * @internal
 */
export const postgresImage =
  "postgres:17-alpine@sha256:cc4e2396139bef278ab10859a6c70354cdf388d845381a01ca0aadce12f104c0"

/**
 * The pinned Otterscan image; it serves on port 80 and takes its configuration from `OTTERSCAN_CONFIG`.
 *
 * @internal
 */
export const otterscanImage =
  "otterscan/otterscan:v2.11.0@sha256:7636f835fcdfc550c205a78876013d6e54c95846f3566e59cc71bc6136c80cc9"

/**
 * What a Postgres declaration isolates, by container: kept beside the data so stacks can register its participant.
 *
 * @internal
 */
export const postgresDatabases = new WeakMap<Container.Container<any>, { readonly database: string }>()

const identifier = /^[a-z_][a-z0-9_]*$/

/**
 * Checks a database name, which is interpolated into SQL.
 *
 * @internal
 */
export const isDatabaseName = (name: string): boolean => identifier.test(name)

/**
 * An isolation participant for a running Postgres: a snapshot copies the database into a template database, and a
 * revert drops the database and recreates it from that template. Open connections are closed first.
 *
 * @internal
 */
export const postgresParticipant = (
  docker: Docker.Docker["Service"],
  input: {
    readonly identifier: string
    readonly chains: ReadonlyArray<string>
    readonly container: string
    readonly database: string
  }
): Isolation.Participant => {
  const sql = (statement: string) =>
    Effect.flatMap(
      docker.exec(input.container, [
        "psql",
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        statement
      ]),
      (result) =>
        result.exitCode === 0 ? Effect.void : Effect.fail(
          new DevnetError.DevnetError({
            module: "Container",
            method: "postgres",
            reason: new DevnetError.ContainerFailed({
              phase: "exec",
              container: input.container,
              exitCode: result.exitCode,
              logs: result.output,
              detail: "psql failed"
            })
          })
        )
    )
  const disconnect = (database: string) =>
    sql(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${database}' AND pid <> pg_backend_pid()`
    )
  let taken = 0
  return {
    identifier: input.identifier,
    kind: "module",
    chains: input.chains,
    snapshot: Effect.gen(function*() {
      const template = `${input.database}_snapshot_${++taken}`
      yield* disconnect(input.database)
      yield* sql(`CREATE DATABASE ${template} TEMPLATE ${input.database}`)
      return template
    }),
    revert: Effect.fnUntraced(function*(token: unknown) {
      yield* disconnect(input.database)
      yield* sql(`DROP DATABASE IF EXISTS ${input.database}`)
      yield* sql(`CREATE DATABASE ${input.database} TEMPLATE ${String(token)}`)
    })
  }
}
