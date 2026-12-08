// A tiny dApp on the production wagmi path: the wallet is discovered through EIP-6963 and connected with the
// injected connector; reads go through the sentinel RPC URLs devnetAppEnv gives the dev server.
import {
  connect,
  createConfig,
  getBalance,
  http,
  sendTransaction,
  signMessage,
  waitForTransactionReceipt,
  watchAccount,
  watchChainId,
  watchConnectors
} from "@wagmi/core"
import { defineChain } from "viem"

const env = (import.meta as unknown as { readonly env: Record<string, string> }).env
const chain = (name: string) =>
  defineChain({
    id: Number(env[`VITE_DEVNET_${name.toUpperCase()}_CHAIN_ID`]),
    name,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [env[`VITE_DEVNET_${name.toUpperCase()}_RPC_URL`]!] } }
  })
const l1 = chain("l1")
const l2 = chain("l2")

const config = createConfig({
  chains: [l1, l2],
  transports: { [l1.id]: http(), [l2.id]: http() },
  pollingInterval: 50
})

const output = (id: string, text: string) => {
  document.getElementById(id)!.textContent = text
}
const describe = (error: unknown) => {
  const found = error as {
    readonly code?: number
    readonly cause?: { readonly code?: number }
    readonly shortMessage?: string
  }
  return `${found.code ?? found.cause?.code ?? "?"}: ${found.shortMessage ?? String(error)}`
}
const run = (id: string, action: () => Promise<void>) =>
  document.getElementById(id)!.addEventListener("click", () => {
    output("error", "")
    action().catch((error: unknown) => output("error", describe(error)))
  })

const announced: Array<string> = []
window.addEventListener("eip6963:announceProvider", (event) => {
  announced.push((event as CustomEvent<{ readonly info: { readonly name: string } }>).detail.info.name)
  output("providers", announced.join(", "))
})
window.dispatchEvent(new Event("eip6963:requestProvider"))
output("window-ethereum", "ethereum" in window ? "present" : "absent")

const devnetConnector = () => config.connectors.find((connector) => connector.id === "local.devnet.wallet")
output("connectors", config.connectors.map((connector) => connector.name).join(", "))
watchConnectors(config, {
  onChange: (connectors) => output("connectors", connectors.map((connector) => connector.name).join(", "))
})
watchAccount(config, { onChange: (account) => output("account", account.address ?? "") })
watchChainId(config, { onChange: (chainId) => output("chain-id", String(chainId)) })
output("chain-id", String(config.state.chainId))

run("connect", async () => {
  const connector = devnetConnector()
  if (connector === undefined) throw new Error("the devnet wallet was not discovered")
  await connect(config, { connector })
})
run("send", async () => {
  const account = config.state.current === null ? undefined : config.state.connections.get(config.state.current)
  const to = account?.accounts[0]
  if (to === undefined) throw new Error("not connected")
  output("tx-status", "pending")
  const hash = await sendTransaction(config, { to, value: BigInt(1) })
  const receipt = await waitForTransactionReceipt(config, { hash })
  output("tx-status", `mined: ${receipt.status}`)
})
run("sign", async () => {
  output("signature", await signMessage(config, { message: "hello" }))
})
run("read", async () => {
  const address = new URLSearchParams(location.search).get("address") ?? document.getElementById("account")!.textContent
  const balance = await getBalance(config, { address: address as `0x${string}`, chainId: l1.id })
  output("balance", balance.value.toString())
})
run("show-time", async () => output("now", String(Math.floor(Date.now() / 1000))))
run("start-timer", async () => {
  setTimeout(() => output("timer", "fired"), 24 * 60 * 60 * 1000)
  output("timer", "started")
})
