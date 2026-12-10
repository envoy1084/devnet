import { defineConfig } from "vitest/config"

import { devnet, devnetAliases } from "../shared.ts"

export default defineConfig({
  plugins: [
    devnet({
      config: process.env.DEVNET_FIXTURE_CONFIG ?? "../devnet.ts",
      slots: 1,
      logsDir: process.env.DEVNET_FIXTURE_LOGS
    })
  ],
  resolve: { alias: devnetAliases },
  test: { include: ["test/**/*.test.ts"] }
})
