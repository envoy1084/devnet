import { defineConfig } from "vitest/config"

import { devnet, devnetAliases } from "../shared.ts"

export default defineConfig({
  plugins: [devnet({ config: "../devnet.ts", slots: 1 })],
  resolve: { alias: devnetAliases },
  // Reuse the worker across all three files so only devnet restores their chain state.
  test: { isolate: false, include: ["test/**/*.test.ts"] }
})
