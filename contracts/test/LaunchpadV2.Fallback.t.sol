// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console2} from "forge-std/console2.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LaunchpadV2Base, ToggleRouter} from "./LaunchpadV2.Base.t.sol";
import {QMSLaunchpadV2, LaunchpadTokenV2} from "../QMSLaunchpadV2.sol";
import {QMSPairV2} from "../QMSPairV2.sol";

/// @dev Graduation through a router wrapper that can fail/burn gas: GraduationFailed + the public graduate() fallback.
contract LaunchpadV2FallbackTest is LaunchpadV2Base {
    ToggleRouter internal tr;
    address internal token;

    function setUp() public override {
        super.setUp();
        tr = new ToggleRouter(router, address(factory), WQMS);
        lpad = new QMSLaunchpadV2(platform, address(tr), address(factory), WQMS, address(vault));
        token = _create();
    }

    function _finalBuyWithGas(uint256 gasLimit) internal {
        vm.prank(alice);
        lpad.buy{value: 2 * GRAD, gas: gasLimit}(token, 0);
    }

    function test_Fallback_RouterFailureDoesNotBlockFinalBuy() public {
        tr.setFail(true);
        (,, uint256 qUsed,,) = lpad.quoteBuy(token, 2 * GRAD);
        uint256 balBefore = alice.balance;
        vm.expectEmit(true, false, false, false, address(lpad));
        emit QMSLaunchpadV2.GraduationFailed(token);
        _buy(alice, token, 2 * GRAD);

        assertEq(balBefore - alice.balance, qUsed, "buyer still gets the exact refund");
        QMSLaunchpadV2.TokenInfo memory i = lpad.getTokenInfo(token);
        assertFalse(i.graduated);
        assertEq(i.realQms, GRAD, "raise is preserved for the retry");
        assertEq(i.curveTokensRemaining, 0);
        assertEq(IERC20(token).balanceOf(alice), CURVE);
        assertEq(address(lpad).balance, GRAD);
        assertEq(factory.getPair(token, WQMS), address(0), "failed graduation leaves no pair behind");
        assertEq(IERC20(token).allowance(address(lpad), address(tr)), 0);
        assertFalse(LaunchpadTokenV2(token).tradingEnabled(), "lock stays on");
    }

    function test_Fallback_CurveClosedWhileGraduationPending() public {
        tr.setFail(true);
        _buy(alice, token, 2 * GRAD);
        vm.prank(bob);
        vm.expectRevert(QMSLaunchpadV2.CurveClosed.selector);
        lpad.buy{value: 1 ether}(token, 0);
        vm.startPrank(alice);
        IERC20(token).approve(address(lpad), 1 ether);
        vm.expectRevert(QMSLaunchpadV2.CurveClosed.selector);
        lpad.sell(token, 1 ether, 0);
        vm.stopPrank();
        (uint256 a, uint256 b, uint256 c, uint256 d, uint256 e) = lpad.quoteBuy(token, 1 ether);
        assertEq(a + b + c + d + e, 0);
        // graduate() keeps failing while the router is down, and leaves state intact
        vm.prank(bob);
        vm.expectRevert(bytes("ROUTER_DOWN"));
        lpad.graduate(token);
        assertFalse(lpad.getTokenInfo(token).graduated);
        assertEq(lpad.getTokenInfo(token).realQms, GRAD);
    }

    function test_Fallback_AnyoneCanGraduateAfterRouterRecovers() public {
        tr.setFail(true);
        _buy(alice, token, 2 * GRAD);
        tr.setFail(false);
        address predicted = lpad.predictPair(token);
        vm.roll(900);
        vm.expectEmit(true, false, false, true, address(lpad));
        emit QMSLaunchpadV2.Graduated(token, GRAD, LP_SUPPLY, predicted, address(vault));
        vm.prank(bob);
        lpad.graduate(token);

        _assertGraduatedCommon(token);
        (uint256 rT, uint256 rW) = _res(token, WQMS);
        assertEq(rT, LP_SUPPLY);
        assertEq(rW, GRAD);
        assertApproxEqRel(_poolPrice(token), _curvePrice(token), 1e9);
        assertEq(lpad.getTokenInfo(token).graduatedBlock, 900);
        assertEq(address(lpad).balance, 0);
        assertEq(IERC20(token).allowance(address(lpad), address(tr)), 0);
        vm.prank(bob);
        vm.expectRevert(QMSLaunchpadV2.AlreadyGraduated.selector);
        lpad.graduate(token);
    }

    function test_Fallback_GasBurningRouterCannotBlockFinalBuy() public {
        tr.setBurn(true);
        vm.expectEmit(true, false, false, false, address(lpad));
        emit QMSLaunchpadV2.GraduationFailed(token);
        uint256 g = gasleft();
        _finalBuyWithGas(4_000_000);
        assertLt(g - gasleft(), 4_000_000, "buy completed within its gas limit");
        assertFalse(lpad.getTokenInfo(token).graduated);
        assertEq(IERC20(token).balanceOf(alice), CURVE, "buyer's tokens delivered");
        tr.setBurn(false);
        lpad.graduate(token);
        _assertGraduatedCommon(token);
    }

    function test_Fallback_FailedGraduationWithPrecreatedPairThenRetry() public {
        address pair = _createPairAsAttacker(token);
        tr.setFail(true);
        _buy(alice, token, 2 * GRAD);
        assertFalse(lpad.getTokenInfo(token).graduated);
        assertEq(factory.getPair(token, WQMS), pair);
        tr.setFail(false);
        lpad.graduate(token);
        assertEq(address(_assertGraduatedCommon(token)), pair);
        (uint256 rT, uint256 rW) = _res(token, WQMS);
        assertEq(rT, LP_SUPPLY);
        assertEq(rW, GRAD);
    }

    function test_Graduate_RevertsWhenNotEligibleOrUnknown() public {
        vm.expectRevert(QMSLaunchpadV2.NotEligibleForGraduation.selector);
        lpad.graduate(token);
        _buy(alice, token, 500 ether);
        vm.expectRevert(QMSLaunchpadV2.NotEligibleForGraduation.selector);
        lpad.graduate(token);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.UnknownToken.selector, bob));
        lpad.graduate(bob);
    }

    function test_GraduateFromBuy_OnlySelf() public {
        vm.prank(attacker);
        vm.expectRevert(QMSLaunchpadV2.OnlySelf.selector);
        lpad.graduateFromBuy(token);
    }
}

/// @dev Graduation gas guard (GRADUATION_MIN_GAS) and gas measurements with the real router.
contract LaunchpadV2GasTest is LaunchpadV2Base {
    address internal token;

    function setUp() public override {
        super.setUp();
        token = _create();
    }

    function _finalBuyRaw(uint256 gasLimit) internal returns (bool ok) {
        vm.prank(alice);
        (ok,) = address(lpad).call{value: 2 * GRAD, gas: gasLimit}(abi.encodeCall(QMSLaunchpadV2.buy, (token, 0)));
    }

    /// @dev 0 = reverted, 1 = graduated, 2 = bought but graduation failed softly
    function _outcome(uint256 gasLimit) internal returns (uint256 res) {
        uint256 snap = vm.snapshotState();
        bool ok = _finalBuyRaw(gasLimit);
        res = !ok ? 0 : (lpad.getTokenInfo(token).graduated ? 1 : 2);
        vm.revertToState(snap);
    }

    function test_Gas_GuardConstant() public view {
        assertEq(lpad.GRADUATION_MIN_GAS(), 3_000_000);
    }

    function test_Gas_FinalBuyWithTooLittleGasReverts() public {
        vm.prank(alice);
        vm.expectRevert(QMSLaunchpadV2.InsufficientGraduationGas.selector);
        lpad.buy{value: 2 * GRAD, gas: 3_000_000}(token, 0);
        assertEq(lpad.getTokenInfo(token).realQms, 0, "revert left no partial state");
        assertEq(IERC20(token).balanceOf(alice), 0);
        assertFalse(_finalBuyRaw(2_500_000));
        assertFalse(_finalBuyRaw(3_000_000));
    }

    function test_Gas_NormalFinalBuyWithEnoughGasGraduates() public {
        assertTrue(_finalBuyRaw(8_000_000));
        assertTrue(lpad.getTokenInfo(token).graduated);
        _assertGraduatedCommon(token);
    }

    function test_Gas_NonFinalBuyNeedsLittleGas() public {
        vm.prank(alice);
        lpad.buy{value: 10 ether, gas: 700_000}(token, 0);
        assertGt(IERC20(token).balanceOf(alice), 0);
    }

    function test_Gas_SoftFailureNeverStrandsBuyerBetweenThresholds() public {
        // across a window of gas limits the final buy either reverts (guard) or fully succeeds; if it succeeds it must
        // graduate, because the guard demands at least 3M gas at the graduation point
        uint256 sawRevert;
        uint256 sawGrad;
        for (uint256 g = 3_000_000; g <= 4_000_000; g += 100_000) {
            uint256 r = _outcome(g);
            assertTrue(r != 2, "no soft failure with the real router once the guard passes");
            if (r == 0) ++sawRevert;
            if (r == 1) ++sawGrad;
        }
        assertGt(sawRevert, 0);
        assertGt(sawGrad, 0);
    }

    /// @dev Logs the gas of the graduating buy and the threshold window. Run with `--isolate` for cold-access accuracy.
    function test_Gas_ReportGraduatingBuy() public {
        // (1) final buy, no pre-created pair
        uint256 snap = vm.snapshotState();
        uint256 g0 = gasleft();
        assertTrue(_finalBuyRaw(10_000_000));
        uint256 usedFresh = g0 - gasleft();
        vm.revertToState(snap);

        // (2) final buy, attacker pre-created the pair
        _createPairAsAttacker(token);
        snap = vm.snapshotState();
        g0 = gasleft();
        assertTrue(_finalBuyRaw(10_000_000));
        uint256 usedPrecreated = g0 - gasleft();
        vm.revertToState(snap);

        // (3) previous buy (non-final) for comparison
        snap = vm.snapshotState();
        g0 = gasleft();
        _buy(alice, token, 10 ether);
        uint256 usedPlain = g0 - gasleft();
        vm.revertToState(snap);

        // (4) lowest gas limit at which the final buy no longer reverts (fine scan, 10k steps)
        uint256 minOk;
        for (uint256 g = 3_000_000; g <= 3_800_000; g += 10_000) {
            if (_outcome(g) != 0) {
                minOk = g;
                break;
            }
        }
        console2.log("final buy gas used (no pre-created pair):", usedFresh);
        console2.log("final buy gas used (attacker pre-created pair):", usedPrecreated);
        console2.log("plain non-final buy gas used:", usedPlain);
        console2.log("min tx gas limit at which final buy does not hit the guard:", minOk);
        console2.log("implied graduation cost (fresh):", usedFresh - usedPlain);
        assertLt(usedFresh, 3_000_000, "graduating buy uses less than the guard constant");
        assertGt(minOk, 3_000_000);
        assertEq(_outcome(minOk), 1, "just above the guard it graduates (not a soft failure)");
        // graduation executes with (gasleft - 150k): it must need well below the guard
        assertLt(usedFresh, minOk - 150_000);
    }
}
