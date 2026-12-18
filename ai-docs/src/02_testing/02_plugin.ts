/**
 * @title Adding the plugin to Vitest
 *
 * If you already have a Vitest config, add the plugin to the project that runs your
 * integration tests. The path is relative to the Vitest root.
 */
// 02_plugin.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [devnet({ config: "./01_declaration.ts" })]
})
