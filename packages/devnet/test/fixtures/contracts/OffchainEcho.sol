// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// A CCIP-Read (ERC-3668) contract: `lookup` sends the query to the gateway at `url`, and `answer` returns the
/// gateway's response with the query and a stored `salt`, so both the lookup and the callback read storage.
contract OffchainEcho {
    error OffchainLookup(address sender, string[] urls, bytes callData, bytes4 callbackFunction, bytes extraData);

    string public url;
    uint256 public salt;

    constructor(string memory url_, uint256 salt_) {
        url = url_;
        salt = salt_;
    }

    function lookup(bytes calldata query) external view returns (bytes memory) {
        string[] memory urls = new string[](1);
        urls[0] = url;
        revert OffchainLookup(address(this), urls, query, this.answer.selector, query);
    }

    function answer(bytes calldata response, bytes calldata query) external view returns (bytes memory) {
        return abi.encode(response, query, salt);
    }
}
