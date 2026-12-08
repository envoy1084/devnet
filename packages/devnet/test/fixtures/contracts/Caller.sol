// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Counter} from "./Counter.sol";

contract Child {
    uint256 public value;

    constructor(uint256 initial) {
        value = initial;
    }
}

/// One call of each kind: CALL, DELEGATECALL, STATICCALL, CREATE and CREATE2.
contract Caller {
    uint256 public count;

    event Created(address child, address child2);

    function run(address counter) external returns (address child, address child2) {
        Counter(counter).increment();
        (bool ok,) = counter.delegatecall(abi.encodeWithSignature("set(uint256)", 5));
        require(ok, "Caller: delegatecall failed");
        Counter(counter).count();
        child = address(new Child(1));
        child2 = address(new Child{salt: bytes32(uint256(1))}(2));
        emit Created(child, child2);
    }
}
