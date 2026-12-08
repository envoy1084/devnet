import { Console, Effect, Path } from "effect"
import { Command } from "effect/cli"
import { pathToFileURL } from "node:url"

import type * as Images from "../../packages/devnet/src/effect/internal/docker/images.ts"
import type * as TestImages from "../../packages/devnet/test/docker/images.ts"

// Both files have no imports, so they load as they are.
const load = <A>(path: string) => Effect.promise(() => import(pathToFileURL(path).href) as Promise<A>)

/** The images the Docker suite needs, devnet's own then the tests', each once, from the devnet package under `root`. */
export const images = Effect.fnUntraced(function*(root: string) {
  const path = yield* Path.Path
  const { pinned } = yield* load<typeof Images>(path.join(root, "packages/devnet/src/effect/internal/docker/images.ts"))
  const { testImages } = yield* load<typeof TestImages>(path.join(root, "packages/devnet/test/docker/images.ts"))
  return [...new Set([...pinned, ...Object.values(testImages)])]
})

export const dockerImages = Command.make(
  "docker-images",
  {},
  () => Effect.flatMap(images(process.cwd()), (list) => Console.log(list.join("\n")))
).pipe(Command.withDescription("Print every image the Docker suite pulls, pinned by digest, one per line"))
