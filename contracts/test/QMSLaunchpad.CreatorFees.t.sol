// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {QMSLaunchpad} from "../QMSLaunchpad.sol";
import {QMSLaunchpadTestBase, Rejector, GasBurner, ReentrantCreator} from "./QMSLaunchpad.Base.t.sol";

contract QMSLaunchpadCreatorFeesTest is QMSLaunchpadTestBase {
    address payable internal sink = payable(makeAddr("sink"));
    Rejector internal rej;
    address internal rejToken;

    function setUp() public override {
        super.setUp();
        rej = new Rejector();
        rejToken = rej.create{value: CREATION_FEE}(launchpad, "R", "R");
        _buy(alice, rejToken, 1 ether); // accrues 0.07 ether for `rej`
    }

    function test_Claim_PaysRecipientZeroesBalanceAndEmits() public {
        assertEq(launchpad.pendingCreatorFees(address(rej)), 0.07 ether);
        vm.expectEmit(true, true, false, true, address(launchpad));
        emit QMSLaunchpad.CreatorFeesClaimed(address(rej), sink, 0.07 ether);
        rej.claim(launchpad, sink);

        assertEq(sink.balance, 0.07 ether, "recipient paid");
        assertEq(launchpad.pendingCreatorFees(address(rej)), 0, "pending zeroed");
        assertEq(address(launchpad).balance, launchpad.getTokenInfo(rejToken).realQms, "only reserves remain");
    }

    function test_Claim_SecondClaimRevertsOnZeroBalance() public {
        rej.claim(launchpad, sink);
        vm.expectRevert(QMSLaunchpad.NoPendingCreatorFees.selector);
        rej.claim(launchpad, sink);
    }

    function test_Claim_RevertsWithNoFeesEver() public {
        vm.prank(alice);
        vm.expectRevert(QMSLaunchpad.NoPendingCreatorFees.selector);
        launchpad.claimCreatorFees(payable(alice));
    }

    function test_Claim_RevertsOnZeroRecipient() public {
        vm.expectRevert(QMSLaunchpad.ZeroAddress.selector);
        rej.claim(launchpad, payable(address(0)));
        assertEq(launchpad.pendingCreatorFees(address(rej)), 0.07 ether, "balance untouched");
    }

    function test_Claim_ZeroRecipientCheckedBeforeBalance() public {
        vm.prank(alice);
        vm.expectRevert(QMSLaunchpad.ZeroAddress.selector);
        launchpad.claimCreatorFees(payable(address(0)));
    }

    function test_Claim_RevertsWhenRecipientRejectsAndKeepsBalance() public {
        Rejector badRecipient = new Rejector();
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.QmsTransferFailed.selector, address(badRecipient)));
        rej.claim(launchpad, payable(address(badRecipient)));
        assertEq(launchpad.pendingCreatorFees(address(rej)), 0.07 ether, "balance preserved after failed claim");
        // can still claim to a good address afterwards
        rej.claim(launchpad, sink);
        assertEq(sink.balance, 0.07 ether);
    }

    function test_Claim_RevertsWhenRecipientBurnsGasIsBoundedByCaller() public {
        GasBurner gbRecipient = new GasBurner();
        vm.expectRevert(); // out-of-gas inside the recipient surfaces as a failed claim
        rej.claim{gas: 3_000_000}(launchpad, payable(address(gbRecipient)));
        assertEq(launchpad.pendingCreatorFees(address(rej)), 0.07 ether);
    }

    function test_Claim_OnlyClaimsCallersOwnBalance() public {
        vm.prank(alice);
        vm.expectRevert(QMSLaunchpad.NoPendingCreatorFees.selector);
        launchpad.claimCreatorFees(sink);
        assertEq(launchpad.pendingCreatorFees(address(rej)), 0.07 ether);
    }

    function test_Claim_IncludesAccrualFromBuysAndSells() public {
        uint256 got = _buy(bob, rejToken, 1 ether); // +0.07
        (, uint256 expFee,) = _expSell(rejToken, got, 1000);
        _sell(bob, rejToken, got); // + 70% of expFee
        uint256 expected = 0.07 ether + 0.07 ether + expFee * 7000 / 10_000;
        assertEq(launchpad.pendingCreatorFees(address(rej)), expected);
        rej.claim(launchpad, sink);
        assertEq(sink.balance, expected);
    }

    function test_Claim_GasBurningCreatorCanClaim() public {
        GasBurner gb = new GasBurner();
        address t = gb.create{value: CREATION_FEE}(launchpad, "G", "G");
        _buy(alice, t, 1 ether);
        assertEq(launchpad.pendingCreatorFees(address(gb)), 0.07 ether);
        gb.claim(launchpad, sink);
        assertEq(sink.balance, 0.07 ether);
        assertEq(launchpad.pendingCreatorFees(address(gb)), 0);
    }

    function test_Claim_PendingFeesNotStealableByPlatformOrOthers() public {
        // platform only ever received its own 30% + creation fees
        assertEq(platform.balance, CREATION_FEE + 0.03 ether);
        vm.prank(platform);
        vm.expectRevert(QMSLaunchpad.NoPendingCreatorFees.selector);
        launchpad.claimCreatorFees(payable(platform));
    }

    // ───── reentrancy ─────
    function _reentrantSetup() internal returns (ReentrantCreator rc) {
        rc = new ReentrantCreator(launchpad);
        address t = rc.create{value: CREATION_FEE}();
        _buy(alice, t, 1 ether); // rc rejects -> accrues 0.07
        assertEq(launchpad.pendingCreatorFees(address(rc)), 0.07 ether);
        rc.setReject(false);
    }

    function test_Claim_CannotBeReentered() public {
        ReentrantCreator rc = _reentrantSetup();
        rc.claimTo(payable(address(rc))); // recipient == creator contract, which re-enters on receive
        assertTrue(rc.reentered(), "receive hook ran");
        assertFalse(rc.reentrySucceeded(), "nested claim blocked");
        assertEq(bytes4(rc.reentryRevert()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector, "blocked by guard");
        assertFalse(rc.buyReentrySucceeded(), "nested buy blocked");
        assertEq(address(rc).balance, 0.07 ether, "paid exactly once");
        assertEq(launchpad.pendingCreatorFees(address(rc)), 0);
    }

    function test_Claim_ReentrantRecipientRevertingBubblesAndPreservesBalance() public {
        ReentrantCreator rc = _reentrantSetup();
        rc.setBubble(true);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.QmsTransferFailed.selector, address(rc)));
        rc.claimTo(payable(address(rc)));
        assertEq(launchpad.pendingCreatorFees(address(rc)), 0.07 ether, "rolled back");
        assertEq(address(rc).balance, 0);
    }
}
