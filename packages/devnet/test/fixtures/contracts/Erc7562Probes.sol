// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.30;

/// Validation probes for devnet's ERC-7562 tests, written for this repository from the ERC text: an account, a
/// factory and a paymaster (EntryPoint v0.7+) that each run one named action during validation, so every rule can be
/// exercised in every entity, and a target contract with plain and associated storage.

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

interface IEntryPointLike {
    function depositTo(address account) external payable;
    function addStake(uint32 unstakeDelaySec) external payable;
    function balanceOf(address account) external view returns (uint256);
    function incrementNonce(uint192 key) external;
    function withdrawTo(address payable to, uint256 amount) external;
}

/// Storage the probes read and write from outside: slot 0, and a mapping keyed by address (associated storage).
contract ProbeTarget {
    uint256 public plain;
    mapping(address => uint256) public byAccount;
    mapping(address => uint256[4]) public structByAccount;

    function ping() external pure returns (uint256) {
        return 1;
    }

    /// Runs until it is out of gas.
    function burn() external pure {
        for (uint256 i = 0;; i++) {}
    }

    function readPlain() external view returns (uint256) {
        return plain;
    }

    function readOf(address account) external view returns (uint256) {
        return byAccount[account];
    }

    function writeOf(address account) external {
        byAccount[account] += 1;
    }

    /// The third word of the account's struct: associated storage at an offset from the keccak slot.
    function readOffsetOf(address account) external view returns (uint256) {
        return structByAccount[account][2];
    }

    receive() external payable {}
}

/// The actions, by name. Each runs inside the entity that validates (account, factory or paymaster).
abstract contract Actor {
    IEntryPointLike public immutable entryPoint;
    ProbeTarget public immutable target;
    uint256 internal ownSlot;

    /// Every value an action reads is logged, so it is used without touching storage (logs are allowed).
    event Seen(uint256 value);

    constructor(IEntryPointLike entryPoint_, ProbeTarget target_) {
        entryPoint = entryPoint_;
        target = target_;
    }

    function act(bytes memory action) internal {
        bytes32 name = keccak256(action);
        if (action.length == 0) return;
        // Opcodes ERC-7562 bans in validation (OP-011, OP-080 for BALANCE/SELFBALANCE when unstaked).
        if (name == keccak256("TIMESTAMP")) { emit Seen(block.timestamp); return; }
        if (name == keccak256("NUMBER")) { emit Seen(block.number); return; }
        if (name == keccak256("COINBASE")) { emit Seen(uint160(address(block.coinbase))); return; }
        if (name == keccak256("ORIGIN")) { emit Seen(uint160(tx.origin)); return; }
        if (name == keccak256("GASPRICE")) { emit Seen(tx.gasprice); return; }
        if (name == keccak256("GASLIMIT")) { emit Seen(block.gaslimit); return; }
        if (name == keccak256("BASEFEE")) { emit Seen(block.basefee); return; }
        if (name == keccak256("PREVRANDAO")) { emit Seen(block.prevrandao); return; }
        if (name == keccak256("BLOCKHASH")) { emit Seen(uint256(blockhash(0))); return; }
        if (name == keccak256("BLOBBASEFEE")) { emit Seen(block.blobbasefee); return; }
        if (name == keccak256("BLOBHASH")) { emit Seen(uint256(blobhash(0))); return; }
        if (name == keccak256("BALANCE")) { emit Seen(address(target).balance); return; }
        if (name == keccak256("SELFBALANCE")) { emit Seen(address(this).balance); return; }
        // GAS is allowed only right before a call (OP-012): a call without a gas argument is compiled to `GAS *CALL`.
        if (name == keccak256("GAS")) { emit Seen(gasleft()); return; }
        if (name == keccak256("GAS_CALL")) { target.ping(); return; }
        // CREATE and CREATE2 (OP-031/032).
        if (name == keccak256("CREATE")) { new ProbeTarget(); return; }
        if (name == keccak256("CREATE2")) { new ProbeTarget{salt: bytes32(0)}(); return; }
        // Storage (STO-*).
        if (name == keccak256("own_read")) { emit Seen(ownSlot); return; }
        if (name == keccak256("own_write")) { ownSlot = 1; return; }
        if (name == keccak256("target_read")) { target.readPlain(); return; }
        if (name == keccak256("target_assoc_read")) { target.readOf(address(this)); return; }
        if (name == keccak256("target_assoc_write")) { target.writeOf(address(this)); return; }
        if (name == keccak256("target_assoc_offset")) { target.readOffsetOf(address(this)); return; }
        if (name == keccak256("target_other_read")) { target.readOf(address(0xdead)); return; }
        // Transient storage (OP-070: treated as storage).
        if (name == keccak256("TSTORE")) { assembly { tstore(0, 1) } return; }
        if (name == keccak256("TLOAD")) { uint256 v; assembly { v := tload(0) } emit Seen(v); return; }
        // Calls (OP-041/042, OP-061, OP-062).
        if (name == keccak256("call_codeless")) {
            (bool ok,) = address(0xc0de1e55).call("");
            ok;
            return;
        }
        if (name == keccak256("extcodesize_codeless")) {
            emit Seen(address(0xc0de1e55).code.length);
            return;
        }
        if (name == keccak256("value_call")) { payable(address(target)).transfer(1); return; }
        if (name == keccak256("precompile_ecrecover")) { ecrecover(bytes32(0), 27, bytes32(0), bytes32(0)); return; }
        if (name == keccak256("precompile_p256")) {
            (bool ok,) = address(0x100).staticcall(new bytes(160));
            ok;
            return;
        }
        if (name == keccak256("precompile_unknown")) {
            (bool ok,) = address(0x13).staticcall("");
            ok;
            return;
        }
        // EntryPoint access (OP-051…054).
        if (name == keccak256("ep_balanceOf")) { emit Seen(entryPoint.balanceOf(address(this))); return; }
        if (name == keccak256("ep_depositTo")) { entryPoint.depositTo{value: 1}(address(this)); return; }
        // Out of gas: caught in a call (OP-020), or the entity's own (the EntryPoint refuses the operation).
        if (name == keccak256("oog_caught")) {
            try target.burn{gas: 20_000}() {} catch {}
            return;
        }
        if (name == keccak256("oog")) {
            for (uint256 i = 0;; i++) emit Seen(i);
        }
        revert("probe: unknown action");
    }

    function addStake(uint32 unstakeDelaySec) external payable {
        entryPoint.addStake{value: msg.value}(unstakeDelaySec);
    }

    function deposit() external payable {
        entryPoint.depositTo{value: msg.value}(address(this));
    }

    /// Takes the deposit back: after admission, it makes the second validation fail (AA31 for a paymaster).
    function withdraw(address payable to, uint256 amount) external {
        entryPoint.withdrawTo(to, amount);
    }

    receive() external payable {}
}

/// An account that runs the action named by its signature, accepts any signature, and pays its prefund.
contract ProbeAccount is Actor {
    constructor(IEntryPointLike entryPoint_, ProbeTarget target_) Actor(entryPoint_, target_) {}

    function validateUserOp(PackedUserOperation calldata op, bytes32, uint256 missingAccountFunds)
        external
        returns (uint256)
    {
        act(op.signature);
        if (missingAccountFunds > 0) {
            (bool ok,) = payable(msg.sender).call{value: missingAccountFunds}("");
            ok;
        }
        return 0;
    }

    function execute() external {}
}

/// A factory that runs an action, then deploys a `ProbeAccount` with CREATE2.
contract ProbeFactory is Actor {
    constructor(IEntryPointLike entryPoint_, ProbeTarget target_) Actor(entryPoint_, target_) {}

    function createAccount(bytes calldata action, uint256 salt) external returns (address) {
        act(action);
        return address(new ProbeAccount{salt: bytes32(salt)}(entryPoint, target));
    }

    function accountAddress(uint256 salt) external view returns (address) {
        bytes32 hash = keccak256(
            abi.encodePacked(
                bytes1(0xff),
                address(this),
                bytes32(salt),
                keccak256(abi.encodePacked(type(ProbeAccount).creationCode, abi.encode(entryPoint, target)))
            )
        );
        return address(uint160(uint256(hash)));
    }
}

/// A paymaster that runs the action named after its 52-byte v0.7 prefix in `paymasterAndData` ("context" returns a
/// non-empty context; "context_sized" one of `contextSize` bytes, which changes between validations).
contract ProbePaymaster is Actor {
    uint256 public contextSize;

    constructor(IEntryPointLike entryPoint_, ProbeTarget target_) Actor(entryPoint_, target_) {}

    function setContextSize(uint256 size) external {
        contextSize = size;
    }

    function validatePaymasterUserOp(PackedUserOperation calldata op, bytes32, uint256)
        external
        returns (bytes memory context, uint256 validationData)
    {
        bytes memory action = op.paymasterAndData[52:];
        if (keccak256(action) == keccak256("context")) return (bytes("context"), 0);
        if (keccak256(action) == keccak256("context_sized")) return (new bytes(contextSize), 0);
        act(action);
        return ("", 0);
    }

    function postOp(uint8, bytes calldata, uint256, uint256) external {}
}
