// vitest.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [devnet({ config: "./test/devnet.ts" })],
  test: { include: ["test/**/*.test.ts"] }
})
