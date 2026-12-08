import { devnetGlobalSetup } from "devnet/playwright"

import config from "./fixtures/devnet.ts"

export default devnetGlobalSetup(config)
