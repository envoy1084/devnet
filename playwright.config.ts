import { defineConfig, devices } from "@playwright/test"
import { devnetAppEnv } from "devnet/playwright"

import config from "./packages/devnet/test/playwright/fixtures/devnet.ts"

const port = 5180

export default defineConfig({
  testDir: "packages/devnet/test/playwright",
  testMatch: "*.spec.ts",
  outputDir: "tmp/playwright/results",
  globalSetup: "./packages/devnet/test/playwright/devnet.setup.ts",
  forbidOnly: process.env.CI !== undefined,
  workers: 2,
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "tmp/playwright/report" }],
    ["./packages/devnet/test/playwright/attachmentsReporter.ts"]
  ],
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `pnpm exec vite packages/devnet/test/playwright/fixtures/app --port ${port} --strictPort --host 127.0.0.1`,
    url: `http://127.0.0.1:${port}`,
    env: devnetAppEnv(config, { prefix: "VITE" }),
    reuseExistingServer: process.env.CI === undefined
  }
})
