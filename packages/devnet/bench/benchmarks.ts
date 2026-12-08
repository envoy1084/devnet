// The benchmarks `node scripts/bin.ts bench` runs against real anvil processes. Each one starts what it needs in
// `setup`, measures `run`, and stops everything in `teardown`.
import { attachDevnet, createDevnet, defineDevnet, ethereum, opStack } from "devnet"
import { parseEther } from "viem"

/** One benchmark: what it measures, how many times, and its setup. */
export interface Benchmark {
  readonly name: string
  readonly iterations: number
  readonly setup: () => Promise<{ readonly run: () => Promise<void>; readonly teardown: () => Promise<void> }>
}

const options = { handleSignals: false, logLevel: "none" } as const
const oneChain = defineDevnet({ id: "bench-one", chains: { l1: ethereum() } })
const threeChains = defineDevnet({
  id: "bench-three",
  chains: { l1: ethereum(), op: opStack({ parent: "l1" }), app: ethereum() }
})
const recipient = "0x000000000000000000000000000000000000bEEF"

// A running one-chain devnet for the benchmarks that measure calls on it.
const withDevnet = async (
  run: (devnet: Awaited<ReturnType<typeof createDevnet<typeof oneChain>>>) => () => Promise<void>
) => {
  const devnet = await createDevnet(oneChain, options)
  return { run: run(devnet), teardown: () => devnet.stop() }
}

export const benchmarks: ReadonlyArray<Benchmark> = [
  {
    name: "start and stop a one-chain devnet",
    iterations: 10,
    setup: async () => ({
      run: async () => {
        const devnet = await createDevnet(oneChain, options)
        await devnet.stop()
      },
      teardown: async () => {}
    })
  },
  {
    name: "start and stop a three-chain devnet",
    iterations: 5,
    setup: async () => ({
      run: async () => {
        const devnet = await createDevnet(threeChains, options)
        await devnet.stop()
      },
      teardown: async () => {}
    })
  },
  {
    name: "attach to a running devnet from its manifest",
    iterations: 20,
    setup: () =>
      withDevnet((devnet) => async () => {
        const attached = await attachDevnet(oneChain, await devnet.manifest())
        await attached.stop()
      })
  },
  {
    name: "snapshot and revert, nothing changed",
    iterations: 50,
    setup: () =>
      withDevnet((devnet) => async () => {
        await devnet.revert(await devnet.snapshot())
      })
  },
  {
    name: "snapshot, send a transaction, revert",
    iterations: 30,
    setup: () =>
      withDevnet((devnet) => async () => {
        const snapshot = await devnet.snapshot()
        await devnet.l1.send({ account: devnet.accounts[0]!, to: recipient, value: parseEther("1") })
        await devnet.revert(snapshot)
      })
  },
  {
    name: "send a transaction and get its receipt",
    iterations: 50,
    setup: () =>
      withDevnet((devnet) => async () => {
        await devnet.l1.send({ account: devnet.accounts[0]!, to: recipient, value: BigInt(1) })
      })
  },
  {
    name: "advance the devnet clock by an hour",
    iterations: 50,
    setup: () =>
      withDevnet((devnet) => async () => {
        await devnet.clock.advance("1 hour")
      })
  }
]
