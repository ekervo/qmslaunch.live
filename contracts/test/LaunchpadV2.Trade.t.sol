// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LaunchpadV2Base, V2Actor} from "./LaunchpadV2.Base.t.sol";
import {QMSLaunchpadV2} from "../QMSLaunchpadV2.sol";

/// @dev Fee decay, buy/sell math, quotes, caps/refunds and the buy-then-sell no-profit property.
contract LaunchpadV2TradeTest is LaunchpadV2Base {
    address internal token;

    function setUp() public override {
        super.setUp();
        token = _create();
    }

    // ───────── fee decay ─────────

    function test_Fee_DecaysFrom1000To100BpsOver60Seconds() public {
        uint256 created = block.timestamp;
        assertEq(lpad.currentFeeBps(token), 1000);
        for (uint256 s; s <= 70; ++s) {
            vm.warp(created + s);
            assertEq(lpad.currentFeeBps(token), _feeBps(s), "fee at second");
            assertEq(lpad.feeBpsAt(created, created + s), _feeBps(s));
        }
        assertEq(lpad.feeBpsAt(created, created + 59), 115);
        assertEq(lpad.feeBpsAt(created, created + 60), 100);
        assertEq(lpad.feeBpsAt(created, created + 10_000), 100);
        assertEq(lpad.feeBpsAt(created, created - 1), 1000, "before creation uses start fee");
    }

    // ───────── buy ─────────

    function _expectBuyTrade(uint256 qmsIn, uint256 expOut, uint256 fee, uint256 net) internal {
        QMSLaunchpadV2.TokenInfo memory i0 = lpad.getTokenInfo(token);
        vm.expectEmit(true, true, false, true, address(lpad));
        emit QMSLaunchpadV2.Trade(
            token, alice, true, qmsIn, expOut, fee, 1000, i0.virtualQms + net, i0.virtualTokens - expOut, net,
            block.timestamp
        );
    }

    function test_Buy_MathEventsAndFeeSplit() public {
        (uint256 expOut, uint256 fee, uint256 net) = _expBuy(token, 10 ether, 1000);
        uint256 creatorBefore = creator.balance;
        uint256 platformBefore = platform.balance;

        _expectBuyTrade(10 ether, expOut, fee, net);
        uint256 out = _buy(alice, token, 10 ether);

        assertEq(out, expOut);
        assertEq(IERC20(token).balanceOf(alice), expOut);
        (uint256 cShare, uint256 pShare) = _split(fee);
        assertEq(creator.balance - creatorBefore, cShare, "70% to creator");
        assertEq(platform.balance - platformBefore, pShare, "30% to platform");
        assertEq(cShare + pShare, fee);
        assertEq(fee, 1 ether);
        QMSLaunchpadV2.TokenInfo memory i = lpad.getTokenInfo(token);
        assertEq(i.realQms, net);
        assertEq(i.virtualQms, GRAD / 3 + net);
        assertEq(i.curveTokensRemaining, CURVE - expOut);
        assertEq(address(lpad).balance, net);
        assertEq(lpad.spotPrice(token), i.virtualQms * 1 ether / i.virtualTokens);
    }

    function test_Buy_RevertsZeroAmountSlippageUnknownAndZeroTokens() public {
        vm.prank(alice);
        vm.expectRevert(QMSLaunchpadV2.ZeroAmount.selector);
        lpad.buy(token, 0);

        (uint256 q,,,,) = lpad.quoteBuy(token, 1 ether);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.SlippageExceeded.selector, q, q + 1));
        lpad.buy{value: 1 ether}(token, q + 1);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.UnknownToken.selector, bob));
        lpad.buy{value: 1 ether}(bob, 0);

        // ZeroTokensOut is unreachable on this curve: even 1 wei buys > 0 token wei
        assertGt(_buy(alice, token, 1), 0);
    }

    function test_Buy_QuoteMatchesActualAcrossFeeWindow() public {
        uint256[4] memory dts = [uint256(0), 7, 33, 90];
        uint256 created = block.timestamp;
        for (uint256 n; n < dts.length; ++n) {
            vm.warp(created + dts[n]);
            uint256 qmsIn = (n + 1) * 3 ether;
            (uint256 qOut, uint256 qFee, uint256 qUsed, uint256 qRefund, uint256 qBps) = lpad.quoteBuy(token, qmsIn);
            assertEq(qBps, _feeBps(dts[n]));
            assertEq(qUsed + qRefund, qmsIn);
            uint256 balBefore = alice.balance;
            uint256 platBefore = platform.balance;
            uint256 crBefore = creator.balance;
            uint256 out = _buy(alice, token, qmsIn);
            assertEq(out, qOut);
            assertEq(balBefore - alice.balance, qUsed);
            assertEq((platform.balance - platBefore) + (creator.balance - crBefore), qFee);
        }
    }

    function test_Buy_CapRefundsExcessExactly() public {
        _buy(alice, token, 500 ether);
        uint256 realBefore = lpad.getTokenInfo(token).realQms;
        uint256 remaining = GRAD - realBefore;
        uint256 bps = 1000; // same timestamp as creation
        uint256 expFee = _ceilDiv(remaining * bps, 10_000 - bps);
        (uint256 qOut, uint256 qFee, uint256 qUsed, uint256 qRefund,) = lpad.quoteBuy(token, 5000 ether);
        assertEq(qFee, expFee);
        assertEq(qUsed, remaining + expFee);
        assertEq(qRefund, 5000 ether - qUsed);
        assertEq(qOut, lpad.getTokenInfo(token).curveTokensRemaining, "final buy takes everything left");

        uint256 balBefore = bob.balance;
        vm.prank(bob);
        lpad.buy{value: 5000 ether}(token, 0);
        assertEq(balBefore - bob.balance, qUsed, "only the used amount is spent");
        assertEq(IERC20(token).balanceOf(bob), qOut);
        assertTrue(lpad.getTokenInfo(token).graduated);
    }

    function test_Buy_RevertsWhenRefundRecipientRejects() public {
        V2Actor actor = new V2Actor(); // reject = true
        vm.deal(address(actor), 5000 ether);
        vm.expectRevert(QMSLaunchpadV2.RefundFailed.selector);
        actor.buy{value: 4000 ether}(lpad, token);
        assertFalse(lpad.getTokenInfo(token).graduated, "failed refund reverts the whole final buy");
        assertEq(lpad.getTokenInfo(token).realQms, 0);
    }

    function test_Buy_RevertsOnGraduatedCurve() public {
        _graduateViaBuy(token);
        vm.prank(bob);
        vm.expectRevert(QMSLaunchpadV2.AlreadyGraduated.selector);
        lpad.buy{value: 1 ether}(token, 0);
        (uint256 a, uint256 b, uint256 c, uint256 d, uint256 e) = lpad.quoteBuy(token, 1 ether);
        assertEq(a + b + c + d + e, 0, "closed curve quotes zeros");
    }

    // ───────── sell ─────────

    function _expectSellTrade(uint256 gross, uint256 amt, uint256 fee) internal {
        QMSLaunchpadV2.TokenInfo memory i0 = lpad.getTokenInfo(token);
        vm.expectEmit(true, true, false, true, address(lpad));
        emit QMSLaunchpadV2.Trade(
            token, alice, false, gross, amt, fee, 700, i0.virtualQms - gross, i0.virtualTokens + amt,
            i0.realQms - gross, block.timestamp
        );
    }

    function test_Sell_MathEventsAndFeeSplit() public {
        uint256 amt = _buy(alice, token, 20 ether) / 3;
        vm.warp(block.timestamp + 20); // fee 700 bps
        (uint256 expOut, uint256 fee, uint256 gross) = _expSell(token, amt, 700);
        {
            (uint256 qOut, uint256 qFee, uint256 qBps) = lpad.quoteSell(token, amt);
            assertEq(qOut, expOut);
            assertEq(qFee, fee);
            assertEq(qBps, 700);
        }
        uint256 realBefore = lpad.getTokenInfo(token).realQms;
        uint256 remBefore = lpad.getTokenInfo(token).curveTokensRemaining;
        uint256 aBefore = alice.balance;
        uint256 cBefore = creator.balance;
        uint256 pBefore = platform.balance;

        vm.startPrank(alice);
        IERC20(token).approve(address(lpad), amt);
        _expectSellTrade(gross, amt, fee);
        uint256 out = lpad.sell(token, amt, expOut);
        vm.stopPrank();

        assertEq(out, expOut);
        assertEq(alice.balance - aBefore, expOut);
        (uint256 cShare, uint256 pShare) = _split(fee);
        assertEq(creator.balance - cBefore, cShare);
        assertEq(platform.balance - pBefore, pShare);
        assertEq(lpad.getTokenInfo(token).realQms, realBefore - gross);
        assertEq(lpad.getTokenInfo(token).curveTokensRemaining, remBefore + amt);
        assertEq(IERC20(token).balanceOf(address(lpad)), LP_SUPPLY + remBefore + amt);
    }

    function test_Sell_Reverts() public {
        uint256 got = _buy(alice, token, 20 ether);
        vm.startPrank(alice);
        IERC20(token).approve(address(lpad), type(uint256).max);
        vm.expectRevert(QMSLaunchpadV2.ZeroAmount.selector);
        lpad.sell(token, 0, 0);
        vm.expectRevert(QMSLaunchpadV2.TooManyTokens.selector);
        lpad.sell(token, got + 1, 0);
        (uint256 q,,) = lpad.quoteSell(token, got);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.SlippageExceeded.selector, q, q + 1));
        lpad.sell(token, got, q + 1);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.UnknownToken.selector, bob));
        lpad.sell(bob, 1, 0);
        vm.stopPrank();
        // no approval -> ERC20 failure
        vm.prank(bob);
        vm.expectRevert();
        lpad.sell(token, 1, 0);
        // others' tokens cannot be sold beyond what the curve sold
        (uint256 z0, uint256 z1, uint256 z2) = lpad.quoteSell(token, got + 1);
        assertEq(z0 + z1 + z2, 0);
    }

    function test_Sell_RevertsAfterGraduation() public {
        uint256 got = _buy(alice, token, 20 ether);
        _graduateViaBuy(token);
        vm.startPrank(alice);
        IERC20(token).approve(address(lpad), got);
        vm.expectRevert(QMSLaunchpadV2.AlreadyGraduated.selector);
        lpad.sell(token, got, 0);
        vm.stopPrank();
    }

    function test_Sell_EntireHoldingReturnsMostOfDeposit() public {
        uint256 got = _buy(alice, token, 100 ether);
        vm.warp(block.timestamp + 61); // minimum fee on the way out
        uint256 balBefore = alice.balance;
        uint256 out = _sell(alice, token, got);
        assertLt(out, 100 ether);
        assertGt(out, 80 ether);
        assertEq(alice.balance - balBefore, out);
        assertEq(lpad.getTokenInfo(token).curveTokensRemaining, CURVE);
    }

    // ───────── fuzz ─────────

    function testFuzz_Buy_MatchesIndependentFormula(uint256 qmsIn, uint256 dt) public {
        qmsIn = bound(qmsIn, 1e12, 700 ether);
        dt = bound(dt, 0, 120);
        vm.warp(block.timestamp + dt);
        (uint256 expOut, uint256 fee,) = _expBuy(token, qmsIn, _feeBps(dt));
        (uint256 qOut, uint256 qFee,,,) = lpad.quoteBuy(token, qmsIn);
        assertEq(qOut, expOut);
        assertEq(qFee, fee);
        assertEq(_buy(alice, token, qmsIn), expOut);
    }

    function testFuzz_BuyThenSellNeverProfits(uint256 qmsIn, uint256 dtBuy, uint256 dtSell) public {
        qmsIn = bound(qmsIn, 1e12, 900 ether);
        dtBuy = bound(dtBuy, 0, 120);
        dtSell = bound(dtSell, 0, 120);
        vm.warp(block.timestamp + dtBuy);
        uint256 balBefore = alice.balance;
        uint256 got = _buy(alice, token, qmsIn);
        vm.warp(block.timestamp + dtSell);
        if (lpad.getTokenInfo(token).graduated) return; // capped buys closed the curve
        _sell(alice, token, got);
        assertLe(alice.balance, balBefore, "round trip never profits");
        assertEq(IERC20(token).balanceOf(alice), 0);
    }

    function testFuzz_FeeSplitSumsExactly(uint256 qmsIn, uint256 dt) public {
        qmsIn = bound(qmsIn, 1e12, 500 ether);
        dt = bound(dt, 0, 120);
        vm.warp(block.timestamp + dt);
        uint256 cb = creator.balance;
        uint256 pb = platform.balance;
        (, uint256 qFee,,,) = lpad.quoteBuy(token, qmsIn);
        _buy(alice, token, qmsIn);
        assertEq((creator.balance - cb) + (platform.balance - pb), qFee);
        assertEq(creator.balance - cb, qFee * 7000 / 10_000);
    }
}
