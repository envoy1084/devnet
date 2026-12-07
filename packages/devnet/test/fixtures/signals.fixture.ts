// Starts a one-chain devnet through the package root and prints "ready <rpcUrl>", then waits for a signal.
// Arguments: <dataDir> [--no-signals]
import { createDevnet, defineDevnet, ethereum } from "devnet"

const dataDir = process.argv[2]!
const handleSignals = !process.argv.includes("--no-signals")
const devnet = await createDevnet(defineDevnet({ id: "signals", chains: { l1: ethereum() } }), {
  dataDir,
  handleSignals
})
console.log(`ready ${devnet.l1.rpcUrl}`)
// Keeps the process alive until a signal ends it.
setInterval(() => {}, 60_000)
