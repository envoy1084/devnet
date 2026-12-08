// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.30;

/// A Chainlink `AggregatorV3Interface` for tests. Its storage layout is fixed, so devnet's `feeds` module updates it
/// with storage writes, without transactions:
///
/// | Slot | Content                                                              |
/// | ---- | -------------------------------------------------------------------- |
/// | 0    | `int256 answer`                                                      |
/// | 1    | `uint256 updatedAt`                                                  |
/// | 2    | `uint256 startedAt`                                                  |
/// | 3    | `uint80 roundId` (bits 0–79), `uint8 decimals` (80–87), `bool paused` (88) |
/// | 4    | `string description` (≤ 31 bytes)                                    |
contract MockAggregator {
    int256 private _answer;
    uint256 private _updatedAt;
    uint256 private _startedAt;
    uint80 private _roundId;
    uint8 private _decimals;
    bool private _paused;
    string private _description;

    error FeedPaused();
    error NoDataPresent();

    event AnswerUpdated(int256 indexed current, uint256 indexed roundId, uint256 updatedAt);
    event NewRound(uint256 indexed roundId, address indexed startedBy, uint256 startedAt);

    constructor(uint8 decimals_, string memory description_, int256 answer_) {
        _decimals = decimals_;
        _description = description_;
        _answer = answer_;
        _roundId = 1;
        _updatedAt = block.timestamp;
        _startedAt = block.timestamp;
    }

    function decimals() external view returns (uint8) {
        return _decimals;
    }

    function description() external view returns (string memory) {
        return _description;
    }

    function version() external pure returns (uint256) {
        return 4;
    }

    function latestRoundData() public view returns (uint80, int256, uint256, uint256, uint80) {
        if (_paused) revert FeedPaused();
        return (_roundId, _answer, _startedAt, _updatedAt, _roundId);
    }

    function getRoundData(uint80 roundId) external view returns (uint80, int256, uint256, uint256, uint80) {
        if (roundId != _roundId) revert NoDataPresent();
        return latestRoundData();
    }

    function latestAnswer() external view returns (int256) {
        if (_paused) revert FeedPaused();
        return _answer;
    }

    function latestTimestamp() external view returns (uint256) {
        if (_paused) revert FeedPaused();
        return _updatedAt;
    }

    function latestRound() external view returns (uint256) {
        return _roundId;
    }

    /// Starts a new round with events, for tests that watch them.
    function setAnswer(int256 answer, uint256 updatedAt) external {
        _roundId += 1;
        _answer = answer;
        _updatedAt = updatedAt;
        _startedAt = updatedAt;
        emit NewRound(_roundId, msg.sender, updatedAt);
        emit AnswerUpdated(answer, _roundId, updatedAt);
    }
}
