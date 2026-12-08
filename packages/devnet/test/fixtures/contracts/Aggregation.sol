// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.30;

/// Signature aggregation for devnet's tests (EntryPoint v0.7+), written for this repository from ERC-4337: an
/// aggregator whose aggregate is the hash of the operations' own signatures, and an account that names it.

struct PackedUserOperation {
    address sender;
    uint256 nonce;
    bytes initCode;
    bytes callData;
    bytes32 accountGasLimits;
    uint256 preVerificationGas;
    bytes32 gasFees;
    bytes paymasterAndData;
    bytes signature;
}

interface IStakeManagerLike {
    function addStake(uint32 unstakeDelaySec) external payable;
}

/// Keeps each operation's signature (refusing "bad"), and aggregates a bundle's as the hash of all of them, so
/// `validateSignatures` holds only for the operations the aggregate was made for.
contract TestAggregator {
    error BadSignature();

    function validateUserOpSignature(PackedUserOperation calldata op) external pure returns (bytes memory) {
        if (keccak256(op.signature) == keccak256("bad")) revert BadSignature();
        return op.signature;
    }

    function aggregateSignatures(PackedUserOperation[] calldata ops) public pure returns (bytes memory) {
        bytes memory joined;
        for (uint256 i = 0; i < ops.length; i++) {
            joined = bytes.concat(joined, ops[i].signature);
        }
        return abi.encode(keccak256(joined));
    }

    function validateSignatures(PackedUserOperation[] calldata ops, bytes calldata signature) external pure {
        if (keccak256(signature) != keccak256(aggregateSignatures(ops))) revert BadSignature();
    }

    function addStake(IStakeManagerLike entryPoint, uint32 unstakeDelaySec) external payable {
        entryPoint.addStake{value: msg.value}(unstakeDelaySec);
    }
}

/// An account whose signature its aggregator checks: validation names the aggregator and pays the prefund.
contract AggregatedAccount {
    address public immutable aggregator;

    constructor(address aggregator_) {
        aggregator = aggregator_;
    }

    function validateUserOp(PackedUserOperation calldata, bytes32, uint256 missingAccountFunds)
        external
        returns (uint256)
    {
        if (missingAccountFunds > 0) {
            (bool ok,) = payable(msg.sender).call{value: missingAccountFunds}("");
            ok;
        }
        return uint256(uint160(aggregator));
    }

    function execute() external {}

    receive() external payable {}
}
