import { defineConfig } from "vitest/config"

import { devnet, devnetAliases } from "../shared.ts"

export default defineConfig({
  plugins: [
    devnet({
      config: process.env.DEVNET_FIXTURE_CONFIG ?? "../devnet.ts",
      slots: Number(process.env.DEVNET_FIXTURE_SLOTS ?? 1),
      logsDir: process.env.DEVNET_FIXTURE_LOGS,
      startupTimeout: process.env.DEVNET_FIXTURE_TIMEOUT === undefined
        ? undefined
        : Number(process.env.DEVNET_FIXTURE_TIMEOUT)
    })
  ],
  resolve: { alias: devnetAliases },
  test: { include: ["test/**/*.test.ts"] }
})
