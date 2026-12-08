import { devnetTest } from "devnet/playwright"

import config from "./fixtures/devnet.ts"

export const test = devnetTest(config)
export { expect } from "@playwright/test"
