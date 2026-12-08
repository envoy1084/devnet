/**
 * The ABI items `aa` calls on the contracts it installs: Kernel's FactoryStaker and Pimlico's singleton paymasters
 * (`getHash` per user-operation format, from `@pimlico/mock-paymaster`, MIT).
 *
 * @since 0.0.1
 */

/** @internal */
export const factoryStakerAbi = [
  {
    type: "function",
    name: "approveFactory",
    inputs: [{ name: "factory", type: "address" }, { name: "approval", type: "bool" }],
    outputs: [],
    stateMutability: "payable"
  },
  {
    type: "function",
    name: "stake",
    inputs: [{ name: "entryPoint", type: "address" }, { name: "unstakeDelay", type: "uint32" }],
    outputs: [],
    stateMutability: "payable"
  },
  {
    type: "function",
    name: "approved",
    inputs: [{ name: "factory", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "owner",
    inputs: [],
    outputs: [{ name: "", type: "address" }],
    stateMutability: "view"
  }
] as const

const paymasterCommon = [
  { type: "function", name: "deposit", inputs: [], outputs: [], stateMutability: "payable" },
  {
    type: "function",
    name: "getDeposit",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "withdrawTo",
    inputs: [{ name: "withdrawAddress", type: "address" }, { name: "amount", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "signers",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "isValidSigner", type: "bool" }],
    stateMutability: "view"
  }
] as const

/**
 * SingletonPaymasterV6, for EntryPoint v0.6's unpacked user operation.
 *
 * @internal
 */
export const singletonPaymaster06Abi = [
  ...paymasterCommon,
  {
    type: "function",
    name: "getHash",
    inputs: [
      { name: "_mode", type: "uint8" },
      {
        name: "_userOp",
        type: "tuple",
        components: [
          { name: "sender", type: "address" },
          { name: "nonce", type: "uint256" },
          { name: "initCode", type: "bytes" },
          { name: "callData", type: "bytes" },
          { name: "callGasLimit", type: "uint256" },
          { name: "verificationGasLimit", type: "uint256" },
          { name: "preVerificationGas", type: "uint256" },
          { name: "maxFeePerGas", type: "uint256" },
          { name: "maxPriorityFeePerGas", type: "uint256" },
          { name: "paymasterAndData", type: "bytes" },
          { name: "signature", type: "bytes" }
        ]
      }
    ],
    outputs: [{ name: "", type: "bytes32" }],
    stateMutability: "view"
  }
] as const

/**
 * SingletonPaymasterV7 and V8, for the packed user operation of EntryPoint v0.7 and later.
 *
 * @internal
 */
export const singletonPaymaster07Abi = [
  ...paymasterCommon,
  {
    type: "function",
    name: "getHash",
    inputs: [
      { name: "_mode", type: "uint8" },
      {
        name: "_userOp",
        type: "tuple",
        components: [
          { name: "sender", type: "address" },
          { name: "nonce", type: "uint256" },
          { name: "initCode", type: "bytes" },
          { name: "callData", type: "bytes" },
          { name: "accountGasLimits", type: "bytes32" },
          { name: "preVerificationGas", type: "uint256" },
          { name: "gasFees", type: "bytes32" },
          { name: "paymasterAndData", type: "bytes" },
          { name: "signature", type: "bytes" }
        ]
      }
    ],
    outputs: [{ name: "", type: "bytes32" }],
    stateMutability: "view"
  }
] as const
