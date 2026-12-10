import { defineConfig } from "vitest/config"

import { devnet, devnetAliases } from "../shared.ts"

export default defineConfig({
  plugins: [
    devnet({
      config: "../devnet.ts",
      slots: 1,
      isolation: process.env.DEVNET_FIXTURE_ISOLATION === "none" ? "none" : undefined
    })
  ],
  resolve: { alias: devnetAliases },
  test: {
    include: ["test/**/*.test.ts"],
    // A shared config may run every file's tests concurrently; the plugin must run this project's one at a time.
    sequence: { concurrent: process.env.DEVNET_FIXTURE_CONCURRENT === "1" }
  }
})
