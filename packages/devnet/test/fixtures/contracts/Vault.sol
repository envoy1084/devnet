// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IToken {
    function balanceOf(address holder) external view returns (uint256);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// A minimal vault for devnet's setup module tests: it holds one asset and counts its deposits.
contract Vault {
    IToken public immutable asset;
    address public owner;
    uint256 public deposits;

    constructor(IToken asset_, address owner_) {
        asset = asset_;
        owner = owner_;
    }

    function deposit(uint256 amount) external {
        asset.transferFrom(msg.sender, address(this), amount);
        deposits += 1;
    }

    function totalAssets() external view returns (uint256) {
        return asset.balanceOf(address(this));
    }
}
