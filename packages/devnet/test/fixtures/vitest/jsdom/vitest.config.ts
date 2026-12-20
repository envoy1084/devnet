import { defineConfig } from "vitest/config"

import { devnet, devnetAliases } from "../shared.ts"

export default defineConfig({
  plugins: [devnet({ config: "./devnet.ts", slots: 1 })],
  resolve: { alias: devnetAliases },
  // The cache keys a transform by the module, not by the plugin's code, so a cached run would hide a change to it.
  test: { include: ["test/**/*.test.ts"], environment: "jsdom", fsModuleCache: false }
})
