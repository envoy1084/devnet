// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// An external library: a contract using it must be linked to its address.
library MathLib {
    function triple(uint256 value) external pure returns (uint256) {
        return value * 3;
    }
}

contract UsesLib {
    function triple(uint256 value) external pure returns (uint256) {
        return MathLib.triple(value);
    }
}
