/**
 * The ABIs of the canonical singletons whose bytecode devnet ships as data: Multicall3 (mds1/multicall3) and Permit2
 * (Uniswap/permit2), both MIT, written from their interfaces, and ERC-6492's UniversalSigValidator
 * (AmbireTech/signature-validator, CC0-1.0), from its compiled source.
 *
 * @since 0.0.1
 */

/**
 * Multicall3's full interface (viem's `multicall3Abi` has only what `client.multicall` needs).
 *
 * @since 0.0.1
 */
export const multicall3Abi = [
  {
    "name": "aggregate",
    "type": "function",
    "stateMutability": "payable",
    "inputs": [
      {
        "type": "tuple[]",
        "name": "calls",
        "components": [
          {
            "type": "address",
            "name": "target"
          },
          {
            "type": "bytes",
            "name": "callData"
          }
        ]
      }
    ],
    "outputs": [
      {
        "type": "uint256",
        "name": "blockNumber"
      },
      {
        "type": "bytes[]",
        "name": "returnData"
      }
    ]
  },
  {
    "name": "aggregate3",
    "type": "function",
    "stateMutability": "payable",
    "inputs": [
      {
        "type": "tuple[]",
        "name": "calls",
        "components": [
          {
            "type": "address",
            "name": "target"
          },
          {
            "type": "bool",
            "name": "allowFailure"
          },
          {
            "type": "bytes",
            "name": "callData"
          }
        ]
      }
    ],
    "outputs": [
      {
        "type": "tuple[]",
        "name": "returnData",
        "components": [
          {
            "type": "bool",
            "name": "success"
          },
          {
            "type": "bytes",
            "name": "returnData"
          }
        ]
      }
    ]
  },
  {
    "name": "aggregate3Value",
    "type": "function",
    "stateMutability": "payable",
    "inputs": [
      {
        "type": "tuple[]",
        "name": "calls",
        "components": [
          {
            "type": "address",
            "name": "target"
          },
          {
            "type": "bool",
            "name": "allowFailure"
          },
          {
            "type": "uint256",
            "name": "value"
          },
          {
            "type": "bytes",
            "name": "callData"
          }
        ]
      }
    ],
    "outputs": [
      {
        "type": "tuple[]",
        "name": "returnData",
        "components": [
          {
            "type": "bool",
            "name": "success"
          },
          {
            "type": "bytes",
            "name": "returnData"
          }
        ]
      }
    ]
  },
  {
    "name": "blockAndAggregate",
    "type": "function",
    "stateMutability": "payable",
    "inputs": [
      {
        "type": "tuple[]",
        "name": "calls",
        "components": [
          {
            "type": "address",
            "name": "target"
          },
          {
            "type": "bytes",
            "name": "callData"
          }
        ]
      }
    ],
    "outputs": [
      {
        "type": "uint256",
        "name": "blockNumber"
      },
      {
        "type": "bytes32",
        "name": "blockHash"
      },
      {
        "type": "tuple[]",
        "name": "returnData",
        "components": [
          {
            "type": "bool",
            "name": "success"
          },
          {
            "type": "bytes",
            "name": "returnData"
          }
        ]
      }
    ]
  },
  {
    "name": "getBasefee",
    "type": "function",
    "stateMutability": "view",
    "inputs": [],
    "outputs": [
      {
        "type": "uint256",
        "name": "basefee"
      }
    ]
  },
  {
    "name": "getBlockHash",
    "type": "function",
    "stateMutability": "view",
    "inputs": [
      {
        "type": "uint256",
        "name": "blockNumber"
      }
    ],
    "outputs": [
      {
        "type": "bytes32",
        "name": "blockHash"
      }
    ]
  },
  {
    "name": "getBlockNumber",
    "type": "function",
    "stateMutability": "view",
    "inputs": [],
    "outputs": [
      {
        "type": "uint256",
        "name": "blockNumber"
      }
    ]
  },
  {
    "name": "getChainId",
    "type": "function",
    "stateMutability": "view",
    "inputs": [],
    "outputs": [
      {
        "type": "uint256",
        "name": "chainid"
      }
    ]
  },
  {
    "name": "getCurrentBlockCoinbase",
    "type": "function",
    "stateMutability": "view",
    "inputs": [],
    "outputs": [
      {
        "type": "address",
        "name": "coinbase"
      }
    ]
  },
  {
    "name": "getCurrentBlockDifficulty",
    "type": "function",
    "stateMutability": "view",
    "inputs": [],
    "outputs": [
      {
        "type": "uint256",
        "name": "difficulty"
      }
    ]
  },
  {
    "name": "getCurrentBlockGasLimit",
    "type": "function",
    "stateMutability": "view",
    "inputs": [],
    "outputs": [
      {
        "type": "uint256",
        "name": "gaslimit"
      }
    ]
  },
  {
    "name": "getCurrentBlockTimestamp",
    "type": "function",
    "stateMutability": "view",
    "inputs": [],
    "outputs": [
      {
        "type": "uint256",
        "name": "timestamp"
      }
    ]
  },
  {
    "name": "getEthBalance",
    "type": "function",
    "stateMutability": "view",
    "inputs": [
      {
        "type": "address",
        "name": "addr"
      }
    ],
    "outputs": [
      {
        "type": "uint256",
        "name": "balance"
      }
    ]
  },
  {
    "name": "getLastBlockHash",
    "type": "function",
    "stateMutability": "view",
    "inputs": [],
    "outputs": [
      {
        "type": "bytes32",
        "name": "blockHash"
      }
    ]
  },
  {
    "name": "tryAggregate",
    "type": "function",
    "stateMutability": "payable",
    "inputs": [
      {
        "type": "bool",
        "name": "requireSuccess"
      },
      {
        "type": "tuple[]",
        "name": "calls",
        "components": [
          {
            "type": "address",
            "name": "target"
          },
          {
            "type": "bytes",
            "name": "callData"
          }
        ]
      }
    ],
    "outputs": [
      {
        "type": "tuple[]",
        "name": "returnData",
        "components": [
          {
            "type": "bool",
            "name": "success"
          },
          {
            "type": "bytes",
            "name": "returnData"
          }
        ]
      }
    ]
  },
  {
    "name": "tryBlockAndAggregate",
    "type": "function",
    "stateMutability": "payable",
    "inputs": [
      {
        "type": "bool",
        "name": "requireSuccess"
      },
      {
        "type": "tuple[]",
        "name": "calls",
        "components": [
          {
            "type": "address",
            "name": "target"
          },
          {
            "type": "bytes",
            "name": "callData"
          }
        ]
      }
    ],
    "outputs": [
      {
        "type": "uint256",
        "name": "blockNumber"
      },
      {
        "type": "bytes32",
        "name": "blockHash"
      },
      {
        "type": "tuple[]",
        "name": "returnData",
        "components": [
          {
            "type": "bool",
            "name": "success"
          },
          {
            "type": "bytes",
            "name": "returnData"
          }
        ]
      }
    ]
  }
] as const

/**
 * Permit2's full ABI: allowance transfer, signature transfer and EIP-712, with their events and errors.
 *
 * @since 0.0.1
 */
export const permit2Abi = [
  {
    "name": "DOMAIN_SEPARATOR",
    "type": "function",
    "stateMutability": "view",
    "inputs": [],
    "outputs": [
      {
        "type": "bytes32"
      }
    ]
  },
  {
    "name": "allowance",
    "type": "function",
    "stateMutability": "view",
    "inputs": [
      {
        "type": "address",
        "name": "user"
      },
      {
        "type": "address",
        "name": "token"
      },
      {
        "type": "address",
        "name": "spender"
      }
    ],
    "outputs": [
      {
        "type": "uint160",
        "name": "amount"
      },
      {
        "type": "uint48",
        "name": "expiration"
      },
      {
        "type": "uint48",
        "name": "nonce"
      }
    ]
  },
  {
    "name": "approve",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      {
        "type": "address",
        "name": "token"
      },
      {
        "type": "address",
        "name": "spender"
      },
      {
        "type": "uint160",
        "name": "amount"
      },
      {
        "type": "uint48",
        "name": "expiration"
      }
    ],
    "outputs": []
  },
  {
    "name": "invalidateNonces",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      {
        "type": "address",
        "name": "token"
      },
      {
        "type": "address",
        "name": "spender"
      },
      {
        "type": "uint48",
        "name": "newNonce"
      }
    ],
    "outputs": []
  },
  {
    "name": "invalidateUnorderedNonces",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      {
        "type": "uint256",
        "name": "wordPos"
      },
      {
        "type": "uint256",
        "name": "mask"
      }
    ],
    "outputs": []
  },
  {
    "name": "lockdown",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      {
        "type": "tuple[]",
        "name": "approvals",
        "components": [
          {
            "type": "address",
            "name": "token"
          },
          {
            "type": "address",
            "name": "spender"
          }
        ]
      }
    ],
    "outputs": []
  },
  {
    "name": "nonceBitmap",
    "type": "function",
    "stateMutability": "view",
    "inputs": [
      {
        "type": "address",
        "name": "owner"
      },
      {
        "type": "uint256",
        "name": "wordPos"
      }
    ],
    "outputs": [
      {
        "type": "uint256"
      }
    ]
  },
  {
    "name": "permit",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      {
        "type": "address",
        "name": "owner"
      },
      {
        "type": "tuple",
        "name": "permitSingle",
        "components": [
          {
            "type": "tuple",
            "name": "details",
            "components": [
              {
                "type": "address",
                "name": "token"
              },
              {
                "type": "uint160",
                "name": "amount"
              },
              {
                "type": "uint48",
                "name": "expiration"
              },
              {
                "type": "uint48",
                "name": "nonce"
              }
            ]
          },
          {
            "type": "address",
            "name": "spender"
          },
          {
            "type": "uint256",
            "name": "sigDeadline"
          }
        ]
      },
      {
        "type": "bytes",
        "name": "signature"
      }
    ],
    "outputs": []
  },
  {
    "name": "permit",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      {
        "type": "address",
        "name": "owner"
      },
      {
        "type": "tuple",
        "name": "permitBatch",
        "components": [
          {
            "type": "tuple[]",
            "name": "details",
            "components": [
              {
                "type": "address",
                "name": "token"
              },
              {
                "type": "uint160",
                "name": "amount"
              },
              {
                "type": "uint48",
                "name": "expiration"
              },
              {
                "type": "uint48",
                "name": "nonce"
              }
            ]
          },
          {
            "type": "address",
            "name": "spender"
          },
          {
            "type": "uint256",
            "name": "sigDeadline"
          }
        ]
      },
      {
        "type": "bytes",
        "name": "signature"
      }
    ],
    "outputs": []
  },
  {
    "name": "transferFrom",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      {
        "type": "address",
        "name": "from"
      },
      {
        "type": "address",
        "name": "to"
      },
      {
        "type": "uint160",
        "name": "amount"
      },
      {
        "type": "address",
        "name": "token"
      }
    ],
    "outputs": []
  },
  {
    "name": "transferFrom",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      {
        "type": "tuple[]",
        "name": "transferDetails",
        "components": [
          {
            "type": "address",
            "name": "from"
          },
          {
            "type": "address",
            "name": "to"
          },
          {
            "type": "uint160",
            "name": "amount"
          },
          {
            "type": "address",
            "name": "token"
          }
        ]
      }
    ],
    "outputs": []
  },
  {
    "name": "permitTransferFrom",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      {
        "type": "tuple",
        "name": "permit",
        "components": [
          {
            "type": "tuple",
            "name": "permitted",
            "components": [
              {
                "type": "address",
                "name": "token"
              },
              {
                "type": "uint256",
                "name": "amount"
              }
            ]
          },
          {
            "type": "uint256",
            "name": "nonce"
          },
          {
            "type": "uint256",
            "name": "deadline"
          }
        ]
      },
      {
        "type": "tuple",
        "name": "transferDetails",
        "components": [
          {
            "type": "address",
            "name": "to"
          },
          {
            "type": "uint256",
            "name": "requestedAmount"
          }
        ]
      },
      {
        "type": "address",
        "name": "owner"
      },
      {
        "type": "bytes",
        "name": "signature"
      }
    ],
    "outputs": []
  },
  {
    "name": "permitTransferFrom",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      {
        "type": "tuple",
        "name": "permit",
        "components": [
          {
            "type": "tuple[]",
            "name": "permitted",
            "components": [
              {
                "type": "address",
                "name": "token"
              },
              {
                "type": "uint256",
                "name": "amount"
              }
            ]
          },
          {
            "type": "uint256",
            "name": "nonce"
          },
          {
            "type": "uint256",
            "name": "deadline"
          }
        ]
      },
      {
        "type": "tuple[]",
        "name": "transferDetails",
        "components": [
          {
            "type": "address",
            "name": "to"
          },
          {
            "type": "uint256",
            "name": "requestedAmount"
          }
        ]
      },
      {
        "type": "address",
        "name": "owner"
      },
      {
        "type": "bytes",
        "name": "signature"
      }
    ],
    "outputs": []
  },
  {
    "name": "permitWitnessTransferFrom",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      {
        "type": "tuple",
        "name": "permit",
        "components": [
          {
            "type": "tuple",
            "name": "permitted",
            "components": [
              {
                "type": "address",
                "name": "token"
              },
              {
                "type": "uint256",
                "name": "amount"
              }
            ]
          },
          {
            "type": "uint256",
            "name": "nonce"
          },
          {
            "type": "uint256",
            "name": "deadline"
          }
        ]
      },
      {
        "type": "tuple",
        "name": "transferDetails",
        "components": [
          {
            "type": "address",
            "name": "to"
          },
          {
            "type": "uint256",
            "name": "requestedAmount"
          }
        ]
      },
      {
        "type": "address",
        "name": "owner"
      },
      {
        "type": "bytes32",
        "name": "witness"
      },
      {
        "type": "string",
        "name": "witnessTypeString"
      },
      {
        "type": "bytes",
        "name": "signature"
      }
    ],
    "outputs": []
  },
  {
    "name": "permitWitnessTransferFrom",
    "type": "function",
    "stateMutability": "nonpayable",
    "inputs": [
      {
        "type": "tuple",
        "name": "permit",
        "components": [
          {
            "type": "tuple[]",
            "name": "permitted",
            "components": [
              {
                "type": "address",
                "name": "token"
              },
              {
                "type": "uint256",
                "name": "amount"
              }
            ]
          },
          {
            "type": "uint256",
            "name": "nonce"
          },
          {
            "type": "uint256",
            "name": "deadline"
          }
        ]
      },
      {
        "type": "tuple[]",
        "name": "transferDetails",
        "components": [
          {
            "type": "address",
            "name": "to"
          },
          {
            "type": "uint256",
            "name": "requestedAmount"
          }
        ]
      },
      {
        "type": "address",
        "name": "owner"
      },
      {
        "type": "bytes32",
        "name": "witness"
      },
      {
        "type": "string",
        "name": "witnessTypeString"
      },
      {
        "type": "bytes",
        "name": "signature"
      }
    ],
    "outputs": []
  },
  {
    "name": "Approval",
    "type": "event",
    "inputs": [
      {
        "type": "address",
        "name": "owner",
        "indexed": true
      },
      {
        "type": "address",
        "name": "token",
        "indexed": true
      },
      {
        "type": "address",
        "name": "spender",
        "indexed": true
      },
      {
        "type": "uint160",
        "name": "amount"
      },
      {
        "type": "uint48",
        "name": "expiration"
      }
    ]
  },
  {
    "name": "Permit",
    "type": "event",
    "inputs": [
      {
        "type": "address",
        "name": "owner",
        "indexed": true
      },
      {
        "type": "address",
        "name": "token",
        "indexed": true
      },
      {
        "type": "address",
        "name": "spender",
        "indexed": true
      },
      {
        "type": "uint160",
        "name": "amount"
      },
      {
        "type": "uint48",
        "name": "expiration"
      },
      {
        "type": "uint48",
        "name": "nonce"
      }
    ]
  },
  {
    "name": "Lockdown",
    "type": "event",
    "inputs": [
      {
        "type": "address",
        "name": "owner",
        "indexed": true
      },
      {
        "type": "address",
        "name": "token"
      },
      {
        "type": "address",
        "name": "spender"
      }
    ]
  },
  {
    "name": "NonceInvalidation",
    "type": "event",
    "inputs": [
      {
        "type": "address",
        "name": "owner",
        "indexed": true
      },
      {
        "type": "address",
        "name": "token",
        "indexed": true
      },
      {
        "type": "address",
        "name": "spender",
        "indexed": true
      },
      {
        "type": "uint48",
        "name": "newNonce"
      },
      {
        "type": "uint48",
        "name": "oldNonce"
      }
    ]
  },
  {
    "name": "UnorderedNonceInvalidation",
    "type": "event",
    "inputs": [
      {
        "type": "address",
        "name": "owner",
        "indexed": true
      },
      {
        "type": "uint256",
        "name": "word"
      },
      {
        "type": "uint256",
        "name": "mask"
      }
    ]
  },
  {
    "name": "AllowanceExpired",
    "type": "error",
    "inputs": [
      {
        "type": "uint256",
        "name": "deadline"
      }
    ]
  },
  {
    "name": "ExcessiveInvalidation",
    "type": "error",
    "inputs": []
  },
  {
    "name": "InsufficientAllowance",
    "type": "error",
    "inputs": [
      {
        "type": "uint256",
        "name": "amount"
      }
    ]
  },
  {
    "name": "InvalidAmount",
    "type": "error",
    "inputs": [
      {
        "type": "uint256",
        "name": "maxAmount"
      }
    ]
  },
  {
    "name": "InvalidContractSignature",
    "type": "error",
    "inputs": []
  },
  {
    "name": "InvalidNonce",
    "type": "error",
    "inputs": []
  },
  {
    "name": "InvalidSignature",
    "type": "error",
    "inputs": []
  },
  {
    "name": "InvalidSignatureLength",
    "type": "error",
    "inputs": []
  },
  {
    "name": "InvalidSigner",
    "type": "error",
    "inputs": []
  },
  {
    "name": "LengthMismatch",
    "type": "error",
    "inputs": []
  },
  {
    "name": "SignatureExpired",
    "type": "error",
    "inputs": [
      {
        "type": "uint256",
        "name": "signatureDeadline"
      }
    ]
  }
] as const

/**
 * ERC-6492's UniversalSigValidator: validates ECDSA, ERC-1271 and counterfactual (ERC-6492-wrapped) signatures.
 *
 * @since 0.0.1
 */
export const universalSigValidatorAbi = [
  {
    "type": "function",
    "name": "isValidSig",
    "inputs": [
      {
        "name": "_signer",
        "type": "address"
      },
      {
        "name": "_hash",
        "type": "bytes32"
      },
      {
        "name": "_signature",
        "type": "bytes"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "isValidSigImpl",
    "inputs": [
      {
        "name": "_signer",
        "type": "address"
      },
      {
        "name": "_hash",
        "type": "bytes32"
      },
      {
        "name": "_signature",
        "type": "bytes"
      },
      {
        "name": "allowSideEffects",
        "type": "bool"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "function",
    "name": "isValidSigWithSideEffects",
    "inputs": [
      {
        "name": "_signer",
        "type": "address"
      },
      {
        "name": "_hash",
        "type": "bytes32"
      },
      {
        "name": "_signature",
        "type": "bytes"
      }
    ],
    "outputs": [
      {
        "name": "",
        "type": "bool"
      }
    ],
    "stateMutability": "nonpayable"
  },
  {
    "type": "error",
    "name": "ERC1271Revert",
    "inputs": [
      {
        "name": "error",
        "type": "bytes"
      }
    ]
  },
  {
    "type": "error",
    "name": "ERC6492DeployFailed",
    "inputs": [
      {
        "name": "error",
        "type": "bytes"
      }
    ]
  }
] as const
