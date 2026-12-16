// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {QMSLaunchpad, LaunchpadToken} from "../QMSLaunchpad.sol";
import {
    QMSLaunchpadTestBase, MockPair, MockRouter, Rejector
} from "./QMSLaunchpad.Base.t.sol";

contract QMSLaunchpadCreateTest is QMSLaunchpadTestBase {
    // ───── constructor ─────
    function test_Constructor_StoresImmutables() public view {
        assertEq(launchpad.platformFeeRecipient(), platform);
        assertEq(address(launchpad.qwapRouter()), address(router));
    }

    function test_Constructor_RevertsOnZeroAddresses() public {
        vm.expectRevert(QMSLaunchpad.ZeroAddress.selector);
        new QMSLaunchpad(address(0), address(router));
        vm.expectRevert(QMSLaunchpad.ZeroAddress.selector);
        new QMSLaunchpad(platform, address(0));
    }

    // ───── createToken ─────
    function test_CreateToken_ForwardsExactFeeImmediately() public {
        uint256 before = platform.balance;
        address token = _create();
        assertEq(platform.balance - before, CREATION_FEE, "platform got exact fee");
        assertEq(address(launchpad).balance, 0, "launchpad retains nothing");
        assertEq(creator.balance, 100 ether - CREATION_FEE);
        assertTrue(token != address(0));
    }

    function test_CreateToken_MintsFullSupplyToLaunchpad() public {
        address token = _create();
        assertEq(IERC20(token).totalSupply(), SUPPLY);
        assertEq(IERC20(token).balanceOf(address(launchpad)), SUPPLY);
        assertEq(LaunchpadToken(token).launchpad(), address(launchpad));
    }

    function test_CreateToken_StoresInfoAndPair() public {
        address token = _create();
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertEq(i.token, token);
        assertEq(i.creator, creator);
        assertEq(i.createdAt, T0);
        assertEq(i.name, "Moon");
        assertEq(i.symbol, "MOON");
        assertEq(i.virtualQms, INIT);
        assertEq(i.graduationTargetAtCreate, GRAD);
        assertEq(i.initVirtualQms, INIT);
        assertEq(i.virtualTokens, VT0);
        assertEq(i.realQms, 0);
        assertEq(i.curveTokensRemaining, CURVE);
        assertFalse(i.graduated);
        assertEq(i.createdBlock, block.number);
        assertEq(i.graduatedBlock, 0);
        assertEq(i.pair, factory.getPair(token, address(weth)));
        assertTrue(i.pair != address(0));
        assertEq(LaunchpadToken(token).pair(), i.pair);
        assertFalse(LaunchpadToken(token).tradingEnabled());
        assertEq(launchpad.allTokensLength(), 1);
        assertEq(launchpad.allTokens(0), token);
    }

    function _predictedToken() internal view returns (address) {
        return vm.computeCreateAddress(address(launchpad), vm.getNonce(address(launchpad)));
    }

    function test_CreateToken_NewPairCreatedExactlyOnceWhenNoneExists() public {
        address token = _create();
        assertEq(factory.createPairCalls(), 1);
        assertEq(factory.allPairsLength(), 1);
        assertEq(launchpad.getTokenInfo(token).pair, factory.allPairs(0));
    }

    function test_CreateToken_ReusesPairPrecreatedByAttacker() public {
        address predicted = _predictedToken();
        vm.prank(makeAddr("attacker"));
        address attackerPair = factory.createPair(predicted, address(weth));
        assertEq(factory.getPair(predicted, address(weth)), attackerPair);

        address token = _create(); // must not revert with PAIR_EXISTS
        assertEq(token, predicted, "prediction is correct");
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertEq(i.pair, attackerPair, "existing pair is adopted");
        assertEq(LaunchpadToken(token).pair(), attackerPair, "token locks the adopted pair");
        assertEq(factory.createPairCalls(), 1, "launchpad did not call createPair");
        assertEq(factory.allPairsLength(), 1);
        // the pair lock still protects the adopted pair
        _buy(alice, token, 1 ether);
        vm.prank(alice);
        vm.expectRevert(LaunchpadToken.PairTradingDisabled.selector);
        IERC20(token).transfer(attackerPair, 1);
    }

    function test_CreateToken_ReusesPairPrecreatedWithReversedOrder() public {
        address predicted = _predictedToken();
        address attackerPair = factory.createPair(address(weth), predicted); // WETH is token0
        address token = _create();
        assertEq(launchpad.getTokenInfo(token).pair, attackerPair);
        assertEq(factory.createPairCalls(), 1);
    }

    function test_CreateToken_PrecreatedPairForOneTokenDoesNotAffectNextToken() public {
        address first = _predictedToken();
        factory.createPair(first, address(weth));
        _create();
        address second = _create();
        assertEq(factory.createPairCalls(), 2, "attacker pair + one launchpad-created pair");
        assertEq(launchpad.getTokenInfo(second).pair, factory.getPair(second, address(weth)));
    }

    function test_CreateToken_EmitsTokenCreated() public {
        vm.expectEmit(false, true, false, true, address(launchpad));
        emit QMSLaunchpad.TokenCreated(address(0), creator, "Moon", "MOON", T0);
        _create();
    }

    function test_CreateToken_RevertsOnWrongFee() public {
        vm.startPrank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.IncorrectCreationFee.selector, 0, CREATION_FEE));
        launchpad.createToken("Moon", "MOON");
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.IncorrectCreationFee.selector, CREATION_FEE + 1, CREATION_FEE));
        launchpad.createToken{value: CREATION_FEE + 1}("Moon", "MOON");
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.IncorrectCreationFee.selector, CREATION_FEE - 1, CREATION_FEE));
        launchpad.createToken{value: CREATION_FEE - 1}("Moon", "MOON");
        vm.stopPrank();
    }

    function test_CreateToken_RevertsOnBadNameOrSymbol() public {
        vm.startPrank(creator);
        vm.expectRevert(QMSLaunchpad.InvalidNameLength.selector);
        launchpad.createToken{value: CREATION_FEE}("", "MOON");
        vm.expectRevert(QMSLaunchpad.InvalidNameLength.selector);
        launchpad.createToken{value: CREATION_FEE}(string(new bytes(65)), "MOON");
        vm.expectRevert(QMSLaunchpad.InvalidSymbolLength.selector);
        launchpad.createToken{value: CREATION_FEE}("Moon", "");
        vm.expectRevert(QMSLaunchpad.InvalidSymbolLength.selector);
        launchpad.createToken{value: CREATION_FEE}("Moon", string(new bytes(17)));
        // boundary lengths are accepted
        launchpad.createToken{value: CREATION_FEE}(string(new bytes(64)), string(new bytes(16)));
        vm.stopPrank();
    }

    function test_CreateToken_RevertsWhenPlatformRejectsFee() public {
        Rejector bad = new Rejector();
        QMSLaunchpad lp2 = new QMSLaunchpad(address(bad), address(router));
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.QmsTransferFailed.selector, address(bad)));
        lp2.createToken{value: CREATION_FEE}("Moon", "MOON");
    }

    // ───── fee decay ─────
    function test_FeeDecay_AtKeyTimes() public {
        address token = _create();
        uint256[6] memory ts = [uint256(0), 1, 30, 59, 60, 600];
        uint256[6] memory exp = [uint256(1000), 985, 550, 115, 100, 100];
        for (uint256 j; j < 6; j++) {
            vm.warp(T0 + ts[j]);
            assertEq(launchpad.currentFeeBps(token), exp[j], "currentFeeBps");
            (,,,, uint256 qb) = launchpad.quoteBuy(token, 1 ether);
            assertEq(qb, exp[j], "quoteBuy feeBps");
            assertEq(launchpad.feeBpsAt(T0, T0 + ts[j]), exp[j], "feeBpsAt");
        }
    }

    function test_FeeBpsAt_BeforeCreationUsesStartFee() public view {
        assertEq(launchpad.feeBpsAt(1000, 500), 1000);
    }

    function test_FeeDecay_AppliedToRealTrade() public {
        address token = _create();
        vm.warp(T0 + 30);
        uint256 pBefore = platform.balance;
        uint256 cBefore = creator.balance;
        _buy(alice, token, 1 ether);
        // 5.5% of 1 ether = 0.055 ether, 70/30 split
        uint256 fee = 0.055 ether;
        assertEq(creator.balance - cBefore, fee * 7000 / 10_000);
        assertEq(platform.balance - pBefore, fee - fee * 7000 / 10_000);
    }

    // ───── views ─────
    function test_UnknownToken_Reverts() public {
        address x = makeAddr("x");
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.UnknownToken.selector, x));
        launchpad.getTokenInfo(x);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.UnknownToken.selector, x));
        launchpad.currentFeeBps(x);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.UnknownToken.selector, x));
        launchpad.spotPrice(x);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.UnknownToken.selector, x));
        launchpad.graduate(x);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.UnknownToken.selector, x));
        launchpad.buy{value: 1}(x, 0);
    }

    function test_QuotesOnUnknownTokenReturnZeros() public view {
        (uint256 a, uint256 b, uint256 c, uint256 d, uint256 e) = launchpad.quoteBuy(address(0xBEEF), 1 ether);
        assertEq(a + b + c + d + e, 0);
        (a, b, c) = launchpad.quoteSell(address(0xBEEF), 1 ether);
        assertEq(a + b + c, 0);
    }

    function test_GetTokensPaginates() public {
        address t0 = _create();
        address t1 = _create();
        address t2 = _create();
        assertEq(launchpad.allTokensLength(), 3);
        address[] memory all = launchpad.getTokens(0, 10);
        assertEq(all.length, 3);
        assertEq(all[0], t0);
        assertEq(all[2], t2);
        address[] memory mid = launchpad.getTokens(1, 1);
        assertEq(mid.length, 1);
        assertEq(mid[0], t1);
        assertEq(launchpad.getTokens(3, 5).length, 0);
        assertEq(launchpad.getTokens(1, 0).length, 0);
    }

    function test_SpotPriceAtStart() public {
        address token = _create();
        // 1e18 * 1e18 / VT0
        assertEq(launchpad.spotPrice(token), (INIT * 1 ether) / VT0);
    }

    // ───── access ─────
    function test_Receive_OnlyRouter() public {
        vm.prank(alice);
        (bool ok,) = address(launchpad).call{value: 1 ether}("");
        assertFalse(ok, "non-router send must fail");
        vm.deal(address(router), 1 ether);
        vm.prank(address(router));
        (ok,) = address(launchpad).call{value: 1 ether}("");
        assertTrue(ok, "router send allowed");
    }

    function test_GraduateFromBuy_OnlySelf() public {
        address token = _create();
        vm.prank(alice);
        vm.expectRevert(QMSLaunchpad.OnlySelf.selector);
        launchpad.graduateFromBuy(token);
    }

    function test_Token_OnlyLaunchpadFunctions() public {
        address token = _create();
        vm.startPrank(alice);
        vm.expectRevert(LaunchpadToken.OnlyLaunchpad.selector);
        LaunchpadToken(token).initPair(alice);
        vm.expectRevert(LaunchpadToken.OnlyLaunchpad.selector);
        LaunchpadToken(token).enableTrading();
        vm.stopPrank();
        // pair is already set; launchpad cannot re-init
        vm.prank(address(launchpad));
        vm.expectRevert(LaunchpadToken.PairAlreadyInitialized.selector);
        LaunchpadToken(token).initPair(alice);
    }

    function test_Token_ConstructorRejectsZeroLaunchpad() public {
        vm.expectRevert(LaunchpadToken.ZeroAddress.selector);
        new LaunchpadToken("a", "b", address(0));
    }
}
