// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// Reverts until `unlockAt`, for devnet's simulateAt tests.
contract TimeLock {
    uint256 public immutable unlockAt;

    error Locked(uint256 timestamp, uint256 unlockAt);

    constructor(uint256 at) {
        unlockAt = at;
    }

    function check() external view returns (uint256) {
        if (block.timestamp < unlockAt) revert Locked(block.timestamp, unlockAt);
        return block.timestamp;
    }
}
