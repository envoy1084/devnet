// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IL2ToL2CrossDomainMessenger {
    function successfulMessages(bytes32 messageHash) external view returns (bool);
}

/// An interop target that needs another message relayed first: `act(hash)` reverts with
/// `RequiredMessageNotSuccessful(hash)` until the messenger has relayed `hash` (zero needs nothing).
contract Dependent {
    error RequiredMessageNotSuccessful(bytes32 messageHash);

    event Acted(bytes32 dependency);

    uint256 public calls;

    function act(bytes32 dependency) external {
        if (
            dependency != bytes32(0)
                && !IL2ToL2CrossDomainMessenger(0x4200000000000000000000000000000000000023).successfulMessages(dependency)
        ) revert RequiredMessageNotSuccessful(dependency);
        calls++;
        emit Acted(dependency);
    }
}
