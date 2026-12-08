// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.30;

/// A permissive dispute game for devnets, created through the OP Stack `DisputeGameFactory`: it accepts the output
/// root it was created with and resolves for the defender at once, so a withdrawal proven against it finalizes after
/// the portal's and the anchor state registry's delays, with no challenge game.
///
/// The factory clones it with immutable arguments appended to every call (Solady `Clone` layout): the creator
/// (bytes 0–20), the root claim (20–52), the parent block hash (52–84) and the extra data (84–), whose first word is
/// the L2 block number. Its game type is fixed when the implementation is deployed.
contract DevnetDisputeGame {
    /// `GameStatus.DEFENDER_WINS`.
    uint8 internal constant DEFENDER_WINS = 2;

    uint32 internal immutable GAME_TYPE;

    uint64 public createdAt;
    uint64 public resolvedAt;
    uint8 public status;

    error AlreadyInitialized();
    error UnknownChainId();

    constructor(uint32 gameType_) {
        GAME_TYPE = gameType_;
    }

    function initialize() external payable {
        if (createdAt != 0) revert AlreadyInitialized();
        createdAt = uint64(block.timestamp);
        resolvedAt = uint64(block.timestamp);
        status = DEFENDER_WINS;
    }

    function resolve() external view returns (uint8) {
        return status;
    }

    function wasRespectedGameTypeWhenCreated() external pure returns (bool) {
        return true;
    }

    function gameType() public view returns (uint32) {
        return GAME_TYPE;
    }

    function gameCreator() public pure returns (address creator_) {
        creator_ = address(bytes20(_arg(0, 20)));
    }

    function rootClaim() public pure returns (bytes32 rootClaim_) {
        rootClaim_ = bytes32(_arg(20, 32));
    }

    function rootClaimByChainId(uint256) external pure returns (bytes32) {
        return rootClaim();
    }

    function l1Head() external pure returns (bytes32 l1Head_) {
        l1Head_ = bytes32(_arg(52, 32));
    }

    function extraData() public pure returns (bytes memory extraData_) {
        extraData_ = _arg(84, _argsLength() - 84);
    }

    function l2BlockNumber() public pure returns (uint256 l2BlockNumber_) {
        l2BlockNumber_ = uint256(bytes32(_arg(84, 32)));
    }

    function l2SequenceNumber() external pure returns (uint256) {
        return l2BlockNumber();
    }

    function gameData() external view returns (uint32 gameType_, bytes32 rootClaim_, bytes memory extraData_) {
        return (gameType(), rootClaim(), extraData());
    }

    // The immutable arguments start where the 2-byte length at the end of the calldata says.
    function _argsOffset() internal pure returns (uint256 offset) {
        assembly {
            offset := sub(calldatasize(), shr(240, calldataload(sub(calldatasize(), 2))))
        }
    }

    function _argsLength() internal pure returns (uint256) {
        return msg.data.length - 2 - _argsOffset();
    }

    function _arg(uint256 at, uint256 length) internal pure returns (bytes memory) {
        uint256 start = _argsOffset() + at;
        return msg.data[start:start + length];
    }
}
