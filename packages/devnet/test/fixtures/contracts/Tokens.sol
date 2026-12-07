// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// ERC-20 balance layouts for devnet's funding tests. Only what funding reads is implemented.

/// Vyper's mapping order: the balance of `holder` is at keccak256(slot ‖ holder), slot 3.
contract TokenVyperOrder {
    function balanceOf(address holder) external view returns (uint256 amount) {
        bytes32 slot = keccak256(abi.encode(uint256(3), holder));
        assembly {
            amount := sload(slot)
        }
    }
}

/// Solady's seeded layout: the balance of `holder` is at keccak256(holder ‖ seed) over 32 bytes from 0x0c.
contract TokenSolady {
    uint256 private constant SEED = 0x87a211a2;

    function balanceOf(address holder) external view returns (uint256 amount) {
        assembly {
            mstore(0x0c, SEED)
            mstore(0x00, holder)
            amount := sload(keccak256(0x0c, 0x20))
        }
    }
}

/// A 255-bit balance packed with a flag in the top bit.
contract TokenPacked {
    mapping(address => uint256) private data;

    function balanceOf(address holder) external view returns (uint256) {
        return data[holder] & ((uint256(1) << 255) - 1);
    }

    function flagged(address holder) external view returns (bool) {
        return data[holder] >> 255 == 1;
    }

    function setFlag(address holder) external {
        data[holder] |= uint256(1) << 255;
    }
}

/// An ERC-1967 proxy: every call runs the implementation's code on the proxy's storage.
contract TokenProxy {
    bytes32 private constant IMPLEMENTATION = 0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc;

    constructor(address implementation) {
        assembly {
            sstore(IMPLEMENTATION, implementation)
        }
    }

    fallback() external payable {
        assembly {
            let implementation := sload(IMPLEMENTATION)
            calldatacopy(0, 0, calldatasize())
            let ok := delegatecall(gas(), implementation, 0, calldatasize(), 0, 0)
            returndatacopy(0, 0, returndatasize())
            switch ok
            case 0 { revert(0, returndatasize()) }
            default { return(0, returndatasize()) }
        }
    }
}

/// A rebasing token: balances are shares times an index, so no storage word holds a balance.
contract TokenShares {
    mapping(address => uint256) public shares;
    uint256 public index = 3;

    function balanceOf(address holder) external view returns (uint256) {
        return shares[holder] * index;
    }

    function mint(address to, uint256 amount) external {
        require(amount % index == 0, "amount");
        shares[to] += amount / index;
    }
}
