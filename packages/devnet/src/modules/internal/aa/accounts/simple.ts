/**
 * eth-infinitism's SimpleAccount as a viem smart account, for every EntryPoint version: an owner key, deployed by its
 * version's factory (`createAccount(owner, salt)`), executing one call or a batch in its version's encoding, and
 * signing the user-operation hash (EIP-191 for v0.6 and v0.7, EIP-712 from v0.8).
 *
 * @since 0.0.1
 */
import { type Address, type Client, encodeFunctionData, type Hex, type LocalAccount } from "viem"
import {
  entryPoint06Abi,
  entryPoint07Abi,
  entryPoint08Abi,
  entryPoint09Abi,
  getUserOperationHash,
  getUserOperationTypedData,
  type SmartAccount,
  toSmartAccount
} from "viem/account-abstraction"
import { readContract } from "viem/actions"

import type { EntryPointVersion } from "../catalogue.ts"

const factoryAbi = [
  {
    type: "function",
    name: "createAccount",
    inputs: [{ name: "owner", type: "address" }, { name: "salt", type: "uint256" }],
    outputs: [{ name: "", type: "address" }],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "getAddress",
    inputs: [{ name: "owner", type: "address" }, { name: "salt", type: "uint256" }],
    outputs: [{ name: "", type: "address" }],
    stateMutability: "view"
  }
] as const

const executeAbi = [
  {
    type: "function",
    name: "execute",
    inputs: [{ name: "dest", type: "address" }, { name: "value", type: "uint256" }, { name: "func", type: "bytes" }],
    outputs: [],
    stateMutability: "nonpayable"
  }
] as const

const executeBatch06Abi = [
  {
    type: "function",
    name: "executeBatch",
    inputs: [{ name: "dest", type: "address[]" }, { name: "func", type: "bytes[]" }],
    outputs: [],
    stateMutability: "nonpayable"
  }
] as const

const executeBatch07Abi = [
  {
    type: "function",
    name: "executeBatch",
    inputs: [{ name: "dest", type: "address[]" }, { name: "value", type: "uint256[]" }, {
      name: "func",
      type: "bytes[]"
    }],
    outputs: [],
    stateMutability: "nonpayable"
  }
] as const

const executeBatch08Abi = [
  {
    type: "function",
    name: "executeBatch",
    inputs: [{
      name: "calls",
      type: "tuple[]",
      components: [{ name: "target", type: "address" }, { name: "value", type: "uint256" }, {
        name: "data",
        type: "bytes"
      }]
    }],
    outputs: [],
    stateMutability: "nonpayable"
  }
] as const

const entryPointAbis = {
  "0.6": entryPoint06Abi,
  "0.7": entryPoint07Abi,
  "0.8": entryPoint08Abi,
  "0.9": entryPoint09Abi
}

// Recovers to nobody, with the length a real signature has, for estimation.
const stubSignature: Hex =
  "0xfffffffffffffffffffffffffffffff0000000000000000000000000000000007aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1c"

type Call = { readonly to: Address; readonly value?: bigint | undefined; readonly data?: Hex | undefined }

const encodeBatch = (version: EntryPointVersion, calls: ReadonlyArray<Call>): Hex => {
  if (version === "0.6") {
    // v0.6's batch has no values: a call that sends ether must go alone.
    if (calls.some((call) => (call.value ?? BigInt(0)) !== BigInt(0))) {
      throw new Error("SimpleAccount v0.6 cannot send ether in a batch: send each such call alone")
    }
    return encodeFunctionData({
      abi: executeBatch06Abi,
      functionName: "executeBatch",
      args: [calls.map((call) => call.to), calls.map((call) => call.data ?? "0x")]
    })
  }
  if (version === "0.7") {
    return encodeFunctionData({
      abi: executeBatch07Abi,
      functionName: "executeBatch",
      args: [
        calls.map((call) => call.to),
        calls.map((call) => call.value ?? BigInt(0)),
        calls.map((call) => call.data ?? "0x")
      ]
    })
  }
  return encodeFunctionData({
    abi: executeBatch08Abi,
    functionName: "executeBatch",
    args: [calls.map((call) => ({ target: call.to, value: call.value ?? BigInt(0), data: call.data ?? "0x" }))]
  })
}

/**
 * A SimpleAccount of `owner` on `entryPoint`, deployed by `factory` at the address its `getAddress` gives.
 *
 * @internal
 */
export const toSimpleAccount = async (
  client: Client,
  params: {
    readonly owner: LocalAccount
    readonly version: EntryPointVersion
    readonly entryPoint: Address
    readonly factory: Address
    readonly index?: bigint | undefined
  }
): Promise<SmartAccount> => {
  const { entryPoint, factory, owner, version } = params
  const index = params.index ?? BigInt(0)
  const address = await readContract(client, {
    address: factory,
    abi: factoryAbi,
    functionName: "getAddress",
    args: [owner.address, index]
  })
  const chainId = client.chain?.id ?? Number(await client.request({ method: "eth_chainId" }))
  return toSmartAccount({
    client: client as never,
    entryPoint: { address: entryPoint, abi: entryPointAbis[version], version } as never,
    getAddress: async () => address,
    getFactoryArgs: async () => ({
      factory,
      factoryData: encodeFunctionData({ abi: factoryAbi, functionName: "createAccount", args: [owner.address, index] })
    }),
    encodeCalls: async (calls) => {
      const [call] = calls
      if (calls.length === 1 && call !== undefined) {
        return encodeFunctionData({
          abi: executeAbi,
          functionName: "execute",
          args: [call.to, call.value ?? BigInt(0), call.data ?? "0x"]
        })
      }
      return encodeBatch(version, calls)
    },
    getStubSignature: async () => stubSignature,
    signMessage: async () => {
      throw new Error("SimpleAccount does not implement ERC-1271")
    },
    signTypedData: async () => {
      throw new Error("SimpleAccount does not implement ERC-1271")
    },
    signUserOperation: async (parameters) => {
      const userOperation = { ...parameters, sender: address, signature: "0x" as Hex }
      if (version === "0.8" || version === "0.9") {
        return owner.signTypedData(
          getUserOperationTypedData({ chainId, entryPointAddress: entryPoint, userOperation: userOperation as never })
        )
      }
      return owner.signMessage({
        message: {
          raw: getUserOperationHash({
            chainId,
            entryPointAddress: entryPoint,
            entryPointVersion: version,
            userOperation: userOperation as never
          })
        }
      })
    }
  }) as Promise<SmartAccount>
}
