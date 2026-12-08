/**
 * The descriptor the Vitest plugin's global setup provides to workers. It lives with the framework-neutral test
 * host (`src/internal/testing`), which the Playwright integration shares; this path keeps its old import.
 *
 * @stability unstable
 * @since 0.0.1
 */
export {
  /**
   * The descriptor workers receive: the control endpoint and one manifest and log file per slot.
   *
   * @stability unstable
   * @category models
   * @since 0.0.1
   */
  Descriptor
} from "../internal/testing/descriptor.ts"
