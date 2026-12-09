// vitest.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

// The bundler and paymaster run in the main process; workers reach them over HTTP.
export default defineConfig({
  plugins: [devnet({ config: "./test/devnet.ts" })],
  test: { include: ["test/**/*.test.ts"] }
})
