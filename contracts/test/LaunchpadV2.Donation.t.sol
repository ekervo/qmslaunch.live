// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console2} from "forge-std/console2.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LaunchpadV2Base} from "./LaunchpadV2.Base.t.sol";
import {QMSLaunchpadV2, LaunchpadTokenV2} from "../QMSLaunchpadV2.sol";
import {QMSPairV2} from "../QMSPairV2.sol";

/// @dev Pair pre-created by an attacker + WQMS donations (synced / unsynced) at graduation.
contract LaunchpadV2DonationTest is LaunchpadV2Base {
    address internal recv = makeAddr("recv");

    function _prep(uint256 target, uint256 donation, bool doSync) internal returns (address token, address pair) {
        lpad.setLaunchParams(target, CREATION_FEE);
        token = _create();
        pair = _createPairAsAttacker(token);
        assertEq(pair, lpad.predictPair(token));
        if (donation != 0) _donate(pair, donation, doSync);
    }

    function _retained(uint256 target, uint256 donation) internal pure returns (uint256) {
        return donation < target ? donation : target - 1;
    }

    /// @dev Pool state expected after a synced donation `d` against target `t`.
    function _assertSyncedOutcome(address token, uint256 t, uint256 d) internal view {
        uint256 retained = _retained(t, d);
        uint256 poolWqms = d + (t - retained);
        QMSPairV2 pair = _assertGraduatedCommon(token);
        (uint256 rT, uint256 rW) = _res(token, WQMS);
        assertEq(rT, LP_SUPPLY, "token reserve");
        assertEq(rW, poolWqms, "WQMS reserve");
        assertEq(wqms.balanceOf(address(pair)), poolWqms);
        assertEq(lpad.pendingPlatformFees(), retained, "retained QMS");
        assertEq(address(lpad).balance, retained, "lpad holds only the retained QMS");
        if (d < t) {
            assertEq(poolWqms, t, "opening price exact when D < target");
            assertApproxEqRel(_poolPrice(token), _curvePrice(token), 1e9);
        } else {
            assertEq(poolWqms, d + 1, "documented policy: D >= target opens with D + 1");
            assertGe(rW, t, "never cheaper than the curve price");
        }
        assertGt(pair.balanceOf(address(vault)), 0);
    }

    // ───────── pre-created pair, no donation ─────────

    function test_Donation_PrecreatedEmptyPairGraduatesExactly() public {
        (address token, address pair) = _prep(GRAD, 0, false);
        _graduateViaBuy(token);
        assertEq(address(_assertGraduatedCommon(token)), pair);
        (uint256 rT, uint256 rW) = _res(token, WQMS);
        assertEq(rT, LP_SUPPLY);
        assertEq(rW, GRAD);
        assertEq(lpad.pendingPlatformFees(), 0);
        assertEq(QMSPairV2(pair).balanceOf(attacker), 0);
    }

    // ───────── unsynced donation ─────────

    function test_Donation_UnsyncedIsSkimmedToPlatformAsWqms() public {
        uint256 d = 400 ether;
        (address token, address pair) = _prep(GRAD, d, false);
        assertEq(wqms.balanceOf(pair), d);
        uint256 platWqms = wqms.balanceOf(platform);

        vm.expectEmit(true, false, false, true, address(lpad));
        emit QMSLaunchpadV2.DonationSkimmed(token, d);
        _buy(alice, token, 2 * GRAD);

        assertEq(wqms.balanceOf(platform) - platWqms, d, "skimmed WQMS delivered as WQMS");
        _assertGraduatedCommon(token);
        (uint256 rT, uint256 rW) = _res(token, WQMS);
        assertEq(rT, LP_SUPPLY);
        assertEq(rW, GRAD, "opening price stays exact");
        assertEq(lpad.pendingPlatformFees(), 0);
        assertEq(address(lpad).balance, 0);
        assertApproxEqRel(_poolPrice(token), _curvePrice(token), 1e9);
    }

    function test_Donation_UnsyncedHugeDonationStillExact() public {
        (address token,) = _prep(GRAD, 50_000_000 ether, false);
        _graduateViaBuy(token);
        _assertGraduatedCommon(token);
        (, uint256 rW) = _res(token, WQMS);
        assertEq(rW, GRAD);
        assertEq(wqms.balanceOf(platform), 50_000_000 ether);
    }

    // ───────── synced donation ─────────

    function test_Donation_SyncedBelowTargetIsOffsetByRetainedQms() public {
        uint256 d = 300 ether;
        (address token,) = _prep(GRAD, d, true);

        vm.expectEmit(false, false, false, true, address(lpad));
        emit QMSLaunchpadV2.PlatformFeeAccrued(d);
        vm.expectEmit(true, false, false, true, address(lpad));
        emit QMSLaunchpadV2.DonationNeutralized(token, d, d, GRAD);
        _buy(alice, token, 2 * GRAD);

        _assertSyncedOutcome(token, GRAD, d);
        // the retained amount is claimable by the platform recipient
        vm.expectEmit(true, false, false, true, address(lpad));
        emit QMSLaunchpadV2.PlatformFeesClaimed(recv, d);
        vm.prank(platform);
        lpad.claimPlatformFees(payable(recv));
        assertEq(recv.balance, d);
        assertEq(lpad.pendingPlatformFees(), 0);
        assertEq(address(lpad).balance, 0);
    }

    function test_Donation_SyncedPoolTradesNormallyAfterGraduation() public {
        (address token,) = _prep(GRAD, 250 ether, true);
        _graduateViaBuy(token);
        (uint256 rT, uint256 rW) = _res(token, WQMS);
        uint256 exp = _out(3 ether, rW, rT);
        assertEq(router.getAmountsOut(3 ether, _path2(WQMS, token))[1], exp);
        vm.prank(bob);
        uint256[] memory a = router.swapExactETHForTokens{value: 3 ether}(exp, _path2(WQMS, token), bob, _dl());
        assertEq(a[1], exp);
        (rT, rW) = _res(token, WQMS);
        uint256 back = IERC20(token).balanceOf(bob);
        uint256 expQms = _out(back, rT, rW);
        vm.startPrank(bob);
        IERC20(token).approve(address(router), back);
        a = router.swapExactTokensForETH(back, expQms, _path2(token, WQMS), bob, _dl());
        vm.stopPrank();
        assertEq(a[1], expQms);
    }

    function test_Donation_Synced_BoundaryTargetMinus1() public {
        (address token,) = _prep(GRAD, GRAD - 1, true);
        vm.expectEmit(true, false, false, true, address(lpad));
        emit QMSLaunchpadV2.DonationNeutralized(token, GRAD - 1, GRAD - 1, GRAD);
        _buy(alice, token, 2 * GRAD);
        _assertSyncedOutcome(token, GRAD, GRAD - 1);
    }

    function test_Donation_Synced_BoundaryTarget() public {
        (address token,) = _prep(GRAD, GRAD, true);
        vm.expectEmit(true, false, false, true, address(lpad));
        emit QMSLaunchpadV2.DonationNeutralized(token, GRAD, GRAD - 1, GRAD + 1);
        _buy(alice, token, 2 * GRAD);
        _assertSyncedOutcome(token, GRAD, GRAD);
    }

    function test_Donation_Synced_BoundaryTargetPlus1() public {
        (address token,) = _prep(GRAD, GRAD + 1, true);
        vm.expectEmit(true, false, false, true, address(lpad));
        emit QMSLaunchpadV2.DonationNeutralized(token, GRAD + 1, GRAD - 1, GRAD + 2);
        _buy(alice, token, 2 * GRAD);
        _assertSyncedOutcome(token, GRAD, GRAD + 1);
    }

    function test_Donation_Synced_TwiceTarget() public {
        (address token,) = _prep(GRAD, 2 * GRAD, true);
        vm.expectEmit(true, false, false, true, address(lpad));
        emit QMSLaunchpadV2.DonationNeutralized(token, 2 * GRAD, GRAD - 1, 2 * GRAD + 1);
        _buy(alice, token, 2 * GRAD);
        _assertSyncedOutcome(token, GRAD, 2 * GRAD);
    }

    function test_Donation_Synced_OneWeiDonation() public {
        (address token,) = _prep(GRAD, 1, true);
        _graduateViaBuy(token);
        _assertSyncedOutcome(token, GRAD, 1);
    }

    function test_Donation_Synced_MinimumTargetAndDonation() public {
        (address token,) = _prep(1 ether, 1 ether, true);
        _graduateViaBuy(token);
        _assertSyncedOutcome(token, 1 ether, 1 ether);
    }

    function test_Donation_MixedSyncedAndUnsynced() public {
        (address token, address pair) = _prep(GRAD, 100 ether, true);
        _donate(pair, 40 ether, false);
        uint256 platWqms = wqms.balanceOf(platform);
        vm.expectEmit(true, false, false, true, address(lpad));
        emit QMSLaunchpadV2.DonationSkimmed(token, 40 ether);
        vm.expectEmit(true, false, false, true, address(lpad));
        emit QMSLaunchpadV2.DonationNeutralized(token, 100 ether, 100 ether, GRAD);
        _buy(alice, token, 2 * GRAD);
        assertEq(wqms.balanceOf(platform) - platWqms, 40 ether);
        _assertSyncedOutcome(token, GRAD, 100 ether);
    }

    function test_Donation_Synced_RetriedGraduateRevertsAlreadyGraduated() public {
        (address token,) = _prep(GRAD, 123 ether, true);
        _graduateViaBuy(token);
        assertEq(lpad.pendingPlatformFees(), 123 ether);
        vm.prank(attacker);
        vm.expectRevert(QMSLaunchpadV2.AlreadyGraduated.selector);
        lpad.graduate(token);
    }

    // ───────── fuzz ─────────

    function testFuzz_Donation_Synced_NeverBlocksAndPricingPolicyHolds(uint256 target, uint256 d, uint8 extraTokens)
        public
    {
        target = bound(target, 1 ether, 20_000 ether);
        d = bound(d, 1, 3 * target);
        for (uint256 n; n < bound(extraTokens, 0, 3); ++n) {
            _create(); // vary the token address ordering relative to WQMS
            vm.roll(block.number + 1);
        }
        (address token,) = _prep(target, d, true);
        _buy(alice, token, 2 * target);
        _assertSyncedOutcome(token, target, d);
    }

    function testFuzz_Donation_Unsynced_AlwaysSkimmedAndPriceExact(uint256 target, uint256 d) public {
        target = bound(target, 1 ether, 20_000 ether);
        d = bound(d, 1, 3 * target);
        (address token,) = _prep(target, d, false);
        uint256 platWqms = wqms.balanceOf(platform);
        _buy(alice, token, 2 * target);
        assertEq(wqms.balanceOf(platform) - platWqms, d);
        _assertGraduatedCommon(token);
        (uint256 rT, uint256 rW) = _res(token, WQMS);
        assertEq(rT, LP_SUPPLY);
        assertEq(rW, target);
        assertEq(lpad.pendingPlatformFees(), 0);
    }

    function testFuzz_Donation_MixedSyncedUnsynced(uint256 dSync, uint256 dUnsync) public {
        dSync = bound(dSync, 1, 3 * GRAD);
        dUnsync = bound(dUnsync, 1, 3 * GRAD);
        (address token, address pair) = _prep(GRAD, dSync, true);
        _donate(pair, dUnsync, false);
        uint256 platWqms = wqms.balanceOf(platform);
        _graduateViaBuy(token);
        assertEq(wqms.balanceOf(platform) - platWqms, dUnsync);
        _assertSyncedOutcome(token, GRAD, dSync);
    }

    // ───────── token donations are impossible ─────────

    function test_TokenDonation_ImpossibleBeforeGraduation() public {
        (address token, address pair) = _prep(GRAD, 0, false);
        _buy(attacker, token, 50 ether);
        vm.startPrank(attacker);
        vm.expectRevert(LaunchpadTokenV2.PairTradingDisabled.selector);
        IERC20(token).transfer(pair, 1);
        IERC20(token).approve(attacker, 10);
        vm.expectRevert(LaunchpadTokenV2.PairTradingDisabled.selector);
        IERC20(token).transferFrom(attacker, pair, 10);
        vm.stopPrank();
        // the curve contract itself cannot be abused to push tokens there either
        assertEq(IERC20(token).balanceOf(pair), 0);
        QMSPairV2(pair).sync();
        (uint256 rT, uint256 rW) = _res(token, WQMS);
        assertEq(rT, 0);
        assertEq(rW, 0);
        uint256 held = IERC20(token).balanceOf(attacker);
        QMSPairV2(pair).skim(attacker);
        assertEq(IERC20(token).balanceOf(attacker), held, "skim yields no tokens: none could ever enter");
    }

    function test_TokenDonation_SwapAndMintOnPrecreatedPairFail() public {
        (address token, address pair) = _prep(GRAD, 10 ether, true);
        _buy(attacker, token, 50 ether);
        vm.startPrank(attacker);
        vm.expectRevert(LaunchpadTokenV2.PairTradingDisabled.selector);
        IERC20(token).transfer(pair, 1 ether);
        // swapping the donated WQMS out needs token input, which cannot arrive
        vm.expectRevert();
        QMSPairV2(pair).swap(0, 1, attacker, "");
        vm.expectRevert();
        QMSPairV2(pair).mint(attacker);
        vm.stopPrank();
    }

    // ───────── gas of the graduating buy under donations ─────────

    function _gasOfFinalBuy(uint256 donation, bool doSync) internal returns (uint256 used) {
        (address token,) = _prep(GRAD, donation, doSync);
        vm.prank(alice);
        uint256 g = gasleft();
        lpad.buy{value: 2 * GRAD}(token, 0);
        used = g - gasleft();
        assertTrue(lpad.getTokenInfo(token).graduated);
    }

    function test_Gas_GraduatingBuyUnderDonationScenarios() public {
        uint256 s = vm.snapshotState();
        uint256 none = _gasOfFinalBuy(0, false);
        vm.revertToState(s);
        s = vm.snapshotState();
        uint256 unsynced = _gasOfFinalBuy(300 ether, false);
        vm.revertToState(s);
        s = vm.snapshotState();
        uint256 synced = _gasOfFinalBuy(300 ether, true);
        vm.revertToState(s);
        s = vm.snapshotState();
        uint256 syncedBig = _gasOfFinalBuy(5000 ether, true);
        console2.log("final buy gas, pre-created pair, no donation:", none);
        console2.log("final buy gas, unsynced donation (skim):", unsynced);
        console2.log("final buy gas, synced donation < target (direct mint):", synced);
        console2.log("final buy gas, synced donation > target (direct mint):", syncedBig);
        assertLt(none, 3_000_000);
        assertLt(unsynced, 3_000_000);
        assertLt(synced, 3_000_000);
        assertLt(syncedBig, 3_000_000);
    }
}
