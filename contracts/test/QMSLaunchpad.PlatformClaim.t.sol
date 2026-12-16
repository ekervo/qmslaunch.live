// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {QMSLaunchpad} from "../QMSLaunchpad.sol";
import {Rejector, GasBurner} from "./QMSLaunchpad.Base.t.sol";
import {PlatformFeesBase, PlatformRecipient} from "./QMSLaunchpad.PlatformBase.t.sol";

contract QMSLaunchpadPlatformClaimTest is PlatformFeesBase {
    function setUp() public override {
        super.setUp();
        _accrueOneBuy(); // pending = 0.03 ether, platform recipient still rejecting
    }

    // ───── happy path ─────

    function test_Claim_PaysRecipientZeroesBalanceAndEmits() public {
        assertEq(launchpad.pendingPlatformFees(), 0.03 ether);
        uint256 lBefore = address(launchpad).balance;
        vm.expectEmit(true, false, false, true, address(launchpad));
        emit QMSLaunchpad.PlatformFeesClaimed(sink, 0.03 ether);
        pr.claim(launchpad, sink);

        assertEq(sink.balance, 0.03 ether, "recipient paid");
        assertEq(launchpad.pendingPlatformFees(), 0, "pending zeroed");
        assertEq(lBefore - address(launchpad).balance, 0.03 ether);
        assertEq(address(launchpad).balance, launchpad.getTokenInfo(token).realQms, "only reserves remain");
    }

    function test_Claim_WorksWhilePlatformRecipientStillRejectsPayments() public {
        // payout goes to the chosen recipient, not the (failing) platformFeeRecipient
        pr.claim(launchpad, sink);
        assertEq(sink.balance, 0.03 ether);
    }

    function test_Claim_CanPayPlatformRecipientItselfOnceItAccepts() public {
        _accept();
        uint256 before = address(pr).balance;
        pr.claim(launchpad, payable(address(pr)));
        assertEq(address(pr).balance - before, 0.03 ether);
    }

    function test_Claim_IncludesAccrualFromBuysAndSells() public {
        uint256 got = _buy(bob, token, 1 ether); // +0.03
        (, uint256 fee,) = _expSell(token, got, 1000);
        (, uint256 p) = _split(fee);
        _sell(bob, token, got);
        uint256 expected = 0.06 ether + p;
        assertEq(launchpad.pendingPlatformFees(), expected);
        pr.claim(launchpad, sink);
        assertEq(sink.balance, expected);
    }

    function test_Claim_NewAccrualAfterClaimCanBeClaimedAgain() public {
        pr.claim(launchpad, sink);
        _buy(bob, token, 2 ether); // platform still rejecting
        assertEq(launchpad.pendingPlatformFees(), 0.06 ether);
        pr.claim(launchpad, sink);
        assertEq(sink.balance, 0.09 ether);
    }

    function test_Claim_CreatorClaimDoesNotTouchPlatformFees() public {
        Rejector rej = new Rejector();
        // create under accepting platform, then reject again
        _accept();
        address t = rej.create{value: CREATION_FEE}(launchpad, "R", "R");
        _reject();
        _buy(alice, t, 1 ether);
        uint256 platformPending = launchpad.pendingPlatformFees();
        assertEq(platformPending, 0.06 ether);
        rej.claim(launchpad, sink);
        assertEq(sink.balance, 0.07 ether);
        assertEq(launchpad.pendingPlatformFees(), platformPending, "platform pending untouched");
    }

    // ───── access control ─────

    function test_Claim_OnlyPlatformFeeRecipient() public {
        address[4] memory callers = [alice, creator, sink, address(this)]; // test contract is the owner
        for (uint256 i; i < callers.length; i++) {
            vm.prank(callers[i]);
            vm.expectRevert(QMSLaunchpad.OnlyPlatformFeeRecipient.selector);
            launchpad.claimPlatformFees(payable(callers[i]));
        }
        assertEq(launchpad.pendingPlatformFees(), 0.03 ether, "untouched");
        assertEq(launchpad.owner(), address(this));
    }

    function test_Claim_AccessCheckedBeforeRecipientAndBalance() public {
        vm.prank(alice);
        vm.expectRevert(QMSLaunchpad.OnlyPlatformFeeRecipient.selector);
        launchpad.claimPlatformFees(payable(address(0)));

        pr.claim(launchpad, sink); // drain
        vm.prank(alice);
        vm.expectRevert(QMSLaunchpad.OnlyPlatformFeeRecipient.selector);
        launchpad.claimPlatformFees(payable(alice));
    }

    // ───── reverts ─────

    function test_Claim_RevertsOnZeroRecipient() public {
        vm.expectRevert(QMSLaunchpad.ZeroAddress.selector);
        pr.claim(launchpad, payable(address(0)));
        assertEq(launchpad.pendingPlatformFees(), 0.03 ether, "balance untouched");
    }

    function test_Claim_ZeroRecipientCheckedBeforeBalance() public {
        pr.claim(launchpad, sink);
        vm.expectRevert(QMSLaunchpad.ZeroAddress.selector);
        pr.claim(launchpad, payable(address(0)));
    }

    function test_Claim_RevertsWhenNothingPending() public {
        pr.claim(launchpad, sink);
        vm.expectRevert(QMSLaunchpad.NoPendingPlatformFees.selector);
        pr.claim(launchpad, sink);
    }

    function test_Claim_RevertsWhenNothingEverAccrued() public {
        // fresh launchpad, accepting platform, never accrued
        PlatformRecipient p2 = new PlatformRecipient();
        QMSLaunchpad lp2 = new QMSLaunchpad(address(p2), address(router));
        vm.expectRevert(QMSLaunchpad.NoPendingPlatformFees.selector);
        p2.claim(lp2, sink);
    }

    function test_Claim_RevertsWhenRecipientRejectsAndKeepsBalance() public {
        Rejector bad = new Rejector();
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.QmsTransferFailed.selector, address(bad)));
        pr.claim(launchpad, payable(address(bad)));
        assertEq(launchpad.pendingPlatformFees(), 0.03 ether, "balance preserved after failed claim");
        pr.claim(launchpad, sink);
        assertEq(sink.balance, 0.03 ether);
    }

    function test_Claim_RevertsWhenRecipientBurnsGasAndKeepsBalance() public {
        GasBurner bad = new GasBurner();
        vm.expectRevert();
        pr.claim{gas: 3_000_000}(launchpad, payable(address(bad)));
        assertEq(launchpad.pendingPlatformFees(), 0.03 ether);
        pr.claim(launchpad, sink);
        assertEq(sink.balance, 0.03 ether);
    }

    // ───── reentrancy / zero-before-pay ─────

    function test_Claim_ZeroesBalanceBeforePayingAndCannotBeReentered() public {
        vm.deal(address(pr), 10 ether);
        pr.setToken(token);
        pr.setMode(PlatformRecipient.Mode.Reenter);
        uint256 before = address(pr).balance;

        pr.claim(launchpad, payable(address(pr))); // recipient = platform contract, which re-enters on receive

        assertTrue(pr.reentered(), "receive hook ran");
        assertEq(pr.receiveCount(), 1, "paid once");
        assertEq(pr.pendingSeen(), 0, "pending already zero when the recipient is paid");
        assertFalse(pr.claimOk(), "nested platform claim blocked");
        assertEq(pr.claimRetSel(), ReentrancyGuard.ReentrancyGuardReentrantCall.selector, "blocked by guard");
        assertFalse(pr.creatorClaimOk(), "nested creator claim blocked");
        assertFalse(pr.buyOk(), "nested buy blocked");
        assertFalse(pr.sellOk(), "nested sell blocked");
        assertFalse(pr.createOk(), "nested create blocked");
        assertEq(address(pr).balance - before, 0.03 ether, "paid exactly once");
        assertEq(launchpad.pendingPlatformFees(), 0);
    }

    // ───── fuzz ─────

    /// PROPERTY: claim pays exactly what accrued and leaves reserves untouched.
    function testFuzz_ClaimPaysExactlyAccrued(uint256 amt, uint256 dt) public {
        amt = bound(amt, 1e6, 900 ether);
        dt = bound(dt, 0, 90);
        vm.warp(T0 + dt);
        uint256 pending0 = launchpad.pendingPlatformFees();
        (, uint256 fee,,,) = launchpad.quoteBuy(token, amt);
        (, uint256 share) = _split(fee);
        _buy(bob, token, amt);
        uint256 expected = pending0 + share;
        assertEq(launchpad.pendingPlatformFees(), expected);
        pr.claim(launchpad, sink);
        assertEq(sink.balance, expected);
        assertEq(launchpad.pendingPlatformFees(), 0);
        assertEq(address(launchpad).balance, launchpad.getTokenInfo(token).realQms);
    }
}
