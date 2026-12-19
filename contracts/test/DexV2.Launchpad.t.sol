// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {DexV2TestBase} from "./DexV2.Base.t.sol";
import {QMSPairV2} from "../QMSPairV2.sol";
import {QMSLaunchpad, LaunchpadToken} from "../QMSLaunchpad.sol";

/// @dev Case (7): the untouched QMSLaunchpad uses the NEW router (bound to the production WQMS address) as qwapRouter.
contract DexV2LaunchpadTest is DexV2TestBase {
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;
    uint256 internal constant LP_SUPPLY = 200_000_000 ether;
    uint256 internal constant CURVE = 800_000_000 ether;
    uint256 internal constant GRAD = 1000 ether;

    QMSLaunchpad internal launchpad;
    address internal platform = makeAddr("platform");
    address internal creator = makeAddr("creator");
    address internal attacker = makeAddr("attacker");

    function setUp() public override {
        super.setUp();
        launchpad = new QMSLaunchpad(platform, address(router));
        vm.deal(creator, 100 ether);
        vm.deal(attacker, 1_000_000 ether);
    }

    function _create() internal returns (address token) {
        vm.prank(creator);
        token = launchpad.createToken{value: 0.1 ether}("Moon", "MOON");
    }

    function _graduateViaBuy(address token) internal {
        vm.prank(alice);
        launchpad.buy{value: 2 * GRAD}(token, 0);
    }

    function _donate(address pair, uint256 amount, bool doSync) internal {
        vm.startPrank(attacker);
        wqms.deposit{value: amount}();
        wqms.transfer(pair, amount);
        if (doSync) QMSPairV2(pair).sync();
        vm.stopPrank();
    }

    function _assertDropIn(address token, uint256 wqmsInPair, uint256 expectedLp) internal view {
        QMSLaunchpad.TokenInfo memory info = launchpad.getTokenInfo(token);
        QMSPairV2 pair = _pair(token, WQMS);
        assertTrue(info.graduated, "graduated");
        assertEq(info.pair, address(pair), "launchpad recorded the new factory's pair");
        assertTrue(LaunchpadToken(token).tradingEnabled());
        assertEq(IERC20(token).balanceOf(address(pair)), LP_SUPPLY, "pair holds the 200M LP tokens");
        assertEq(wqms.balanceOf(address(pair)), wqmsInPair, "pair holds the wrapped QMS");
        assertEq(pair.balanceOf(DEAD), expectedLp, "LP burned to 0xdEaD");
        assertEq(pair.balanceOf(address(0)), 1000, "MINIMUM_LIQUIDITY locked");
        assertEq(pair.totalSupply(), expectedLp + 1000);
        assertEq(pair.balanceOf(address(launchpad)), 0);
        (uint256 rT, uint256 rW) = _res(token, WQMS);
        assertEq(rT, LP_SUPPLY);
        assertEq(rW, wqmsInPair);
        // nothing stranded in the launchpad or router
        assertEq(IERC20(token).balanceOf(address(launchpad)), 0);
        assertEq(IERC20(token).allowance(address(launchpad), address(router)), 0);
        assertEq(wqms.balanceOf(address(launchpad)), 0);
        assertEq(wqms.balanceOf(address(router)), 0);
        assertEq(address(router).balance, 0);
    }

    // ───────── wiring ─────────

    function test_Launchpad_BindsToNewRouter() public view {
        assertEq(address(launchpad.qwapRouter()), address(router));
        assertEq(launchpad.qwapRouter().factory(), address(factory));
        assertEq(launchpad.qwapRouter().WETH(), WQMS);
    }

    function test_CreateToken_CreatesPairInNewFactory() public {
        address token = _create();
        address pair = factory.getPair(token, WQMS);
        assertTrue(pair != address(0));
        assertEq(launchpad.getTokenInfo(token).pair, pair);
        assertEq(factory.allPairsLength(), 1);
        assertEq(LaunchpadToken(token).pair(), pair);
    }

    function test_PreGraduation_PairIsLockedAndHasNoLiquidity() public {
        address token = _create();
        vm.prank(alice);
        launchpad.buy{value: 10 ether}(token, 0);
        vm.startPrank(alice);
        IERC20(token).approve(address(router), type(uint256).max);
        vm.expectRevert(bytes("QMSTransferHelper: TRANSFER_FROM_FAILED"));
        router.addLiquidityETH{value: 1 ether}(token, 1e18, 0, 0, alice, _dl());
        vm.expectRevert(bytes("QMSDexLibrary: INSUFFICIENT_LIQUIDITY"));
        router.swapExactETHForTokens{value: 1 ether}(0, _path2(WQMS, token), alice, _dl());
        vm.stopPrank();
    }

    // ───────── graduation drop-in proof ─────────

    function test_Graduation_ViaNewRouter_PairHoldsQmsAndLpBurned() public {
        address token = _create();
        vm.expectEmit(true, false, false, true, address(launchpad));
        emit QMSLaunchpad.Graduated(token, GRAD, LP_SUPPLY, factory.getPair(token, WQMS), DEAD);
        _graduateViaBuy(token);
        _assertDropIn(token, GRAD, Math.sqrt(LP_SUPPLY * GRAD) - 1000);
        assertEq(IERC20(token).balanceOf(alice), CURVE, "buyer got the whole curve");
    }

    function _sellForQms(address token, address carol) internal {
        uint256 amtIn = 1_000_000 ether;
        (uint256 rT, uint256 rW) = _res(token, WQMS);
        uint256 expOut = _out(amtIn, rT, rW);
        assertEq(router.getAmountsOut(amtIn, _path2(token, WQMS))[1], expOut);
        vm.startPrank(alice);
        IERC20(token).approve(address(router), type(uint256).max);
        uint256[] memory a = router.swapExactTokensForETH(amtIn, expOut, _path2(token, WQMS), carol, _dl());
        vm.stopPrank();
        assertEq(a[1], expOut);
        assertEq(carol.balance, expOut);
        (uint256 rT2, uint256 rW2) = _res(token, WQMS);
        assertEq(rT2, rT + amtIn);
        assertEq(rW2, rW - expOut);
        assertGe(rT2 * rW2, rT * rW);
    }

    function test_Graduation_ThenSwapTokenForQmsAndBack_ExactAmounts() public {
        address token = _create();
        _graduateViaBuy(token);
        address carol = makeAddr("carol");
        _sellForQms(token, carol);

        // native QMS -> token
        (uint256 rT2, uint256 rW2) = _res(token, WQMS);
        uint256 expTok = _out(5 ether, rW2, rT2);
        uint256 tokBefore = IERC20(token).balanceOf(carol);
        vm.prank(alice);
        uint256[] memory b = router.swapExactETHForTokens{value: 5 ether}(expTok, _path2(WQMS, token), carol, _dl());
        assertEq(b[1], expTok);
        assertEq(IERC20(token).balanceOf(carol) - tokBefore, expTok);
        assertEq(wqms.balanceOf(address(router)), 0);
        assertEq(address(router).balance, 0);
    }

    function test_Graduation_PostSwapsSupportExactOutAndMultiHop() public {
        address token = _create();
        _graduateViaBuy(token);
        _seedEth(TOKL, 1000e18, 500e18);
        vm.startPrank(alice);
        IERC20(token).approve(address(router), type(uint256).max);
        // token -> WQMS -> TOKL
        uint256[] memory q = router.getAmountsOut(100_000 ether, _path3(token, WQMS, TOKL));
        uint256[] memory a =
            router.swapExactTokensForTokens(100_000 ether, q[2], _path3(token, WQMS, TOKL), bob, _dl());
        assertEq(a[2], q[2]);
        // exact-output ETH->token with refund
        uint256[] memory qi = router.getAmountsIn(50_000 ether, _path2(WQMS, token));
        uint256 balBefore = alice.balance;
        router.swapETHForExactTokens{value: qi[0] + 1 ether}(50_000 ether, _path2(WQMS, token), alice, _dl());
        assertEq(balBefore - alice.balance, qi[0]);
        vm.stopPrank();
    }

    function test_Graduation_LpIsPermanentlyBurned_RemoveLiquidityImpossible() public {
        address token = _create();
        _graduateViaBuy(token);
        QMSPairV2 pair = _pair(token, WQMS);
        vm.prank(alice);
        vm.expectRevert(); // alice owns no LP
        pair.transfer(address(pair), 1);
        assertEq(pair.balanceOf(alice), 0);
        assertGt(pair.balanceOf(DEAD), 0);
    }

    function testFuzz_Graduation_AnyTarget(uint256 target) public {
        target = bound(target, 1 ether, 20_000 ether);
        launchpad.setLaunchParams(target, 0.1 ether);
        address token = _create();
        vm.prank(alice);
        launchpad.buy{value: 2 * target}(token, 0);
        assertTrue(launchpad.getTokenInfo(token).graduated);
        _assertDropIn(token, target, Math.sqrt(LP_SUPPLY * target) - 1000);
    }

    // ───────── poisoned pair ─────────

    function _precreatePair() internal returns (address pair, address predicted) {
        predicted = vm.computeCreateAddress(address(launchpad), vm.getNonce(address(launchpad)));
        vm.prank(attacker);
        pair = factory.createPair(predicted, WQMS);
    }

    function test_Poisoned_PrecreatedPair_DonationAndSync_Graduates() public {
        (address pair, address predicted) = _precreatePair();
        address token = _create();
        assertEq(token, predicted);
        assertEq(launchpad.getTokenInfo(token).pair, pair);
        uint256 donation = 5 ether;
        _donate(pair, donation, true);
        (uint256 rT, uint256 rW) = _res(token, WQMS);
        assertEq(rT, 0);
        assertEq(rW, donation, "pair is poisoned: WQMS-only reserves");

        _graduateViaBuy(token);
        _assertDropIn(token, GRAD + donation, Math.sqrt(LP_SUPPLY * GRAD) - 1000);
        assertEq(address(pair).balance, 0);
        // the DEX stays usable after the poisoned graduation
        vm.startPrank(alice);
        IERC20(token).approve(address(router), type(uint256).max);
        (uint256 pT, uint256 pW) = _res(token, WQMS);
        uint256 expOut = _out(10_000 ether, pT, pW);
        router.swapExactTokensForETH(10_000 ether, expOut, _path2(token, WQMS), bob, _dl());
        vm.stopPrank();
    }

    function test_Poisoned_DonationAfterTokenCreation_NoPrecreate_AlsoGraduates() public {
        address token = _create();
        address pair = factory.getPair(token, WQMS);
        _donate(pair, 77 ether, true);
        _graduateViaBuy(token);
        _assertDropIn(token, GRAD + 77 ether, Math.sqrt(LP_SUPPLY * GRAD) - 1000);
    }

    function testFuzz_Poisoned_AnyDonation(uint256 donation) public {
        donation = bound(donation, 1, 100_000 ether);
        address token = _create();
        _donate(factory.getPair(token, WQMS), donation, true);
        _graduateViaBuy(token);
        _assertDropIn(token, GRAD + donation, Math.sqrt(LP_SUPPLY * GRAD) - 1000);
    }

    function test_Poisoned_DonationWithoutSync_RouterPathGraduates() public {
        address token = _create();
        address pair = factory.getPair(token, WQMS);
        _donate(pair, 5 ether, false);
        (uint256 rT, uint256 rW) = _res(token, WQMS);
        assertEq(rT + rW, 0, "reserves not synced");
        _graduateViaBuy(token);
        // router path: pair.mint sees the unsynced donation as part of the first deposit
        _assertDropIn(token, GRAD + 5 ether, Math.sqrt(LP_SUPPLY * (GRAD + 5 ether)) - 1000);
    }

    function test_Graduation_ManualRetryNotNeeded_NoGraduationFailedEvent() public {
        address token = _create();
        vm.recordLogs();
        _graduateViaBuy(token);
        bytes32 failedSig = keccak256("GraduationFailed(address)");
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            assertTrue(logs[i].topics[0] != failedSig, "graduation must not fail on the new router");
        }
    }
}
