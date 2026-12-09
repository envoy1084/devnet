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

export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      project("scripts", "scripts"),
      project("devnet", "packages/devnet", {
        // Setup modules write no cache unless a test asks for one (with its own directory).
        test: {
          globalSetup: ["test/setup/strayProcesses.ts"],
          env: { DEVNET_CACHE: "off" },
          // Files share a worker's module graph (about 20% faster): no test mocks modules or stubs globals, and
          // module state in src is keyed by handle; a devnet a file leaks is still caught by the stray-process check.
          isolate: false,
          exclude: [
            ...exclude,
            "test/vitest/**",
            "test/cli/**",
            "test/alto/**",
            "test/rundler/**",
            "test/conformance/**",
            "test/docker/**"
          ]
        }
      }),
      // Tests that spawn whole processes: Vitest projects (each with its own workers and anvils) and the CLI (a Node
      // process per command). One file at a time, in a stage of their own (`pnpm test:processes`), so they never
      // compete with the rest of the suite for cores: on a 4-core CI runner that contention cost them their timeouts.
      only(
        project("devnet-processes", "packages/devnet", {
          test: {
            globalSetup: ["test/setup/strayProcesses.ts"],
            env: { DEVNET_CACHE: "off" },
            fileParallelism: false,
            ...timeouts(60_000)
          }
        }),
        ["test/vitest/**/*.test.ts", "test/cli/**/*.test.ts"]
      ),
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
