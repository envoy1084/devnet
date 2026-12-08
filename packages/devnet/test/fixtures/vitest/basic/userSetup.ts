import type { TestProject } from "vitest/node"

export const setup = (project: TestProject) => project.provide("fixture:user" as never, "kept" as never)
