import { assert, describe, it } from "@effect/vitest"
import { envEntries, envFile } from "devnet/cli/internal/envFile"
import type * as Devnet from "devnet/effect/Devnet"
import { upperSnake } from "devnet/effect/internal/names"

const manifest: Devnet.Manifest = {
  format: 1,
  devnet: "app",
  fingerprint: "f",
  devnetVersion: "0.0.0",
  anvil: { version: "1.10.1" },
  chains: {
    l1: {
      chainId: 31337,
      family: "ethereum",
      hardfork: "prague",
      rpcUrl: "http://127.0.0.1:8545",
      wsUrl: "ws://127.0.0.1:8545",
      instanceId: "a",
      accounts: [{ address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", privateKey: "0xac09" }],
      modules: { aa: { bundler: { url: "http://127.0.0.1:9000/aa" }, kind: "dev", entryPoints: ["0.7"] } }
    },
    opMainnet: {
      chainId: 10,
      family: "op",
      hardfork: "isthmus",
      rpcUrl: "http://127.0.0.1:8546",
      wsUrl: "ws://127.0.0.1:8546",
      instanceId: "b",
      accounts: [],
      modules: {}
    }
  }
}

describe("env file", () => {
  it("names keys in upper snake case", () => {
    assert.strictEqual(upperSnake("opMainnet"), "OP_MAINNET")
    assert.strictEqual(upperSnake("aa-bundler"), "AA_BUNDLER")
    assert.strictEqual(upperSnake("l1"), "L1")
    assert.strictEqual(upperSnake("_l2_"), "L2")
  })

  it("lists chains, module scalars and dev accounts, under the prefix", () => {
    assert.deepStrictEqual(envEntries(manifest, "VITE_DEVNET_"), [
      ["VITE_DEVNET_L1_RPC_URL", "http://127.0.0.1:8545"],
      ["VITE_DEVNET_L1_WS_URL", "ws://127.0.0.1:8545"],
      ["VITE_DEVNET_L1_CHAIN_ID", "31337"],
      ["VITE_DEVNET_L1_AA_BUNDLER_URL", "http://127.0.0.1:9000/aa"],
      ["VITE_DEVNET_L1_AA_KIND", "dev"],
      ["VITE_DEVNET_OP_MAINNET_RPC_URL", "http://127.0.0.1:8546"],
      ["VITE_DEVNET_OP_MAINNET_WS_URL", "ws://127.0.0.1:8546"],
      ["VITE_DEVNET_OP_MAINNET_CHAIN_ID", "10"],
      ["VITE_DEVNET_ACCOUNT_0_ADDRESS", "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"],
      ["VITE_DEVNET_ACCOUNT_0_PRIVATE_KEY", "0xac09"]
    ])
  })

  it("names a contract by its address, flattens setup data and start values, and skips bookkeeping", () => {
    const usdc = { address: "0x0eb7915C99D8CC98a4c190eE9e181DF8a6fC3cff", label: "USDC", chainId: 31337, abi: "4433" }
    const modules = {
      tokens: {
        setup: {
          data: { USDC: { $contract: usdc }, decimals: { USDC: 6 }, supply: { $bigint: "1000000" } },
          abis: { "4433": [] }
        }
      },
      aa: {
        setup: { data: { installed: { entryPoint07: "installed" } }, abis: {} },
        start: { bundler: "http://127.0.0.1:9000/bundler", kind: "dev" }
      }
    }
    const entries = envEntries({ ...manifest, chains: { l1: { ...manifest.chains.l1!, modules } } })
    assert.deepStrictEqual(entries.filter(([key]) => key.includes("TOKENS") || key.includes("_AA_")), [
      ["DEVNET_L1_TOKENS_USDC", "0x0eb7915C99D8CC98a4c190eE9e181DF8a6fC3cff"],
      ["DEVNET_L1_TOKENS_DECIMALS_USDC", "6"],
      ["DEVNET_L1_TOKENS_SUPPLY", "1000000"],
      ["DEVNET_L1_AA_BUNDLER", "http://127.0.0.1:9000/bundler"],
      ["DEVNET_L1_AA_KIND", "dev"]
    ])
  })

  it("quotes values that need it and starts with a comment", () => {
    const text = envFile({ ...manifest, chains: { l1: { ...manifest.chains.l1!, modules: { m: { label: "a b" } } } } })
    assert.match(text, /^# Written by `devnet up` for "app"/)
    assert.include(text, `DEVNET_L1_M_LABEL="a b"`)
    assert.isTrue(text.endsWith("\n"))
  })
})
