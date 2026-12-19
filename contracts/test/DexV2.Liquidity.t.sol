// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {DexV2TestBase} from "./DexV2.Base.t.sol";
import {QMSPairV2} from "../QMSPairV2.sol";

/// @dev Case (3): addLiquidity(ETH) / removeLiquidity(ETH) incl. permit variants.
contract DexV2LiquidityTest is DexV2TestBase {
    uint256 internal constant TOK = 1000e18;
    uint256 internal constant ETH = 500e18;

    // ───────── add ─────────

    function test_AddLiquidityETH_FirstMint_LocksMinimumAndMintsLp() public {
        address predicted = vm.computeCreate2Address(
            keccak256(abi.encodePacked(TOKL, WQMS)), factory.pairCodeHash(), address(factory)
        );
        vm.expectEmit(true, false, false, true, predicted);
        emit QMSPairV2.Mint(address(router), TOK, ETH); // token0 = TOKL, token1 = WQMS
        vm.prank(alice);
        (uint256 aT, uint256 aE, uint256 liq) = router.addLiquidityETH{value: ETH}(TOKL, TOK, TOK, ETH, alice, _dl());

        QMSPairV2 pair = _pair(TOKL, WQMS);
        uint256 root = Math.sqrt(TOK * ETH);
        assertEq(aT, TOK);
        assertEq(aE, ETH);
        assertEq(liq, root - 1000);
        assertEq(pair.balanceOf(alice), root - 1000, "LP to recipient");
        assertEq(pair.balanceOf(address(0)), 1000, "MINIMUM_LIQUIDITY locked at address(0)");
        assertEq(pair.totalSupply(), root);
        assertEq(tokL.balanceOf(address(pair)), TOK);
        assertEq(wqms.balanceOf(address(pair)), ETH, "ETH wrapped into the pair");
        assertEq(address(router).balance, 0, "router holds no ETH");
        assertEq(wqms.balanceOf(address(router)), 0);
        (uint256 rT, uint256 rE) = _res(TOKL, WQMS);
        assertEq(rT, TOK);
        assertEq(rE, ETH);
    }

    function test_AddLiquidityETH_TokenAboveWqms_Orientation() public {
        vm.prank(alice);
        (uint256 aT, uint256 aE,) = router.addLiquidityETH{value: ETH}(TOKH, TOK, 0, 0, alice, _dl());
        assertEq(aT, TOK);
        assertEq(aE, ETH);
        (uint256 rT, uint256 rE) = _res(TOKH, WQMS);
        assertEq(rT, TOK);
        assertEq(rE, ETH);
        assertEq(_pair(TOKH, WQMS).token0(), WQMS);
    }

    function test_AddLiquidityETH_RefundsExcessEth() public {
        _seedEth(TOKL, TOK, ETH);
        uint256 balBefore = alice.balance;
        uint256 tokBefore = tokL.balanceOf(alice);
        vm.prank(alice);
        (uint256 aT, uint256 aE, uint256 liq) = router.addLiquidityETH{value: 100e18}(TOKL, 100e18, 0, 0, alice, _dl());
        assertEq(aT, 100e18);
        assertEq(aE, 50e18, "optimal ETH = 100 * 500 / 1000");
        assertGt(liq, 0);
        assertEq(balBefore - alice.balance, 50e18, "50 ETH refunded");
        assertEq(tokBefore - tokL.balanceOf(alice), 100e18);
        assertEq(address(router).balance, 0);
    }

    function test_AddLiquidityETH_ExcessTokensNotPulled() public {
        _seedEth(TOKL, TOK, ETH);
        uint256 tokBefore = tokL.balanceOf(alice);
        vm.prank(alice);
        (uint256 aT, uint256 aE,) = router.addLiquidityETH{value: 10e18}(TOKL, 1000e18, 0, 0, alice, _dl());
        assertEq(aE, 10e18);
        assertEq(aT, 20e18, "tokens optimal = 10 * 1000 / 500");
        assertEq(tokBefore - tokL.balanceOf(alice), 20e18);
    }

    function test_AddLiquidityETH_LpProportionalOnSecondMint() public {
        _seedEth(TOKL, TOK, ETH);
        QMSPairV2 pair = _pair(TOKL, WQMS);
        uint256 supply = pair.totalSupply();
        vm.prank(alice);
        (,, uint256 liq) = router.addLiquidityETH{value: 50e18}(TOKL, 100e18, 0, 0, alice, _dl());
        assertEq(liq, 100e18 * supply / TOK);
        assertEq(pair.balanceOf(alice), liq);
    }

    function test_AddLiquidity_TokenToken_BothOrders() public {
        _seedTok(TOKL, TOKH, 100e18, 200e18);
        vm.prank(alice);
        (uint256 a, uint256 b,) = router.addLiquidity(TOKH, TOKL, 40e18, 1000e18, 0, 0, alice, _dl());
        assertEq(a, 40e18, "A = TOKH");
        assertEq(b, 20e18, "B = TOKL optimal");
        (uint256 rH, uint256 rL) = _res(TOKH, TOKL);
        assertEq(rH, 240e18);
        assertEq(rL, 120e18);
    }

    function test_Revert_AddLiquidityETH_MinimumsAppliedOnInitial() public {
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_A_AMOUNT"));
        router.addLiquidityETH{value: ETH}(TOKL, TOK, TOK + 1, 0, alice, _dl());
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_B_AMOUNT"));
        router.addLiquidityETH{value: ETH}(TOKL, TOK, 0, ETH + 1, alice, _dl());
    }

    function test_Revert_AddLiquidityETH_SlippageMinsAfterPriceMove() public {
        _seedEth(TOKL, TOK, ETH);
        // optimal ETH for 100 tokens is 50; demanding 60 must revert
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_B_AMOUNT"));
        router.addLiquidityETH{value: 100e18}(TOKL, 100e18, 0, 60e18, alice, _dl());
        // optimal tokens for 10 ETH is 20; demanding 30 must revert
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_A_AMOUNT"));
        router.addLiquidityETH{value: 10e18}(TOKL, 1000e18, 30e18, 0, alice, _dl());
    }

    function test_Revert_AddLiquidity_TokenTokenMins() public {
        _seedTok(TOKL, TOKH, 100e18, 100e18);
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_B_AMOUNT"));
        router.addLiquidity(TOKL, TOKH, 10e18, 50e18, 0, 11e18, alice, _dl());
    }

    function test_Revert_AddLiquidity_Expired() public {
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.addLiquidityETH{value: ETH}(TOKL, TOK, 0, 0, alice, block.timestamp - 1);
        vm.prank(alice);
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.addLiquidity(TOKL, TOKH, 1e18, 1e18, 0, 0, alice, block.timestamp - 1);
    }

    function test_AddLiquidityETH_DeadlineEqualToNowIsValid() public {
        vm.prank(alice);
        router.addLiquidityETH{value: ETH}(TOKL, TOK, 0, 0, alice, block.timestamp);
    }

    function test_Revert_AddLiquidityETH_NoAllowance() public {
        address carol = makeAddr("carol");
        vm.deal(carol, 10e18);
        tokL.mint(carol, 10e18);
        vm.prank(carol);
        vm.expectRevert(bytes("QMSTransferHelper: TRANSFER_FROM_FAILED"));
        router.addLiquidityETH{value: 1e18}(TOKL, 10e18, 0, 0, carol, _dl());
    }

    // ───────── remove ─────────

    function _approveLp(address pair, uint256 amt) internal {
        vm.prank(lp);
        QMSPairV2(pair).approve(address(router), amt);
    }

    function test_RemoveLiquidity_TokenToken() public {
        uint256 liq = _seedTok(TOKL, TOKH, 100e18, 400e18);
        QMSPairV2 pair = _pair(TOKL, TOKH);
        _approveLp(address(pair), liq);
        uint256 supply = pair.totalSupply();
        uint256 expL = liq * 100e18 / supply;
        uint256 expH = liq * 400e18 / supply;
        vm.prank(lp);
        (uint256 a, uint256 b) = router.removeLiquidity(TOKH, TOKL, liq, expH, expL, bob, _dl());
        assertEq(a, expH);
        assertEq(b, expL);
        assertEq(tokH.balanceOf(bob), BIG + expH);
        assertEq(tokL.balanceOf(bob), BIG + expL);
        assertEq(pair.balanceOf(lp), 0);
        assertEq(pair.totalSupply(), 1000);
    }

    function test_RemoveLiquidityETH_PaysNativeAndUnwraps() public {
        uint256 liq = _seedEth(TOKL, TOK, ETH);
        QMSPairV2 pair = _pair(TOKL, WQMS);
        _approveLp(address(pair), liq);
        uint256 supply = pair.totalSupply();
        uint256 expT = liq * TOK / supply;
        uint256 expE = liq * ETH / supply;
        uint256 ethBefore = bob.balance;
        vm.prank(lp);
        (uint256 aT, uint256 aE) = router.removeLiquidityETH(TOKL, liq, expT, expE, bob, _dl());
        assertEq(aT, expT);
        assertEq(aE, expE);
        assertEq(bob.balance - ethBefore, expE, "native QMS delivered");
        assertEq(tokL.balanceOf(bob), BIG + expT);
        assertEq(address(router).balance, 0);
        assertEq(wqms.balanceOf(address(router)), 0);
        assertEq(tokL.balanceOf(address(router)), 0);
        assertEq(pair.allowance(lp, address(router)), 0, "allowance consumed");
    }

    function test_RemoveLiquidityETH_PartialKeepsRatio() public {
        uint256 liq = _seedEth(TOKH, TOK, ETH);
        QMSPairV2 pair = _pair(TOKH, WQMS);
        _approveLp(address(pair), liq / 4);
        vm.prank(lp);
        (uint256 aT, uint256 aE) = router.removeLiquidityETH(TOKH, liq / 4, 0, 0, lp, _dl());
        assertApproxEqRel(aT * 2, aE * 4, 1e12, "ratio 2:1 preserved");
        (uint256 rT, uint256 rE) = _res(TOKH, WQMS);
        assertEq(rT, TOK - aT);
        assertEq(rE, ETH - aE);
    }

    function test_Revert_RemoveLiquidity_SlippageMins() public {
        uint256 liq = _seedTok(TOKL, TOKH, 100e18, 100e18);
        QMSPairV2 pair = _pair(TOKL, TOKH);
        _approveLp(address(pair), liq);
        uint256 exp = liq * 100e18 / pair.totalSupply();
        vm.prank(lp);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_A_AMOUNT"));
        router.removeLiquidity(TOKL, TOKH, liq, exp + 1, 0, lp, _dl());
        vm.prank(lp);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_B_AMOUNT"));
        router.removeLiquidity(TOKL, TOKH, liq, 0, exp + 1, lp, _dl());
    }

    function test_Revert_RemoveLiquidityETH_SlippageAndExpiredAndAllowance() public {
        uint256 liq = _seedEth(TOKL, TOK, ETH);
        QMSPairV2 pair = _pair(TOKL, WQMS);
        vm.prank(lp);
        vm.expectRevert(bytes("QMSTransferHelper: TRANSFER_FROM_FAILED")); // no LP allowance (underflow in pair)
        router.removeLiquidityETH(TOKL, liq, 0, 0, lp, _dl());
        _approveLp(address(pair), liq);
        vm.prank(lp);
        vm.expectRevert(bytes("QMSRouterV2: EXPIRED"));
        router.removeLiquidityETH(TOKL, liq, 0, 0, lp, block.timestamp - 1);
        vm.prank(lp);
        vm.expectRevert(bytes("QMSRouterV2: INSUFFICIENT_B_AMOUNT"));
        router.removeLiquidityETH(TOKL, liq, 0, ETH, lp, _dl());
    }

    // ───────── permit variants ─────────

    function test_RemoveLiquidityWithPermit_ExactValue() public {
        uint256 liq = _seedTok(TOKL, TOKH, 100e18, 100e18);
        QMSPairV2 pair = _pair(TOKL, TOKH);
        uint256 dl = _dl();
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(lpPk, address(pair), lp, address(router), liq, dl);
        uint256 exp = liq * 100e18 / pair.totalSupply();
        vm.prank(lp);
        (uint256 a, uint256 b) = router.removeLiquidityWithPermit(TOKL, TOKH, liq, 0, 0, bob, dl, false, v, r, s);
        assertEq(a, exp);
        assertEq(b, exp);
        assertEq(pair.nonces(lp), 1);
        assertEq(pair.allowance(lp, address(router)), 0);
        assertEq(pair.balanceOf(lp), 0);
    }

    function test_RemoveLiquidityETHWithPermit_ApproveMax() public {
        uint256 liq = _seedEth(TOKH, TOK, ETH);
        QMSPairV2 pair = _pair(TOKH, WQMS);
        uint256 dl = _dl();
        (uint8 v, bytes32 r, bytes32 s) =
            _signPermit(lpPk, address(pair), lp, address(router), type(uint256).max, dl);
        uint256 ethBefore = bob.balance;
        vm.prank(lp);
        (uint256 aT, uint256 aE) = router.removeLiquidityETHWithPermit(TOKH, liq, 0, 0, bob, dl, true, v, r, s);
        assertGt(aT, 0);
        assertEq(bob.balance - ethBefore, aE);
        assertEq(pair.allowance(lp, address(router)), type(uint256).max, "max allowance not decremented");
    }

    function test_RemoveLiquidityWithPermit_FrontRunPermitAlreadyConsumed() public {
        uint256 liq = _seedTok(TOKL, TOKH, 100e18, 100e18);
        QMSPairV2 pair = _pair(TOKL, TOKH);
        uint256 dl = _dl();
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(lpPk, address(pair), lp, address(router), liq, dl);
        // attacker front-runs by submitting the permit themselves
        vm.prank(alice);
        pair.permit(lp, address(router), liq, dl, v, r, s);
        assertEq(pair.allowance(lp, address(router)), liq);
        assertEq(pair.nonces(lp), 1);
        // victim's tx with the now-stale signature still succeeds thanks to the allowance fallback
        vm.prank(lp);
        (uint256 a,) = router.removeLiquidityWithPermit(TOKL, TOKH, liq, 0, 0, lp, dl, false, v, r, s);
        assertGt(a, 0);
        assertEq(pair.balanceOf(lp), 0);
    }

    function test_RemoveLiquidityETHWithPermit_FrontRunPermitAlreadyConsumed() public {
        uint256 liq = _seedEth(TOKL, TOK, ETH);
        QMSPairV2 pair = _pair(TOKL, WQMS);
        uint256 dl = _dl();
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(lpPk, address(pair), lp, address(router), liq, dl);
        pair.permit(lp, address(router), liq, dl, v, r, s);
        vm.prank(lp);
        (, uint256 aE) = router.removeLiquidityETHWithPermit(TOKL, liq, 0, 0, bob, dl, false, v, r, s);
        assertGt(aE, 0);
    }

    function test_Revert_RemoveLiquidityWithPermit_BadSignatureNoAllowance() public {
        uint256 liq = _seedTok(TOKL, TOKH, 100e18, 100e18);
        QMSPairV2 pair = _pair(TOKL, TOKH);
        uint256 dl = _dl();
        (, uint256 otherPk) = makeAddrAndKey("other");
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(otherPk, address(pair), lp, address(router), liq, dl);
        vm.prank(lp);
        vm.expectRevert(bytes("QMSRouterV2: PERMIT_FAILED"));
        router.removeLiquidityWithPermit(TOKL, TOKH, liq, 0, 0, lp, dl, false, v, r, s);
    }

    function test_Revert_RemoveLiquidityWithPermit_AllowanceTooSmallFallback() public {
        uint256 liq = _seedTok(TOKL, TOKH, 100e18, 100e18);
        QMSPairV2 pair = _pair(TOKL, TOKH);
        _approveLp(address(pair), liq - 1);
        (uint8 v, bytes32 r, bytes32 s) = (27, bytes32(uint256(1)), bytes32(uint256(2))); // garbage sig
        vm.prank(lp);
        vm.expectRevert(bytes("QMSRouterV2: PERMIT_FAILED"));
        router.removeLiquidityWithPermit(TOKL, TOKH, liq, 0, 0, lp, _dl(), false, v, r, s);
    }

    function test_Pair_Permit_ExpiredAndReplay() public {
        uint256 liq = _seedTok(TOKL, TOKH, 100e18, 100e18);
        QMSPairV2 pair = _pair(TOKL, TOKH);
        uint256 dl = block.timestamp + 10;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(lpPk, address(pair), lp, bob, liq, dl);
        vm.warp(dl + 1);
        vm.expectRevert(bytes("QMSPairV2: EXPIRED"));
        pair.permit(lp, bob, liq, dl, v, r, s);
        vm.warp(dl);
        pair.permit(lp, bob, liq, dl, v, r, s);
        assertEq(pair.allowance(lp, bob), liq);
        vm.expectRevert(bytes("QMSPairV2: INVALID_SIGNATURE")); // replay
        pair.permit(lp, bob, liq, dl, v, r, s);
    }

    function test_Revert_RemoveLiquidityETH_ExpiredPermitVariantStillChecksDeadline() public {
        uint256 liq = _seedEth(TOKL, TOK, ETH);
        QMSPairV2 pair = _pair(TOKL, WQMS);
        uint256 dl = block.timestamp - 1;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(lpPk, address(pair), lp, address(router), liq, dl);
        vm.prank(lp);
        vm.expectRevert(); // permit fails (expired) and no allowance -> PERMIT_FAILED
        router.removeLiquidityETHWithPermit(TOKL, liq, 0, 0, lp, dl, false, v, r, s);
    }
}
