import { Command } from "effect/cli"

import { releaseCheckCommand } from "./releaseCheck.ts"
import { releaseSmokeCommand } from "./releaseSmoke.ts"
import { stripInternal } from "./stripInternal.ts"

export const release = Command.make("release").pipe(
  Command.withDescription("Prepare the publish build and check packed release tarballs and their published versions"),
  Command.withSubcommands([stripInternal, releaseCheckCommand, releaseSmokeCommand])
)
