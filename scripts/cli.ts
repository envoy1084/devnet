import { Command } from "effect/cli"

import { aiDocs } from "./commands/aiDocs.ts"
import { anvilFlags } from "./commands/anvilFlags.ts"
import { bench } from "./commands/bench.ts"
import { bundlerSpec } from "./commands/bundlerSpec.ts"
import { bytecode } from "./commands/bytecode.ts"
import { ciBudget } from "./commands/ciBudget.ts"
import { circular } from "./commands/circular.ts"
import { clean } from "./commands/clean.ts"
import { distTypes } from "./commands/distTypes.ts"
import { dockerImages } from "./commands/dockerImages.ts"
import { docsReference } from "./commands/docsReference.ts"
import { docsSnippets } from "./commands/docsSnippets.ts"
import { lint } from "./commands/lint.ts"
import { opGenesis } from "./commands/opGenesis.ts"
import { packCheck } from "./commands/packCheck.ts"
import { release } from "./commands/release.ts"
import { stress } from "./commands/stress.ts"
import { typeperf } from "./commands/typeperf.ts"

/** `node scripts/bin.ts <command>`: the repository's tooling, run from the repository root. */
export const cli = Command.make("scripts").pipe(
  Command.withDescription("Repository tooling for devnet, run from the repository root"),
  Command.withSubcommands([
    aiDocs,
    anvilFlags,
    bench,
    bundlerSpec,
    bytecode,
    ciBudget,
    circular,
    clean,
    dockerImages,
    docsReference,
    docsSnippets,
    lint,
    distTypes,
    opGenesis,
    packCheck,
    release,
    stress,
    typeperf
  ])
)
