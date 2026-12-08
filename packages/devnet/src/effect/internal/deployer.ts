/**
 * Deterministic deploys for setup modules: the CREATE2 factory, salts, and each module's own keys.
 *
 * @since 0.0.1
 */
import { type Address, type Hex, keccak256, toHex } from "viem"
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts"

/**
 * The deterministic deployment proxy (Arachnid's CREATE2 factory), which anvil installs on fresh chains.
 *
 * @internal
 */
export const create2Factory: Address = "0x4e59b44847b379578588920ca78fbf26c0b4956c"

/**
 * The factory's runtime code: calldata is a 32-byte salt then the init code; it returns the new address.
 *
 * @internal
 */
export const create2FactoryCode: Hex =
  "0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3"

/**
 * The CREATE2 salt of a module's contract: only the module's name and the label decide it, so adding another module
 * never moves an address.
 *
 * @internal
 */
export const saltOf = (module: string, label: string): Hex => keccak256(toHex(`devnet/${module}/${label}`))

/**
 * A module's deployer: a key of its own, so its CREATE nonces belong to the module alone.
 *
 * @internal
 */
export const deployerOf = (module: string): PrivateKeyAccount =>
  privateKeyToAccount(keccak256(toHex(`devnet/deployer/${module}`)))

/**
 * A key a module derives for a label.
 *
 * @internal
 */
export const accountOf = (module: string, label: string): PrivateKeyAccount =>
  privateKeyToAccount(keccak256(toHex(`devnet/account/${module}/${label}`)))

/**
 * The ether a module's accounts get before they are used: 10^6 ether, set without a transaction.
 *
 * @internal
 */
export const moduleFunding: bigint = BigInt(10) ** BigInt(24)
