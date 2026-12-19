// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LaunchpadV2Base, V2Sink} from "./LaunchpadV2.Base.t.sol";
import {QMSLaunchpadV2, LaunchpadTokenV2} from "../QMSLaunchpadV2.sol";
import {QMSPairV2} from "../QMSPairV2.sol";

/// @dev createToken / createTokenWithMetadata and the pre-graduation transfer lock on the predicted pair.
contract LaunchpadV2CreateTest is LaunchpadV2Base {
    function _meta(uint256 n) internal pure returns (string memory) {
        bytes memory b = new bytes(n);
        for (uint256 i; i < n; ++i) {
            b[i] = "m";
        }
        return string(b);
    }

    // ───────── createToken: no pair, predicted pair, lock ─────────

    function test_CreateToken_DoesNotCreatePair() public {
        uint256 before = factory.allPairsLength();
        address token = _create();
        assertEq(factory.getPair(token, WQMS), address(0), "no pair created");
        assertEq(factory.getPair(WQMS, token), address(0));
        assertEq(factory.allPairsLength(), before, "allPairsLength unchanged");
        assertEq(token.code.length > 0, true);
    }

    function test_CreateToken_StoresPredictedPairAndInitialState() public {
        vm.roll(777);
        vm.expectEmit(false, true, false, false, address(lpad));
        emit QMSLaunchpadV2.TokenCreated(address(0), creator, "Moon", "MOON", block.timestamp);
        address token = _create();
        QMSLaunchpadV2.TokenInfo memory i = lpad.getTokenInfo(token);
        assertEq(i.token, token);
        assertEq(i.creator, creator);
        assertEq(i.createdAt, block.timestamp);
        assertEq(i.name, "Moon");
        assertEq(i.symbol, "MOON");
        assertEq(i.virtualQms, GRAD / 3);
        assertEq(i.initVirtualQms, GRAD / 3);
        assertEq(i.virtualTokens, VT0);
        assertEq(i.realQms, 0);
        assertEq(i.curveTokensRemaining, CURVE);
        assertFalse(i.graduated);
        assertEq(i.graduationTargetAtCreate, GRAD);
        assertEq(i.createdBlock, 777);
        assertEq(i.graduatedBlock, 0);
        assertEq(i.pair, lpad.predictPair(token), "TokenInfo.pair == predictPair");
        assertTrue(i.pair != address(0));
        assertEq(LaunchpadTokenV2(token).pair(), i.pair);
        assertFalse(LaunchpadTokenV2(token).tradingEnabled());
        assertEq(LaunchpadTokenV2(token).launchpad(), address(lpad));
        assertEq(IERC20(token).totalSupply(), 1_000_000_000 ether);
        assertEq(IERC20(token).balanceOf(address(lpad)), 1_000_000_000 ether);
        assertEq(lpad.allTokensLength(), 1);
        assertEq(lpad.allTokens(0), token);
    }

    function test_CreateToken_CreationFeeGoesToPlatform() public {
        uint256 before = platform.balance;
        _create();
        assertEq(platform.balance, before + CREATION_FEE);
        assertEq(address(lpad).balance, 0);
    }

    function test_PredictPair_MatchesRealPairForBothTokenOrderings() public {
        bool seenBelow;
        bool seenAbove;
        for (uint256 n; n < 12; ++n) {
            address token = _create();
            address predicted = lpad.predictPair(token);
            address real = _createPairAsAttacker(token);
            assertEq(real, predicted, "CREATE2 prediction");
            if (token < WQMS) seenBelow = true;
            else seenAbove = true;
            vm.roll(block.number + 1);
        }
        assertTrue(seenBelow && seenAbove, "both orderings exercised");
    }

    function test_Lock_TransferToPredictedPairRevertsBeforeGraduation() public {
        address token = _create();
        _buy(alice, token, 10 ether);
        address predicted = lpad.getTokenInfo(token).pair;
        vm.prank(alice);
        vm.expectRevert(LaunchpadTokenV2.PairTradingDisabled.selector);
        IERC20(token).transfer(predicted, 1);
        // regular transfers still work
        vm.prank(alice);
        IERC20(token).transfer(bob, 1);
        assertEq(IERC20(token).balanceOf(bob), 1);
        // transferFrom into the pair is locked as well
        vm.prank(alice);
        IERC20(token).approve(bob, 5);
        vm.prank(bob);
        vm.expectRevert(LaunchpadTokenV2.PairTradingDisabled.selector);
        IERC20(token).transferFrom(alice, predicted, 5);
    }

    function test_Lock_HoldsWhenAttackerPreCreatesExactPair() public {
        address token = _create();
        _buy(alice, token, 10 ether);
        address pair = _createPairAsAttacker(token);
        assertEq(pair, lpad.getTokenInfo(token).pair);
        // attacker (or anyone) cannot put tokens into the pair, directly or via the router
        vm.startPrank(alice);
        vm.expectRevert(LaunchpadTokenV2.PairTradingDisabled.selector);
        IERC20(token).transfer(pair, 1 ether);
        IERC20(token).approve(address(router), type(uint256).max);
        vm.expectRevert(bytes("QMSTransferHelper: TRANSFER_FROM_FAILED"));
        router.addLiquidityETH{value: 1 ether}(token, 1 ether, 0, 0, alice, _dl());
        vm.stopPrank();
        assertEq(IERC20(token).balanceOf(pair), 0);
        // the curve itself is unaffected by the pre-created pair
        assertFalse(lpad.getTokenInfo(token).graduated);
        _buy(bob, token, 1 ether);
    }

    function test_Lock_OnlyLaunchpadCanControlToken() public {
        address token = _create();
        vm.prank(attacker);
        vm.expectRevert(LaunchpadTokenV2.OnlyLaunchpad.selector);
        LaunchpadTokenV2(token).enableTrading();
        vm.prank(attacker);
        vm.expectRevert(LaunchpadTokenV2.OnlyLaunchpad.selector);
        LaunchpadTokenV2(token).initPair(attacker);
        // even the launchpad cannot re-point the pair
        vm.prank(address(lpad));
        vm.expectRevert(LaunchpadTokenV2.PairAlreadyInitialized.selector);
        LaunchpadTokenV2(token).initPair(attacker);
    }

    function test_TokenContract_StandaloneGuards() public {
        vm.expectRevert(LaunchpadTokenV2.ZeroAddress.selector);
        new LaunchpadTokenV2("A", "A", address(0));
        LaunchpadTokenV2 t = new LaunchpadTokenV2("A", "A", address(this));
        vm.expectRevert(LaunchpadTokenV2.PairNotInitialized.selector);
        t.enableTrading();
        vm.expectRevert(LaunchpadTokenV2.ZeroAddress.selector);
        t.initPair(address(0));
        t.initPair(bob);
        t.transfer(alice, 5); // pair set but unrelated recipient: fine
        vm.expectRevert(LaunchpadTokenV2.PairTradingDisabled.selector);
        t.transfer(bob, 5);
        t.enableTrading();
        t.transfer(bob, 5);
        assertEq(t.balanceOf(bob), 5);
    }

    // ───────── validation ─────────

    function test_CreateToken_RevertsOnWrongFee() public {
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.IncorrectCreationFee.selector, 0, CREATION_FEE));
        lpad.createToken("A", "A");
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.IncorrectCreationFee.selector, CREATION_FEE + 1, CREATION_FEE));
        lpad.createToken{value: CREATION_FEE + 1}("A", "A");
    }

    function test_CreateToken_RevertsOnBadNameOrSymbol() public {
        vm.startPrank(creator);
        vm.expectRevert(QMSLaunchpadV2.InvalidNameLength.selector);
        lpad.createToken{value: CREATION_FEE}("", "A");
        vm.expectRevert(QMSLaunchpadV2.InvalidNameLength.selector);
        lpad.createToken{value: CREATION_FEE}(_meta(65), "A");
        vm.expectRevert(QMSLaunchpadV2.InvalidSymbolLength.selector);
        lpad.createToken{value: CREATION_FEE}("A", "");
        vm.expectRevert(QMSLaunchpadV2.InvalidSymbolLength.selector);
        lpad.createToken{value: CREATION_FEE}("A", _meta(17));
        // edges accepted
        lpad.createToken{value: CREATION_FEE}(_meta(64), _meta(16));
        vm.stopPrank();
        assertEq(lpad.allTokensLength(), 1);
    }

    function test_CreateToken_RevertsWhenPlatformRecipientRejects() public {
        V2Sink sink = new V2Sink();
        sink.setMode(V2Sink.Mode.Reject);
        QMSLaunchpadV2 l = new QMSLaunchpadV2(address(sink), address(router), address(factory), WQMS, address(vault));
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.QmsTransferFailed.selector, address(sink)));
        l.createToken{value: CREATION_FEE}("A", "A");
    }

    function test_CreateToken_PlatformRecipientCannotReenter() public {
        V2Sink sink = new V2Sink();
        sink.setMode(V2Sink.Mode.Reenter);
        vm.deal(address(sink), 10 ether);
        QMSLaunchpadV2 l = new QMSLaunchpadV2(address(sink), address(router), address(factory), WQMS, address(vault));
        vm.prank(creator);
        l.createToken{value: CREATION_FEE}("A", "A");
        assertTrue(sink.reentered());
        assertFalse(sink.claimPlatformOk());
        assertFalse(sink.claimCreatorOk());
        assertFalse(sink.buyOk());
        assertFalse(sink.sellOk());
        assertFalse(sink.createOk());
        assertFalse(sink.graduateOk());
        assertEq(l.allTokensLength(), 1);
    }

    // ───────── metadata ─────────

    function test_Metadata_EventEmittedWithPayload() public {
        vm.prank(creator);
        vm.expectEmit(false, true, false, true, address(lpad));
        emit QMSLaunchpadV2.TokenMetadata(address(0), creator, "ipfs://cid");
        address token = lpad.createTokenWithMetadata{value: CREATION_FEE}("Moon", "MOON", "ipfs://cid");
        assertEq(lpad.getTokenInfo(token).pair, lpad.predictPair(token));
        assertEq(factory.getPair(token, WQMS), address(0));
    }

    function test_Metadata_NoEventWhenEmpty() public {
        vm.recordLogs();
        vm.prank(creator);
        lpad.createTokenWithMetadata{value: CREATION_FEE}("Moon", "MOON", "");
        bytes32 sig = QMSLaunchpadV2.TokenMetadata.selector;
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            assertTrue(logs[i].topics[0] != sig, "no metadata event");
        }
    }

    function test_Metadata_LimitIs16384Bytes() public {
        vm.startPrank(creator);
        lpad.createTokenWithMetadata{value: CREATION_FEE}("Moon", "MOON", _meta(16_384));
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.MetadataTooLarge.selector, 16_385, 16_384));
        lpad.createTokenWithMetadata{value: CREATION_FEE}("Moon", "MOON", _meta(16_385));
        vm.stopPrank();
        assertEq(lpad.MAX_METADATA_BYTES(), 16_384);
    }

    function test_Metadata_ValidationStillAppliesToFee() public {
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.IncorrectCreationFee.selector, 0, CREATION_FEE));
        lpad.createTokenWithMetadata("Moon", "MOON", "x");
    }

    // ───────── views ─────────

    function test_Views_GetTokensAndUnknownToken() public {
        address t1 = _create();
        vm.roll(block.number + 1);
        address t2 = _create();
        address[] memory all = lpad.getTokens(0, 10);
        assertEq(all.length, 2);
        assertEq(all[0], t1);
        assertEq(all[1], t2);
        assertEq(lpad.getTokens(1, 10).length, 1);
        assertEq(lpad.getTokens(5, 10).length, 0);
        assertEq(lpad.getTokens(0, 1).length, 1);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.UnknownToken.selector, bob));
        lpad.getTokenInfo(bob);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.UnknownToken.selector, bob));
        lpad.currentFeeBps(bob);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.UnknownToken.selector, bob));
        lpad.spotPrice(bob);
    }

    function test_Receive_OnlyRouterMayFundLaunchpad() public {
        vm.prank(attacker);
        (bool ok,) = address(lpad).call{value: 1 ether}("");
        assertFalse(ok);
        assertEq(address(lpad).balance, 0);
    }
}
