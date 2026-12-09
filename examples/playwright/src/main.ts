// src/main.ts
import {
  connect,
  createConfig,
  getConnection,
  http,
  sendTransaction,
  waitForTransactionReceipt,
  watchConnection
} from "@wagmi/core"
import { defineChain, parseEther } from "viem"

const recipient = "0x000000000000000000000000000000000000dEaD"

// #region config
// devnetAppEnv gives the dev server these variables; Playwright routes the RPC URL to the test's devnet.
const l1 = defineChain({
  id: Number(import.meta.env.VITE_DEVNET_L1_CHAIN_ID),
  name: "devnet l1",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [import.meta.env.VITE_DEVNET_L1_RPC_URL] } }
})

// No connectors listed: wagmi discovers wallets through EIP-6963 and makes an injected connector for each.
const config = createConfig({ chains: [l1], transports: { [l1.id]: http() }, pollingInterval: 100 })
// #endregion

const output = (id: string, text: string) => {
  document.getElementById(id)!.textContent = text
}
const onClick = (id: string, action: () => Promise<void>) =>
  document.getElementById(id)!.addEventListener("click", () => {
    output("error", "")
    action().catch((error: unknown) => output("error", error instanceof Error ? error.message : String(error)))
  })

watchConnection(config, { onChange: (connection) => output("account", connection.address ?? "") })

onClick("connect", async () => {
  const wallet = config.connectors.find((connector) => connector.name === "Devnet")
  if (wallet === undefined) throw new Error("no wallet found")
  await connect(config, { connector: wallet })
})

onClick("send", async () => {
  if (getConnection(config).address === undefined) throw new Error("not connected")
  output("status", "pending")
  const hash = await sendTransaction(config, { to: recipient, value: parseEther("0.01") })
  const receipt = await waitForTransactionReceipt(config, { hash })
  output("status", `mined: ${receipt.status}`)
})
