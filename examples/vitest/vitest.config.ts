// vitest.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

// #region config
export default defineConfig({
  // One devnet per worker, started before the tests and reverted after each one.
  plugins: [devnet({ config: "./test/devnet.ts" })],
  test: { include: ["test/**/*.test.ts"] }
})
// #endregion
