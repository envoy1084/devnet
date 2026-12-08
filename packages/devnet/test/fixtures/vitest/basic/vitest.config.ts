import { defineConfig } from "vitest/config"

import { devnet, devnetAliases } from "../shared.ts"

export default defineConfig({
  plugins: [devnet({ config: "../devnet.ts", slots: 2 })],
  resolve: { alias: devnetAliases },
  test: { include: ["test/**/*.test.ts"], globalSetup: ["./userSetup.ts"] }
})
