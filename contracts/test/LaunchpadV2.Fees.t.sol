// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {LaunchpadV2Base, V2Actor, V2Sink, V2ReentrantCreator} from "./LaunchpadV2.Base.t.sol";
import {QMSLaunchpadV2} from "../QMSLaunchpadV2.sol";

/// @dev Pull-payment fallbacks: pendingCreatorFees / pendingPlatformFees, rejecting recipients, gas burners, reentrancy.
contract LaunchpadV2FeesTest is LaunchpadV2Base {
    V2Actor internal actor;
    V2Sink internal sink;
    QMSLaunchpadV2 internal lsink; // launchpad whose platform recipient is `sink`
    address internal recv = makeAddr("recv");

    function setUp() public override {
        super.setUp();
        actor = new V2Actor();
        sink = new V2Sink();
        lsink = new QMSLaunchpadV2(address(sink), address(router), address(factory), WQMS, address(vault));
    }

    function _actorToken() internal returns (address token) {
        vm.deal(address(actor), 10 ether);
        token = actor.create{value: CREATION_FEE}(lpad);
    }

    // ───────── creator fees ─────────

    function test_CreatorFee_RejectingCreatorAccruesAndClaims() public {
        address token = _actorToken();
        (uint256 expOut, uint256 fee,) = _expBuy(token, 10 ether, 1000);
        (uint256 cShare, uint256 pShare) = _split(fee);
        uint256 pBefore = platform.balance;

        vm.expectEmit(true, false, false, true, address(lpad));
        emit QMSLaunchpadV2.CreatorFeeAccrued(address(actor), cShare);
        uint256 out = _buy(alice, token, 10 ether);

        assertEq(out, expOut, "buy succeeds even though creator rejects");
        assertEq(lpad.pendingCreatorFees(address(actor)), cShare);
        assertEq(platform.balance - pBefore, pShare);
        assertEq(address(lpad).balance, lpad.getTokenInfo(token).realQms + cShare);

        // a second accrual adds up
        _buy(bob, token, 10 ether);
        uint256 total = lpad.pendingCreatorFees(address(actor));
        assertEq(total, 2 * cShare);

        vm.expectEmit(true, true, false, true, address(lpad));
        emit QMSLaunchpadV2.CreatorFeesClaimed(address(actor), recv, total);
        actor.claim(lpad, payable(recv));
        assertEq(recv.balance, total);
        assertEq(lpad.pendingCreatorFees(address(actor)), 0);
    }

    function test_CreatorFee_GasBurnerCannotBlockTrades() public {
        address token = _actorToken();
        actor.setBurn(true);
        (, uint256 fee,) = _expBuy(token, 10 ether, 1000);
        (uint256 cShare,) = _split(fee);
        uint256 g = gasleft();
        _buy(alice, token, 10 ether);
        assertLt(g - gasleft(), 1_000_000, "burner is capped at 50k gas");
        assertEq(lpad.pendingCreatorFees(address(actor)), cShare);
        // selling also works
        uint256 got = IERC20Like(token).balanceOf(alice);
        _sell(alice, token, got / 2);
        assertGt(lpad.pendingCreatorFees(address(actor)), cShare);
    }

    function test_CreatorFee_ClaimReverts() public {
        address token = _actorToken();
        vm.expectRevert(QMSLaunchpadV2.NoPendingCreatorFees.selector);
        actor.claim(lpad, payable(recv));
        _buy(alice, token, 10 ether);
        vm.expectRevert(QMSLaunchpadV2.ZeroAddress.selector);
        actor.claim(lpad, payable(address(0)));
        // recipient that rejects: whole claim reverts, pending untouched
        uint256 pend = lpad.pendingCreatorFees(address(actor));
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.QmsTransferFailed.selector, address(actor)));
        actor.claim(lpad, payable(address(actor)));
        assertEq(lpad.pendingCreatorFees(address(actor)), pend);
        // an unrelated account has nothing to claim
        vm.prank(attacker);
        vm.expectRevert(QMSLaunchpadV2.NoPendingCreatorFees.selector);
        lpad.claimCreatorFees(payable(attacker));
    }

    function test_CreatorFee_ReentrantClaimIsBlocked() public {
        V2ReentrantCreator rc = new V2ReentrantCreator(lpad);
        vm.deal(address(rc), 1 ether);
        address token = rc.create{value: CREATION_FEE}();
        _buy(alice, token, 10 ether);
        uint256 pend = lpad.pendingCreatorFees(address(rc));
        assertGt(pend, 0);
        rc.setReject(false);
        rc.claimTo(payable(address(rc)));
        assertTrue(rc.reentered());
        assertFalse(rc.reentryClaimOk(), "re-entrant claim blocked");
        assertFalse(rc.reentryBuyOk(), "re-entrant buy blocked");
        assertEq(address(rc).balance, 1 ether + pend);
        assertEq(lpad.pendingCreatorFees(address(rc)), 0);
    }

    // ───────── platform fees ─────────

    function _sinkToken() internal returns (address token) {
        token = _createOn(lsink, creator);
        sink.setToken(token);
    }

    function _buyOn(QMSLaunchpadV2 l, address who, address t, uint256 amt) internal returns (uint256) {
        vm.prank(who);
        return l.buy{value: amt}(t, 0);
    }

    function test_PlatformFee_RejectingRecipientAccruesAndClaims() public {
        address token = _sinkToken();
        sink.setMode(V2Sink.Mode.Reject);
        (, uint256 qFee,,,) = lsink.quoteBuy(token, 10 ether);
        (, uint256 pShare) = _split(qFee);
        assertEq(qFee, 1 ether);

        vm.expectEmit(false, false, false, true, address(lsink));
        emit QMSLaunchpadV2.PlatformFeeAccrued(pShare);
        _buyOn(lsink, alice, token, 10 ether);
        assertEq(lsink.pendingPlatformFees(), pShare);

        vm.expectEmit(true, false, false, true, address(lsink));
        emit QMSLaunchpadV2.PlatformFeesClaimed(recv, pShare);
        sink.claimPlatform(lsink, payable(recv));
        assertEq(recv.balance, pShare);
        assertEq(lsink.pendingPlatformFees(), 0);
        assertEq(address(lsink).balance, lsink.getTokenInfo(token).realQms);
    }

    function test_PlatformFee_GasBurnerCannotBlockTrades() public {
        address token = _sinkToken();
        sink.setMode(V2Sink.Mode.Burn);
        uint256 g = gasleft();
        _buyOn(lsink, alice, token, 10 ether);
        assertLt(g - gasleft(), 1_000_000);
        assertGt(lsink.pendingPlatformFees(), 0);
    }

    function test_PlatformFee_ClaimReverts() public {
        address token = _sinkToken();
        sink.setMode(V2Sink.Mode.Accept);
        vm.expectRevert(QMSLaunchpadV2.NoPendingPlatformFees.selector);
        sink.claimPlatform(lsink, payable(recv));
        sink.setMode(V2Sink.Mode.Reject);
        _buyOn(lsink, alice, token, 10 ether);
        vm.prank(attacker);
        vm.expectRevert(QMSLaunchpadV2.OnlyPlatformFeeRecipient.selector);
        lsink.claimPlatformFees(payable(attacker));
        vm.expectRevert(QMSLaunchpadV2.ZeroAddress.selector);
        sink.claimPlatform(lsink, payable(address(0)));
        uint256 pend = lsink.pendingPlatformFees();
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.QmsTransferFailed.selector, address(sink)));
        sink.claimPlatform(lsink, payable(address(sink)));
        assertEq(lsink.pendingPlatformFees(), pend, "failed claim keeps the balance");
    }

    function test_PlatformFee_ReentrantClaimIsBlocked() public {
        address token = _sinkToken();
        sink.setMode(V2Sink.Mode.Reject);
        _buyOn(lsink, alice, token, 10 ether);
        uint256 pend = lsink.pendingPlatformFees();
        vm.deal(address(sink), 5 ether);
        sink.setMode(V2Sink.Mode.Reenter);
        sink.claimPlatform(lsink, payable(address(sink)));
        assertTrue(sink.reentered());
        assertEq(sink.pendingSeen(), 0, "pending is zeroed before the payment");
        assertFalse(sink.claimPlatformOk());
        assertFalse(sink.claimCreatorOk());
        assertFalse(sink.buyOk());
        assertFalse(sink.sellOk());
        assertFalse(sink.createOk());
        assertFalse(sink.graduateOk());
        assertEq(address(sink).balance, 5 ether + pend);
        assertEq(lsink.pendingPlatformFees(), 0);
    }

    // ───────── conservation ─────────

    function test_Accounting_BalanceEqualsRealPlusPendingFees() public {
        address tA = _actorToken();
        _buy(alice, tA, 30 ether);
        _buy(bob, tA, 5 ether);
        address tB = _create();
        _buy(alice, tB, 50 ether);
        vm.warp(block.timestamp + 5);
        _sell(alice, tB, IERC20Like(tB).balanceOf(alice) / 4);
        uint256 realSum = lpad.getTokenInfo(tA).realQms + lpad.getTokenInfo(tB).realQms;
        uint256 pendingCreators = lpad.pendingCreatorFees(address(actor)) + lpad.pendingCreatorFees(creator);
        assertEq(address(lpad).balance, realSum + pendingCreators + lpad.pendingPlatformFees());
    }
}

interface IERC20Like {
    function balanceOf(address) external view returns (uint256);
}
