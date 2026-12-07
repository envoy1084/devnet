/**
 * @since 0.0.1
 */
import * as Context from "effect/Context"
import * as os from "node:os"

/**
 * Where devnets keep their files: each running devnet gets a fresh `<DataDir>/<identifier>-<random>` directory,
 * removed when it stops.
 *
 * @internal
 */
export const DataDir: Context.Reference<string> = Context.Reference<string>("devnet/Devnet/DataDir", {
  defaultValue: () => `${os.tmpdir()}/devnet`
})
