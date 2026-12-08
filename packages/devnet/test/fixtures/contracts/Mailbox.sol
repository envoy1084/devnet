// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// A minimal cross-chain mailbox for the relayer's custom-route tests: dispatch on one chain, deliver once on another.
contract Mailbox {
    event Dispatch(uint256 indexed nonce, address to, bytes data);
    event Delivered(uint256 indexed nonce, bytes data);

    error AlreadyDelivered(uint256 nonce);

    uint256 public nonce;
    mapping(uint256 => bool) public delivered;

    function dispatch(address to, bytes calldata data) external {
        emit Dispatch(nonce++, to, data);
    }

    function deliver(uint256 n, bytes calldata data) external {
        if (delivered[n]) revert AlreadyDelivered(n);
        delivered[n] = true;
        emit Delivered(n, data);
    }
}
