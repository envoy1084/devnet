import * as Doctest from "@effect/doctest/Plugin"
import * as path from "node:path"
import { defineConfig } from "vitest/config"

export default defineConfig({
  root: path.resolve(import.meta.dirname, ".."),
  plugins: [Doctest.plugin()],
  resolve: {
    tsconfigPaths: true
  },
  test: {
    passWithNoTests: true,
    include: [],
    includeSource: ["packages/*/src/**/*.ts"]
  }
})
