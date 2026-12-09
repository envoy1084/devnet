// e2e/devnet.setup.ts
import { devnetGlobalSetup } from "devnet/playwright"

import config from "../devnet.config.ts"

// One devnet per Playwright worker, started before the tests.
export default devnetGlobalSetup(config)
