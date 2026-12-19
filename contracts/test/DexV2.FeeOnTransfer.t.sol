// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {DexV2TestBase} from "./DexV2.Base.t.sol";
import {QMSPairV2} from "../QMSPairV2.sol";

/// @dev Case (5): 5% transfer-tax token against all *SupportingFeeOnTransferTokens router entry points.
contract DexV2FeeOnTransferTest is DexV2TestBase {
    function setUp() public override {
        super.setUp();
        _seedEth(FEEL, 1000e18, 500e18); // pair actually receives 950e18 (5% burned)
        _seedEth(FEEH, 1000e18, 500e18);
        _seedEth(TOKL, 1000e18, 500e18);
        _seedEth(TOKH, 2000e18, 400e18);
    }

    function _net(uint256 v) internal pure returns (uint256) {
        return v - v * 500 / 10_000;
    }

    function test_Setup_PairReceivedTaxedAmount() public view {
        (uint256 rL,) = _res(FEEL, WQMS);
        (uint256 rH,) = _res(FEEH, WQMS);
        assertEq(rL, 950e18);
        assertEq(rH, 950e18);
    }

    // ───────── exact tokens -> ETH ─────────

    function _checkSellForEth(address token) internal {
        (uint256 rT, uint256 rE) = _res(token, WQMS);
        uint256 amtIn = 100e18;
        uint256 expOut = _out(_net(amtIn), rT, rE);
        address carol = makeAddr("carol");
        vm.prank(alice);
        router.swapExactTokensForETHSupportingFeeOnTransferTokens(amtIn, expOut, _path2(token, WQMS), carol, _dl());
        assertEq(carol.balance, expOut);
        (uint256 nT, uint256 nE) = _res(token, WQMS);
        assertEq(nT, rT + _net(amtIn));
        assertEq(nE, rE - expOut);
        assertEq(address(router).balance, 0);
        assertEq(wqms.balanceOf(address(router)), 0);
    }

    function test_SwapExactTokensForETH_FeeSupporting_TokenBelowWqms() public {
        _checkSellForEth(FEEL);
    }

    function test_SwapExactTokensForETH_FeeSupporting_TokenAboveWqms() public {
        _checkSellForEth(FEEH);
    }

    function test_Revert_PlainSwapWithFeeToken_FailsK() public {
        vm.prank(alice);
        vm.expectRevert(bytes("QMSPairV2: K"));
        router.swapExactTokensForETH(100e18, 0, _path2(FEEL, WQMS), bob, _dl());
    }

    function test_Revert_SwapExactTokensForETH_FeeSupporting_MinOutput() public {
        (uint256 rT, uint256 rE) = _res(FEEL, WQMS);
        uint256 expOut = _out(_net(100e18), rT, rE);
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_OUTPUT_AMOUNT"));
        router.swapExactTokensForETHSupportingFeeOnTransferTokens(100e18, expOut + 1, _path2(FEEL, WQMS), bob, _dl());
    }

    // ───────── exact ETH -> tokens (taxed output) ─────────

    function _checkBuyWithEth(address token) internal {
        (uint256 rT, uint256 rE) = _res(token, WQMS);
        uint256 gross = _out(10e18, rE, rT);
        uint256 netOut = _net(gross);
        uint256 before = _bal(token, bob);
        vm.prank(alice);
        router.swapExactETHForTokensSupportingFeeOnTransferTokens{value: 10e18}(netOut, _path2(WQMS, token), bob, _dl());
        assertEq(_bal(token, bob) - before, netOut, "recipient receives output net of tax");
        // min above the net amount is rejected even though the pair-sent gross satisfies it
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_OUTPUT_AMOUNT"));
        router.swapExactETHForTokensSupportingFeeOnTransferTokens{value: 10e18}(
            gross, _path2(WQMS, token), bob, _dl()
        );
    }

    function _bal(address token, address who) internal view returns (uint256) {
        return DexFeeLike(token).balanceOf(who);
    }

    function test_SwapExactETHForTokens_FeeSupporting_TokenBelowWqms() public {
        _checkBuyWithEth(FEEL);
    }

    function test_SwapExactETHForTokens_FeeSupporting_TokenAboveWqms() public {
        _checkBuyWithEth(FEEH);
    }

    function test_PlainSwapETHForTokens_FeeTokenNetsLessThanQuoted() public {
        // plain router reports gross out; user only nets 95% -> user-chosen min is not honoured by plain variant
        (uint256 rT, uint256 rE) = _res(FEEL, WQMS);
        uint256 gross = _out(10e18, rE, rT);
        vm.prank(alice);
        router.swapExactETHForTokens{value: 10e18}(gross, _path2(WQMS, FEEL), bob, _dl());
        assertEq(feeL.balanceOf(bob) - BIG, _net(gross));
        assertLt(_net(gross), gross);
    }

    // ───────── exact tokens -> tokens (multi-hop) ─────────

    function test_SwapExactTokensForTokens_FeeSupporting_TaxedInputMultiHop() public {
        uint256 amtIn = 40e18;
        (uint256 r1T, uint256 r1E) = _res(FEEL, WQMS);
        (uint256 r2T, uint256 r2E) = _res(TOKH, WQMS);
        uint256 mid = _out(_net(amtIn), r1T, r1E);
        uint256 fin = _out(mid, r2E, r2T);
        vm.prank(alice);
        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(amtIn, fin, _path3(FEEL, WQMS, TOKH), bob, _dl());
        assertEq(tokH.balanceOf(bob), BIG + fin);
        assertEq(wqms.balanceOf(address(router)), 0);
    }

    function test_SwapExactTokensForTokens_FeeSupporting_TaxedOutputMultiHop() public {
        uint256 amtIn = 30e18;
        (uint256 r1T, uint256 r1E) = _res(TOKH, WQMS);
        (uint256 r2T, uint256 r2E) = _res(FEEH, WQMS);
        uint256 mid = _out(amtIn, r1T, r1E);
        uint256 gross = _out(mid, r2E, r2T);
        uint256 netOut = _net(gross);
        vm.prank(alice);
        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
            amtIn, netOut, _path3(TOKH, WQMS, FEEH), bob, _dl()
        );
        assertEq(feeH.balanceOf(bob), BIG + netOut);
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_OUTPUT_AMOUNT"));
        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
            amtIn, netOut + 1, _path3(TOKH, WQMS, FEEH), bob, _dl()
        );
    }

    function test_SwapExactTokensForTokens_FeeSupporting_TaxedBothEnds() public {
        // FEEL -> WQMS -> FEEH
        uint256 amtIn = 20e18;
        (uint256 r1T, uint256 r1E) = _res(FEEL, WQMS);
        (uint256 r2T, uint256 r2E) = _res(FEEH, WQMS);
        uint256 mid = _out(_net(amtIn), r1T, r1E);
        uint256 netOut = _net(_out(mid, r2E, r2T));
        vm.prank(alice);
        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(
            amtIn, netOut, _path3(FEEL, WQMS, FEEH), bob, _dl()
        );
        assertEq(feeH.balanceOf(bob), BIG + netOut);
    }

    // ───────── path / deadline reverts ─────────

    function test_Revert_FeeSupporting_PathAndDeadline() public {
        vm.startPrank(alice);
        vm.expectRevert(bytes("QMSRouterV2: INVALID_PATH"));
        router.swapExactETHForTokensSupportingFeeOnTransferTokens{value: 1e18}(0, _path2(FEEL, TOKL), bob, _dl());
        vm.expectRevert(bytes("QMSRouterV2: INVALID_PATH"));
        router.swapExactTokensForETHSupportingFeeOnTransferTokens(1e18, 0, _path2(TOKL, TOKH), bob, _dl());
        address[] memory one = new address[](1);
        one[0] = FEEL;
        vm.expectRevert(bytes("QMSRouterV2: INVALID_PATH"));
        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(1e18, 0, one, bob, _dl());
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.swapExactTokensForTokensSupportingFeeOnTransferTokens(1e18, 0, _path2(FEEL, WQMS), bob, 1);
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.swapExactETHForTokensSupportingFeeOnTransferTokens{value: 1e18}(0, _path2(WQMS, FEEL), bob, 1);
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.swapExactTokensForETHSupportingFeeOnTransferTokens(1e18, 0, _path2(FEEL, WQMS), bob, 1);
        vm.stopPrank();
    }

    // ───────── removeLiquidityETH supporting fee ─────────

    function _lpApprove(address token, uint256 amt) internal returns (QMSPairV2 pair) {
        pair = _pair(token, WQMS);
        vm.prank(lp);
        pair.approve(address(router), amt);
    }

    function _checkRemove(address token) internal {
        QMSPairV2 pair = _pair(token, WQMS);
        uint256 liq = pair.balanceOf(lp);
        _lpApprove(token, liq);
        uint256 supply = pair.totalSupply();
        uint256 pairTok = liq * _bal(token, address(pair)) / supply;
        uint256 expE = liq * wqms.balanceOf(address(pair)) / supply;
        uint256 finalTok = _net(_net(pairTok)); // pair->router tax, router->recipient tax
        uint256 tokBefore = _bal(token, bob);
        uint256 ethBefore = bob.balance;

        vm.prank(lp);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_TOKEN_RECEIVED")); // min above final receipt
        router.removeLiquidityETHSupportingFeeOnTransferTokens(token, liq, finalTok + 1, 0, bob, _dl());

        vm.prank(lp);
        uint256 gotE =
            router.removeLiquidityETHSupportingFeeOnTransferTokens(token, liq, finalTok, expE, bob, _dl());
        assertEq(gotE, expE);
        assertEq(_bal(token, bob) - tokBefore, finalTok, "final receipt = pair payout after two taxes");
        assertEq(bob.balance - ethBefore, expE);
        assertEq(_bal(token, address(router)), 0);
        assertEq(address(router).balance, 0);
    }

    function test_RemoveLiquidityETH_FeeSupporting_TokenBelowWqms() public {
        _checkRemove(FEEL);
    }

    function test_RemoveLiquidityETH_FeeSupporting_TokenAboveWqms() public {
        _checkRemove(FEEH);
    }

    function test_Revert_PlainRemoveLiquidityETH_WithFeeToken() public {
        QMSPairV2 pair = _lpApprove(FEEL, type(uint256).max);
        uint256 liq = pair.balanceOf(lp);
        vm.prank(lp);
        vm.expectRevert(bytes("QMSTransferHelper: TRANSFER_FAILED"));
        router.removeLiquidityETH(FEEL, liq, 0, 0, bob, _dl());
    }

    function test_Revert_RemoveLiquidityETH_FeeSupporting_InvalidTo() public {
        QMSPairV2 pair = _lpApprove(FEEL, type(uint256).max);
        uint256 liq = pair.balanceOf(lp);
        vm.prank(lp);
        vm.expectRevert(bytes("QMSRouterV2: INVALID_TO"));
        router.removeLiquidityETHSupportingFeeOnTransferTokens(FEEL, liq, 0, 0, address(router), _dl());
        vm.prank(lp);
        vm.expectRevert(bytes("QMSRouterV2: INVALID_TO"));
        router.removeLiquidityETHSupportingFeeOnTransferTokens(FEEL, liq, 0, 0, address(pair), _dl());
        vm.prank(lp);
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.removeLiquidityETHSupportingFeeOnTransferTokens(FEEL, liq, 0, 0, bob, 1);
    }

    function test_RemoveLiquidityETHWithPermit_FeeSupporting() public {
        QMSPairV2 pair = _pair(FEEL, WQMS);
        uint256 liq = pair.balanceOf(lp);
        uint256 dl = _dl();
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(lpPk, address(pair), lp, address(router), liq, dl);
        uint256 ethBefore = bob.balance;
        vm.prank(lp);
        uint256 gotE = router.removeLiquidityETHWithPermitSupportingFeeOnTransferTokens(
            FEEL, liq, 0, 0, bob, dl, false, v, r, s
        );
        assertEq(bob.balance - ethBefore, gotE);
        assertGt(gotE, 0);
        assertEq(pair.balanceOf(lp), 0);
    }

    function test_RemoveLiquidityETHWithPermit_FeeSupporting_FrontRunAndBadSig() public {
        QMSPairV2 pair = _pair(FEEH, WQMS);
        uint256 liq = pair.balanceOf(lp);
        uint256 dl = _dl();
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(lpPk, address(pair), lp, address(router), liq, dl);
        pair.permit(lp, address(router), liq, dl, v, r, s); // front-run
        vm.prank(lp);
        uint256 gotE = router.removeLiquidityETHWithPermitSupportingFeeOnTransferTokens(
            FEEH, liq, 0, 0, bob, dl, false, v, r, s
        );
        assertGt(gotE, 0);
        // second call: no allowance left and stale signature -> PERMIT_FAILED
        vm.prank(lp);
        vm.expectRevert(bytes("QMSRouterV2: PERMIT_FAILED"));
        router.removeLiquidityETHWithPermitSupportingFeeOnTransferTokens(FEEH, 1, 0, 0, bob, dl, false, v, r, s);
    }
}

interface DexFeeLike {
    function balanceOf(address) external view returns (uint256);
}
