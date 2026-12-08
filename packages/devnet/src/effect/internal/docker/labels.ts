/**
 * The labels on every container, network and volume devnet creates: the process backend's (`devnet.session`,
 * `devnet.owner-pid`, `devnet.source`, `devnet.chain`, `devnet.created`) and Docker's own `devnet.host`,
 * `devnet.ttl` and `devnet.version`, which the sweep reads.
 *
 * @since 0.0.1
 */
import * as Os from "node:os"

import { packageVersion } from "../manifest.ts"
import { session } from "../session.ts"

/**
 * The labels of a resource created now by this session.
 *
 * @internal
 */
export const labelsFor = (input: {
  readonly source: string
  readonly chain?: string | undefined
  readonly ttlSeconds: number
}): Readonly<Record<string, string>> => {
  const current = session()
  return {
    "devnet.session": current.id,
    "devnet.owner-pid": String(current.ownerPid),
    "devnet.source": input.source,
    "devnet.chain": input.chain ?? "",
    "devnet.created": new Date().toISOString(),
    "devnet.host": Os.hostname(),
    "devnet.ttl": String(input.ttlSeconds),
    "devnet.version": packageVersion
  }
}
