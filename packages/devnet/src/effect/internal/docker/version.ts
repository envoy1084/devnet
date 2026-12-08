/**
 * Which Engine API version devnet speaks: the server's, at most 1.47 (nothing newer is needed), and never below 1.41
 * (Podman's compat API) or the server's minimum. A pinned version (`apiVersion`, `DOCKER_API_VERSION`) is used as is.
 *
 * @since 0.0.1
 */
import * as Result from "effect/Result"

/**
 * The newest API version devnet uses.
 *
 * @internal
 */
export const clientMax = "1.47"

/**
 * The oldest API version devnet supports.
 *
 * @internal
 */
export const clientMin = "1.41"

const parts = (version: string) => version.split(".").map((part) => Number.parseInt(part, 10))

/**
 * Orders two `major.minor` versions.
 *
 * @internal
 */
export const compare = (a: string, b: string): number => {
  const [aMajor = 0, aMinor = 0] = parts(a)
  const [bMajor = 0, bMinor = 0] = parts(b)
  return aMajor === bMajor ? aMinor - bMinor : aMajor - bMajor
}

/**
 * The version to speak with a server, or why none fits.
 *
 * @internal
 */
export const negotiate = (
  server: { readonly apiVersion: string; readonly minApiVersion: string | undefined },
  pinned: string | undefined
): Result.Result<string, string> => {
  if (pinned !== undefined && pinned !== "") return Result.succeed(pinned)
  const speak = compare(server.apiVersion, clientMax) < 0 ? server.apiVersion : clientMax
  const floor = server.minApiVersion !== undefined && compare(server.minApiVersion, clientMin) > 0
    ? server.minApiVersion
    : clientMin
  return compare(speak, floor) < 0
    ? Result.fail(`the Engine speaks API ${server.apiVersion}; devnet needs ${floor} or newer`)
    : Result.succeed(speak)
}
