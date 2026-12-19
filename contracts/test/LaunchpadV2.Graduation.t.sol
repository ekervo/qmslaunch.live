// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LaunchpadV2Base} from "./LaunchpadV2.Base.t.sol";
import {QMSLaunchpadV2, LaunchpadTokenV2} from "../QMSLaunchpadV2.sol";
import {QMSPairV2} from "../QMSPairV2.sol";

/// @dev Auto-graduation in the final buy, opening price, LP custody and post-graduation DEX trading.
contract LaunchpadV2GraduationTest is LaunchpadV2Base {
    address internal token;

    function setUp() public override {
        super.setUp();
        token = _create();
    }

    /// @dev set the default target, create a token for it, graduate it via the final buy, return the token.
    function _gradWithTarget(uint256 target) internal returns (address t) {
        lpad.setLaunchParams(target, CREATION_FEE);
        t = _create();
        vm.roll(block.number + 1);
        _graduateViaBuy(t);
    }

    function _assertOpeningPrice(address t, uint256 target) internal view {
        (uint256 rT, uint256 rW) = _res(t, WQMS);
        assertEq(rT, LP_SUPPLY, "pool holds exactly the 200M reserved tokens");
        assertEq(rW, target, "pool holds exactly the target QMS");
        // pool price == target / 200M ; curve final price == virtualQms / virtualTokens
        assertEq(_poolPrice(t), rW * 1e36 / rT);
        assertApproxEqRel(_poolPrice(t), _curvePrice(t), 1e9, "opening price == final curve price");
    }

    // ───────── happy path ─────────

    function test_Graduation_AutoInFinalBuy_RefundsExcessAndCreatesPairNow() public {
        assertEq(factory.getPair(token, WQMS), address(0));
        uint256 pairsBefore = factory.allPairsLength();
        (uint256 qOut,, uint256 qUsed, uint256 qRefund,) = lpad.quoteBuy(token, 2 * GRAD);
        assertGt(qRefund, 0);
        address predicted = lpad.predictPair(token);
        uint256 balBefore = alice.balance;

        vm.roll(4242);
        vm.expectEmit(true, false, false, true, address(lpad));
        emit QMSLaunchpadV2.Graduated(token, GRAD, LP_SUPPLY, predicted, address(vault));
        _buy(alice, token, 2 * GRAD);

        assertEq(balBefore - alice.balance, qUsed, "excess refunded");
        assertEq(IERC20(token).balanceOf(alice), qOut);
        assertEq(qOut, CURVE, "final buyer takes the whole curve");
        assertEq(factory.allPairsLength(), pairsBefore + 1, "pair created in the graduation tx");
        assertEq(factory.getPair(token, WQMS), predicted);
        _assertGraduatedCommon(token);
        _assertOpeningPrice(token, GRAD);
        QMSLaunchpadV2.TokenInfo memory i = lpad.getTokenInfo(token);
        assertEq(i.graduatedBlock, 4242);
        assertEq(i.createdBlock, 1); // forge default block.number at setUp
        assertEq(lpad.pendingPlatformFees(), 0);
        assertEq(address(lpad).balance, 0, "all raised QMS moved into the pool");
        assertTrue(_pair(token, WQMS).totalSupply() > MIN_LIQ);
    }

    function test_Graduation_NoDonationEventsOnCleanGraduation() public {
        vm.recordLogs();
        _graduateViaBuy(token);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(lpad)) continue;
            assertTrue(logs[i].topics[0] != QMSLaunchpadV2.DonationSkimmed.selector);
            assertTrue(logs[i].topics[0] != QMSLaunchpadV2.DonationNeutralized.selector);
            assertTrue(logs[i].topics[0] != QMSLaunchpadV2.GraduationFailed.selector);
        }
    }

    function test_Graduation_AfterManyChunkedBuysAndASell() public {
        _buy(alice, token, 300 ether);
        _buy(bob, token, 200 ether);
        uint256 got = IERC20(token).balanceOf(bob);
        _sell(bob, token, got / 2);
        _buy(bob, token, 150 ether);
        assertFalse(lpad.getTokenInfo(token).graduated);
        _graduateViaBuy(token);
        _assertGraduatedCommon(token);
        _assertOpeningPrice(token, GRAD);
        // every curve token ended up in user hands, 200M in the pool
        assertEq(
            IERC20(token).balanceOf(alice) + IERC20(token).balanceOf(bob) + IERC20(token).balanceOf(address(_pair(token, WQMS))),
            1_000_000_000 ether
        );
    }

    function test_Graduation_LpVaultIsDeadAddressWhenConfigured() public {
        QMSLaunchpadV2 l = new QMSLaunchpadV2(platform, address(router), address(factory), WQMS, DEAD);
        address t = _createOn(l, creator);
        vm.prank(alice);
        l.buy{value: 2 * GRAD}(t, 0);
        QMSPairV2 p = _pair(t, WQMS);
        assertEq(p.balanceOf(DEAD), p.totalSupply() - MIN_LIQ);
        assertEq(p.balanceOf(address(l)), 0);
    }

    function test_Graduation_MultipleTokensBothOrderings() public {
        bool below;
        bool above;
        for (uint256 n; n < 10; ++n) {
            address t = _create();
            if (t < WQMS) below = true;
            else above = true;
            _graduateViaBuy(t);
            _assertGraduatedCommon(t);
            _assertOpeningPrice(t, GRAD);
            vm.roll(block.number + 1);
        }
        assertTrue(below && above);
    }

    // ───────── opening price at different targets ─────────

    function test_OpeningPrice_Target1Qms() public {
        address t = _gradWithTarget(1 ether);
        _assertGraduatedCommon(t);
        _assertOpeningPrice(t, 1 ether);
    }

    function test_OpeningPrice_Target77QmsPlus1Wei() public {
        address t = _gradWithTarget(77 ether + 1);
        _assertGraduatedCommon(t);
        _assertOpeningPrice(t, 77 ether + 1);
    }

    function test_OpeningPrice_Target1000Qms() public {
        address t = _gradWithTarget(1000 ether);
        _assertGraduatedCommon(t);
        _assertOpeningPrice(t, 1000 ether);
    }

    function test_OpeningPrice_Target1MillionQms() public {
        address t = _gradWithTarget(1_000_000 ether);
        _assertGraduatedCommon(t);
        _assertOpeningPrice(t, 1_000_000 ether);
    }

    function testFuzz_OpeningPrice_AnyTargetIsExact(uint256 target) public {
        target = bound(target, 1 ether, 1_000_000 ether);
        address t = _gradWithTarget(target);
        _assertGraduatedCommon(t);
        _assertOpeningPrice(t, target);
    }

    // ───────── post-graduation behaviour ─────────

    function test_PostGraduation_CurveTradesRevertAndQuotesAreZero() public {
        _graduateViaBuy(token);
        vm.prank(bob);
        vm.expectRevert(QMSLaunchpadV2.AlreadyGraduated.selector);
        lpad.buy{value: 1 ether}(token, 0);
        vm.startPrank(alice);
        IERC20(token).approve(address(lpad), 1 ether);
        vm.expectRevert(QMSLaunchpadV2.AlreadyGraduated.selector);
        lpad.sell(token, 1 ether, 0);
        vm.stopPrank();
        vm.expectRevert(QMSLaunchpadV2.AlreadyGraduated.selector);
        lpad.graduate(token);
        (uint256 a, uint256 b, uint256 c) = lpad.quoteSell(token, 1 ether);
        assertEq(a + b + c, 0);
        vm.warp(block.timestamp + 61);
        assertEq(lpad.currentFeeBps(token), 100, "fee view keeps working after graduation");
        assertGt(lpad.spotPrice(token), 0);
    }

    function test_PostGraduation_RouterSwapsWorkBothWaysWithExactQuotes() public {
        _graduateViaBuy(token);
        (uint256 rT, uint256 rW) = _res(token, WQMS);

        // QMS -> token
        uint256 inQms = 5 ether;
        uint256 expTok = _out(inQms, rW, rT);
        uint256[] memory q1 = router.getAmountsOut(inQms, _path2(WQMS, token));
        assertEq(q1[1], expTok, "getAmountsOut exact");
        uint256 before = IERC20(token).balanceOf(bob);
        vm.prank(bob);
        uint256[] memory a1 = router.swapExactETHForTokens{value: inQms}(expTok, _path2(WQMS, token), bob, _dl());
        assertEq(a1[1], expTok);
        assertEq(IERC20(token).balanceOf(bob) - before, expTok);

        // token -> QMS (reserves moved)
        (rT, rW) = _res(token, WQMS);
        uint256 sellAmt = expTok / 2;
        uint256 expQms = _out(sellAmt, rT, rW);
        assertEq(router.getAmountsOut(sellAmt, _path2(token, WQMS))[1], expQms);
        uint256 qBefore = bob.balance;
        vm.startPrank(bob);
        IERC20(token).approve(address(router), sellAmt);
        uint256[] memory a2 = router.swapExactTokensForETH(sellAmt, expQms, _path2(token, WQMS), bob, _dl());
        vm.stopPrank();
        assertEq(a2[1], expQms);
        assertEq(bob.balance - qBefore, expQms);
        // the LP stays locked through trading
        QMSPairV2 p = _pair(token, WQMS);
        assertEq(p.balanceOf(address(vault)), p.totalSupply() - MIN_LIQ);
    }

    function test_PostGraduation_TokenTransferToPairNowAllowed() public {
        _graduateViaBuy(token);
        address pair = lpad.getTokenInfo(token).pair;
        assertTrue(LaunchpadTokenV2(token).tradingEnabled());
        vm.prank(alice);
        IERC20(token).transfer(pair, 1 ether);
        assertEq(IERC20(token).balanceOf(pair), LP_SUPPLY + 1 ether);
    }

    function test_PostGraduation_LiquidityCanBeAddedByThirdParties() public {
        _graduateViaBuy(token);
        vm.startPrank(alice);
        IERC20(token).approve(address(router), type(uint256).max);
        (,, uint256 liq) = router.addLiquidityETH{value: 10 ether}(token, 20_000_000 ether, 0, 0, alice, _dl());
        vm.stopPrank();
        assertGt(liq, 0);
        assertEq(_pair(token, WQMS).balanceOf(alice), liq);
    }
}
