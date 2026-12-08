import { defineConfig } from "vitest/config"

import { devnetAliases } from "../shared.ts"

export default defineConfig({
  resolve: { alias: devnetAliases },
  test: { include: ["test/**/*.test.ts"], globalSetup: ["./globalSetup.ts"] }
})
