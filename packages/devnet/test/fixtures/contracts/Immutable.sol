// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// An immutable set by the constructor: its runtime code cannot be etched as is.
contract Immutable {
    uint256 public immutable seed;

    constructor(uint256 initial) {
        seed = initial;
    }
}
