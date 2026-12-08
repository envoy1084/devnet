// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IOutbox {
    function l2ToL1Sender() external view returns (address);
}

/// An L1 target of Arbitrum L2-to-L1 messages: it records the L2 sender the outbox reports and the value received.
contract OutboxReceiver {
    address public lastL2Sender;
    uint256 public received;

    function receiveMessage() external payable {
        lastL2Sender = IOutbox(msg.sender).l2ToL1Sender();
        received += msg.value;
    }
}
