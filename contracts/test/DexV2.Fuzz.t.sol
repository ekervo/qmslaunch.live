// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {DexV2TestBase} from "./DexV2.Base.t.sol";
import {QMSPairV2} from "../QMSPairV2.sol";

/// @dev Case (9): arithmetic/economic properties under fuzzed reserves and amounts.
contract DexV2FuzzTest is DexV2TestBase {
    function testFuzz_GetAmountOut_GetAmountIn_Consistency(uint256 rIn, uint256 rOut, uint256 amtIn) public view {
        rIn = bound(rIn, 1e3, 1e30);
        rOut = bound(rOut, 1e3, 1e30);
        amtIn = bound(amtIn, 1, 1e30);
        uint256 out = router.getAmountOut(amtIn, rIn, rOut);
        assertLt(out, rOut, "output never drains the reserve");
        assertEq(out, _out(amtIn, rIn, rOut), "matches independent 0.3% formula");
        if (out > 0) {
            uint256 need = router.getAmountIn(out, rIn, rOut);
            assertLe(need, amtIn + 1, "exact-out never costs more than exact-in (+1 rounding)");
            assertGe(router.getAmountOut(need, rIn, rOut), out, "paying quoted input yields >= wanted output");
        }
    }

    function testFuzz_GetAmountIn_ThenOut(uint256 rIn, uint256 rOut, uint256 want) public view {
        rIn = bound(rIn, 1e3, 1e30);
        rOut = bound(rOut, 1e3, 1e30);
        want = bound(want, 1, rOut * 99 / 100);
        uint256 need = router.getAmountIn(want, rIn, rOut);
        assertGe(router.getAmountOut(need, rIn, rOut), want);
        if (need > 1) assertLt(router.getAmountOut(need - 1, rIn, rOut), want + 1, "quote is near-minimal");
    }

    function testFuzz_Quote_Proportional(uint256 a, uint256 rA, uint256 rB) public view {
        a = bound(a, 1, 1e30);
        rA = bound(rA, 1, 1e30);
        rB = bound(rB, 1, 1e30);
        assertEq(router.quote(a, rA, rB), a * rB / rA);
    }

    function testFuzz_K_NeverDecreasesAcrossSwaps(uint256 r0, uint256 r1, uint256 in0, uint256 in1) public {
        r0 = bound(r0, 1e6, 1e27);
        r1 = bound(r1, 1e6, 1e27);
        _seedTok(TOKL, TOKH, r0, r1);
        for (uint256 i; i < 2; ++i) {
            (uint256 a, uint256 b) = _res(TOKL, TOKH);
            uint256 k0 = a * b;
            uint256 amt = bound(i == 0 ? in0 : in1, 1, (i == 0 ? a : b) * 5);
            uint256 expOut = i == 0 ? _out(amt, a, b) : _out(amt, b, a);
            if (expOut == 0) continue;
            vm.prank(alice);
            router.swapExactTokensForTokens(
                amt, expOut, i == 0 ? _path2(TOKL, TOKH) : _path2(TOKH, TOKL), bob, _dl()
            );
            (uint256 a2, uint256 b2) = _res(TOKL, TOKH);
            assertGe(a2 * b2, k0, "k non-decreasing");
        }
    }

    function testFuzz_K_NeverDecreases_ETHPath(uint256 rT, uint256 rE, uint256 ethIn) public {
        rT = bound(rT, 1e6, 1e27);
        rE = bound(rE, 1e6, 1e27);
        _seedEth(TOKH, rT, rE);
        ethIn = bound(ethIn, 1, rE * 5);
        uint256 k0 = rT * rE;
        if (_out(ethIn, rE, rT) == 0) return;
        vm.prank(alice);
        router.swapExactETHForTokens{value: ethIn}(0, _path2(WQMS, TOKH), bob, _dl());
        (uint256 a, uint256 b) = _res(TOKH, WQMS);
        assertGe(a * b, k0);
        assertEq(wqms.balanceOf(address(router)), 0);
    }

    function testFuzz_BuyThenSell_NeverReturnsMoreThanPaid(uint256 rT, uint256 rE, uint256 ethIn) public {
        rT = bound(rT, 1e9, 1e27);
        rE = bound(rE, 1e9, 1e27);
        _seedEth(TOKL, rT, rE);
        ethIn = bound(ethIn, 1e3, rE * 3);
        if (_out(ethIn, rE, rT) == 0) return;
        uint256 ethBefore = alice.balance;
        uint256 tokBefore = tokL.balanceOf(alice);
        vm.startPrank(alice);
        uint256[] memory a = router.swapExactETHForTokens{value: ethIn}(0, _path2(WQMS, TOKL), alice, _dl());
        assertEq(tokL.balanceOf(alice) - tokBefore, a[1]);
        if (_out(a[1], rT - a[1], rE + ethIn) == 0) {
            vm.stopPrank();
            return;
        }
        router.swapExactTokensForETH(a[1], 0, _path2(TOKL, WQMS), alice, _dl());
        vm.stopPrank();
        assertLe(alice.balance, ethBefore, "round trip never profits");
        assertLe(tokL.balanceOf(alice), tokBefore);
    }

    function testFuzz_SellThenBuy_NeverProfitsInTokens(uint256 rT, uint256 rE, uint256 tokIn) public {
        rT = bound(rT, 1e9, 1e27);
        rE = bound(rE, 1e9, 1e27);
        _seedEth(TOKH, rT, rE);
        tokIn = bound(tokIn, 1e3, rT * 3);
        uint256 ethOut = _out(tokIn, rT, rE);
        if (ethOut == 0) return;
        uint256 tokBefore = tokH.balanceOf(alice);
        vm.startPrank(alice);
        router.swapExactTokensForETH(tokIn, 0, _path2(TOKH, WQMS), alice, _dl());
        if (_out(ethOut, rE - ethOut, rT + tokIn) == 0) {
            vm.stopPrank();
            return;
        }
        router.swapExactETHForTokens{value: ethOut}(0, _path2(WQMS, TOKH), alice, _dl());
        vm.stopPrank();
        assertLe(tokH.balanceOf(alice), tokBefore);
    }

    function testFuzz_LpMintBurnRoundTrip_NeverProfits(uint256 r0, uint256 r1, uint256 a0, uint256 a1) public {
        r0 = bound(r0, 1e6, 1e27);
        r1 = bound(r1, 1e6, 1e27);
        a0 = bound(a0, 1e6, 1e27);
        a1 = bound(a1, 1e6, 1e27);
        _seedTok(TOKL, TOKH, r0, r1);
        QMSPairV2 pair = _pair(TOKL, TOKH);
        uint256 l0 = tokL.balanceOf(alice);
        uint256 h0 = tokH.balanceOf(alice);
        vm.startPrank(alice);
        uint256 liq;
        // extreme price ratios can round the proportional side to zero; Uniswap-V2 semantic is a revert, skip those
        try router.addLiquidity(TOKL, TOKH, a0, a1, 0, 0, alice, _dl()) returns (uint256, uint256, uint256 l) {
            liq = l;
        } catch {
            vm.stopPrank();
            return;
        }
        pair.approve(address(router), liq);
        // dust positions can burn to zero on one side (V2 reverts INSUFFICIENT_LIQUIDITY_BURNED); nothing to check then
        try router.removeLiquidity(TOKL, TOKH, liq, 0, 0, alice, _dl()) {}
        catch {
            vm.stopPrank();
            return;
        }
        vm.stopPrank();
        assertLe(tokL.balanceOf(alice), l0, "no profit in token0");
        assertLe(tokH.balanceOf(alice), h0, "no profit in token1");
        assertEq(pair.balanceOf(alice), 0);
    }

    function testFuzz_FirstDeposit_LpEqualsSqrtMinusMinimum(uint256 a0, uint256 a1) public {
        a0 = bound(a0, 1e6, 1e27);
        a1 = bound(a1, 1e6, 1e27);
        uint256 liq = _seedTok(TOKL, TOKH, a0, a1);
        QMSPairV2 pair = _pair(TOKL, TOKH);
        assertEq(pair.totalSupply(), liq + 1000);
        assertEq(pair.balanceOf(address(0)), 1000);
        // the pool can never be drained below the locked share
        assertGt(tokL.balanceOf(address(pair)), 0);
    }

    function testFuzz_MultiHopExecutionMatchesQuote(uint256 amtIn) public {
        _seedEth(TOKL, 1000e18, 500e18);
        _seedEth(TOKH, 2000e18, 400e18);
        amtIn = bound(amtIn, 1e6, 500e18);
        uint256[] memory q = router.getAmountsOut(amtIn, _path3(TOKL, WQMS, TOKH));
        if (q[2] == 0 || q[1] == 0) return;
        uint256 before = tokH.balanceOf(bob);
        vm.prank(alice);
        uint256[] memory a = router.swapExactTokensForTokens(amtIn, q[2], _path3(TOKL, WQMS, TOKH), bob, _dl());
        assertEq(a[2], q[2]);
        assertEq(tokH.balanceOf(bob) - before, q[2]);
    }

    function testFuzz_ExactOutputSwapDeliversExactAmount(uint256 want) public {
        _seedEth(TOKL, 1000e18, 500e18);
        _seedEth(TOKH, 2000e18, 400e18);
        want = bound(want, 1e6, 300e18);
        uint256[] memory q = router.getAmountsIn(want, _path3(TOKL, WQMS, TOKH));
        uint256 before = tokH.balanceOf(bob);
        vm.prank(alice);
        router.swapTokensForExactTokens(want, q[0], _path3(TOKL, WQMS, TOKH), bob, _dl());
        assertEq(tokH.balanceOf(bob) - before, want);
    }

    function testFuzz_Swap_Deadline(uint256 offset) public {
        _seedEth(TOKL, 1000e18, 500e18);
        offset = bound(offset, 1, 1e6);
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.swapExactETHForTokens{value: 1e18}(0, _path2(WQMS, TOKL), bob, block.timestamp - offset);
    }
}
