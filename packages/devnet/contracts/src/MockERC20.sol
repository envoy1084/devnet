// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.30;

import {ERC20} from "solady/tokens/ERC20.sol";

/// An ERC-20 for tests: Solady's ERC20 (balances, allowances, EIP-2612 permit) with open `mint` and `burn`.
/// Balances and allowances use Solady's seeded slots, which devnet's `tokens` module writes directly.
contract MockERC20 is ERC20 {
    string private _name;
    string private _symbol;
    uint8 private _decimals;

    constructor(string memory name_, string memory symbol_, uint8 decimals_) {
        _name = name_;
        _symbol = symbol_;
        _decimals = decimals_;
    }

    function name() public view override returns (string memory) {
        return _name;
    }

    function symbol() public view override returns (string memory) {
        return _symbol;
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function burn(address from, uint256 amount) external {
        _burn(from, amount);
    }

    /// Real tokens do not give Permit2 an infinite allowance; neither does the mock.
    function _givePermit2InfiniteAllowance() internal pure override returns (bool) {
        return false;
    }
}
