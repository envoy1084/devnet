import * as path from "node:path"
import { defineConfig, mergeConfig, type ViteUserConfig } from "vitest/config"

const root = path.resolve(import.meta.dirname, "..")

const exclude = [
  "**/node_modules/**",
  "**/dist/**",
  "**/typetest/**",
  "**/coverage/**",
  "**/*.d.ts"
]

const shared: ViteUserConfig = {
  resolve: {
    tsconfigPaths: true
  },
  test: {
    exclude,
    passWithNoTests: true,
    setupFiles: [path.join(import.meta.dirname, "vitest.setup.ts")],
    include: ["test/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["html", "text-summary"],
      reportsDirectory: "coverage",
      exclude
    }
  }
}

const project = (name: string, directory: string) =>
  mergeConfig(shared, { root: path.join(root, directory), test: { name } })

export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      project("devnet", "packages/devnet"),
      project("codegen", "tools/codegen"),
      project("oxc", "tools/oxc")
    ]
  }
})
