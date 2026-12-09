// test/devnet.ts
import { defineDevnet, ethereum } from "devnet"

// The plugin starts this declaration once per worker; tests import it for their fixtures' types.
export default defineDevnet({ chains: { l1: ethereum() } })
