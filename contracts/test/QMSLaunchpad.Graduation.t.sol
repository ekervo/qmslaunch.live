// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {QMSLaunchpad, LaunchpadToken} from "../QMSLaunchpad.sol";
import {QMSLaunchpadTestBase, MockPair, MockRouter} from "./QMSLaunchpad.Base.t.sol";

contract QMSLaunchpadGraduationTest is QMSLaunchpadTestBase {
    address internal token;
    MockPair internal pair;

    function setUp() public override {
        super.setUp();
        token = _create();
        pair = MockPair(payable(factory.getPair(token, address(weth))));
    }

    // ───── pair lock ─────
    function test_PairLock_BlocksTransfersToPairBeforeGraduation() public {
        _buy(alice, token, 1 ether);
        vm.prank(alice);
        vm.expectRevert(LaunchpadToken.PairTradingDisabled.selector);
        IERC20(token).transfer(address(pair), 1);
        // transfers to ordinary addresses are fine
        vm.prank(alice);
        IERC20(token).transfer(bob, 1);
        assertEq(IERC20(token).balanceOf(bob), 1);
    }

    function test_PairLock_ReleasedAfterGraduation() public {
        _buy(alice, token, 1 ether);
        _graduateViaBuy(bob, token);
        assertTrue(LaunchpadToken(token).tradingEnabled());
        vm.prank(alice);
        IERC20(token).transfer(address(pair), 1);
        assertEq(IERC20(token).balanceOf(address(pair)), LP_SUPPLY + 1);
    }

    // ───── auto graduation ─────
    function test_Graduation_AutoOnCapBuy() public {
        vm.expectEmit(true, false, false, true, address(launchpad));
        emit QMSLaunchpad.Graduated(token, GRAD, LP_SUPPLY, address(pair), DEAD);
        _graduateViaBuy(alice, token);

        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertTrue(i.graduated, "graduated flag");
        assertEq(i.graduatedBlock, block.number, "graduatedBlock recorded");
        assertEq(i.realQms, 0);
        assertEq(i.curveTokensRemaining, 0);

        // Router received exactly GRAD QMS + 200M tokens, LP minted to DEAD.
        assertEq(router.calls(), 1);
        assertEq(router.lastToken(), token);
        assertEq(router.lastTokenAmount(), LP_SUPPLY);
        assertEq(router.lastEthAmount(), GRAD);
        assertEq(router.lastTo(), DEAD);
        assertGt(router.lastLiquidity(), 0);
        assertEq(pair.lp(DEAD), router.lastLiquidity(), "LP burned to 0xdEaD");
        assertEq(pair.totalLp(), pair.lp(DEAD));
        assertEq(address(pair).balance, GRAD, "pair got GRAD QMS");
        assertEq(IERC20(token).balanceOf(address(pair)), LP_SUPPLY, "pair got 200M tokens");

        // Nothing stranded in the launchpad; no dangling approval.
        assertEq(IERC20(token).balanceOf(address(launchpad)), 0);
        assertEq(address(launchpad).balance, 0);
        assertEq(IERC20(token).allowance(address(launchpad), address(router)), 0);
        assertEq(IERC20(token).balanceOf(alice), CURVE);
        assertEq(IERC20(token).totalSupply(), SUPPLY);
    }

    function test_Graduation_AfterMultipleBuys() public {
        _buy(alice, token, 1 ether);
        _buy(bob, token, 1 ether);
        vm.warp(T0 + 60);
        _graduateViaBuy(alice, token);
        assertTrue(launchpad.getTokenInfo(token).graduated);
        assertEq(address(pair).balance, GRAD);
        assertEq(IERC20(token).balanceOf(address(pair)), LP_SUPPLY);
        assertEq(
            IERC20(token).balanceOf(alice) + IERC20(token).balanceOf(bob), CURVE, "buyers hold the full curve supply"
        );
    }

    function test_Graduation_BlocksFurtherTrading() public {
        uint256 got = _buy(alice, token, 1 ether);
        _graduateViaBuy(bob, token);

        vm.prank(alice);
        vm.expectRevert(QMSLaunchpad.AlreadyGraduated.selector);
        launchpad.buy{value: 1 ether}(token, 0);

        vm.startPrank(alice);
        IERC20(token).approve(address(launchpad), got);
        vm.expectRevert(QMSLaunchpad.AlreadyGraduated.selector);
        launchpad.sell(token, got, 0);
        vm.stopPrank();

        vm.expectRevert(QMSLaunchpad.AlreadyGraduated.selector);
        launchpad.graduate(token);

        (uint256 a, uint256 b, uint256 c, uint256 d, uint256 e) = launchpad.quoteBuy(token, 1 ether);
        assertEq(a + b + c + d + e, 0, "quoteBuy zero after graduation");
        (a, b, c) = launchpad.quoteSell(token, 1);
        assertEq(a + b + c, 0, "quoteSell zero after graduation");
    }

    function test_Graduate_RevertsWhenNotEligible() public {
        _buy(alice, token, 1 ether);
        vm.expectRevert(QMSLaunchpad.NotEligibleForGraduation.selector);
        launchpad.graduate(token);
    }

    // ───── fallback graduation ─────
    function test_GraduationFailure_BuySucceedsAndEmitsGraduationFailed() public {
        router.setShouldRevert(true);
        uint256 aBefore = alice.balance;
        vm.expectEmit(true, false, false, false, address(launchpad));
        emit QMSLaunchpad.GraduationFailed(token);
        uint256 out = _buy(alice, token, 2 * GRAD);

        assertEq(out, CURVE, "buyer still receives the whole curve");
        uint256 used = GRAD + _ceilDiv(GRAD * 1000, 9000);
        assertEq(aBefore - alice.balance, used, "buyer still refunded the excess");

        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertFalse(i.graduated);
        assertEq(i.graduatedBlock, 0, "graduatedBlock not recorded on failure");
        assertEq(i.realQms, GRAD, "reserves intact");
        assertEq(i.curveTokensRemaining, 0);
        assertEq(address(launchpad).balance, GRAD);
        assertEq(IERC20(token).balanceOf(address(launchpad)), LP_SUPPLY);
        assertFalse(LaunchpadToken(token).tradingEnabled(), "pair lock rolled back");
        assertEq(router.calls(), 0);
    }

    function test_GraduationFailure_CurveClosedForTrading() public {
        router.setShouldRevert(true);
        _buy(alice, token, 2 * GRAD);
        vm.prank(bob);
        vm.expectRevert(QMSLaunchpad.CurveClosed.selector);
        launchpad.buy{value: 1 ether}(token, 0);
        vm.startPrank(alice);
        IERC20(token).approve(address(launchpad), 1 ether);
        vm.expectRevert(QMSLaunchpad.CurveClosed.selector);
        launchpad.sell(token, 1 ether, 0);
        vm.stopPrank();
    }

    function test_GraduationFailure_RetryFailsWhileRouterBrokenThenSucceeds() public {
        router.setShouldRevert(true);
        _buy(alice, token, 2 * GRAD);

        vm.prank(bob);
        vm.expectRevert(bytes("ROUTER_DOWN"));
        launchpad.graduate(token);
        assertFalse(launchpad.getTokenInfo(token).graduated);

        router.setShouldRevert(false);
        vm.expectEmit(true, false, false, true, address(launchpad));
        emit QMSLaunchpad.Graduated(token, GRAD, LP_SUPPLY, address(pair), DEAD);
        vm.prank(bob); // permissionless
        launchpad.graduate(token);

        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertTrue(i.graduated);
        assertEq(i.realQms, 0);
        assertEq(address(pair).balance, GRAD);
        assertEq(IERC20(token).balanceOf(address(pair)), LP_SUPPLY);
        assertEq(pair.lp(DEAD), router.lastLiquidity());
        assertEq(address(launchpad).balance, 0);
        assertEq(IERC20(token).allowance(address(launchpad), address(router)), 0);

        vm.expectRevert(QMSLaunchpad.AlreadyGraduated.selector);
        launchpad.graduate(token);
    }

    function test_GraduationFailure_GasBurningRouterCannotDoSBuy() public {
        router.setBurnGas(true);
        vm.prank(alice);
        uint256 aBefore = alice.balance;
        uint256 out = launchpad.buy{value: 2 * GRAD, gas: 6_000_000}(token, 0);
        assertEq(out, CURVE);
        assertLt(aBefore - alice.balance, 1200 ether, "refund still paid");
        assertFalse(launchpad.getTokenInfo(token).graduated);

        router.setBurnGas(false);
        launchpad.graduate(token);
        assertTrue(launchpad.getTokenInfo(token).graduated);
    }

    function test_GraduationFailure_InvalidLiquidityResultIsCaught() public {
        vm.mockCall(address(router), abi.encodeWithSelector(MockRouter.addLiquidityETH.selector), abi.encode(1, 1, 1));
        vm.expectEmit(true, false, false, false, address(launchpad));
        emit QMSLaunchpad.GraduationFailed(token);
        _buy(alice, token, 2 * GRAD);
        assertFalse(launchpad.getTokenInfo(token).graduated);
        vm.expectRevert(QMSLaunchpad.InvalidLiquidityResult.selector);
        launchpad.graduate(token);
    }

    function test_Buy_RevertsWhenTooLittleGasForGraduation() public {
        vm.prank(alice);
        vm.expectRevert(QMSLaunchpad.InsufficientGraduationGas.selector);
        launchpad.buy{value: 2 * GRAD, gas: 1_200_000}(token, 0);
        assertFalse(launchpad.getTokenInfo(token).graduated);
        assertEq(launchpad.getTokenInfo(token).realQms, 0, "buy fully reverted");
    }
}
