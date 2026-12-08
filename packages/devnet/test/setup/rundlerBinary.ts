// Downloads the pinned Rundler once, before the bundler tests start, so no test waits on the network: the tests resolve
// it from the cache with downloads off.
import * as Binary from "devnet/effect/Binary"
import * as Effect from "effect/Effect"

import { liveServices } from "../processes.test-utils.ts"

export const setup = () =>
  Effect.runPromise(
    Binary.resolve(Binary.rundler, { allowDownload: true }).pipe(Effect.provide(liveServices), Effect.asVoid)
  )
