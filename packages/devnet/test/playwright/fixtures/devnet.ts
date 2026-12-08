import { defineDevnet, ethereum } from "devnet"

// The declaration the Playwright specs run against: two chains, so chain switching has somewhere to go.
export default defineDevnet({ id: "playwright", chains: { l1: ethereum(), l2: ethereum() } })
