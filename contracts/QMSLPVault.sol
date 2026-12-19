// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title QMSLPVault
/// @notice Permanent vault for DEX liquidity-provider tokens minted when a launchpad curve graduates.
/// @dev The vault has no owner, no upgrade path and NO function that can move tokens out, so every LP token sent
/// here is locked forever. That is equivalent to burning the LP, but the locked amount stays queryable on-chain.
/// A time-locked release is intentionally not offered: it would let the pool be drained later.
contract QMSLPVault {
    /// @notice LP tokens of `lpToken` permanently held by this vault.
    function lockedBalance(address lpToken) external view returns (uint256) {
        return IERC20(lpToken).balanceOf(address(this));
    }
}
