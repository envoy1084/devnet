import { ethereum } from "devnet/effect/internal/chainConfig"
import { defineDevnet } from "devnet/effect/internal/declaration"

export const record = defineDevnet({
  chains: {
    // devnet-expect: is reserved by the devnet handle
    snapshot: ethereum()
  }
})
