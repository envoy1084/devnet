import * as path from "node:path"
import { defineConfig, mergeConfig, type ViteUserConfig } from "vitest/config"

export const exclude = [
  "**/.*/**",
  "**/node_modules/**",
  "**/dist/**",
  "**/coverage/**",
  "**/test/fixtures/**",
  "**/*.d.ts",
  "**/*.config.*",
  "**/vitest.*"
]

// GitHub's hosted runners are several times slower than a development machine, so CI waits longer before calling
// a test hung. Locally Vitest's defaults (5 s a test, 10 s a hook) apply.
const ci = process.env["CI"] === "true"
const timeouts = (test: number) => (ci ? { testTimeout: test, hookTimeout: test } : {})

const shared: ViteUserConfig = {
  server: { watch: { ignored: exclude } },
  resolve: { tsconfigPaths: true },
  test: {
    exclude,
    passWithNoTests: true,
    ...timeouts(20_000),
    setupFiles: [path.join(import.meta.dirname, "vitest.setup.ts")],
    include: ["test/**/*.test.{ts,tsx}"]
  }
}

const project = (name: string, directory: string, config: ViteUserConfig = {}) =>
  mergeConfig(shared, mergeConfig({ root: directory, test: { name } }, config))

// `mergeConfig` concatenates arrays: a project that runs a subset of the shared include replaces it afterwards.
const only = (config: ViteUserConfig, include: Array<string>): ViteUserConfig => ({
  ...config,
  test: { ...config.test, include }
})

// Sharing a worker's module graph saves repeated imports. The stray-process check still catches leaked nodes.
const core = {
  globalSetup: ["test/setup/strayProcesses.ts"],
  env: { DEVNET_CACHE: "off" },
  isolate: false
}

const processes = {
  globalSetup: ["test/setup/strayProcesses.ts"],
  env: { DEVNET_CACHE: "off" },
  fileParallelism: false,
  ...timeouts(60_000)
}

export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      project("scripts", "scripts"),
      project("devnet", "packages/devnet", {
        test: {
          ...core,
          exclude: [
            ...exclude,
            "test/effect/bundler/**",
            "test/vitest/**",
            "test/cli/**",
            "test/alto/**",
            "test/rundler/**",
            "test/conformance/**",
            "test/docker/**"
          ]
        }
      }),
      only(project("dev-bundler", "packages/devnet", { test: core }), ["test/effect/bundler/**/*.test.{ts,tsx}"]),
      // Each file starts whole Vitest projects or CLI processes. Keep one file at a time on each runner.
      only(project("devnet-processes", "packages/devnet", { test: processes }), ["test/vitest/**/*.test.ts"]),
      only(project("devnet-cli", "packages/devnet", { test: processes }), ["test/cli/**/*.test.ts"]),
      // Alto and Rundler: real bundler processes, CPU-heavy in safe mode. Rundler is downloaded once before the tests.
      only(
        project("bundlers", "packages/devnet", {
          test: {
            globalSetup: ["test/setup/strayProcesses.ts", "test/setup/rundlerBinary.ts"],
            env: { DEVNET_CACHE: "off" },
            fileParallelism: false
          }
        }),
        ["test/alto/**/*.test.ts", "test/rundler/**/*.test.ts", "test/conformance/**/*.test.ts"]
      ),
      // A real Docker Engine (the Linux CI job, or Docker on your machine): containers, stacks, compose. Never part of
      // `pnpm check`, which stays green without Docker.
      only(
        project("devnet-docker", "packages/devnet", {
          test: { globalSetup: ["test/setup/strayProcesses.ts"], env: { DEVNET_CACHE: "off" }, fileParallelism: false }
        }),
        ["test/docker/**/*.test.ts"]
      )
    ]
  }
})
