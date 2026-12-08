import type * as PluginModule from "devnet/vitest/plugin"
import * as Path from "node:path"

const src = Path.join(import.meta.dirname, "..", "..", "..", "src")

// Fixture projects resolve `devnet/*` to the package sources, as the repository's own tests do.
export const devnetAliases = [
  { find: /^devnet$/, replacement: Path.join(src, "index.ts") },
  { find: /^devnet\/(effect|viem|vitest)$/, replacement: Path.join(src, "$1", "index.ts") },
  { find: /^devnet\/(.*)$/, replacement: Path.join(src, "$1.ts") }
]

// Loaded by path: a config file is bundled without the repository's path mapping.
export const { devnet } = (await import(Path.join(src, "vitest", "plugin.ts"))) as typeof PluginModule
