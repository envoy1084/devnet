/**
 * The descriptor the Vitest plugin's global setup provides to workers. It lives with the framework-neutral test
 * host (`src/internal/testing`), which the Playwright integration shares; this path keeps its old import.
 *
 * @since 0.0.1
 */
export { Descriptor } from "../internal/testing/descriptor.ts"
