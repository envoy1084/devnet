/**
 * The mock ERC-7677 paymaster of one chain: `pm_getPaymasterStubData`, `pm_getPaymasterData`, Pimlico's
 * `pm_sponsorUserOperation`, `pm_validateSponsorshipPolicies` and `pimlico_getTokenQuotes`, over the chain's
 * singleton paymasters. It signs with devnet's paymaster signer, after its sponsorship policies agree, and tops a low
 * deposit up in storage before signing, so sponsored operations never fail on AA31.
 *
 * @since 0.0.1
 */
import * as Effect from "effect/Effect"
import * as HttpRouter from "effect/http/HttpRouter"
import type * as Layer from "effect/Layer"
import { type Address, concat, type Hex, toHex, type Transport } from "viem"
import { type RpcUserOperation, toPackedUserOperation } from "viem/account-abstraction"

import type * as Chain from "../../../../effect/Chain.ts"
import { fromRpc } from "../../../../effect/internal/bundler/codec.ts"
import { BundlerRpcError, internal, invalidParams } from "../../../../effect/internal/bundler/errors.ts"
import { answer, transportOf } from "../../../../effect/internal/bundler/rpc.ts"
import { jsonRpcApp } from "../../../../effect/internal/httpListen.ts"
import { singletonPaymaster06Abi, singletonPaymaster07Abi } from "../abis.ts"
import type { EntryPointVersion } from "../catalogue.ts"
import { topUp } from "../deposits.ts"
import { defaultDeposit, defaultThreshold, type PaymasterOptions } from "../options.ts"
import { paymasterOwner, paymasterSigner } from "../paymasterContracts.ts"
import { type Mode, stubData, unsignedData } from "./encoding.ts"
import * as Policies from "./policies.ts"

/** @internal */
export interface Input {
  readonly chain: Chain.Handle<string, any>
  readonly entryPoints: ReadonlyArray<{ readonly version: EntryPointVersion; readonly address: Address }>
  readonly paymasters: Readonly<Record<string, Address>>
  readonly options: PaymasterOptions
  /** The chain's bundler, for `pm_sponsorUserOperation`'s gas estimate. */
  readonly bundler: Transport | undefined
}

interface Target {
  readonly version: EntryPointVersion
  readonly entryPoint: Address
  readonly paymaster: Address
}

// Paymaster gas the stub suggests before estimation, as Pimlico's.
const stubGas = { paymasterVerificationGasLimit: toHex(50_000), paymasterPostOpGasLimit: toHex(100_000) }

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * Starts the paymaster's handler and policies for one chain.
 *
 * @internal
 */
export const make = Effect.fnUntraced(function*(input: Input) {
  const { chain, options } = input
  const policies = yield* Policies.make(options.policies as never ?? Policies.defaultPolicies, chain.name)
  const window = { validAfter: options.validity?.validAfter ?? 0, validUntil: options.validity?.validUntil ?? 0 }
  const deposit = {
    amount: options.deposit?.initial ?? defaultDeposit,
    threshold: options.deposit?.threshold ?? defaultThreshold
  }
  const tokens = Object.values(options.erc20?.tokens ?? {})
  const sponsor = options.sponsor ?? { name: "devnet" }
  const treasury = paymasterOwner.address

  const targetOf = (entryPoint: unknown): Effect.Effect<Target, BundlerRpcError> => {
    const found = input.entryPoints.find((candidate) =>
      typeof entryPoint === "string" && candidate.address.toLowerCase() === entryPoint.toLowerCase()
    )
    const paymaster = found === undefined ? undefined : input.paymasters[found.version]
    return found === undefined || paymaster === undefined
      ? Effect.fail(invalidParams(`paymaster: EntryPoint ${String(entryPoint)} is not supported`))
      : Effect.succeed({ version: found.version, entryPoint: found.address, paymaster })
  }

  const modeOf = (context: unknown): Effect.Effect<Mode, BundlerRpcError> => {
    if (!isObject(context) || context.token === undefined) return Effect.succeed({ mode: "verifying" })
    const token = tokens.find((candidate) => candidate.address.toLowerCase() === String(context.token).toLowerCase())
    return token === undefined
      ? Effect.fail(invalidParams(`paymaster: token ${String(context.token)} is not supported`))
      : Effect.succeed({ mode: "erc20", token: token.address as Address, exchangeRate: token.exchangeRate })
  }

  const checked = Effect.fnUntraced(function*(params: ReadonlyArray<unknown>, chainIdAt: number | undefined) {
    const [op, entryPoint] = params
    if (!isObject(op) || typeof op.sender !== "string") {
      return yield* invalidParams("paymaster: the first parameter must be a user operation")
    }
    const chainId = chainIdAt === undefined ? undefined : params[chainIdAt]
    if (chainId !== undefined && Number(chainId) !== chain.chainId) {
      return yield* invalidParams(`paymaster: chain ${String(chainId)} is not this chain (${chain.chainId})`)
    }
    return { op: op as unknown as RpcUserOperation, target: yield* targetOf(entryPoint) }
  })

  const contextAt = (params: ReadonlyArray<unknown>, index: number) => params[index] ?? undefined

  const policyFor = (op: RpcUserOperation, target: Target, context: unknown) =>
    policies.decide(
      { userOperation: op as never, entryPoint: target.entryPoint, chainId: chain.chainId, context },
      isObject(context) && typeof context.sponsorshipPolicyId === "string" ? context.sponsorshipPolicyId : undefined
    )

  const stub = (target: Target, mode: Mode) => {
    const data = stubData(mode, treasury)
    return target.version === "0.6"
      ? { paymasterAndData: concat([target.paymaster, data]) }
      : { paymaster: target.paymaster, paymasterData: data, ...stubGas }
  }

  const sign = Effect.fnUntraced(function*(op: RpcUserOperation, target: Target, mode: Mode) {
    const unsigned = unsignedData(mode, window, treasury)
    const modeNumber = mode.mode === "verifying" ? 0 : 1
    const signature = yield* chain.use(async (client) => {
      await topUp(client, {
        entryPoint: target.entryPoint,
        version: target.version,
        account: target.paymaster,
        ...deposit
      })
      const formatted = fromRpc(op)
      const hash = target.version === "0.6"
        ? await client.readContract({
          address: target.paymaster,
          abi: singletonPaymaster06Abi,
          functionName: "getHash",
          args: [modeNumber, {
            ...(formatted as never as {
              sender: Address
              nonce: bigint
              callData: Hex
              callGasLimit: bigint
              verificationGasLimit: bigint
              preVerificationGas: bigint
              maxFeePerGas: bigint
              maxPriorityFeePerGas: bigint
              signature: Hex
            }),
            initCode: (op as { readonly initCode?: Hex }).initCode ?? "0x",
            paymasterAndData: concat([target.paymaster, unsigned])
          }]
        })
        : await client.readContract({
          address: target.paymaster,
          abi: singletonPaymaster07Abi,
          functionName: "getHash",
          args: [
            modeNumber,
            toPackedUserOperation({ ...formatted, paymaster: target.paymaster, paymasterData: unsigned } as never)
          ]
        })
      return paymasterSigner.signMessage({ message: { raw: hash } })
    }).pipe(Effect.mapError((error) => internal(`paymaster: signing failed: ${error.message}`)))
    const data = concat([unsigned, signature])
    return target.version === "0.6"
      ? { paymasterAndData: concat([target.paymaster, data]) }
      : { paymaster: target.paymaster, paymasterData: data }
  })

  const estimate = Effect.fnUntraced(function*(op: Readonly<Record<string, unknown>>, entryPoint: Address) {
    const bundler = input.bundler
    if (bundler === undefined) {
      return yield* invalidParams("paymaster: pm_sponsorUserOperation needs the chain's bundler (bundler is \"none\")")
    }
    return yield* Effect.tryPromise({
      try: () =>
        bundler({ retryCount: 0 }).request({
          method: "eth_estimateUserOperationGas",
          params: [op, entryPoint]
        }) as Promise<Readonly<Record<string, Hex>>>,
      catch: (error) => {
        const { code, data, message } = error as {
          readonly code?: number
          readonly message?: string
          readonly data?: unknown
        }
        return new BundlerRpcError({ code: code ?? -32603, message: message ?? String(error), data })
      }
    })
  })

  const handle = (method: string, params: ReadonlyArray<unknown>): Effect.Effect<unknown, BundlerRpcError> => {
    switch (method) {
      case "pm_getPaymasterStubData":
        return Effect.gen(function*() {
          const { op, target } = yield* checked(params, 2)
          const context = contextAt(params, 3)
          const mode = yield* modeOf(context)
          yield* policyFor(op, target, context)
          return { ...stub(target, mode), sponsor, isFinal: false }
        })
      case "pm_getPaymasterData":
        return Effect.gen(function*() {
          const { op, target } = yield* checked(params, 2)
          const context = contextAt(params, 3)
          const mode = yield* modeOf(context)
          const policy = yield* policyFor(op, target, context)
          const signed = yield* sign(op, target, mode)
          yield* policies.record(policy.id)
          return signed
        })
      case "pm_sponsorUserOperation":
        return Effect.gen(function*() {
          const { op, target } = yield* checked(params, undefined)
          const context = contextAt(params, 2)
          const mode = yield* modeOf(context)
          const policy = yield* policyFor(op, target, context)
          const stubbed = { ...op, ...stub(target, mode) }
          const gas = yield* estimate(stubbed, target.entryPoint)
          const limits = {
            preVerificationGas: gas.preVerificationGas!,
            verificationGasLimit: gas.verificationGasLimit!,
            callGasLimit: gas.callGasLimit!,
            ...(target.version === "0.6" ? {} : {
              paymasterVerificationGasLimit: gas.paymasterVerificationGasLimit ?? stubGas.paymasterVerificationGasLimit,
              paymasterPostOpGasLimit: gas.paymasterPostOpGasLimit ?? stubGas.paymasterPostOpGasLimit
            })
          }
          const signed = yield* sign({ ...stubbed, ...limits } as never, target, mode)
          yield* policies.record(policy.id)
          return { ...limits, ...signed }
        })
      case "pm_validateSponsorshipPolicies":
        return Effect.gen(function*() {
          const { op, target } = yield* checked(params, undefined)
          const ids = params[2]
          if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) {
            return yield* invalidParams("paymaster: the third parameter must be a list of policy ids")
          }
          const sponsoring = yield* policies.matching(
            { userOperation: op as never, entryPoint: target.entryPoint, chainId: chain.chainId, context: undefined },
            ids
          )
          return sponsoring.map((policy) => ({
            sponsorshipPolicyId: policy.id,
            data: { name: policy.id, author: "devnet", icon: sponsor.icon ?? "", description: "devnet mock paymaster" }
          }))
        })
      case "pimlico_getTokenQuotes":
        return Effect.gen(function*() {
          const [context, entryPoint] = params
          if (!isObject(context) || !Array.isArray(context.tokens)) {
            return yield* invalidParams("paymaster: the first parameter must be { tokens }")
          }
          const target = yield* targetOf(entryPoint)
          const requested = context.tokens.map((token) => String(token).toLowerCase())
          return {
            quotes: tokens.filter((token) => requested.includes(token.address.toLowerCase())).map((token) => ({
              paymaster: target.paymaster,
              token: token.address,
              postOpGas: toHex(100_000),
              exchangeRate: toHex(token.exchangeRate),
              exchangeRateNativeToUsd: toHex(token.exchangeRate)
            }))
          }
        })
      // Sets a policy from another process (a test worker attached to this devnet); data policies only.
      case "devnet_setPolicy":
        return Effect.gen(function*() {
          const policy = params[0] as Policies.Policy | undefined
          if (!isObject(policy) || typeof policy.id !== "string" || typeof policy.sponsor !== "string") {
            return yield* invalidParams("paymaster: devnet_setPolicy takes { id, sponsor: \"always\" | \"never\" }")
          }
          yield* policies.set(policy)
          return null
        })
      default:
        return Effect.fail(new BundlerRpcError({ code: -32601, message: `paymaster: no method ${method}` }))
    }
  }

  const respond = (body: unknown) => answer(handle, body)
  return {
    transport: transportOf(handle),
    routes: (path: string): Layer.Layer<never, never, HttpRouter.HttpRouter> =>
      HttpRouter.add("POST", path as HttpRouter.PathInput, jsonRpcApp(respond)),
    setPolicy: policies.set,
    participant: policies.participant
  }
})
