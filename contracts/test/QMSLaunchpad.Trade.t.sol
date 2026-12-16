// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {QMSLaunchpad} from "../QMSLaunchpad.sol";
import {QMSLaunchpadTestBase, Rejector, GasBurner} from "./QMSLaunchpad.Base.t.sol";

contract QMSLaunchpadTradeTest is QMSLaunchpadTestBase {
    address internal token;

    function setUp() public override {
        super.setUp();
        token = _create();
    }

    function _split(uint256 fee) internal pure returns (uint256 creatorShare, uint256 platformShare) {
        creatorShare = fee * 7000 / 10_000;
        platformShare = fee - creatorShare;
    }

    // ───── buy math ─────
    function test_Buy_MatchesConstantProduct() public {
        (uint256 expOut, uint256 expFee, uint256 expNet) = _expBuy(token, 1 ether, 1000);
        uint256 balBefore = alice.balance;
        uint256 out = _buy(alice, token, 1 ether);

        assertEq(out, expOut, "return value");
        assertEq(IERC20(token).balanceOf(alice), expOut, "token balance");
        assertEq(balBefore - alice.balance, 1 ether, "no refund below cap");
        assertEq(expFee, 0.1 ether);

        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertEq(i.virtualQms, INIT + expNet);
        assertEq(i.virtualTokens, VT0 - expOut);
        assertEq(i.realQms, expNet);
        assertEq(i.curveTokensRemaining, CURVE - expOut);
        // k never decreases (rounding favours the curve)
        assertGe(i.virtualQms * i.virtualTokens, K);
        // 0.9 QMS into (1, VT0) => ~0.4737 * VT0 tokens
        assertApproxEqRel(expOut, Math.mulDiv(VT0, expNet, INIT + expNet), 1e9);
    }

    function test_Buy_EmitsTrade() public {
        (uint256 expOut, uint256 expFee, uint256 expNet) = _expBuy(token, 1 ether, 1000);
        vm.expectEmit(true, true, false, true, address(launchpad));
        emit QMSLaunchpad.Trade(
            token, alice, true, 1 ether, expOut, expFee, 1000, INIT + expNet, VT0 - expOut, expNet, T0
        );
        _buy(alice, token, 1 ether);
    }

    function test_Buy_SequentialBuysAccumulate() public {
        _buy(alice, token, 0.5 ether);
        _buy(bob, token, 0.5 ether);
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertEq(i.realQms, i.virtualQms - INIT);
        assertEq(IERC20(token).balanceOf(alice) + IERC20(token).balanceOf(bob), CURVE - i.curveTokensRemaining);
        assertEq(address(launchpad).balance, i.realQms, "contract holds exactly the reserves");
        // later buyer gets fewer tokens per QMS
        assertGt(IERC20(token).balanceOf(alice), IERC20(token).balanceOf(bob));
    }

    function test_Buy_RevertsOnZeroValue() public {
        vm.prank(alice);
        vm.expectRevert(QMSLaunchpad.ZeroAmount.selector);
        launchpad.buy(token, 0);
    }

    function test_Buy_RevertsOnSlippage() public {
        (uint256 expOut,,) = _expBuy(token, 1 ether, 1000);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.SlippageExceeded.selector, expOut, expOut + 1));
        launchpad.buy{value: 1 ether}(token, expOut + 1);
        // exact minimum succeeds
        vm.prank(alice);
        assertEq(launchpad.buy{value: 1 ether}(token, expOut), expOut);
    }

    // ───── fee split ─────
    function test_Buy_FeeSplit70_30() public {
        uint256 pBefore = platform.balance;
        uint256 cBefore = creator.balance;
        _buy(alice, token, 1 ether);
        (uint256 c, uint256 p) = _split(0.1 ether);
        assertEq(creator.balance - cBefore, c);
        assertEq(platform.balance - pBefore, p);
        assertEq(c, 0.07 ether);
        assertEq(p, 0.03 ether);
    }

    function test_Sell_FeeSplit70_30() public {
        uint256 got = _buy(alice, token, 1 ether);
        vm.warp(T0 + 10);
        (, uint256 expFee,) = _expSell(token, got, 850);
        uint256 pBefore = platform.balance;
        uint256 cBefore = creator.balance;
        _sell(alice, token, got);
        (uint256 c, uint256 p) = _split(expFee);
        assertGt(expFee, 0);
        assertEq(creator.balance - cBefore, c);
        assertEq(platform.balance - pBefore, p);
    }

    function test_Buy_RevertingCreatorAccruesPendingFees() public {
        Rejector rej = new Rejector();
        vm.deal(address(rej), 1 ether);
        address t = rej.create{value: CREATION_FEE}(launchpad, "R", "R");
        uint256 pBefore = platform.balance;
        vm.expectEmit(true, false, false, true, address(launchpad));
        emit QMSLaunchpad.CreatorFeeAccrued(address(rej), 0.07 ether);
        _buy(alice, t, 1 ether);
        assertEq(platform.balance - pBefore, 0.03 ether, "platform gets only its 30%");
        assertEq(address(rej).balance, 1 ether, "creator got nothing directly");
        assertEq(launchpad.pendingCreatorFees(address(rej)), 0.07 ether, "creator share accrued");
        assertEq(
            address(launchpad).balance,
            launchpad.getTokenInfo(t).realQms + 0.07 ether,
            "balance = reserves + pending fees"
        );
    }

    function test_Sell_RevertingCreatorAccruesPendingFees() public {
        Rejector rej = new Rejector();
        vm.deal(address(rej), 1 ether);
        address t = rej.create{value: CREATION_FEE}(launchpad, "R", "R");
        uint256 got = _buy(alice, t, 1 ether);
        (, uint256 expFee,) = _expSell(t, got, 1000);
        (uint256 c, uint256 p) = _split(expFee);
        uint256 pBefore = platform.balance;
        uint256 pendBefore = launchpad.pendingCreatorFees(address(rej));
        vm.prank(alice);
        IERC20(t).approve(address(launchpad), got);
        vm.expectEmit(true, false, false, true, address(launchpad));
        emit QMSLaunchpad.CreatorFeeAccrued(address(rej), c);
        vm.prank(alice);
        launchpad.sell(t, got, 0);
        assertEq(platform.balance - pBefore, p, "platform gets only its 30% of the sell fee");
        assertEq(launchpad.pendingCreatorFees(address(rej)) - pendBefore, c, "creator share accrued");
        assertEq(address(launchpad).balance, launchpad.getTokenInfo(t).realQms + launchpad.pendingCreatorFees(address(rej)));
    }

    function test_Buy_GasBurningCreatorCannotBlockTradesAndAccrues() public {
        GasBurner gb = new GasBurner();
        vm.deal(address(gb), 1 ether);
        address t = gb.create{value: CREATION_FEE}(launchpad, "G", "G");
        uint256 pBefore = platform.balance;
        vm.expectEmit(true, false, false, true, address(launchpad));
        emit QMSLaunchpad.CreatorFeeAccrued(address(gb), 0.07 ether);
        _buy(alice, t, 1 ether);
        assertEq(platform.balance - pBefore, 0.03 ether, "platform gets only its 30%");
        assertEq(launchpad.pendingCreatorFees(address(gb)), 0.07 ether);
        assertEq(address(gb).balance, 1 ether);
    }

    function test_Buy_WorkingCreatorAccruesNothing() public {
        _buy(alice, token, 1 ether);
        assertEq(launchpad.pendingCreatorFees(creator), 0);
    }

    function test_Buy_PendingFeesAccumulateAcrossTokensOfSameCreator() public {
        Rejector rej = new Rejector();
        address t1 = rej.create{value: CREATION_FEE}(launchpad, "R1", "R1");
        address t2 = rej.create{value: CREATION_FEE}(launchpad, "R2", "R2");
        _buy(alice, t1, 1 ether);
        _buy(bob, t2, 2 ether);
        assertEq(launchpad.pendingCreatorFees(address(rej)), 0.07 ether + 0.14 ether);
    }

    function test_Buy_CapBuyWithRejectingCreatorStillGraduates() public {
        Rejector rej = new Rejector();
        address t = rej.create{value: CREATION_FEE}(launchpad, "R", "R");
        _buy(alice, t, 2 * GRAD);
        assertTrue(launchpad.getTokenInfo(t).graduated, "graduated");
        uint256 expFee = _ceilDiv(GRAD * 1000, 9000);
        uint256 c = expFee * 7000 / 10_000;
        assertEq(launchpad.pendingCreatorFees(address(rej)), c);
        assertEq(address(launchpad).balance, c, "only the pending fee remains in the launchpad");
    }

    // ───── buy cap + refund ─────
    function test_Buy_OversizedIsCappedAtTargetWithExactRefund() public {
        uint256 balBefore = alice.balance;
        uint256 pBefore = platform.balance;
        uint256 cBefore = creator.balance;
        uint256 out = _buy(alice, token, 2 * GRAD);

        uint256 expFee = _ceilDiv(GRAD * 1000, 9000); // ceil(net * bps / (BPS - bps))
        uint256 used = GRAD + expFee;
        assertEq(alice.balance, balBefore - used, "buyer pays only qmsUsed; rest refunded");
        assertEq(out, CURVE, "buys the entire curve");
        assertEq(IERC20(token).balanceOf(alice), CURVE);
        (uint256 c, uint256 p) = _split(expFee);
        assertEq(creator.balance - cBefore, c);
        assertEq(platform.balance - pBefore, p);
        // fee is exactly 10% of the gross spent (to within rounding up)
        assertApproxEqAbs(expFee * 10_000 / used, 1000, 1);
    }

    function test_Buy_CapRefundAtLowFee() public {
        vm.warp(T0 + 600);
        uint256 balBefore = alice.balance;
        (,, uint256 qUsed, uint256 qRefund, uint256 qBps) = launchpad.quoteBuy(token, 2 * GRAD);
        assertEq(qBps, 100);
        _buy(alice, token, 2 * GRAD);
        uint256 expFee = _ceilDiv(GRAD * 100, 9900);
        assertEq(qUsed, GRAD + expFee);
        assertEq(qRefund, 2 * GRAD - qUsed);
        assertEq(alice.balance, balBefore - qUsed);
    }

    function test_Buy_RefundRejectedReverts() public {
        Rejector rej = new Rejector();
        vm.deal(address(rej), 2 * GRAD);
        vm.expectRevert(QMSLaunchpad.RefundFailed.selector);
        rej.buy{value: 2 * GRAD}(launchpad, token);
    }

    // ───── sell ─────
    function test_Sell_MatchesConstantProductAndAccounting() public {
        uint256 got = _buy(alice, token, 2 ether);
        vm.warp(T0 + 20); // fee = 700 bps
        uint256 amt = got / 2;
        (uint256 expOut, uint256 expFee, uint256 gross) = _expSell(token, amt, 700);
        QMSLaunchpad.TokenInfo memory b = launchpad.getTokenInfo(token);
        uint256 aBefore = alice.balance;

        vm.startPrank(alice);
        IERC20(token).approve(address(launchpad), amt);
        vm.expectEmit(true, true, false, true, address(launchpad));
        emit QMSLaunchpad.Trade(
            token, alice, false, gross, amt, expFee, 700,
            b.virtualQms - gross, b.virtualTokens + amt, b.realQms - gross, T0 + 20
        );
        uint256 out = launchpad.sell(token, amt, 0);
        vm.stopPrank();

        assertEq(out, expOut, "return");
        assertEq(alice.balance - aBefore, expOut, "paid");
        assertEq(IERC20(token).balanceOf(alice), got - amt);
        assertEq(IERC20(token).balanceOf(address(launchpad)), SUPPLY - (got - amt));
        QMSLaunchpad.TokenInfo memory a = launchpad.getTokenInfo(token);
        assertEq(a.virtualQms, b.virtualQms - gross);
        assertEq(a.virtualTokens, b.virtualTokens + amt);
        assertEq(a.realQms, b.realQms - gross);
        assertEq(a.curveTokensRemaining, b.curveTokensRemaining + amt);
        assertEq(a.realQms, a.virtualQms - INIT);
        assertGe(address(launchpad).balance, a.realQms, "balance covers reserves");
    }

    function test_Sell_ContractBalanceCoversReservesAcrossTokens() public {
        address t2 = _create();
        uint256 a1 = _buy(alice, token, 1 ether);
        uint256 b1 = _buy(bob, t2, 1.5 ether);
        _sell(alice, token, a1 / 3);
        _sell(bob, t2, b1 / 2);
        _buy(alice, t2, 0.3 ether);
        uint256 sum = launchpad.getTokenInfo(token).realQms + launchpad.getTokenInfo(t2).realQms;
        assertGe(address(launchpad).balance, sum);
    }

    function test_Sell_FullRoundTripNeverProfits() public {
        uint256 balBefore = alice.balance;
        uint256 got = _buy(alice, token, 1 ether);
        _sell(alice, token, got);
        assertLe(alice.balance, balBefore);
        // at same timestamp (10% each way) she loses roughly 19%
        assertApproxEqRel(balBefore - alice.balance, 0.19 ether, 1e12);
    }

    function test_Sell_RevertsOnZeroAmount() public {
        vm.prank(alice);
        vm.expectRevert(QMSLaunchpad.ZeroAmount.selector);
        launchpad.sell(token, 0, 0);
    }

    function test_Sell_RevertsWhenSellingMoreThanSoldFromCurve() public {
        uint256 got = _buy(alice, token, 1 ether);
        vm.prank(alice);
        vm.expectRevert(QMSLaunchpad.TooManyTokens.selector);
        launchpad.sell(token, got + 1, 0);
    }

    function test_Sell_RevertsOnSlippage() public {
        uint256 got = _buy(alice, token, 1 ether);
        (uint256 expOut,,) = _expSell(token, got, 1000);
        vm.startPrank(alice);
        IERC20(token).approve(address(launchpad), got);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.SlippageExceeded.selector, expOut, expOut + 1));
        launchpad.sell(token, got, expOut + 1);
        assertEq(launchpad.sell(token, got, expOut), expOut);
        vm.stopPrank();
    }

    function test_Sell_RevertsWithoutAllowance() public {
        uint256 got = _buy(alice, token, 1 ether);
        vm.prank(alice);
        vm.expectRevert();
        launchpad.sell(token, got, 0);
    }

    // ───── quotes equal actual ─────
    function test_QuoteBuy_EqualsActual_Uncapped() public {
        vm.warp(T0 + 7);
        (uint256 qOut, uint256 qFee, uint256 qUsed, uint256 qRefund, uint256 qBps) = launchpad.quoteBuy(token, 1.3 ether);
        uint256 aBefore = alice.balance;
        uint256 feeRecv = platform.balance + creator.balance;
        uint256 out = _buy(alice, token, 1.3 ether);
        assertEq(out, qOut);
        assertEq(aBefore - alice.balance, qUsed);
        assertEq(platform.balance + creator.balance - feeRecv, qFee);
        assertEq(qRefund, 0);
        assertEq(qBps, 1000 - 7 * 15);
        assertEq(qUsed, 1.3 ether);
    }

    function test_QuoteBuy_EqualsActual_Capped() public {
        (uint256 qOut, uint256 qFee, uint256 qUsed, uint256 qRefund,) = launchpad.quoteBuy(token, 2 * GRAD);
        uint256 aBefore = alice.balance;
        uint256 feeRecv = platform.balance + creator.balance;
        uint256 out = _buy(alice, token, 2 * GRAD);
        assertEq(out, qOut);
        assertEq(aBefore - alice.balance, qUsed);
        assertEq(2 * GRAD - qUsed, qRefund);
        assertEq(platform.balance + creator.balance - feeRecv, qFee);
    }

    function test_QuoteSell_EqualsActual() public {
        uint256 got = _buy(alice, token, 2 ether);
        vm.warp(T0 + 45);
        (uint256 qOut, uint256 qFee, uint256 qBps) = launchpad.quoteSell(token, got / 2);
        assertEq(qBps, 1000 - 45 * 15);
        uint256 aBefore = alice.balance;
        uint256 feeRecv = platform.balance + creator.balance;
        uint256 out = _sell(alice, token, got / 2);
        assertEq(out, qOut);
        assertEq(alice.balance - aBefore, qOut);
        assertEq(platform.balance + creator.balance - feeRecv, qFee);
    }

    function test_QuoteSell_ZerosForInvalidSizes() public {
        uint256 got = _buy(alice, token, 1 ether);
        (uint256 a, uint256 b, uint256 c) = launchpad.quoteSell(token, 0);
        assertEq(a + b + c, 0);
        (a, b, c) = launchpad.quoteSell(token, got + 1);
        assertEq(a + b + c, 0);
    }
}
