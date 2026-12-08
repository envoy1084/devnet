import { defineConfig } from "vitest/config"

import { devnet, devnetAliases } from "../shared.ts"

export default defineConfig({
  plugins: [devnet({ config: "../devnet.ts", attach: process.env.DEVNET_FIXTURE_ATTACH ?? ".devnet/manifest.json" })],
  resolve: { alias: devnetAliases },
  test: { include: ["test/**/*.test.ts"], globalSetup: ["./upSetup.ts"] }
})
