/**
 * The chain engines other than anvil that run in containers: the real Tempo node and Arbitrum Nitro in dev mode.
 * Each has a fixed chain id, dev keys, and no anvil cheats or snapshots.
 *
 * @since 0.0.1
 */
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { type Address, createWalletClient, defineChain, type Hex, http, parseEther, publicActions } from "viem"
import { mnemonicToAccount, privateKeyToAccount } from "viem/accounts"

import * as DevnetError from "../../DevnetError.ts"

/**
 * What devnet knows about an engine.
 *
 * @internal
 */
export interface Engine {
  readonly name: "tempo-node" | "nitro"
  readonly chainId: number
  /** The hardfork flag clients gate features on, such as `"tempo:T15"`. */
  readonly hardfork: string
  /** The container port its JSON-RPC server listens on. */
  readonly port: number
  readonly entrypoint: ReadonlyArray<string> | undefined
  readonly tmpfs: Readonly<Record<string, string>> | undefined
  /** The funded dev keys, in the order of the chain's accounts. */
  readonly keys: ReadonlyArray<Hex>
}

const anvilMnemonic = "test test test test test test test test test test test junk"

let mnemonicKeys: ReadonlyArray<Hex> | undefined

// Derived on first use: PBKDF2 and BIP-32 for ten keys take about 100 ms, which every process that imports devnet
// would pay at import time, though only a Tempo node needs them.
const anvilKeys = (): ReadonlyArray<Hex> =>
  mnemonicKeys ??= Array.from({ length: 10 }, (_, addressIndex) => {
    const key = mnemonicToAccount(anvilMnemonic, { addressIndex }).getHdKey().privateKey!
    return `0x${Buffer.from(key).toString("hex")}` as Hex
  })

/**
 * Arguments of the real Tempo node in dev mode, as `tempo localnet` runs it: a datadir on tmpfs, discovery off, and
 * the faucet on the fee tokens with anvil's first key.
 *
 * @internal
 */
export const tempoNodeArgs = (options: {
  readonly blockTime: Duration.Input
  readonly faucet: boolean
}): ReadonlyArray<string> => [
  "node",
  "--dev",
  "--dev.block-time",
  `${Duration.toMillis(Duration.fromInputUnsafe(options.blockTime))}ms`,
  "--datadir",
  "/data",
  "--http",
  "--http.addr",
  "0.0.0.0",
  "--http.port",
  "8545",
  "--http.api",
  "all",
  "--http.corsdomain",
  "*",
  "--tempo.bootnodes-endpoint",
  "none",
  "--disable-discovery",
  "--no-persist-peers",
  "--builder.gaslimit",
  "3000000000",
  ...(options.faucet
    ? [
      "--faucet.enabled",
      "--faucet.private-key",
      anvilKeys()[0]!,
      "--faucet.amount",
      "1000000000000000",
      "--faucet.node-address",
      "http://127.0.0.1:8545",
      "--faucet.address",
      "0x20c0000000000000000000000000000000000000",
      "0x20c0000000000000000000000000000000000001",
      "0x20c0000000000000000000000000000000000002",
      "0x20c0000000000000000000000000000000000003",
      "0x20c0000000000000000000006a37DA5C996874BE"
    ]
    : [])
]

/**
 * Arguments of Nitro in dev mode, as `nitro-devnode` runs it.
 *
 * @internal
 */
export const nitroArgs: ReadonlyArray<string> = [
  "--dev",
  "--http.addr",
  "0.0.0.0",
  "--http.api=net,web3,eth,debug",
  "--http.vhosts=*",
  "--http.corsdomain=*"
]

/**
 * Nitro's dev key, funded with 1000 ETH at genesis (published in the Arbitrum docs and `nitro-devnode`).
 */
const nitroDevKey: Hex = "0xb6b15c8cb491557369f3c7d2c287b053eb229daa9c22138887752191c9520659"

/**
 * The engines by name.
 *
 * @internal
 */
export const engines: Readonly<Record<Engine["name"], Engine>> = {
  "tempo-node": {
    name: "tempo-node",
    chainId: 1337,
    hardfork: "tempo:T15",
    port: 8545,
    entrypoint: ["tempo"],
    // The datadir dies with the container.
    tmpfs: { "/data": "rw" },
    get keys() {
      return anvilKeys()
    }
  },
  nitro: {
    name: "nitro",
    chainId: 412346,
    hardfork: "nitro",
    port: 8547,
    entrypoint: undefined,
    tmpfs: undefined,
    keys: [nitroDevKey]
  }
}

// The keyless CREATE2 deployer every EVM toolchain expects at 0x4e59…956c: a presigned, chain-id-free transaction.
const create2Deployer: Address = "0x3fab184622dc19b6109349b94811493bf2a45362"
const create2Factory: Address = "0x4e59b44847b379578588920ca78fbf26c0b4956c"
const create2Transaction: Hex =
  "0xf8a58085174876e800830186a08080b853604580600e600039806000f350fe7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf31ba02222222222222222222222222222222222222222222222222222222222222222a02222222222222222222222222222222222222222222222222222222222222222"

/**
 * Prepares a fresh Nitro dev chain as `nitro-devnode` does: the dev key becomes a chain owner (`ArbDebug`), the L1
 * price per unit is set to 0 (`ArbOwner`), and the CREATE2 factory is deployed.
 *
 * @internal
 */
export const initNitro = (chain: string, rpcUrl: string): Effect.Effect<void, DevnetError.DevnetError> =>
  Effect.tryPromise({
    try: async () => {
      const client = createWalletClient({
        account: privateKeyToAccount(nitroDevKey),
        chain: defineChain({
          id: engines.nitro.chainId,
          name: "nitro dev",
          nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
          rpcUrls: { default: { http: [rpcUrl] } }
        }),
        transport: http(rpcUrl, { retryCount: 0, maxResponseBodySize: false })
      }).extend(publicActions)
      const confirm = async (hash: Hex) => {
        const receipt = await client.waitForTransactionReceipt({ hash, pollingInterval: 100 })
        if (receipt.status !== "success") throw new Error(`transaction ${hash} reverted`)
      }
      // becomeChainOwner()
      await confirm(
        await client.sendTransaction({ to: "0x00000000000000000000000000000000000000ff", data: "0x0e5bbc11" })
      )
      // setL1PricePerUnit(0)
      await confirm(
        await client.sendTransaction({
          to: "0x0000000000000000000000000000000000000070",
          data: `0x2b352fae${"0".repeat(64)}`
        })
      )
      if ((await client.getCode({ address: create2Factory })) === undefined) {
        await confirm(await client.sendTransaction({ to: create2Deployer, value: parseEther("1") }))
        await confirm(await client.sendRawTransaction({ serializedTransaction: create2Transaction }))
      }
    },
    catch: (cause) =>
      new DevnetError.DevnetError({
        module: "Container",
        method: "nitroDevnode",
        chain,
        reason: new DevnetError.ReadinessFailed({
          process: "nitro",
          check: "init",
          description: cause instanceof Error ? cause.message : String(cause)
        })
      })
  })
