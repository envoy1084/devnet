// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// Every way a call can revert, for revert decoding.
contract Errors {
    error Insufficient(uint256 available, uint256 required);
    /// Shares its selector (0x42966c68) with `collate_propagate_storage(bytes16)` in `Clash`.
    error burn(uint256 amount);

    function requireReason() external pure {
        require(false, "Errors: nope");
    }

    function custom(uint256 available, uint256 required) external pure {
        revert Insufficient(available, required);
    }

    function clash() external pure {
        revert burn(7);
    }

    function panicAssert() external pure {
        assert(false);
    }

    function panicDivide(uint256 divisor) external pure returns (uint256) {
        return 1 / divisor;
    }

    function empty() external pure {
        revert();
    }

    /// Reverts with an error no ABI here declares.
    function foreign() external pure {
        bytes memory data = abi.encodeWithSignature("Foreign(uint256)", 7);
        assembly {
            revert(add(data, 32), mload(data))
        }
    }

    /// Calls `custom(1, 2)` on `callee` and re-throws its revert data.
    function bubble(address callee) external {
        (bool ok, bytes memory data) = callee.call(abi.encodeWithSignature("custom(uint256,uint256)", 1, 2));
        if (!ok) {
            assembly {
                revert(add(data, 32), mload(data))
            }
        }
    }
}

/// The other half of the selector clash.
contract Clash {
    error collate_propagate_storage(bytes16 data);

    function clash() external pure {
        revert collate_propagate_storage(bytes16(uint128(7)));
    }
}
