import * as Chain from "devnet/effect/Chain"
import * as Devnet from "devnet/effect/Devnet"
import { superchain } from "devnet/modules/relayer"

/** The bundled superchain with two L2s, for the relayer tests. */
export const op = superchain({ l2: [901, 902] })

/** An L1 and two OP Stack L2s of the bundled superchain. */
export const chains = {
  l1: Chain.ethereum(op.l1),
  op: Chain.opStack({ parent: "l1", ...op.l2[901] }),
  op2: Chain.opStack({ parent: "l1", ...op.l2[902] })
} as const

/** A plain devnet over `chains`, without a relayer. */
export class Plain extends Devnet.make("relayer-plain").add(chains) {}

/** The L1 → L2 alias of a contract address (`OptimismPortal` aliases contract depositors). */
export const alias = (address: `0x${string}`): `0x${string}` =>
  `0x${
    ((BigInt(address) + BigInt("0x1111000000000000000000000000000000001111")) % (BigInt(1) << BigInt(160)))
      .toString(16)
      .padStart(40, "0")
  }`
