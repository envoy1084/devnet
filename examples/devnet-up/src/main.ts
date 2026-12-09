// src/main.ts
import type { Manifest } from "devnet"
import { readFileSync } from "node:fs"
import { createWalletClient, defineChain, erc20Abi, formatUnits, type Hex, http, parseEther, publicActions } from "viem"
import { privateKeyToAccount } from "viem/accounts"

// #region connect
// `devnet up` writes both files once the devnet is ready, and removes them when it stops.
process.loadEnvFile(".devnet/.env")
const manifest = JSON.parse(readFileSync(".devnet/manifest.json", "utf8")) as Manifest

const rpcUrl = process.env.DEVNET_L1_RPC_URL!
const chain = defineChain({
  id: Number(process.env.DEVNET_L1_CHAIN_ID),
  name: "devnet l1",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [rpcUrl] } }
})
// A dev account's key: it only holds ether on local chains.
const account = privateKeyToAccount(process.env.DEVNET_ACCOUNT_0_PRIVATE_KEY as Hex)
// anvil mines each transaction at once, so poll faster than viem's 4-second default.
const client = createWalletClient({ account, chain, transport: http(rpcUrl), pollingInterval: 100 }).extend(
  publicActions
)
// #endregion

console.log("chains:", Object.keys(manifest.chains).join(", "))

const usdc = process.env.DEVNET_L1_TOKENS_SETUP_DATA_USDC_CONTRACT_ADDRESS as Hex
const decimals = await client.readContract({ address: usdc, abi: erc20Abi, functionName: "decimals" })
const supply = await client.readContract({ address: usdc, abi: erc20Abi, functionName: "totalSupply" })
console.log("USDC:", usdc, "supply", formatUnits(supply, decimals))

const recipient = process.env.DEVNET_ACCOUNT_1_ADDRESS as Hex
const before = await client.getBalance({ address: recipient })
const hash = await client.sendTransaction({ to: recipient, value: parseEther("1") })
const receipt = await client.waitForTransactionReceipt({ hash })
const after = await client.getBalance({ address: recipient })
console.log("sent 1 ETH in block", receipt.blockNumber)

if (after - before !== parseEther("1")) throw new Error(`expected the recipient to gain 1 ETH, got ${after - before}`)
