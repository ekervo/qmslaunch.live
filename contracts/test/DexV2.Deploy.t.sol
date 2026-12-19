// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {DexV2TestBase} from "./DexV2.Base.t.sol";
import {QMSFactoryV2} from "../QMSFactoryV2.sol";
import {QMSRouterV2} from "../QMSRouterV2.sol";
import {QMSPairV2} from "../QMSPairV2.sol";

/// @dev Cases (1) wiring/constructors and (2) pair creation/registry.
contract DexV2DeployTest is DexV2TestBase {
    // ───────── (1) deployment & wiring ─────────

    function test_Deploy_WqmsRuntimeCodeAtProductionAddress() public view {
        assertGt(WQMS.code.length, 0);
        assertEq(WQMS, 0x60341e7303606Ed0E5B94a95B56a2150d2314432);
    }

    function test_Deploy_RouterWiring() public view {
        assertEq(router.factory(), address(factory));
        assertEq(router.WETH(), WQMS);
        assertEq(router.WQMS(), WQMS);
    }

    function test_Deploy_FactoryInitialState() public view {
        assertEq(factory.feeToSetter(), feeSetter);
        assertEq(factory.feeTo(), address(0));
        assertEq(factory.allPairsLength(), 0);
    }

    function test_Deploy_PairCodeHashMatchesCreationCode() public view {
        assertEq(factory.pairCodeHash(), keccak256(type(QMSPairV2).creationCode));
    }

    function test_Revert_FactoryZeroFeeToSetter() public {
        vm.expectRevert(bytes("QMSFactoryV2: ZERO_ADDRESS"));
        new QMSFactoryV2(address(0));
    }

    function test_Revert_RouterZeroAddresses() public {
        vm.expectRevert(bytes("QMSRouterV2: ZERO_ADDRESS"));
        new QMSRouterV2(address(0), WQMS);
        vm.expectRevert(bytes("QMSRouterV2: ZERO_ADDRESS"));
        new QMSRouterV2(address(factory), address(0));
        vm.expectRevert(bytes("QMSRouterV2: ZERO_ADDRESS"));
        new QMSRouterV2(address(0), address(0));
    }

    function test_Revert_RouterWithoutCode() public {
        address eoa = makeAddr("eoa");
        vm.expectRevert(bytes("QMSRouterV2: NOT_A_CONTRACT"));
        new QMSRouterV2(eoa, WQMS);
        vm.expectRevert(bytes("QMSRouterV2: NOT_A_CONTRACT"));
        new QMSRouterV2(address(factory), eoa);
    }

    function test_Revert_RouterBoundToWqmsWithoutCode() public {
        // production address with no code (e.g. wrong chain) must be rejected
        vm.etch(WQMS, "");
        vm.expectRevert(bytes("QMSRouterV2: NOT_A_CONTRACT"));
        new QMSRouterV2(address(factory), WQMS);
    }

    // ───────── (2) pair creation ─────────

    function _predict(address a, address b) internal view returns (address) {
        (address t0, address t1) = a < b ? (a, b) : (b, a);
        return vm.computeCreate2Address(keccak256(abi.encodePacked(t0, t1)), factory.pairCodeHash(), address(factory));
    }

    function _checkCreated(address a, address b, address pair, uint256 expectedLen) internal view {
        (address t0, address t1) = a < b ? (a, b) : (b, a);
        assertEq(factory.getPair(a, b), pair);
        assertEq(factory.getPair(b, a), pair);
        assertEq(factory.allPairsLength(), expectedLen);
        assertEq(factory.allPairs(expectedLen - 1), pair);
        assertEq(QMSPairV2(pair).token0(), t0);
        assertEq(QMSPairV2(pair).token1(), t1);
        assertEq(QMSPairV2(pair).factory(), address(factory));
    }

    function test_CreatePair_TokenBelowWqms_EmitsAndRegisters() public {
        address predicted = _predict(TOKL, WQMS);
        vm.expectEmit(true, true, false, true, address(factory));
        emit QMSFactoryV2.PairCreated(TOKL, WQMS, predicted, 1);
        address pair = factory.createPair(TOKL, WQMS);
        assertEq(pair, predicted, "CREATE2 address == pairCodeHash prediction");
        _checkCreated(TOKL, WQMS, pair, 1);
        assertEq(QMSPairV2(pair).token0(), TOKL);
    }

    function test_CreatePair_TokenAboveWqms_ArgsReversed() public {
        address predicted = _predict(TOKH, WQMS);
        vm.expectEmit(true, true, false, true, address(factory));
        emit QMSFactoryV2.PairCreated(WQMS, TOKH, predicted, 1);
        address pair = factory.createPair(TOKH, WQMS); // unsorted args
        assertEq(pair, predicted);
        _checkCreated(TOKH, WQMS, pair, 1);
        assertEq(QMSPairV2(pair).token0(), WQMS);
        assertEq(QMSPairV2(pair).token1(), TOKH);
    }

    function test_CreatePair_ArgOrderDoesNotMatter() public {
        address p1 = factory.createPair(WQMS, TOKL);
        assertEq(factory.getPair(TOKL, WQMS), p1);
        assertEq(p1, _predict(TOKL, WQMS));
    }

    function test_CreatePair_MultiplePairsEnumerated() public {
        address p0 = factory.createPair(TOKL, WQMS);
        address p1 = factory.createPair(TOKH, WQMS);
        address p2 = factory.createPair(TOKL, TOKH);
        assertEq(factory.allPairsLength(), 3);
        assertEq(factory.allPairs(0), p0);
        assertEq(factory.allPairs(1), p1);
        assertEq(factory.allPairs(2), p2);
        assertTrue(p0 != p1 && p1 != p2 && p0 != p2);
    }

    function test_CreatePair_ViaAddLiquidityETH_TokenBelowWqms() public {
        assertEq(factory.getPair(TOKL, WQMS), address(0));
        address predicted = _predict(TOKL, WQMS);
        vm.expectEmit(true, true, false, true, address(factory));
        emit QMSFactoryV2.PairCreated(TOKL, WQMS, predicted, 1);
        _seedEth(TOKL, 100e18, 10e18);
        _checkCreated(TOKL, WQMS, predicted, 1);
    }

    function test_CreatePair_ViaAddLiquidityETH_TokenAboveWqms() public {
        address predicted = _predict(TOKH, WQMS);
        vm.expectEmit(true, true, false, true, address(factory));
        emit QMSFactoryV2.PairCreated(WQMS, TOKH, predicted, 1);
        _seedEth(TOKH, 100e18, 10e18);
        _checkCreated(TOKH, WQMS, predicted, 1);
    }

    function test_CreatePair_ViaAddLiquidityTokens_ReuseExistingPairNoSecondCreate() public {
        _seedTok(TOKL, TOKH, 100e18, 100e18);
        address pair = factory.getPair(TOKL, TOKH);
        _seedTok(TOKH, TOKL, 50e18, 50e18); // reversed args reuse the same pair
        assertEq(factory.allPairsLength(), 1);
        assertEq(factory.getPair(TOKH, TOKL), pair);
    }

    function test_Revert_CreatePair_Identical() public {
        vm.expectRevert(bytes("QMSFactoryV2: IDENTICAL_ADDRESSES"));
        factory.createPair(TOKL, TOKL);
    }

    function test_Revert_CreatePair_ZeroToken() public {
        vm.expectRevert(bytes("QMSFactoryV2: ZERO_ADDRESS"));
        factory.createPair(address(0), TOKL);
        vm.expectRevert(bytes("QMSFactoryV2: ZERO_ADDRESS"));
        factory.createPair(TOKL, address(0));
    }

    function test_Revert_CreatePair_Duplicate_BothOrders() public {
        factory.createPair(TOKL, WQMS);
        vm.expectRevert(bytes("QMSFactoryV2: PAIR_EXISTS"));
        factory.createPair(TOKL, WQMS);
        vm.expectRevert(bytes("QMSFactoryV2: PAIR_EXISTS"));
        factory.createPair(WQMS, TOKL);
    }

    function test_Revert_PairInitialize_NotFactory() public {
        address pair = factory.createPair(TOKL, WQMS);
        vm.prank(alice);
        vm.expectRevert(bytes("QMSPairV2: FORBIDDEN"));
        QMSPairV2(pair).initialize(TOKH, WQMS);
    }

    function test_Revert_PairInitialize_Twice() public {
        address pair = factory.createPair(TOKL, WQMS);
        vm.prank(address(factory));
        vm.expectRevert(bytes("QMSPairV2: FORBIDDEN"));
        QMSPairV2(pair).initialize(TOKL, WQMS);
    }

    function test_Revert_Router_UnknownPairForQuote() public {
        vm.expectRevert(bytes("QMSDexLibrary: PAIR_NOT_FOUND"));
        router.getAmountsOut(1e18, _path2(TOKL, WQMS));
    }

    function test_Revert_Router_IdenticalAndZeroInPath() public {
        vm.expectRevert(bytes("QMSDexLibrary: IDENTICAL_ADDRESSES"));
        router.getAmountsOut(1e18, _path2(TOKL, TOKL));
        vm.expectRevert(bytes("QMSDexLibrary: ZERO_ADDRESS"));
        router.getAmountsOut(1e18, _path2(address(0), TOKL));
    }

    function test_PairMetadata() public {
        address pair = factory.createPair(TOKL, WQMS);
        QMSPairV2 p = QMSPairV2(pair);
        assertEq(p.name(), "QMS LP");
        assertEq(p.symbol(), "QMS-LP");
        assertEq(p.decimals(), 18);
        assertEq(p.MINIMUM_LIQUIDITY(), 1000);
        assertEq(p.totalSupply(), 0);
    }
}
