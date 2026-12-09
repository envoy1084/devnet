// The ABIs and bytecode of two small contracts, compiled with solc 0.8.30 from
// packages/devnet/test/fixtures/contracts:
//
//   contract Counter {
//     uint256 public count;
//     event Incremented(address indexed by, uint256 count);
//     constructor(uint256 start) { count = start; }
//     function increment() external { count += 1; emit Incremented(msg.sender, count); }
//     function set(uint256 value) external { count = value; }
//   }
//
//   contract TimeLock {
//     uint256 public immutable unlockAt;
//     error Locked(uint256 timestamp, uint256 unlockAt);
//     constructor(uint256 at) { unlockAt = at; }
//     function check() external view returns (uint256) {
//       if (block.timestamp < unlockAt) revert Locked(block.timestamp, unlockAt);
//       return block.timestamp;
//     }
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

const timeLockAbi = [
  {
    "type": "constructor",
    "inputs": [
      {
        "name": "at",
        "type": "uint256",
        "internalType": "uint256"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "check",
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
    "name": "unlockAt",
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
    "type": "error",
    "name": "Locked",
    "inputs": [
      {
        "name": "timestamp",
        "type": "uint256",
        "internalType": "uint256"
      },
      {
        "name": "unlockAt",
        "type": "uint256",
        "internalType": "uint256"
      }
    ]
  }
] as const

const timeLockBytecode =
  "0x60a060405234801561000f575f5ffd5b5060405161024338038061024383398181016040528101906100319190610076565b8060808181525050506100a1565b5f5ffd5b5f819050919050565b61005581610043565b811461005f575f5ffd5b50565b5f815190506100708161004c565b92915050565b5f6020828403121561008b5761008a61003f565b5b5f61009884828501610062565b91505092915050565b60805161017e6100c55f395f818160770152818160a00152610104015261017e5ff3fe608060405234801561000f575f5ffd5b5060043610610034575f3560e01c8063919840ad14610038578063aa5dec6f14610056575b5f5ffd5b610040610074565b60405161004d919061013e565b60405180910390f35b61005e610102565b60405161006b919061013e565b60405180910390f35b5f7f00000000000000000000000000000000000000000000000000000000000000004210156100fc57427f00000000000000000000000000000000000000000000000000000000000000006040517f907fece20000000000000000000000000000000000000000000000000000000081526004016100f3929190610157565b60405180910390fd5b42905090565b7f000000000000000000000000000000000000000000000000000000000000000081565b5f819050919050565b61013881610126565b82525050565b5f6020820190506101515f83018461012f565b92915050565b5f60408201905061016a5f83018561012f565b610177602083018461012f565b939250505056" as const

export const Counter = { contractName: "Counter", abi: counterAbi, bytecode: counterBytecode } as const

export const TimeLock = { contractName: "TimeLock", abi: timeLockAbi, bytecode: timeLockBytecode } as const
