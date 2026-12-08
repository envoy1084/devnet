import { assert, describe, it } from "@effect/vitest"
import * as Binary from "devnet/effect/Binary"
import * as Effect from "effect/Effect"
import { execFileSync } from "node:child_process"

import { liveServices } from "../processes.test-utils.ts"

describe("Rundler binary", () => {
  // The bundlers project's global setup downloaded it (checking its sha256); this resolution hits that cache.
  it.effect("resolves the pinned 0.11.0 release from devnet's download cache", () =>
    Effect.gen(function*() {
      const cached = yield* Binary.resolve(Binary.rundler, { allowDownload: true })
      const help = execFileSync(cached.path, ["--help"], { encoding: "utf8" })

      assert.strictEqual(cached.source, "download")
      assert.include(cached.versionText, "0.11.0")
      assert.include(help, "Usage: rundler")
    }).pipe(Effect.provide(liveServices)))
})
