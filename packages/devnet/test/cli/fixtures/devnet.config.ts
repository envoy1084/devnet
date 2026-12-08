import { defineDevnet, ethereum } from "devnet"

export default defineDevnet({ id: "cli", chains: { l1: ethereum(), opChain: ethereum({ chainId: 4242 }) } })

export const notADevnet = { chains: {} }
