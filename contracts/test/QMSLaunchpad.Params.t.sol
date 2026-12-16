// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {QMSLaunchpad} from "../QMSLaunchpad.sol";
import {QMSLaunchpadTestBase, MockPair} from "./QMSLaunchpad.Base.t.sol";

/// @dev Owner-configurable launch params: access control, bounds, event, per-token snapshot semantics.
contract QMSLaunchpadParamsTest is QMSLaunchpadTestBase {
    uint256 internal constant MIN_TARGET = 1 ether;
    uint256 internal constant MAX_TARGET = 1_000_000 ether;
    uint256 internal constant MAX_FEE = 100 ether;

    // ───── defaults / ownership ─────
    function test_Defaults() public view {
        assertEq(launchpad.creationFee(), 0.1 ether);
        assertEq(launchpad.graduationTarget(), 1000 ether);
        assertEq(launchpad.owner(), address(this), "deployer owns");
    }

    // ───── access control ─────
    function test_SetLaunchParams_OwnerUpdatesState() public {
        launchpad.setLaunchParams(250 ether, 0.5 ether);
        assertEq(launchpad.graduationTarget(), 250 ether);
        assertEq(launchpad.creationFee(), 0.5 ether);
    }

    function test_SetLaunchParams_NonOwnerReverts() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        launchpad.setLaunchParams(250 ether, 0.5 ether);
        // platform fee recipient and token creator have no special rights either
        vm.prank(platform);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, platform));
        launchpad.setLaunchParams(250 ether, 0.5 ether);
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, creator));
        launchpad.setLaunchParams(250 ether, 0.5 ether);
        assertEq(launchpad.graduationTarget(), GRAD, "unchanged");
        assertEq(launchpad.creationFee(), CREATION_FEE, "unchanged");
    }

    function test_SetLaunchParams_OwnershipTransferMovesRight() public {
        launchpad.transferOwnership(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        launchpad.setLaunchParams(250 ether, 0.5 ether);
        vm.prank(alice);
        launchpad.setLaunchParams(250 ether, 0.5 ether);
        assertEq(launchpad.graduationTarget(), 250 ether);
    }

    // ───── bounds ─────
    function test_SetLaunchParams_BoundariesInclusive() public {
        launchpad.setLaunchParams(MIN_TARGET, 0);
        assertEq(launchpad.graduationTarget(), MIN_TARGET);
        assertEq(launchpad.creationFee(), 0, "zero fee allowed");
        launchpad.setLaunchParams(MAX_TARGET, MAX_FEE);
        assertEq(launchpad.graduationTarget(), MAX_TARGET);
        assertEq(launchpad.creationFee(), MAX_FEE);
    }

    function test_SetLaunchParams_TargetOutOfBoundsReverts() public {
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.InvalidGraduationTarget.selector, 0));
        launchpad.setLaunchParams(0, CREATION_FEE);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.InvalidGraduationTarget.selector, MIN_TARGET - 1));
        launchpad.setLaunchParams(MIN_TARGET - 1, CREATION_FEE);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.InvalidGraduationTarget.selector, MAX_TARGET + 1));
        launchpad.setLaunchParams(MAX_TARGET + 1, CREATION_FEE);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.InvalidGraduationTarget.selector, type(uint256).max));
        launchpad.setLaunchParams(type(uint256).max, CREATION_FEE);
        assertEq(launchpad.graduationTarget(), GRAD);
        assertEq(launchpad.creationFee(), CREATION_FEE);
    }

    function test_SetLaunchParams_FeeOutOfBoundsReverts() public {
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.InvalidCreationFee.selector, MAX_FEE + 1));
        launchpad.setLaunchParams(GRAD, MAX_FEE + 1);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.InvalidCreationFee.selector, type(uint256).max));
        launchpad.setLaunchParams(GRAD, type(uint256).max);
        assertEq(launchpad.graduationTarget(), GRAD);
        assertEq(launchpad.creationFee(), CREATION_FEE, "unchanged after revert");
    }

    function testFuzz_SetLaunchParams_BoundsEnforced(uint256 target, uint256 fee) public {
        bool targetOk = target >= MIN_TARGET && target <= MAX_TARGET;
        bool feeOk = fee <= MAX_FEE;
        if (!targetOk) {
            vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.InvalidGraduationTarget.selector, target));
        } else if (!feeOk) {
            vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.InvalidCreationFee.selector, fee));
        }
        launchpad.setLaunchParams(target, fee);
        if (targetOk && feeOk) {
            assertEq(launchpad.graduationTarget(), target);
            assertEq(launchpad.creationFee(), fee);
        } else {
            assertEq(launchpad.graduationTarget(), GRAD);
            assertEq(launchpad.creationFee(), CREATION_FEE);
        }
    }

    // ───── event ─────
    function test_SetLaunchParams_EmitsLaunchParamsUpdated() public {
        vm.expectEmit(false, false, false, true, address(launchpad));
        emit QMSLaunchpad.LaunchParamsUpdated(42 ether, 3 ether);
        launchpad.setLaunchParams(42 ether, 3 ether);
    }

    // ───── createToken honours updated fee ─────
    function test_CreateToken_UsesUpdatedFeeAndOldFeeReverts() public {
        launchpad.setLaunchParams(GRAD, 0.5 ether);
        vm.startPrank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.IncorrectCreationFee.selector, 0.1 ether, 0.5 ether));
        launchpad.createToken{value: 0.1 ether}("Moon", "MOON");
        uint256 before = platform.balance;
        address token = launchpad.createToken{value: 0.5 ether}("Moon", "MOON");
        vm.stopPrank();
        assertEq(platform.balance - before, 0.5 ether, "platform receives the new fee");
        assertEq(address(launchpad).balance, 0);
        assertEq(launchpad.getTokenInfo(token).creator, creator);
    }

    function test_CreateToken_ZeroFeeWhenConfiguredToZero() public {
        launchpad.setLaunchParams(GRAD, 0);
        vm.prank(creator);
        address token = launchpad.createToken("Free", "FREE");
        assertTrue(token != address(0));
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.IncorrectCreationFee.selector, 0.1 ether, 0));
        launchpad.createToken{value: 0.1 ether}("Free", "FREE");
    }

    function test_CreateToken_SnapshotsTargetInTokenInfo() public {
        launchpad.setLaunchParams(30 ether + 2, CREATION_FEE);
        address token = _create();
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertEq(i.graduationTargetAtCreate, 30 ether + 2);
        assertEq(i.initVirtualQms, uint256(30 ether + 2) / 3);
        assertEq(i.virtualQms, i.initVirtualQms);
        assertEq(i.virtualTokens, VT0);
    }

    // ───── snapshot semantics ─────
    function _lastEth() internal view returns (uint256) {
        return router.lastEthAmount();
    }

    function test_OldTokenGraduatesAtOldTarget_NewTokenAtNewTarget_LowerTarget() public {
        address oldTok = _create(); // target 1000
        launchpad.setLaunchParams(200 ether, CREATION_FEE);
        address newTok = _create(); // target 200

        _buy(alice, oldTok, 2 * GRAD);
        assertTrue(launchpad.getTokenInfo(oldTok).graduated);
        assertEq(router.lastToken(), oldTok);
        assertEq(_lastEth(), GRAD, "old token graduated with its OLD target");
        assertEq(router.lastTokenAmount(), LP_SUPPLY);

        _buy(alice, newTok, 2 * GRAD);
        assertTrue(launchpad.getTokenInfo(newTok).graduated);
        assertEq(router.lastToken(), newTok);
        assertEq(_lastEth(), 200 ether, "new token graduated with the NEW target");
        assertEq(router.lastTokenAmount(), LP_SUPPLY);
        assertEq(address(launchpad).balance, 0);
    }

    function test_OldTokenGraduatesAtOldTarget_NewTokenAtNewTarget_HigherTarget() public {
        address oldTok = _create(); // target 1000
        launchpad.setLaunchParams(5000 ether, CREATION_FEE);
        address newTok = _create(); // target 5000

        _buy(alice, oldTok, 2 * GRAD);
        assertEq(_lastEth(), GRAD, "old token not stretched by the higher default");
        _buy(alice, newTok, 10_000 ether);
        assertTrue(launchpad.getTokenInfo(newTok).graduated);
        assertEq(_lastEth(), 5000 ether);
        assertEq(IERC20(newTok).balanceOf(address(MockPair(payable(launchpad.getTokenInfo(newTok).pair)))), LP_SUPPLY);
    }

    function test_ParamChangeMidCurve_DoesNotCloseOrExtendExistingCurve() public {
        address oldTok = _create(); // target 1000
        launchpad.setLaunchParams(200 ether, CREATION_FEE);
        address newTok = _create();
        // 300 QMS gross (270 net): below the old target, above the new one
        _buy(alice, oldTok, 300 ether);
        assertFalse(launchpad.getTokenInfo(oldTok).graduated, "old curve still open at 270 net");
        assertEq(launchpad.getTokenInfo(oldTok).realQms, 270 ether);
        _buy(alice, newTok, 300 ether);
        assertTrue(launchpad.getTokenInfo(newTok).graduated, "new curve (200) is capped/closed");
    }

    function test_ParamChange_DoesNotAlterExistingTokenQuotes() public {
        address oldTok = _create();
        (uint256 o1, uint256 f1, uint256 u1, uint256 r1, uint256 b1) = launchpad.quoteBuy(oldTok, 700 ether);
        QMSLaunchpad.TokenInfo memory before = launchpad.getTokenInfo(oldTok);
        launchpad.setLaunchParams(MIN_TARGET, 0);
        (uint256 o2, uint256 f2, uint256 u2, uint256 r2, uint256 b2) = launchpad.quoteBuy(oldTok, 700 ether);
        assertEq(o1, o2);
        assertEq(f1, f2);
        assertEq(u1, u2);
        assertEq(r1, r2);
        assertEq(b1, b2);
        QMSLaunchpad.TokenInfo memory afterInfo = launchpad.getTokenInfo(oldTok);
        assertEq(afterInfo.graduationTargetAtCreate, before.graduationTargetAtCreate);
        assertEq(afterInfo.initVirtualQms, before.initVirtualQms);
        assertEq(afterInfo.virtualQms, before.virtualQms);
        uint256 got = _buy(alice, oldTok, 700 ether);
        assertEq(got, o1, "executed buy still follows the old curve");
    }

    function test_ParamChange_AfterPartialFillOldCurveStillGraduatesAtOldTarget() public {
        address oldTok = _create();
        _buy(alice, oldTok, 100 ether);
        launchpad.setLaunchParams(MIN_TARGET, CREATION_FEE);
        _buy(bob, oldTok, 2 * GRAD);
        assertTrue(launchpad.getTokenInfo(oldTok).graduated);
        assertEq(_lastEth(), GRAD);
        assertEq(IERC20(oldTok).balanceOf(alice) + IERC20(oldTok).balanceOf(bob), CURVE);
    }

    // ───── buy cap + exact refund at 1000 QMS ─────
    function test_Buy_CapAt1000QmsRefundsExactly() public {
        address token = _create();
        uint256 amount = 5000 ether;
        uint256 fee = _ceilDiv(GRAD * 1000, 9000);
        uint256 used = GRAD + fee;
        (uint256 qOut,, uint256 qUsed, uint256 qRefund,) = launchpad.quoteBuy(token, amount);
        assertEq(qUsed, used);
        assertEq(qRefund, amount - used);
        assertEq(qOut, CURVE);
        uint256 balBefore = alice.balance;
        uint256 pBefore = platform.balance + creator.balance;
        uint256 out = _buy(alice, token, amount);
        assertEq(out, CURVE);
        assertEq(balBefore - alice.balance, used, "exact refund");
        assertEq(platform.balance + creator.balance - pBefore, fee, "fee on gross spent only");
        assertEq(address(launchpad).balance, 0);
    }

    // ───── graduation adds exactly the snapshotted target + 200M tokens ─────
    function _assertGraduatedWithTarget(address token, uint256 target) internal view {
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        MockPair pair = MockPair(payable(i.pair));
        assertTrue(i.graduated);
        assertEq(router.lastEthAmount(), target, "router got exactly target");
        assertEq(router.lastTokenAmount(), LP_SUPPLY, "router got exactly 200M");
        assertEq(address(pair).balance, target, "pair QMS == target");
        assertEq(IERC20(token).balanceOf(address(pair)), LP_SUPPLY, "pair tokens == 200M");
        assertEq(IERC20(token).balanceOf(alice), CURVE, "buyer got whole curve");
        assertEq(address(launchpad).balance, 0, "nothing stranded");
        assertEq(IERC20(token).balanceOf(address(launchpad)), 0);
    }

    function testFuzz_Graduation_AddsExactlySnapshottedTargetPlus200MTokens(uint256 target, uint256 postTarget) public {
        target = bound(target, MIN_TARGET, MAX_TARGET);
        postTarget = bound(postTarget, MIN_TARGET, MAX_TARGET);
        launchpad.setLaunchParams(target, CREATION_FEE);
        address token = _create();
        launchpad.setLaunchParams(postTarget, CREATION_FEE); // must not matter
        _buy(alice, token, 3 * target);
        _assertGraduatedWithTarget(token, target);
    }

    function test_Graduation_ExactTargetForSeveralTargets() public {
        uint256[6] memory targets = [uint256(1 ether), 3 ether, 10 ether + 1, 333 ether, 1000 ether, 1_000_000 ether];
        for (uint256 j; j < targets.length; j++) {
            launchpad.setLaunchParams(targets[j], CREATION_FEE);
            address token = _create();
            IERC20 t = IERC20(token);
            uint256 balBefore = t.balanceOf(alice);
            _buy(alice, token, 3 * targets[j]);
            assertEq(t.balanceOf(alice) - balBefore, CURVE, "whole curve sold");
            assertEq(router.lastEthAmount(), targets[j]);
            assertEq(router.lastTokenAmount(), LP_SUPPLY);
            assertTrue(launchpad.getTokenInfo(token).graduated);
        }
    }

    // ───── realQms == virtualQms - initVirtualQms for various targets ─────
    function _assertRealMatches(address token) internal view {
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertEq(i.realQms, i.virtualQms - i.initVirtualQms, "realQms == virtualQms - initVirtualQms");
        assertGe(i.virtualQms * i.virtualTokens, i.initVirtualQms * VT0, "k never shrinks");
        assertGe(address(launchpad).balance, i.realQms);
    }

    function test_RealQmsInvariant_SeveralTargets() public {
        uint256[6] memory targets = [uint256(1 ether), 3 ether, 10 ether + 1, 333 ether, 1000 ether, 1_000_000 ether];
        for (uint256 j; j < targets.length; j++) {
            launchpad.setLaunchParams(targets[j], CREATION_FEE);
            address token = _create();
            uint256 gotA = _buy(alice, token, targets[j] / 4);
            _assertRealMatches(token);
            uint256 gotB = _buy(bob, token, targets[j] / 4);
            _assertRealMatches(token);
            _sell(alice, token, gotA / 2);
            _assertRealMatches(token);
            _sell(bob, token, gotB);
            _assertRealMatches(token);
            _sell(alice, token, gotA - gotA / 2);
            QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
            assertEq(i.realQms, 0, "fully unwound");
            assertEq(i.virtualQms, i.initVirtualQms);
            assertEq(i.virtualTokens, VT0);
        }
    }

    function testFuzz_RealQmsInvariant_AnyTarget(uint256 target, uint256 a, uint256 b, uint256 fracBps, uint256 dt)
        public
    {
        target = bound(target, MIN_TARGET, MAX_TARGET);
        a = bound(a, 1e6, target / 2);
        b = bound(b, 1e6, target / 2); // a + b <= target gross => net < target: curve stays open
        fracBps = bound(fracBps, 1, 10_000);
        dt = bound(dt, 0, 120);
        launchpad.setLaunchParams(target, CREATION_FEE);
        address token = _create();
        QMSLaunchpad.TokenInfo memory i0 = launchpad.getTokenInfo(token);
        assertEq(i0.graduationTargetAtCreate, target);
        assertEq(i0.initVirtualQms, target / 3);

        uint256 gotA = _buy(alice, token, a);
        _assertRealMatches(token);
        vm.warp(T0 + dt);
        uint256 gotB = _buy(bob, token, b);
        _assertRealMatches(token);
        assertFalse(launchpad.getTokenInfo(token).graduated);
        uint256 sellAmt = gotA * fracBps / 10_000;
        if (sellAmt == 0) sellAmt = gotA;
        _sell(alice, token, sellAmt);
        _assertRealMatches(token);
        _sell(bob, token, gotB);
        _assertRealMatches(token);
    }

    // ───── selling the whole curve returns the target ─────
    /// @dev A curve can never rest at 800M sold without being closed, so buy to within a few wei of the
    /// target (curve still open, ~all 800M sold) and sell everything back: gross proceeds equal that reserve,
    /// which is the target within a few wei, and the curve returns to its initial state.
    function _checkSellAllCollectsTarget(uint256 target) internal {
        launchpad.setLaunchParams(target, CREATION_FEE);
        address token = _create();
        uint256 gross = _ceilDiv(target * 10_000, 9000) - 15; // net ~= target - 14 wei
        uint256 got = _buy(alice, token, gross);
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertFalse(i.graduated, "still open");
        assertLt(i.realQms, target);
        assertApproxEqAbs(i.realQms, target, 16, "reserve within a few wei of target");
        assertEq(got + i.curveTokensRemaining, CURVE, "token conservation");
        assertLe(i.curveTokensRemaining, 1e12, "~all 800M sold");

        vm.warp(T0 + 600); // 1% fee
        uint256 sellers = alice.balance;
        uint256 feeRecv = platform.balance + creator.balance;
        uint256 out = _sell(alice, token, got);
        uint256 fee = platform.balance + creator.balance - feeRecv;
        assertEq(out + fee, i.realQms, "gross proceeds == whole reserve");
        assertApproxEqAbs(out + fee, target, 16, "collects target within a few wei");
        assertEq(alice.balance - sellers, out);
        QMSLaunchpad.TokenInfo memory a = launchpad.getTokenInfo(token);
        assertEq(a.realQms, 0);
        assertEq(a.virtualQms, a.initVirtualQms);
        assertEq(a.virtualTokens, VT0);
        assertEq(a.curveTokensRemaining, CURVE);
    }

    /// @dev Rounding (INIT = target/3 truncated, VT0 rounded up) exhausts the 800M tokens when net reaches
    /// target - (target % 3), so a non-capped buy that lands there closes the curve up to 2 wei short of target.
    function test_NearTargetBuy_TokenExhaustionClosesCurveWithinTwoWei() public {
        address token = _create(); // GRAD % 3 == 1
        uint256 gross = _ceilDiv(GRAD * 10_000, 9000) - 3; // net == GRAD - 1
        _buy(alice, token, gross);
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertTrue(i.graduated, "tokens exhausted -> closed and graduated");
        assertApproxEqAbs(router.lastEthAmount(), GRAD, 2, "liquidity within 2 wei of target");
        assertEq(IERC20(token).balanceOf(alice), CURVE);
    }

    function test_SellAll_CollectsTargetWithinFewWei_Default() public {
        _checkSellAllCollectsTarget(GRAD);
    }

    function test_SellAll_CollectsTargetWithinFewWei_NonDivisibleBy3() public {
        _checkSellAllCollectsTarget(77 ether + 1);
        _checkSellAllCollectsTarget(1 ether);
    }

    function testFuzz_SellAll_CollectsTargetWithinFewWei(uint256 target) public {
        _checkSellAllCollectsTarget(bound(target, MIN_TARGET, MAX_TARGET));
    }

    /// @dev Whole curve sold via a capped buy with a broken router: reserve is exactly the target.
    function test_CappedBuy_ReserveEqualsTargetWhen800MSold() public {
        router.setShouldRevert(true);
        launchpad.setLaunchParams(123 ether + 7, CREATION_FEE);
        address token = _create();
        _buy(alice, token, 1000 ether);
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertEq(i.curveTokensRemaining, 0);
        assertEq(IERC20(token).balanceOf(alice), CURVE);
        assertEq(i.realQms, 123 ether + 7, "exactly target collected");
        assertEq(i.virtualQms, i.initVirtualQms + 123 ether + 7);
        // the closed (not yet graduated) curve then graduates at exactly that target once the router works
        router.setShouldRevert(false);
        launchpad.graduate(token);
        assertEq(_lastEth(), 123 ether + 7);
    }
}
