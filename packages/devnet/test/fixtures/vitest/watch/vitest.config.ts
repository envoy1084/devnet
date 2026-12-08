import { defineConfig } from "vitest/config"

import { devnet, devnetAliases } from "../shared.ts"

export default defineConfig({
  plugins: [devnet({ config: process.env.DEVNET_FIXTURE_DECLARATION!, slots: 1 })],
  resolve: { alias: devnetAliases },
  test: { include: ["test/**/*.test.ts"] }
})
