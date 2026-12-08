// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// ERC-4337 v0.7+'s packed user operation.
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

/// An account for devnet's bundler tests: it accepts any signature, answers with a fixed validation data (so a test
/// can give it a validity window), and has calls whose behaviour depends on the gas left or that revert.
contract TestAccount {
    uint256 public immutable validationData;

    error Refused(uint256 code);

    constructor(uint256 validationData_) payable {
        validationData = validationData_;
    }

    function validateUserOp(PackedUserOperation calldata, bytes32, uint256 missingAccountFunds)
        external
        returns (uint256)
    {
        if (missingAccountFunds > 0) {
            (bool paid,) = payable(msg.sender).call{value: missingAccountFunds}("");
            paid;
        }
        return validationData;
    }

    /// Reverts unless at least `minimum` gas is left when it starts: estimation must search for its limit.
    function needsGas(uint256 minimum) external view {
        require(gasleft() >= minimum, "TestAccount: not enough gas");
    }

    function refuse(uint256 code) external pure {
        revert Refused(code);
    }

    function emitMarker(uint256 marker) external {
        emit Marker(marker);
    }

    event Marker(uint256 marker);

    receive() external payable {}
}
