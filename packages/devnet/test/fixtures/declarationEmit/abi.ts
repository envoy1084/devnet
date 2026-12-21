// The artifact the fixture's modules deploy. The check never runs it, so the bytecode is a stub.

export const counterAbi = [
  { type: "constructor", inputs: [{ name: "start", type: "uint256" }], stateMutability: "nonpayable" },
  { type: "function", name: "count", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "increment", inputs: [], outputs: [], stateMutability: "nonpayable" },
  {
    type: "event",
    name: "Incremented",
    inputs: [{ name: "by", type: "address", indexed: true }, { name: "count", type: "uint256", indexed: false }],
    anonymous: false
  }
] as const

export const counterBytecode = "0x00"
