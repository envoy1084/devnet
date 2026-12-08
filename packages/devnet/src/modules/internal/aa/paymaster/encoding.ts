/**
 * The `paymasterData` layout of Pimlico's singleton paymasters, ported from `@pimlico/mock-paymaster` (MIT,
 * Copyright (c) Pimlico): a mode byte (verifying or ERC-20, with "any bundler" set), the validity window, the ERC-20
 * fields in ERC-20 mode, then the signer's 65-byte signature.
 *
 * @since 0.0.1
 */
import { type Address, concat, encodePacked, type Hex } from "viem"

/**
 * How the paymaster is paid: sponsored outright, or in an ERC-20 token at `exchangeRate` token units per ether.
 *
 * @internal
 */
export type Mode =
  | { readonly mode: "verifying" }
  | { readonly mode: "erc20"; readonly token: Address; readonly exchangeRate: bigint }

/**
 * The gas the paymaster's `postOp` charges in ERC-20 mode, on top of the operation's.
 *
 * @internal
 */
export const postOpGas = BigInt(100_000)

/** A signature of the right length that recovers to nobody, for gas estimation. */
const dummySignature: Hex =
  "0xcd91f19f0f19ce862d7bec7b7d9b95457145afc6f639c28fd0360f488937bfa41e6eedcd3a46054fd95fcd0e3ef6b0bc0a615c4d975eef55c8a3517257904d5b1c"

/**
 * `paymasterData` without its signature, as the paymaster's `getHash` covers it.
 *
 * @internal
 */
export const unsignedData = (
  mode: Mode,
  window: { readonly validUntil: number; readonly validAfter: number },
  treasury: Address
): Hex => {
  // Bit 0: any bundler may submit; bit 1: ERC-20 mode.
  const modeByte = ((mode.mode === "verifying" ? 0 : 1) << 1) | 1
  if (mode.mode === "verifying") {
    return encodePacked(["uint8", "uint48", "uint48"], [modeByte, window.validUntil, window.validAfter])
  }
  return encodePacked(
    ["uint8", "uint8", "uint48", "uint48", "address", "uint128", "uint256", "uint128", "address"],
    [
      modeByte,
      // No constant fee, no recipient, no prefund.
      0,
      window.validUntil,
      window.validAfter,
      mode.token,
      postOpGas,
      mode.exchangeRate,
      // The paymaster's validation gas in the token cost; Pimlico's mock uses 1.
      BigInt(1),
      treasury
    ]
  )
}

/**
 * Stub `paymasterData` for estimation: the final layout with an open window and a dummy signature.
 *
 * @internal
 */
export const stubData = (mode: Mode, treasury: Address): Hex =>
  concat([unsignedData(mode, { validUntil: 0, validAfter: 0 }, treasury), dummySignature])
