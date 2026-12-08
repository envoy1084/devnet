/**
 * Installing `aa`'s contracts on one chain during setup: CREATE2 replays from the module's deployer, the Kernel
 * FactoryStaker's approval and stake, and the paymasters' deposits.
 *
 * An address that already has code is kept: a CREATE2 address commits to its init code, so code there came from the
 * same deploy (a fork, a loaded state), and the runtime embeds the chain id, so there is no chain-independent hash to
 * compare.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, type Hex, numberToHex, parseEther } from "viem"
import { entryPoint07Abi, entryPoint07Address } from "viem/account-abstraction"

import * as DevnetError from "../../../effect/DevnetError.ts"
import { use } from "../../../effect/internal/chainUse.ts"
import type { SetupContext } from "../../../effect/internal/setupContextTypes.ts"
import { safeSingletonFactory } from "../canonical/bytecode.ts"
import { factoryStakerAbi } from "./abis.ts"
import type { Deployment } from "./catalogue.ts"

type Context = SetupContext<unknown>

/** @internal */
export type InstallStatus = "installed" | "existing"

/**
 * What ERC-7562 bundlers ask of a staked entity, and what `aa` stakes: Rundler refuses less than 1 ether, and both
 * Alto and Rundler a delay under one day.
 *
 * @internal
 */
export const entityStake = parseEther("1")

const unstakeDelay = 86_400

const failure = (method: string, reason: DevnetError.DevnetError["reason"]) =>
  new DevnetError.DevnetError({ module: "aa", method, reason })

const rpc = <A>(ctx: Context, method: string, params: ReadonlyArray<unknown>) =>
  use(ctx.client, (client) => client.request({ method: method as never, params: params as never }) as Promise<A>)

const hasCode = (ctx: Context, address: Address) =>
  Effect.map(rpc<Hex>(ctx, "eth_getCode", [address, "latest"]), (code) => code !== "0x")

/**
 * Deploys each contract that is missing, in order, and checks that it and its constructor's children have code.
 *
 * @internal
 */
export const deployAll = Effect.fnUntraced(function*(ctx: Context, deployments: ReadonlyArray<Deployment>) {
  // Safe's contracts deploy through the Safe singleton factory, whose real deploy is a chain-specific presigned
  // transaction: its runtime is written in place, as `canonical` does.
  if (
    deployments.some((deployment) => deployment.factory === safeSingletonFactory.address) &&
    !(yield* hasCode(ctx, safeSingletonFactory.address))
  ) {
    yield* rpc(ctx, "anvil_setCode", [safeSingletonFactory.address, safeSingletonFactory.runtime])
  }
  const status: Record<string, InstallStatus> = {}
  for (const deployment of deployments) {
    if (yield* hasCode(ctx, deployment.address)) {
      status[deployment.id] = "existing"
      continue
    }
    const sent = yield* ctx.send({ to: deployment.factory, data: deployment.calldata })
    if (sent.receipt.status !== "success") {
      return yield* failure(
        "setup",
        new DevnetError.DeployFailed({ label: deployment.id, module: "aa", cause: new Error(`${sent.hash} reverted`) })
      )
    }
    for (const [label, address] of [["", deployment.address], ...Object.entries(deployment.children)] as const) {
      if (!(yield* hasCode(ctx, address))) {
        return yield* failure(
          "setup",
          new DevnetError.AddressMismatch({
            label: label === "" ? deployment.id : `${deployment.id}/${label}`,
            expected: address,
            actual: "no code"
          })
        )
      }
    }
    status[deployment.id] = "installed"
  }
  return status
})

/**
 * Approves the Kernel 3.3 factory on the FactoryStaker and stakes the staker on EntryPoint v0.7 (1 ether, one day),
 * as its owner, whose key nobody here holds: the owner is impersonated. Steps already done (a fork) are skipped.
 *
 * @internal
 */
export const stakeKernelFactory = Effect.fnUntraced(function*(
  ctx: Context,
  params: { readonly staker: Address; readonly factory: Address }
) {
  const { approved, info, owner } = yield* use(ctx.client, async (client) => ({
    owner: await client.readContract({ address: params.staker, abi: factoryStakerAbi, functionName: "owner" }),
    approved: await client.readContract({
      address: params.staker,
      abi: factoryStakerAbi,
      functionName: "approved",
      args: [params.factory]
    }),
    info: await client.readContract({
      address: entryPoint07Address,
      abi: entryPoint07Abi,
      functionName: "getDepositInfo",
      args: [params.staker]
    })
  }))
  if (approved && info.staked) return
  const stake = entityStake
  const balance = BigInt(yield* rpc<Hex>(ctx, "eth_getBalance", [owner, "latest"]))
  yield* rpc(ctx, "anvil_impersonateAccount", [owner])
  yield* rpc(ctx, "anvil_setBalance", [owner, numberToHex(balance + stake + parseEther("1"))])
  const asOwner = (data: Hex, value?: bigint) =>
    Effect.flatMap(
      ctx.send({ account: owner, to: params.staker, data, value }),
      (sent) =>
        sent.receipt.status === "success" ? Effect.void : failure(
          "setup",
          new DevnetError.DeployFailed({
            label: "kernel-factory-staker",
            module: "aa",
            cause: new Error(`${sent.hash} reverted`)
          })
        )
    )
  if (!approved) {
    yield* asOwner(
      encodeFunctionData({ abi: factoryStakerAbi, functionName: "approveFactory", args: [params.factory, true] })
    )
  }
  if (!info.staked) {
    yield* asOwner(
      encodeFunctionData({ abi: factoryStakerAbi, functionName: "stake", args: [entryPoint07Address, unstakeDelay] }),
      stake
    )
  }
  // A failed step fails the setup, and with it the chain's startup, so the impersonation only needs ending here.
  yield* rpc(ctx, "anvil_stopImpersonatingAccount", [owner])
  // The owner keeps the balance it had; what it staked now belongs to the EntryPoint.
  yield* rpc(ctx, "anvil_setBalance", [owner, numberToHex(balance)])
})

const addStakeAbi = [{
  type: "function",
  name: "addStake",
  stateMutability: "payable",
  inputs: [{ name: "unstakeDelaySec", type: "uint32" }],
  outputs: []
}] as const

/**
 * Stakes a singleton paymaster on its EntryPoint (1 ether, one day), as its owner (impersonated), so ERC-7562
 * bundlers in safe mode let it read its own storage. A paymaster already staked (a fork) is left alone.
 *
 * @internal
 */
export const stakePaymaster = Effect.fnUntraced(function*(
  ctx: Context,
  params: { readonly paymaster: Address; readonly entryPoint: Address; readonly owner: Address }
) {
  const info = yield* use(ctx.client, (client) =>
    client.readContract({
      address: params.entryPoint,
      abi: entryPoint07Abi,
      functionName: "getDepositInfo",
      args: [params.paymaster]
    }))
  if (info.staked) return
  const balance = BigInt(yield* rpc<Hex>(ctx, "eth_getBalance", [params.owner, "latest"]))
  yield* rpc(ctx, "anvil_impersonateAccount", [params.owner])
  yield* rpc(ctx, "anvil_setBalance", [params.owner, numberToHex(balance + entityStake + parseEther("1"))])
  const sent = yield* ctx.send({
    account: params.owner,
    to: params.paymaster,
    data: encodeFunctionData({ abi: addStakeAbi, functionName: "addStake", args: [unstakeDelay] }),
    value: entityStake
  })
  if (sent.receipt.status !== "success") {
    return yield* failure(
      "setup",
      new DevnetError.DeployFailed({
        label: "paymaster stake",
        module: "aa",
        cause: new Error(`${sent.hash} reverted`)
      })
    )
  }
  yield* rpc(ctx, "anvil_stopImpersonatingAccount", [params.owner])
  yield* rpc(ctx, "anvil_setBalance", [params.owner, numberToHex(balance)])
})
