// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// Overloaded, anonymous and indexed-dynamic events, for log decoding.
contract Events {
    event Transfer(address indexed from, address indexed to, uint256 value);
    event Transfer(address indexed from, address indexed to, uint256 value, bytes data);
    event Note(string indexed topic, bytes payload);
    event Anonymous(uint256 value) anonymous;

    function emitAll() external {
        emit Transfer(msg.sender, address(1), 1);
        emit Transfer(msg.sender, address(2), 2, hex"01");
        emit Note("hello", hex"beef");
        emit Anonymous(3);
    }
}
