/**
 * Loaded into the Alto process with `node --import <this file> alto.js`: patches Alto's files in memory as they load
 * (nothing in `node_modules` changes), and gives the patched code devnet's settings. Only Node's own modules and the
 * patch data are imported here, since this runs before Alto.
 *
 * Settings, from the environment devnet starts Alto with:
 * - `DEVNET_ALTO_ROOT`: the package's real path (pnpm links packages; Node loads them by real path);
 * - `DEVNET_ALTO_TIME_SOURCE`: `chain` makes validation read the latest block's timestamp instead of the wall clock;
 * - `DEVNET_ALTO_FULL_RESET`: `1` makes `debug_bundler_clearState` also clear the receipt cache;
 * - `DEVNET_ALTO_HOST`: the address the RPC server binds.
 *
 * @since 0.0.1
 */
import * as Crypto from "node:crypto"
import { registerHooks } from "node:module"
import { pathToFileURL } from "node:url"

import { altoPatches, altoVersion } from "./patches.ts"

interface Client {
  readonly getBlock: (parameters: { readonly blockTag: "latest" }) => Promise<{ readonly timestamp: bigint }>
}

const root = process.env.DEVNET_ALTO_ROOT
if (root === undefined) throw new Error("devnet: DEVNET_ALTO_ROOT is not set for the Alto hooks")
const chainTime = process.env.DEVNET_ALTO_TIME_SOURCE === "chain"
let last: number | undefined
;(globalThis as Record<string, unknown>).__devnetAlto = {
  now: async (client: Client): Promise<number> => {
    if (!chainTime) return Date.now() / 1000
    last = Number((await client.getBlock({ blockTag: "latest" })).timestamp)
    return last
  },
  lastNow: (): number | undefined => (chainTime ? last : undefined),
  fullReset: process.env.DEVNET_ALTO_FULL_RESET === "1",
  host: process.env.DEVNET_ALTO_HOST,
  // devnet starts Alto on port 0 and reads the bound address from this line (its sidecars' listening format).
  listening: (port: number) =>
    void process.stdout.write(`devnet: alto listening on ${process.env.DEVNET_ALTO_HOST ?? "0.0.0.0"}:${port}\n`)
}

const sha256 = (text: string) => Crypto.createHash("sha256").update(text).digest("hex")
const base = pathToFileURL(root.endsWith("/") ? root : `${root}/`)
const byUrl = new Map(altoPatches.map((patch) => [new URL(patch.file, base).href, patch]))

const fail = (file: string, detail: string): never => {
  throw new Error(`devnet: cannot patch @pimlico/alto@${altoVersion} ${file}: ${detail}`)
}

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context)
    const patch = byUrl.get(url)
    if (patch === undefined) return loaded
    const source = typeof loaded.source === "string"
      ? loaded.source
      : new TextDecoder().decode(loaded.source as Uint8Array)
    if (sha256(source) !== patch.before) fail(patch.file, "the installed file differs from the pinned one")
    let patched = source
    for (const hunk of patch.hunks) {
      if (patched.split(hunk.find).length !== 2) fail(patch.file, `a ${hunk.patch} hunk does not match exactly once`)
      patched = patched.replace(hunk.find, () => hunk.replace)
    }
    if (sha256(patched) !== patch.after) fail(patch.file, "the patched file differs from the pinned result")
    return { ...loaded, source: patched }
  }
})
