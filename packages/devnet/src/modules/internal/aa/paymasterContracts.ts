/**
 * Pimlico's singleton paymasters as `aa` deploys them: one per EntryPoint version, through the CREATE2 deployer with
 * a zero salt, constructed with devnet's derived owner and signer keys, so their addresses are the same on every
 * chain and in every process.
 *
 * @since 0.0.1
 */
import { type Address, concat, encodeAbiParameters, getContractAddress, type Hex, keccak256, toHex } from "viem"
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts"

import type { EntryPointVersion } from "./catalogue.ts"

const create2Deployer: Address = "0x4e59b44847b379578588920ca78fbf26c0b4956c"
const zeroSalt: Hex = `0x${"00".repeat(32)}`

const keyOf = (label: string): PrivateKeyAccount => privateKeyToAccount(keccak256(toHex(label)))

/**
 * The paymasters' owner and manager: deposits and withdrawals.
 *
 * @internal
 */
export const paymasterOwner: PrivateKeyAccount = keyOf("devnet/aa/paymaster/owner")

/**
 * The paymasters' only signer: it signs `paymasterData`.
 *
 * @internal
 */
export const paymasterSigner: PrivateKeyAccount = keyOf("devnet/aa/paymaster/signer")

/**
 * The paymaster contract version that serves an EntryPoint version: V8 serves v0.9 too, constructed with v0.9's
 * address.
 *
 * @internal
 */
export const contractVersionOf = (version: EntryPointVersion): "0.6" | "0.7" | "0.8" =>
  version === "0.9" ? "0.8" : version

/**
 * The init code of the paymaster for `entryPoint`: the template's creation code and its constructor arguments
 * `(entryPoint, owner, manager, signers)`.
 *
 * @internal
 */
export const initCodeOf = (template: Hex, entryPoint: Address): Hex =>
  concat([
    template,
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "address" }, { type: "address[]" }],
      [entryPoint, paymasterOwner.address, paymasterOwner.address, [paymasterSigner.address]]
    )
  ])

/**
 * The CREATE2 deployer calldata and the address of the paymaster for `entryPoint`.
 *
 * @internal
 */
export const paymasterDeployment = (template: Hex, entryPoint: Address) => {
  const initCode = initCodeOf(template, entryPoint)
  return {
    factory: create2Deployer,
    calldata: concat([zeroSalt, initCode]),
    address: getContractAddress({ opcode: "CREATE2", from: create2Deployer, salt: zeroSalt, bytecode: initCode })
  }
}
