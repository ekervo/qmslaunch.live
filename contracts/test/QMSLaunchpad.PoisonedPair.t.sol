// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {QMSLaunchpad, LaunchpadToken} from "../QMSLaunchpad.sol";
import {QMSLaunchpadTestBase, MockPair, MockRouter} from "./QMSLaunchpad.Base.t.sol";

/// @dev Pair pre-created by an attacker + one-sided WETH donation + sync() (tokenReserve == 0, wethReserve > 0).
contract QMSLaunchpadPoisonedPairTest is QMSLaunchpadTestBase {
    address internal attacker = makeAddr("attacker");
    uint256 internal constant DONATION = 5 ether;

    function _precreate(bool wethIsToken0) internal returns (address pair) {
        address predicted = vm.computeCreateAddress(address(launchpad), vm.getNonce(address(launchpad)));
        pair = wethIsToken0 ? factory.createPair(address(weth), predicted) : factory.createPair(predicted, address(weth));
    }

    function _donate(address pair, uint256 amount, bool doSync) internal {
        vm.deal(attacker, amount);
        vm.startPrank(attacker);
        weth.deposit{value: amount}();
        weth.transfer(pair, amount);
        if (doSync) MockPair(payable(pair)).sync();
        vm.stopPrank();
    }

    function _poisoned(bool wethIsToken0, uint256 amount, bool doSync) internal returns (address token, MockPair pair) {
        address p = _precreate(wethIsToken0);
        token = _create();
        pair = MockPair(payable(p));
        _donate(p, amount, doSync);
    }

    function _reserves(MockPair pair, address token) internal view returns (uint256 tokenRes, uint256 wethRes) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        return pair.token0() == token ? (r0, r1) : (r1, r0);
    }

    function _expectedLp() internal pure returns (uint256) {
        return Math.sqrt(LP_SUPPLY * GRAD) - 1000; // UniswapV2 first-mint minus MINIMUM_LIQUIDITY
    }

    function _assertBypassed(address token, MockPair pair, uint256 donation) internal view {
        assertTrue(launchpad.getTokenInfo(token).graduated, "graduated");
        assertEq(launchpad.getTokenInfo(token).realQms, 0);
        assertEq(router.calls(), 0, "router bypassed");
        assertTrue(LaunchpadToken(token).tradingEnabled());
        // 3 QMS (wrapped) + 200M tokens end up in the pair; donation stays as a gift
        assertEq(IERC20(token).balanceOf(address(pair)), LP_SUPPLY, "pair holds 200M tokens");
        assertEq(weth.balanceOf(address(pair)), donation + GRAD, "pair holds donation + 3 wrapped QMS");
        assertEq(address(pair).balance, 0, "no raw QMS sent to pair");
        (uint256 tRes, uint256 wRes) = _reserves(pair, token);
        assertEq(tRes, LP_SUPPLY, "token reserve updated by mint");
        assertEq(wRes, donation + GRAD, "weth reserve updated by mint");
        // LP is burned to 0xdEaD (plus the pair's own MINIMUM_LIQUIDITY lock)
        assertEq(pair.lp(DEAD), _expectedLp(), "LP minted to 0xdEaD");
        assertEq(pair.lp(address(launchpad)), 0, "launchpad holds no LP");
        assertEq(pair.lp(attacker), 0, "attacker holds no LP");
        // nothing stranded in the launchpad
        assertEq(address(launchpad).balance, 0);
        assertEq(weth.balanceOf(address(launchpad)), 0, "no wrapped QMS stranded");
        assertEq(IERC20(token).balanceOf(address(launchpad)), 0);
        assertEq(IERC20(token).allowance(address(launchpad), address(router)), 0);
    }

    // ───── bypass path ─────
    function test_Poisoned_AutoGraduationSucceedsAfterDonationAndSync_TokenIsToken0() public {
        (address token, MockPair pair) = _poisoned(false, DONATION, true);
        (uint256 tRes, uint256 wRes) = _reserves(pair, token);
        assertEq(tRes, 0);
        assertEq(wRes, DONATION, "pair is poisoned");

        vm.expectEmit(true, false, false, true, address(launchpad));
        emit QMSLaunchpad.Graduated(token, GRAD, LP_SUPPLY, address(pair), DEAD);
        _graduateViaBuy(alice, token);
        _assertBypassed(token, pair, DONATION);
        assertEq(IERC20(token).balanceOf(alice), CURVE);
    }

    function test_Poisoned_AutoGraduationSucceedsAfterDonationAndSync_TokenIsToken1() public {
        (address token, MockPair pair) = _poisoned(true, DONATION, true);
        assertEq(pair.token0(), address(weth), "weth is token0");
        _graduateViaBuy(alice, token);
        _assertBypassed(token, pair, DONATION);
    }

    function testFuzz_Poisoned_GraduationSucceedsForAnyDonation(uint256 donation, bool wethIsToken0) public {
        donation = bound(donation, 1, 1e30);
        (address token, MockPair pair) = _poisoned(wethIsToken0, donation, true);
        _graduateViaBuy(alice, token);
        _assertBypassed(token, pair, donation);
    }

    function test_Poisoned_GraduationIgnoresBrokenRouter() public {
        (address token, MockPair pair) = _poisoned(false, DONATION, true);
        router.setShouldRevert(true);
        _graduateViaBuy(alice, token); // would emit GraduationFailed if the router were used
        _assertBypassed(token, pair, DONATION);
    }

    function test_Poisoned_PermissionlessRetryAfterFailedRouterGraduation() public {
        address p = _precreate(false);
        address token = _create();
        MockPair pair = MockPair(payable(p));
        router.setShouldRevert(true);
        vm.expectEmit(true, false, false, false, address(launchpad));
        emit QMSLaunchpad.GraduationFailed(token);
        _buy(alice, token, 2 * GRAD);
        assertFalse(launchpad.getTokenInfo(token).graduated);

        // attacker poisons the pair while graduation is pending
        _donate(p, DONATION, true);
        vm.prank(bob);
        launchpad.graduate(token);
        _assertBypassed(token, pair, DONATION);
    }

    function test_Poisoned_ZeroLpMintIsRejectedAndRolledBack() public {
        (address token, MockPair pair) = _poisoned(false, DONATION, true);
        vm.mockCall(address(pair), abi.encodeWithSelector(MockPair.mint.selector), abi.encode(uint256(0)));
        vm.expectEmit(true, false, false, false, address(launchpad));
        emit QMSLaunchpad.GraduationFailed(token);
        _buy(alice, token, 2 * GRAD);
        assertFalse(launchpad.getTokenInfo(token).graduated);
        assertFalse(LaunchpadToken(token).tradingEnabled(), "pair lock rolled back");
        assertEq(launchpad.getTokenInfo(token).realQms, GRAD, "reserves intact");
        assertEq(address(launchpad).balance, GRAD + launchpad.pendingCreatorFees(creator));
        vm.expectRevert(QMSLaunchpad.InvalidLiquidityResult.selector);
        launchpad.graduate(token);
    }

    // ───── donation without sync ─────
    function test_DonationWithoutSync_StillUsesRouterPath() public {
        (address token, MockPair pair) = _poisoned(false, DONATION, false);
        (uint256 tRes, uint256 wRes) = _reserves(pair, token);
        assertEq(tRes + wRes, 0, "reserves unsynced");
        assertEq(weth.balanceOf(address(pair)), DONATION, "donation sits in the pair");

        vm.expectEmit(true, false, false, true, address(launchpad));
        emit QMSLaunchpad.Graduated(token, GRAD, LP_SUPPLY, address(pair), DEAD);
        _graduateViaBuy(alice, token);

        assertTrue(launchpad.getTokenInfo(token).graduated);
        assertEq(router.calls(), 1, "router path used");
        assertEq(router.lastTokenAmount(), LP_SUPPLY);
        assertEq(router.lastEthAmount(), GRAD);
        assertEq(router.lastTo(), DEAD);
        assertEq(address(pair).balance, GRAD, "3 QMS reached the pair via router");
        assertEq(IERC20(token).balanceOf(address(pair)), LP_SUPPLY);
        assertEq(pair.lp(DEAD), router.lastLiquidity());
        assertEq(weth.balanceOf(address(pair)), DONATION, "wrap path untouched");
        assertEq(address(launchpad).balance, 0);
    }

    function test_DonationWithoutSync_FailedRouterStillFailsGracefully() public {
        (address token,) = _poisoned(false, DONATION, false);
        router.setShouldRevert(true);
        _buy(alice, token, 2 * GRAD);
        assertFalse(launchpad.getTokenInfo(token).graduated, "router path was chosen and failed");
        assertEq(router.calls(), 0);
    }

    // ───── sanity of the mock model (guards against a vacuous test) ─────
    function test_MockRouterRejectsPoisonedPair() public {
        (address token, MockPair pair) = _poisoned(false, DONATION, true);
        vm.deal(address(this), 1 ether);
        vm.expectRevert(bytes("INSUFFICIENT_LIQUIDITY"));
        router.addLiquidityETH{value: 1 ether}(token, 1, 1, 1, DEAD, block.timestamp);
        assertEq(pair.totalLp(), 0);
    }
}
