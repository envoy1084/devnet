// devnet.config.ts
import { defineDevnet, ethereum } from "devnet"

import { counterModule } from "./src/counterModule.ts"

// The declaration the CLI (`devnet state build`) and the Vitest plugin both read.
export default defineDevnet({ chains: { l1: ethereum() }, modules: [counterModule] })
