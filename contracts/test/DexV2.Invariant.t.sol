// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {DexV2TestBase} from "./DexV2.Base.t.sol";
import {QMSPairV2} from "../QMSPairV2.sol";
import {QMSRouterV2} from "../QMSRouterV2.sol";
import {QMSFactoryV2} from "../QMSFactoryV2.sol";
import {DexERC20} from "../test-helpers/DexMocks.sol";

/// @dev Fuzzer-driven actor: add/remove liquidity, swaps (3 pools: L/H, L/WQMS, H/WQMS) and donate+sync.
///      Tracks ghost state: any swap/add/sync that DECREASES k is recorded as a violation.
contract DexV2Handler is Test {
    address internal constant WQMS = 0x60341e7303606Ed0E5B94a95B56a2150d2314432;
    address internal constant TOKL = 0x1111111111111111111111111111111111111111;
    address internal constant TOKH = 0xaAaAaAaaAaAaAaaAaAAAAAAAAaaaAaAaAaaAaaAa;

    QMSRouterV2 public router;
    QMSFactoryV2 public factory;
    uint256 public kViolations;
    uint256 public okAdds;
    uint256 public okRemoves;
    uint256 public okSwaps;
    uint256 public okDonations;

    constructor(QMSRouterV2 router_, QMSFactoryV2 factory_) {
        router = router_;
        factory = factory_;
        vm.deal(address(this), 1e33);
        DexERC20(TOKL).mint(address(this), 1e33);
        DexERC20(TOKH).mint(address(this), 1e33);
        DexERC20(TOKL).approve(address(router), type(uint256).max);
        DexERC20(TOKH).approve(address(router), type(uint256).max);
    }

    receive() external payable {}

    function _tokens(uint256 sel) internal pure returns (address a, address b) {
        sel = sel % 3;
        if (sel == 0) return (TOKL, TOKH);
        if (sel == 1) return (TOKL, WQMS);
        return (TOKH, WQMS);
    }

    function _k(address a, address b) internal view returns (uint256) {
        QMSPairV2 p = QMSPairV2(factory.getPair(a, b));
        (uint112 r0, uint112 r1,) = p.getReserves();
        return uint256(r0) * r1;
    }

    function _path(address a, address b) internal pure returns (address[] memory p) {
        p = new address[](2);
        p[0] = a;
        p[1] = b;
    }

    function seed() external {
        for (uint256 i; i < 3; ++i) addLiquidity(1e21, 1e21, i);
    }

    function addLiquidity(uint256 amtA, uint256 amtB, uint256 sel) public {
        (address a, address b) = _tokens(sel);
        amtA = bound(amtA, 1e6, 1e24);
        amtB = bound(amtB, 1e6, 1e24);
        uint256 k0 = factory.getPair(a, b) == address(0) ? 0 : _k(a, b);
        if (b == WQMS) router.addLiquidityETH{value: amtB}(a, amtA, 0, 0, address(this), block.timestamp);
        else router.addLiquidity(a, b, amtA, amtB, 0, 0, address(this), block.timestamp);
        if (_k(a, b) < k0) kViolations++;
        okAdds++;
    }

    function removeLiquidity(uint256 pct, uint256 sel) external {
        (address a, address b) = _tokens(sel);
        QMSPairV2 p = QMSPairV2(factory.getPair(a, b));
        uint256 liq = p.balanceOf(address(this)) * bound(pct, 1, 90) / 100;
        if (liq == 0) return;
        p.approve(address(router), liq);
        if (b == WQMS) router.removeLiquidityETH(a, liq, 0, 0, address(this), block.timestamp);
        else router.removeLiquidity(a, b, liq, 0, 0, address(this), block.timestamp);
        okRemoves++;
    }

    function swap(uint256 amtIn, uint256 sel, bool dir) external {
        (address a, address b) = _tokens(sel);
        (address tin, address tout) = dir ? (a, b) : (b, a);
        QMSPairV2 p = QMSPairV2(factory.getPair(a, b));
        (uint112 r0, uint112 r1,) = p.getReserves();
        uint256 rIn = p.token0() == tin ? r0 : r1;
        amtIn = bound(amtIn, 1e3, rIn * 2);
        uint256 k0 = _k(a, b);
        if (tin == WQMS) router.swapExactETHForTokens{value: amtIn}(0, _path(tin, tout), address(this), block.timestamp);
        else if (tout == WQMS) router.swapExactTokensForETH(amtIn, 0, _path(tin, tout), address(this), block.timestamp);
        else router.swapExactTokensForTokens(amtIn, 0, _path(tin, tout), address(this), block.timestamp);
        if (_k(a, b) < k0) kViolations++;
        okSwaps++;
    }

    /// @dev Donation (transfer straight to the pair) followed by sync(): reserves catch up with balances.
    function donateAndSync(uint256 amt, uint256 sel, bool side) external {
        (address a, address b) = _tokens(sel);
        QMSPairV2 p = QMSPairV2(factory.getPair(a, b));
        amt = bound(amt, 1, 1e22);
        uint256 k0 = _k(a, b);
        address t = side ? a : b;
        if (t == WQMS) {
            (bool ok,) = WQMS.call{value: amt}("");
            require(ok);
            (bool ok2,) = WQMS.call(abi.encodeWithSignature("transfer(address,uint256)", address(p), amt));
            require(ok2);
        } else {
            DexERC20(t).transfer(address(p), amt);
        }
        p.sync();
        if (_k(a, b) < k0) kViolations++;
        okDonations++;
    }
}

contract DexV2InvariantTest is DexV2TestBase {
    DexV2Handler internal handler;
    QMSPairV2[3] internal pairs;

    function setUp() public override {
        super.setUp();
        handler = new DexV2Handler(router, factory);
        handler.seed();
        pairs[0] = _pair(TOKL, TOKH);
        pairs[1] = _pair(TOKL, WQMS);
        pairs[2] = _pair(TOKH, WQMS);
        targetContract(address(handler));
        bytes4[] memory sels = new bytes4[](4);
        sels[0] = DexV2Handler.addLiquidity.selector;
        sels[1] = DexV2Handler.removeLiquidity.selector;
        sels[2] = DexV2Handler.swap.selector;
        sels[3] = DexV2Handler.donateAndSync.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: sels}));
    }

    function test_Handler_Smoke_EveryActionSucceeds() public {
        handler.addLiquidity(5e20, 5e20, 0);
        handler.addLiquidity(5e20, 5e20, 1);
        handler.removeLiquidity(50, 2);
        handler.swap(1e20, 0, true);
        handler.swap(1e20, 1, false);
        handler.swap(1e20, 2, true);
        handler.donateAndSync(1e18, 1, true);
        handler.donateAndSync(1e18, 2, false);
        assertEq(handler.okAdds(), 5);
        assertEq(handler.okRemoves(), 1);
        assertEq(handler.okSwaps(), 3);
        assertEq(handler.okDonations(), 2);
        assertEq(handler.kViolations(), 0);
    }

    /// forge-config: default.invariant.runs = 64
    /// forge-config: default.invariant.depth = 100
    function invariant_ReservesMatchBalances() public view {
        for (uint256 i; i < 3; ++i) {
            QMSPairV2 p = pairs[i];
            (uint112 r0, uint112 r1,) = p.getReserves();
            assertEq(DexERC20(p.token0()).balanceOf(address(p)), uint256(r0), "reserve0 == balance0");
            assertEq(DexERC20(p.token1()).balanceOf(address(p)), uint256(r1), "reserve1 == balance1");
        }
    }

    /// forge-config: default.invariant.runs = 64
    /// forge-config: default.invariant.depth = 100
    function invariant_KNeverDecreasesOnSwapAddOrSync() public view {
        assertEq(handler.kViolations(), 0);
    }

    /// forge-config: default.invariant.runs = 64
    /// forge-config: default.invariant.depth = 100
    function invariant_LpSupplyFullyAccounted() public view {
        for (uint256 i; i < 3; ++i) {
            QMSPairV2 p = pairs[i];
            assertEq(p.totalSupply(), p.balanceOf(address(handler)) + p.balanceOf(address(0)));
            assertEq(p.balanceOf(address(0)), 1000, "MINIMUM_LIQUIDITY permanently locked");
            assertGt(p.totalSupply(), 1000, "pool never fully drained");
        }
    }

    /// forge-config: default.invariant.runs = 64
    /// forge-config: default.invariant.depth = 100
    function invariant_RouterNeverHoldsFunds() public view {
        assertEq(address(router).balance, 0);
        assertEq(wqms.balanceOf(address(router)), 0);
        assertEq(tokL.balanceOf(address(router)), 0);
        assertEq(tokH.balanceOf(address(router)), 0);
    }

    /// forge-config: default.invariant.runs = 64
    /// forge-config: default.invariant.depth = 100
    function invariant_WqmsBackedByNativeBalance() public view {
        // every WQMS in circulation is backed 1:1 by native QMS held by the wrapper
        assertGe(WQMS.balance, wqms.balanceOf(address(pairs[1])) + wqms.balanceOf(address(pairs[2])));
    }
}
