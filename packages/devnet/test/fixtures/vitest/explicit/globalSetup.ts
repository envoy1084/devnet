import { setupDevnet } from "devnet/vitest"

import Fixture from "../devnet.ts"

export const setup = setupDevnet(Fixture, { slots: 1 })
