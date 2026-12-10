import { defineConfig } from "vitest/config"

import { devnet, devnetAliases } from "../shared.ts"

export default defineConfig({
  plugins: [devnet({ config: "../devnet.ts", slots: 2, logsDir: process.env.DEVNET_FIXTURE_LOGS })],
  resolve: { alias: devnetAliases },
  test: { include: ["test/**/*.test.ts"], globalSetup: ["./userSetup.ts"] }
})
