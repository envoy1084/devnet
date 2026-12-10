import { setupDevnet } from "devnet/vitest"

import Fixture from "../devnet.ts"

export const setup = setupDevnet(Fixture, {
  slots: 1,
  isolation: process.env.DEVNET_FIXTURE_ISOLATION === "none" ? "none" : undefined
})
