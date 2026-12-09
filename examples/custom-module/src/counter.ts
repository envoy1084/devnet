// Counter.sol, compiled with solc 0.8.30 (packages/devnet/test/fixtures/contracts):
//
//   contract Counter {
//     uint256 public count;
//     event Incremented(address indexed by, uint256 count);
//     constructor(uint256 start) { count = start; }
//     function increment() external { count += 1; emit Incremented(msg.sender, count); }
//     function set(uint256 value) external { count = value; }
//   }

const counterAbi = [
  {
    "type": "constructor",
    "inputs": [
      {
        "name": "start",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "count",
    "inputs": [],
    "outputs": [
      {
        "name": "",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "view"
  },
  {
    "type": "function",
    "name": "increment",
    "inputs": [],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "set",
    "inputs": [
      {
        "name": "value",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "outputs": [],
    "stateMutability": "nonpayable"
  },
  {
    "type": "event",
    "name": "Incremented",
    "inputs": [
      {
        "name": "by",
        "type": "address",
        "indexed": true,
        "internalType": "address"
      },
      {
        "name": "count",
        "type": "uint256",
        "indexed": false,
        "internalType": "uint256"
      }
    ],
    "anonymous": false
  }
] as const

const counterBytecode =
  "0x6080604052348015600e575f5ffd5b506040516102863803806102868339818101604052810190602e9190606b565b805f81905550506091565b5f5ffd5b5f819050919050565b604d81603d565b81146056575f5ffd5b50565b5f815190506065816046565b92915050565b5f60208284031215607d57607c6039565b5b5f6088848285016059565b91505092915050565b6101e88061009e5f395ff3fe608060405234801561000f575f5ffd5b506004361061003f575f3560e01c806306661abd1461004357806360fe47b114610061578063d09de08a1461007d575b5f5ffd5b61004b610087565b6040516100589190610116565b60405180910390f35b61007b6004803603810190610076919061015d565b61008c565b005b610085610095565b005b5f5481565b805f8190555050565b60015f5f8282546100a691906101b5565b925050819055503373ffffffffffffffffffffffffffffffffffffffff167f38ac789ed44572701765277c4d0970f2db1c1a571ed39e84358095ae4eaa54205f546040516100f49190610116565b60405180910390a2565b5f819050919050565b610110816100fe565b82525050565b5f6020820190506101295f830184610107565b92915050565b5f5ffd5b61013c816100fe565b8114610146575f5ffd5b50565b5f8135905061015781610133565b92915050565b5f602082840312156101725761017161012f565b5b5f61017f84828501610149565b91505092915050565b7f4e487b71000000000000000000000000000000000000000000000000000000005f52601160045260245ffd5b5f6101bf826100fe565b91506101ca836100fe565b92508282019050808211156101e2576101e1610188565b5b9291505056" as const

export const Counter = { contractName: "Counter", abi: counterAbi, bytecode: counterBytecode } as const
