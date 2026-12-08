import { assert, describe, it } from "@effect/vitest"
import * as Anvil from "devnet/effect/Anvil"
import * as Family from "devnet/effect/Family"
import { anvilFlags } from "devnet/effect/internal/anvilFlags"
import * as Redaction from "devnet/effect/Redaction"
import * as Source from "devnet/effect/Source"
import * as Units from "devnet/effect/Units"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"

import { config, releaseCapabilities, sourceBuildCapabilities } from "../anvil.test-utils.ts"

const address = "0x00000000000000000000000000000000000000aa"

const build = (overrides: Partial<Anvil.Config> = {}, capabilities = releaseCapabilities) =>
  Anvil.toArgs(config(overrides), capabilities)

// The arguments as text, with Redacted values shown as <redacted>.
const argv = (overrides: Partial<Anvil.Config> = {}, capabilities = releaseCapabilities) =>
  Result.getOrThrow(build(overrides, capabilities)).args.map((arg) => Redacted.isRedacted(arg) ? "<redacted>" : arg)

// The InvalidConfig path, or the reason's tag, a config fails with.
const rejection = (overrides: Partial<Anvil.Config>, capabilities = releaseCapabilities) => {
  const result = build(overrides, capabilities)
  assert.isTrue(Result.isFailure(result), "expected a failure")
  if (Result.isSuccess(result)) return ""
  const reason = result.failure.reason
  return reason._tag === "InvalidConfig" ? `${reason.path}: ${reason.description}` : reason._tag
}

// Flag tokens, with counted short flags (`-vvv`) as their short form.
const flagsOf = (args: ReadonlyArray<string>) =>
  args.filter((arg) => arg.startsWith("-")).map((arg) => /^-(\w)\1+$/.test(arg) ? arg.slice(0, 2) : arg)

// Options that set every field of a group, used by the golden cases and the coverage check.
const everyOption: ReadonlyArray<readonly [string, Partial<Anvil.Config>]> = [
  ["server", {
    options: {
      server: {
        port: 8545,
        host: ["127.0.0.1", "::1"],
        cors: { allowOrigin: "https://app.test" },
        ipc: "/tmp/devnet/anvil.ipc",
        cachePath: "/tmp/devnet/cache",
        threads: 2,
        profile: "ci"
      }
    }
  }],
  ["server without cors", { options: { server: { cors: "disabled", ipc: true } } }],
  ["accounts", {
    options: {
      accounts: {
        count: 3,
        balance: Units.Ether(BigInt(500)),
        mnemonic: { phrase: Redacted.make("test test test test test test test test test test test junk") },
        derivationPath: "m/44'/60'/0'/0/",
        fund: { [address]: Units.Ether(BigInt(7)) },
        autoImpersonate: true
      }
    }
  }],
  ["random mnemonic", { options: { accounts: { mnemonic: { random: 24 } } } }],
  ["seeded mnemonic", { options: { accounts: { mnemonic: { seed: BigInt(42) } } } }],
  ["chain", { source: Source.empty({ number: BigInt(5) }), options: { chain: { slotsInAnEpoch: 8 } } }],
  ["genesis", { source: Source.genesis({ path: "/tmp/devnet/genesis.json" }) }],
  ["interval mining", {
    options: {
      mining: { mode: "interval", blockTime: Units.Seconds(2), mixed: true, order: "fifo", maxTransactions: 10 }
    }
  }],
  ["manual mining", { options: { mining: { mode: "manual" } } }],
  ["fork", {
    chainId: undefined,
    source: Source.fork({
      url: ["https://rpc.example.com/v2/KEY0123456789", "https://backup.example.com"],
      blockNumber: BigInt(100),
      chainId: 1,
      headers: { Authorization: "Bearer t0k3n" },
      timeout: Units.Millis(1000),
      retries: 2,
      retryBackoff: Units.Millis(50),
      rateLimit: 100,
      noStorageCaching: true,
      stateByNumber: true,
      noNodeInfo: true,
      noBal: true
    })
  }],
  ["fork after a transaction", {
    chainId: undefined,
    source: Source.fork({ url: "http://127.0.0.1:1", transactionHash: `0x${"11".repeat(32)}`, rateLimit: "disabled" })
  }],
  ["state", {
    options: {
      state: {
        load: "/tmp/devnet/in.json",
        dump: "/tmp/devnet/out.json",
        interval: Units.Seconds(30),
        preserveHistorical: true,
        pruneHistory: 4,
        transactionBlockKeeper: 64
      }
    }
  }],
  ["state path", { options: { state: { path: "/tmp/devnet/state.json", maxPersistedStates: 8 } } }],
  ["evm", {
    options: {
      evm: {
        gasLimit: BigInt(60_000_000),
        txGasLimit: true,
        gasPrice: Units.Wei(BigInt(1)),
        baseFee: Units.Wei(BigInt(7)),
        disableMinPriorityFee: true,
        codeSizeLimit: 100_000,
        memoryLimit: BigInt(1_000_000),
        stepsTracing: true,
        disableCreate2Deployer: true,
        disablePoolBalanceChecks: true
      }
    }
  }],
  ["evm limits disabled", { options: { evm: { gasLimit: "disabled", codeSizeLimit: "disabled" } } }],
  ["tempo", {
    family: Family.tempo,
    hardfork: "T13",
    options: {
      tempo: {
        feePayer: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
        epochLength: 100,
        consensusSeed: `0x${"ab".repeat(32)}`
      }
    }
  }],
  ["base", { family: Family.base, options: { base: { activationAdmin: address } } }],
  ["celo", { family: Family.celo }],
  ["logging", {
    options: {
      server: { port: 8545 },
      logging: { verbosity: 3, quiet: true, color: "always", printTraces: true, disableConsoleLog: true }
    }
  }],
  ["json logs", { options: { server: { port: 8545 }, logging: { format: "json" } } }],
  ["markdown logs", { options: { server: { port: 8545 }, logging: { format: "markdown" } } }]
]

describe("Anvil.toArgs", () => {
  it("emits devnet's defaults for a fresh Ethereum chain, in table order", () => {
    assert.deepStrictEqual(argv(), [
      "--port",
      "0",
      "--host",
      "127.0.0.1",
      "--no-request-size-limit",
      "--config-out",
      "/tmp/devnet/l1/anvil.json",
      "--threads",
      "1",
      "--chain-id",
      "31337",
      "--hardfork",
      "ethereum:bpo2",
      "--timestamp",
      "1767225600",
      "--transaction-coalescing-window",
      "20",
      "--block-base-fee-per-gas",
      "0",
      "--color",
      "never"
    ])
    assert.deepStrictEqual(Result.getOrThrow(build()).port, { _tag: "Discover" })
  })

  it("is deterministic", () => {
    assert.deepStrictEqual(argv(everyOption[0]![1]), argv(everyOption[0]![1]))
  })

  it("sets each family's network and keeps anvil's fee model on Tempo", () => {
    assert.includeMembers(argv({ family: Family.opStack }), ["--network", "optimism", "optimism:karst"])
    assert.includeMembers(argv({ family: Family.base }), ["--network", "base", "base:denim"])
    assert.includeMembers(argv({ family: Family.monad }), ["--network", "monad", "monad:monadten"])
    assert.include(argv({ family: Family.celo }), "--celo")
    assert.notInclude(argv({ family: Family.celo }), "--network")
    assert.notInclude(argv({ family: Family.tempo, hardfork: "T13" }), "--block-base-fee-per-gas")
  })

  it("lets every devnet default be overridden", () => {
    const args = argv({
      options: {
        server: { port: 8545, host: "::1", threads: 0, noRequestSizeLimit: false, configOut: "/tmp/a.json" },
        mining: { mode: "auto" },
        evm: { baseFee: Units.Wei(BigInt(1_000_000_000)) },
        logging: { color: "auto" }
      }
    })

    assert.deepStrictEqual(args.slice(0, 8), [
      "--port",
      "8545",
      "--host",
      "::1",
      "--config-out",
      "/tmp/a.json",
      "--threads",
      "0"
    ])
    assert.notInclude(args, "--no-request-size-limit")
    assert.notInclude(args, "--transaction-coalescing-window")
    assert.includeMembers(args, ["1000000000", "auto"])
    assert.deepStrictEqual(Result.getOrThrow(build({ options: { server: { port: 8545 } } })).port, {
      _tag: "Fixed",
      port: 8545
    })
  })

  it("emits every option of the flag table from some option", () => {
    const emitted = new Set(everyOption.flatMap(([, overrides]) => flagsOf(argv(overrides))))
    const visible = anvilFlags.flags.filter((entry) => !entry.hidden)

    for (const entry of visible) {
      assert.isTrue(emitted.has(entry.flag) || emitted.has(entry.short ?? ""), `no golden case emits ${entry.flag}`)
    }
  })

  it("writes groups as anvil parses them", () => {
    const fork = argv(everyOption.find(([name]) => name === "fork")![1])
    const accounts = argv(everyOption.find(([name]) => name === "accounts")![1])
    const logging = argv(everyOption.find(([name]) => name === "logging")![1])
    const server = argv(everyOption.find(([name]) => name === "server")![1])

    assert.deepStrictEqual(fork.filter((_, index) => fork[index - 1] === "--fork-url"), ["<redacted>", "<redacted>"])
    assert.notInclude(fork, "--chain-id")
    assert.notInclude(fork, "--timestamp")
    assert.includeMembers(fork, ["--fork-header", "--fork-chain-id", "1", "--no-bal"])
    assert.includeMembers(accounts, ["--fund-accounts", `${address}:7`, "--balance", "500"])
    assert.include(logging, "-vvv")
    assert.includeMembers(server, ["--host", "127.0.0.1,::1"])
  })

  describe("sources", () => {
    it("pins the genesis time of fresh chains unless the source sets it", () => {
      assert.includeMembers(argv({ source: Source.empty({ timestamp: BigInt(5), number: BigInt(9) }) }), [
        "--timestamp",
        "5",
        "--number",
        "9"
      ])
    })

    it("writes a genesis object to the instance directory", () => {
      const built = Result.getOrThrow(build({ source: Source.genesis({ json: { config: { chainId: 9 } } }) }))

      assert.deepStrictEqual(built.files.map((file) => file.path), ["/tmp/devnet/l1/genesis.json"])
      assert.includeMembers([...built.args] as Array<string>, ["--init", "/tmp/devnet/l1/genesis.json"])
      assert.notInclude([...built.args] as Array<string>, "--timestamp")
    })

    it("loads a state, decompressing .json.gz first, and dumps it when asked", () => {
      const gz = Result.getOrThrow(build({ source: Source.state("/data/base.json.gz") }))

      assert.deepStrictEqual(gz.decompress, [{ from: "/data/base.json.gz", to: "/tmp/devnet/l1/state.json" }])
      assert.includeMembers([...gz.args] as Array<string>, ["--load-state", "/tmp/devnet/l1/state.json"])
      assert.includeMembers(argv({ source: Source.state("/data/s.json", { persist: "loadAndDump" }) }), [
        "--state",
        "/data/s.json"
      ])
      assert.includeMembers(
        argv({ source: Source.state("/data/s.json", { persist: { interval: Units.Seconds(5) } }) }),
        [
          "--state",
          "--state-interval",
          "5"
        ]
      )
      assert.include(
        rejection({ source: Source.state("/data/s.json.gz", { persist: "loadAndDump" }) }),
        "can only be loaded"
      )
    })

    it("forks with a state loaded on top", () => {
      const args = argv({
        chainId: undefined,
        source: Source.fork({ url: "http://127.0.0.1:1", state: "/data/s.json" })
      })

      assert.includeMembers(args, ["--fork-url", "--load-state", "/data/s.json"])
    })
  })

  describe("secrets", () => {
    it("keeps fork URLs, headers and mnemonics Redacted and redacts their parts", () => {
      const built = Result.getOrThrow(build({
        chainId: undefined,
        source: Source.fork({
          url: "https://rpc.example.com/v2/KEY0123456789?apikey=SECRET4242",
          headers: { Authorization: "Bearer t0k3n-0123456789" }
        }),
        options: { accounts: { mnemonic: { phrase: "word ".repeat(11) + "junk" } } }
      }))
      const visible = built.args.filter((arg) => !Redacted.isRedacted(arg)).join(" ")

      for (const secret of ["KEY0123456789", "SECRET4242", "t0k3n-0123456789"]) {
        assert.notInclude(visible, secret)
        assert.notInclude(Redaction.text(built.redaction, `upstream ${secret} failed`), secret)
      }
    })
  })

  describe("extraArgs", () => {
    it("rejects a flag devnet already emits, in every spelling", () => {
      for (const token of ["--port", "-p", "-p0", "--port=1", "--jobs", "-j", "--chain", "--color=always"]) {
        assert.include(rejection({ options: { extraArgs: [token, "1"] } }), "anvil.extraArgs", token)
      }
      assert.strictEqual(
        rejection({ options: { extraArgs: ["--port", "1"] } }),
        `anvil.extraArgs: "--port" sets --port, which devnet already emits from anvil.server.port; set that option instead`
      )
      assert.include(
        rejection({
          chainId: undefined,
          source: Source.fork({ url: "http://127.0.0.1:1" }),
          options: { extraArgs: ["--rpc-url", "http://other"] }
        }),
        "anvil.extraArgs"
      )
    })

    it("passes flags devnet does not emit, and values, through", () => {
      const args = argv({ options: { extraArgs: ["--no-cors", "--fork-block-number", "-5"] } })

      assert.deepStrictEqual(args.slice(-3), ["--no-cors", "--fork-block-number", "-5"])
    })

    it("rejects a flag this anvil does not know", () => {
      assert.strictEqual(rejection({ options: { extraArgs: ["--teleport"] } }), "Unsupported")
    })
  })

  describe("capabilities", () => {
    it("fails when the build lacks the family's network", () => {
      assert.strictEqual(rejection({ family: Family.base }, sourceBuildCapabilities), "FamilyUnavailable")
      assert.strictEqual(rejection({ family: Family.monad }, sourceBuildCapabilities), "FamilyUnavailable")
      assert.deepStrictEqual(Result.isSuccess(build({ family: Family.opStack }, sourceBuildCapabilities)), true)
    })

    it("fails when the build lacks a flag an option needs", () => {
      const capabilities = {
        ...releaseCapabilities,
        flags: new Set([...releaseCapabilities.flags].filter((flag) => flag !== "--no-bal"))
      }

      assert.strictEqual(
        rejection(
          { chainId: undefined, source: Source.fork({ url: "http://127.0.0.1:1", noBal: true }) },
          capabilities
        ),
        "Unsupported"
      )
    })
  })

  describe("conflicts", () => {
    it("names both sides of a contradiction", () => {
      assert.include(
        rejection({ options: { network: "optimism" } }),
        "anvil.network: optimism contradicts the chain's family ethereum"
      )
      assert.include(rejection({ options: { fork: { url: "http://x" } } }), "anvil.fork")
      assert.include(
        rejection({ source: Source.state("/s.json"), options: { state: { load: "/t.json" } } }),
        "anvil.state"
      )
      assert.include(rejection({ options: { chain: { id: 5 } } }), "anvil.chain.id: 5 contradicts the chain's id 31337")
      assert.include(rejection({ options: { chain: { hardfork: "prague" } } }), "anvil.chain.hardfork")
      assert.include(rejection({ hardfork: "latest" }), "hardfork")
    })

    it("validates the merged options", () => {
      assert.include(rejection({ options: { logging: { quiet: true } } }), "anvil.logging.quiet")
    })
  })

  it("drops the colour default for JSON logs, which anvil rejects together", () => {
    const args = argv({ options: { server: { port: 8545 }, logging: { format: "json" } } })

    assert.include(args, "--json")
    assert.notInclude(args, "--color")
  })

  it("exposes devnet's defaults", () => {
    assert.strictEqual(Anvil.defaults.genesisTimestamp, BigInt(1_767_225_600))
    assert.strictEqual(Anvil.defaults.coalescingWindow, 20)
    assert.strictEqual(Anvil.defaults.threads, 1)
    assert.strictEqual(Anvil.defaults.host, "127.0.0.1")
  })
})
