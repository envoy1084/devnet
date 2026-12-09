// playwright.config.ts
import { defineConfig, devices } from "@playwright/test"
import { devnetAppEnv } from "devnet/playwright"

import config from "./devnet.config.ts"

const url = "http://127.0.0.1:5190"

// #region config
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/devnet.setup.ts",
  forbidOnly: process.env.CI !== undefined,
  use: { baseURL: url },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "pnpm exec vite --port 5190 --strictPort --host 127.0.0.1",
    url,
    // VITE_DEVNET_L1_RPC_URL and VITE_DEVNET_L1_CHAIN_ID, the same for every worker.
    env: devnetAppEnv(config, { prefix: "VITE" }),
    reuseExistingServer: process.env.CI === undefined
  }
})
// #endregion
