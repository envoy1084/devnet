import { defineConfig } from "vitest/config"

import { devnet, devnetAliases } from "../shared.ts"

const isolation = process.env.DEVNET_FIXTURE_ISOLATION === "none" ? "none" : undefined
// DEVNET_FIXTURE_SETUP=explicit starts the devnet from a global setup file with setupDevnet instead of the plugin.
const explicit = process.env.DEVNET_FIXTURE_SETUP === "explicit"

export default defineConfig({
  plugins: explicit ? [] : [devnet({ config: "../devnet.ts", slots: 1, isolation })],
  resolve: { alias: devnetAliases },
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: explicit ? ["./globalSetup.ts"] : [],
    // A shared config may run every file's tests concurrently; the plugin must run this project's one at a time.
    sequence: { concurrent: process.env.DEVNET_FIXTURE_CONCURRENT === "1" }
  }
})
