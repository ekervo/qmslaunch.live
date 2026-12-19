// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {DexV2TestBase} from "./DexV2.Base.t.sol";
import {QMSPairV2} from "../QMSPairV2.sol";

/// @dev Case (4): router swaps with exact-amount checks, multi-hop, reverts, and ETH-receive guard.
contract DexV2SwapTest is DexV2TestBase {
    // pools: TOKL/WQMS = 1000/500, TOKH/WQMS = 2000/400, TOKL/TOKH = 1000/1000
    function setUp() public override {
        super.setUp();
        _seedEth(TOKL, 1000e18, 500e18);
        _seedEth(TOKH, 2000e18, 400e18);
        _seedTok(TOKL, TOKH, 1000e18, 1000e18);
    }

    function _k(address a, address b) internal view returns (uint256) {
        (uint256 x, uint256 y) = _res(a, b);
        return x * y;
    }

    // ───────── quote helpers ─────────

    function test_Quote_KnownValues() public view {
        assertEq(router.getAmountOut(100, 1000, 1000), 90);
        assertEq(router.getAmountIn(90, 1000, 1000), 100);
        assertEq(router.quote(10, 1000, 2000), 20);
        // 0.3% fee: for a tiny trade against deep reserves ~ 99.7% of the spot price
        assertApproxEqRel(router.getAmountOut(1e18, 1e30, 1e30), 997e15, 1e7);
    }

    function test_Revert_Quote_Invalid() public {
        vm.expectRevert(bytes("QMSDexLibrary: INSUFFICIENT_INPUT_AMOUNT"));
        router.getAmountOut(0, 1, 1);
        vm.expectRevert(bytes("QMSDexLibrary: INSUFFICIENT_LIQUIDITY"));
        router.getAmountOut(1, 0, 1);
        vm.expectRevert(bytes("QMSDexLibrary: INSUFFICIENT_OUTPUT_AMOUNT"));
        router.getAmountIn(0, 1, 1);
        vm.expectRevert(bytes("QMSDexLibrary: INSUFFICIENT_LIQUIDITY"));
        router.getAmountIn(1000, 1000, 1000); // out == reserveOut
        vm.expectRevert(bytes("QMSDexLibrary: INSUFFICIENT_AMOUNT"));
        router.quote(0, 1, 1);
        vm.expectRevert(bytes("QMSDexLibrary: INSUFFICIENT_LIQUIDITY"));
        router.quote(1, 0, 1);
    }

    function test_Revert_GetAmounts_ShortPath() public {
        address[] memory p = new address[](1);
        p[0] = TOKL;
        vm.expectRevert(bytes("QMSRouterV2: INVALID_PATH"));
        router.getAmountsOut(1e18, p);
        vm.expectRevert(bytes("QMSRouterV2: INVALID_PATH"));
        router.getAmountsIn(1e18, p);
    }

    // ───────── exact-input ─────────

    function test_SwapExactETHForTokens_ExactAmounts() public {
        uint256 amtIn = 10e18;
        (uint256 rT, uint256 rE) = _res(TOKL, WQMS);
        uint256 expOut = _out(amtIn, rE, rT);
        uint256[] memory quoted = router.getAmountsOut(amtIn, _path2(WQMS, TOKL));
        assertEq(quoted[1], expOut);
        uint256 k0 = rT * rE;
        address pair = address(_pair(TOKL, WQMS));
        uint256 balBefore = tokL.balanceOf(bob);

        vm.expectEmit(true, true, false, true, pair);
        emit QMSPairV2.Swap(address(router), 0, amtIn, expOut, 0, bob); // token0 = TOKL
        vm.prank(alice);
        uint256[] memory amounts = router.swapExactETHForTokens{value: amtIn}(expOut, _path2(WQMS, TOKL), bob, _dl());

        assertEq(amounts[0], amtIn);
        assertEq(amounts[1], expOut);
        assertEq(tokL.balanceOf(bob) - balBefore, expOut);
        (uint256 nT, uint256 nE) = _res(TOKL, WQMS);
        assertEq(nT, rT - expOut);
        assertEq(nE, rE + amtIn);
        assertGe(nT * nE, k0);
        assertEq(address(router).balance, 0);
        assertEq(wqms.balanceOf(address(router)), 0);
    }

    function test_SwapExactETHForTokens_TokenAboveWqms() public {
        (uint256 rT, uint256 rE) = _res(TOKH, WQMS);
        uint256 expOut = _out(7e18, rE, rT);
        vm.prank(alice);
        uint256[] memory amounts = router.swapExactETHForTokens{value: 7e18}(expOut, _path2(WQMS, TOKH), bob, _dl());
        assertEq(amounts[1], expOut);
        assertEq(tokH.balanceOf(bob), BIG + expOut);
    }

    function test_SwapExactTokensForETH_WithApprove_ExactAmounts() public {
        uint256 amtIn = 25e18;
        (uint256 rT, uint256 rE) = _res(TOKL, WQMS);
        uint256 expOut = _out(amtIn, rT, rE);
        address carol = makeAddr("carol");
        vm.startPrank(alice);
        tokL.approve(address(router), amtIn); // exact approve
        uint256[] memory amounts = router.swapExactTokensForETH(amtIn, expOut, _path2(TOKL, WQMS), carol, _dl());
        vm.stopPrank();
        assertEq(amounts[1], expOut);
        assertEq(carol.balance, expOut, "native QMS delivered");
        (uint256 nT, uint256 nE) = _res(TOKL, WQMS);
        assertEq(nT, rT + amtIn);
        assertEq(nE, rE - expOut);
        assertEq(tokL.allowance(alice, address(router)), 0);
        assertEq(address(router).balance, 0);
        assertEq(wqms.balanceOf(address(router)), 0);
    }

    function test_SwapExactTokensForTokens_Direct() public {
        (uint256 rL, uint256 rH) = _res(TOKL, TOKH);
        uint256 expOut = _out(30e18, rL, rH);
        vm.prank(alice);
        uint256[] memory a = router.swapExactTokensForTokens(30e18, expOut, _path2(TOKL, TOKH), bob, _dl());
        assertEq(a[1], expOut);
        assertEq(tokH.balanceOf(bob), BIG + expOut);
    }

    function test_SwapExactTokensForTokens_MultiHop_AViaWqmsToB() public {
        uint256 amtIn = 40e18;
        (uint256 rLt, uint256 rLe) = _res(TOKL, WQMS);
        (uint256 rHt, uint256 rHe) = _res(TOKH, WQMS);
        uint256 mid = _out(amtIn, rLt, rLe);
        uint256 fin = _out(mid, rHe, rHt);
        address[] memory path = _path3(TOKL, WQMS, TOKH);
        uint256[] memory q = router.getAmountsOut(amtIn, path);
        assertEq(q[1], mid);
        assertEq(q[2], fin);

        uint256 kL = _k(TOKL, WQMS);
        uint256 kH = _k(TOKH, WQMS);
        vm.prank(alice);
        uint256[] memory a = router.swapExactTokensForTokens(amtIn, fin, path, bob, _dl());
        assertEq(a[0], amtIn);
        assertEq(a[1], mid);
        assertEq(a[2], fin);
        assertEq(tokH.balanceOf(bob), BIG + fin);
        assertGe(_k(TOKL, WQMS), kL);
        assertGe(_k(TOKH, WQMS), kH);
        assertEq(wqms.balanceOf(address(router)), 0, "no WQMS stranded in router");
        assertEq(tokL.balanceOf(address(router)) + tokH.balanceOf(address(router)), 0);
    }

    function test_SwapExactTokensForTokens_MultiHop_ReverseDirection() public {
        uint256 amtIn = 15e18;
        (uint256 rLt, uint256 rLe) = _res(TOKL, WQMS);
        (uint256 rHt, uint256 rHe) = _res(TOKH, WQMS);
        uint256 fin = _out(_out(amtIn, rHt, rHe), rLe, rLt);
        vm.prank(alice);
        uint256[] memory a = router.swapExactTokensForTokens(amtIn, fin, _path3(TOKH, WQMS, TOKL), bob, _dl());
        assertEq(a[2], fin);
        assertEq(tokL.balanceOf(bob), BIG + fin);
    }

    // ───────── exact-output ─────────

    function test_SwapETHForExactTokens_RefundsExcess() public {
        uint256 outWanted = 50e18;
        (uint256 rT, uint256 rE) = _res(TOKL, WQMS);
        uint256 expIn = _in(outWanted, rE, rT);
        uint256 balBefore = alice.balance;
        vm.prank(alice);
        uint256[] memory a = router.swapETHForExactTokens{value: expIn + 5e18}(outWanted, _path2(WQMS, TOKL), bob, _dl());
        assertEq(a[0], expIn);
        assertEq(a[1], outWanted);
        assertEq(tokL.balanceOf(bob), BIG + outWanted, "exact output delivered");
        assertEq(balBefore - alice.balance, expIn, "excess ETH refunded");
        assertEq(address(router).balance, 0);
    }

    function test_SwapTokensForExactETH_ExactOutput() public {
        uint256 outWanted = 20e18;
        (uint256 rT, uint256 rE) = _res(TOKH, WQMS);
        uint256 expIn = _in(outWanted, rT, rE);
        address carol = makeAddr("carol");
        uint256 tokBefore = tokH.balanceOf(alice);
        vm.prank(alice);
        uint256[] memory a = router.swapTokensForExactETH(outWanted, expIn, _path2(TOKH, WQMS), carol, _dl());
        assertEq(a[0], expIn);
        assertEq(carol.balance, outWanted);
        assertEq(tokBefore - tokH.balanceOf(alice), expIn);
    }

    function test_SwapTokensForExactTokens_MultiHop() public {
        uint256 outWanted = 5e18;
        (uint256 rLt, uint256 rLe) = _res(TOKL, WQMS);
        (uint256 rHt, uint256 rHe) = _res(TOKH, WQMS);
        uint256 midNeeded = _in(outWanted, rHe, rHt);
        uint256 inNeeded = _in(midNeeded, rLt, rLe);
        address[] memory path = _path3(TOKL, WQMS, TOKH);
        uint256[] memory q = router.getAmountsIn(outWanted, path);
        assertEq(q[0], inNeeded);
        assertEq(q[1], midNeeded);
        uint256 balBefore = tokL.balanceOf(alice);
        vm.prank(alice);
        uint256[] memory a = router.swapTokensForExactTokens(outWanted, inNeeded, path, bob, _dl());
        assertEq(a[0], inNeeded);
        assertEq(tokH.balanceOf(bob), BIG + outWanted);
        assertEq(balBefore - tokL.balanceOf(alice), inNeeded);
    }

    function test_SwapTokensForExactTokens_Direct() public {
        (uint256 rL, uint256 rH) = _res(TOKL, TOKH);
        uint256 need = _in(10e18, rL, rH);
        vm.prank(alice);
        uint256[] memory a = router.swapTokensForExactTokens(10e18, need, _path2(TOKL, TOKH), bob, _dl());
        assertEq(a[0], need);
        assertEq(tokH.balanceOf(bob), BIG + 10e18);
    }

    function test_RoundTrip_EthToTokenAndBack_LosesToFees() public {
        vm.startPrank(alice);
        uint256 ethBefore = alice.balance;
        uint256[] memory a = router.swapExactETHForTokens{value: 10e18}(0, _path2(WQMS, TOKL), alice, _dl());
        router.swapExactTokensForETH(a[1], 0, _path2(TOKL, WQMS), alice, _dl());
        vm.stopPrank();
        assertLt(alice.balance, ethBefore);
    }

    // ───────── reverts ─────────

    function test_Revert_InsufficientOutputAmount() public {
        uint256[] memory q = router.getAmountsOut(1e18, _path2(WQMS, TOKL));
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_OUTPUT_AMOUNT"));
        router.swapExactETHForTokens{value: 1e18}(q[1] + 1, _path2(WQMS, TOKL), bob, _dl());
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_OUTPUT_AMOUNT"));
        router.swapExactTokensForETH(1e18, type(uint256).max, _path2(TOKL, WQMS), bob, _dl());
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_OUTPUT_AMOUNT"));
        router.swapExactTokensForTokens(1e18, type(uint256).max, _path3(TOKL, WQMS, TOKH), bob, _dl());
    }

    function test_Revert_ExcessiveInputAmount() public {
        uint256[] memory q = router.getAmountsIn(5e18, _path3(TOKL, WQMS, TOKH));
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: EXCESSIVE_INPUT_AMOUNT"));
        router.swapTokensForExactTokens(5e18, q[0] - 1, _path3(TOKL, WQMS, TOKH), bob, _dl());
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: EXCESSIVE_INPUT_AMOUNT"));
        router.swapTokensForExactETH(1e18, 1, _path2(TOKL, WQMS), bob, _dl());
        uint256[] memory q2 = router.getAmountsIn(10e18, _path2(WQMS, TOKL));
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: EXCESSIVE_INPUT_AMOUNT"));
        router.swapETHForExactTokens{value: q2[0] - 1}(10e18, _path2(WQMS, TOKL), bob, _dl());
    }

    function test_Revert_InvalidPath() public {
        address[] memory one = new address[](1);
        one[0] = WQMS;
        vm.startPrank(alice);
        vm.expectRevert(bytes("QMSRouterV2: INVALID_PATH"));
        router.swapExactTokensForTokens(1e18, 0, one, bob, _dl());
        vm.expectRevert(bytes("QMSRouterV2: INVALID_PATH"));
        router.swapTokensForExactTokens(1e18, 1e30, one, bob, _dl());
        // ETH-in swaps must start with WQMS
        vm.expectRevert(bytes("QMSRouterV2: INVALID_PATH"));
        router.swapExactETHForTokens{value: 1e18}(0, _path2(TOKL, TOKH), bob, _dl());
        vm.expectRevert(bytes("QMSRouterV2: INVALID_PATH"));
        router.swapETHForExactTokens{value: 1e18}(1e18, _path2(TOKL, TOKH), bob, _dl());
        // ETH-out swaps must end with WQMS
        vm.expectRevert(bytes("QMSRouterV2: INVALID_PATH"));
        router.swapExactTokensForETH(1e18, 0, _path2(TOKL, TOKH), bob, _dl());
        vm.expectRevert(bytes("QMSRouterV2: INVALID_PATH"));
        router.swapTokensForExactETH(1e18, 1e30, _path2(TOKL, TOKH), bob, _dl());
        vm.stopPrank();
    }

    function test_Revert_Expired() public {
        uint256 old = block.timestamp - 1;
        vm.startPrank(alice);
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.swapExactETHForTokens{value: 1e18}(0, _path2(WQMS, TOKL), bob, old);
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.swapExactTokensForETH(1e18, 0, _path2(TOKL, WQMS), bob, old);
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.swapExactTokensForTokens(1e18, 0, _path2(TOKL, TOKH), bob, old);
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.swapTokensForExactTokens(1e18, 1e30, _path2(TOKL, TOKH), bob, old);
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.swapETHForExactTokens{value: 5e18}(1e18, _path2(WQMS, TOKL), bob, old);
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.swapTokensForExactETH(1e18, 1e30, _path2(TOKL, WQMS), bob, old);
        vm.stopPrank();
    }

    function test_Revert_SwapAgainstMissingPair() public {
        // TOKH/FEEH pair does not exist
        vm.prank(alice);
        vm.expectRevert(bytes("QMSDexLibrary: PAIR_NOT_FOUND"));
        router.swapExactTokensForTokens(1e18, 0, _path2(TOKH, FEEH), bob, _dl());
    }

    function test_Revert_SwapExactETH_ZeroValue() public {
        vm.prank(alice);
        vm.expectRevert(bytes("QMSDexLibrary: INSUFFICIENT_INPUT_AMOUNT"));
        router.swapExactETHForTokens{value: 0}(0, _path2(WQMS, TOKL), bob, _dl());
    }

    function test_Revert_SwapTokensForExactTokens_OutputExceedsReserve() public {
        vm.prank(alice);
        vm.expectRevert(bytes("QMSDexLibrary: INSUFFICIENT_LIQUIDITY"));
        router.swapTokensForExactTokens(1000e18, type(uint256).max, _path2(TOKL, TOKH), bob, _dl());
    }

    // ───────── direct ETH to router ─────────

    function test_Revert_DirectEthSendToRouter_FromEoa() public {
        vm.prank(alice);
        (bool ok, bytes memory ret) = address(router).call{value: 1e18}("");
        assertFalse(ok);
        assertEq(bytes4(ret), bytes4(keccak256("Error(string)")));
        assertEq(address(router).balance, 0);
    }

    function test_Revert_DirectEthSendToRouter_ReasonAndUnknownCalldata() public {
        vm.deal(address(this), 1 ether);
        vm.expectRevert(bytes("QMSRouterV2: ONLY_WQMS"));
        address(router).call{value: 1}("");
        // plain unknown calldata has no fallback
        vm.prank(alice);
        (bool ok,) = address(router).call{value: 1}(hex"deadbeef");
        assertFalse(ok);
    }

    function test_DirectEthSendToRouter_AcceptedFromWqms() public {
        vm.deal(WQMS, 1 ether);
        vm.prank(WQMS);
        (bool ok,) = address(router).call{value: 1 ether}("");
        assertTrue(ok);
        assertEq(address(router).balance, 1 ether);
    }
}
