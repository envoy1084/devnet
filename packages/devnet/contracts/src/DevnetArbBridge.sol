// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.30;

/// A devnet stand-in for Arbitrum's L1 bridge, Inbox and Outbox, for relaying between an anvil L1 and a
/// nitro-devnode L2 (which has no L1 of its own). Deposits and retryable tickets are recorded as `MessageDelivered`
/// events and keep their ETH here; the devnet relayer executes them on the L2. L2-to-L1 messages are executed here by
/// the relayer, with `l2ToL1Sender()` set to the L2 sender during the call, as the Outbox does.
///
/// Storage: slot 0 the relayer, slot 1 the message count, slot 2 the L2 sender of the call in progress.
contract DevnetArbBridge {
    uint8 internal constant KIND_RETRYABLE = 9;
    uint8 internal constant KIND_DEPOSIT = 12;

    address public relayer;
    uint256 public messageCount;
    address internal currentL2Sender;

    event MessageDelivered(
        uint256 indexed messageIndex, uint8 kind, address indexed from, address indexed to, uint256 value, bytes data
    );
    event L2ToL1Executed(address indexed l2Sender, address indexed to, uint256 value, bytes data);

    error OnlyRelayer();
    error CallFailed(bytes returnData);

    /// Deposits ETH to the sender's address on the L2.
    function depositEth() external payable returns (uint256) {
        return _deliver(KIND_DEPOSIT, msg.sender, msg.sender, msg.value, "");
    }

    /// Arbitrum's `Inbox.createRetryableTicket`: the call is made on the L2 with `l2CallValue`. Gas and refund
    /// parameters are accepted and ignored.
    function createRetryableTicket(
        address to,
        uint256 l2CallValue,
        uint256,
        address,
        address,
        uint256,
        uint256,
        bytes calldata data
    ) external payable returns (uint256) {
        return _deliver(KIND_RETRYABLE, msg.sender, to, l2CallValue, data);
    }

    /// Executes an L2-to-L1 message; the relayer only.
    function executeL2ToL1(address l2Sender, address to, uint256 value, bytes calldata data) external {
        if (msg.sender != relayer) revert OnlyRelayer();
        currentL2Sender = l2Sender;
        (bool ok, bytes memory returned) = to.call{ value: value }(data);
        currentL2Sender = address(0);
        if (!ok) revert CallFailed(returned);
        emit L2ToL1Executed(l2Sender, to, value, data);
    }

    /// The L2 sender of the L2-to-L1 message being executed, as Arbitrum's `Outbox.l2ToL1Sender()`.
    function l2ToL1Sender() external view returns (address) {
        return currentL2Sender;
    }

    receive() external payable { }

    function _deliver(uint8 kind, address from, address to, uint256 value, bytes memory data) internal returns (uint256 index) {
        index = messageCount++;
        emit MessageDelivered(index, kind, from, to, value, data);
    }
}
