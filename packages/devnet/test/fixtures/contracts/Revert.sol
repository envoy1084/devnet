// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// Reverts in different ways, one call deep, for devnet's revert decoding tests.
contract Inner {
    error Denied(address caller, uint256 code);

    function deny(uint256 code) external view {
        revert Denied(msg.sender, code);
    }

    function fail(string calldata reason) external pure {
        revert(reason);
    }

    function overflow(uint256 value) external pure returns (uint256) {
        return value + type(uint256).max;
    }
}

contract Outer {
    Inner public immutable inner;

    constructor() {
        inner = new Inner();
    }

    function callDeny(uint256 code) external {
        inner.deny(code);
    }

    function callFail(string calldata reason) external {
        inner.fail(reason);
    }

    function callOverflow(uint256 value) external {
        inner.overflow(value);
    }

    function succeed() external {}
}
