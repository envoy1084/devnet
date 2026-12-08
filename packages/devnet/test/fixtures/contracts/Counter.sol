// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// A counter: the simplest contract with a constructor argument, a write and an event.
contract Counter {
    uint256 public count;

    event Incremented(address indexed by, uint256 count);

    constructor(uint256 start) {
        count = start;
    }

    function increment() external {
        count += 1;
        emit Incremented(msg.sender, count);
    }

    function set(uint256 value) external {
        count = value;
    }
}
