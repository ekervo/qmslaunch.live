// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {QMSFactoryV2} from "../QMSFactoryV2.sol";
import {QMSRouterV2} from "../QMSRouterV2.sol";
import {QMSPairV2} from "../QMSPairV2.sol";
import {MockWETH9, DexERC20, DexFeeToken} from "../test-helpers/DexMocks.sol";

/// @dev Shared fixture: WQMS runtime code is etched at the production address; tokens live at fixed
///      addresses so both token orderings (below / above WQMS) can be exercised deterministically.
abstract contract DexV2TestBase is Test {
    address internal constant WQMS = 0x60341e7303606Ed0E5B94a95B56a2150d2314432;
    address internal constant TOKL = 0x1111111111111111111111111111111111111111; // < WQMS
    address internal constant TOKH = 0xaAaAaAaaAaAaAaaAaAAAAAAAAaaaAaAaAaaAaaAa; // > WQMS
    address internal constant FEEL = 0x2222222222222222222222222222222222222222; // < WQMS (taxed)
    address internal constant FEEH = 0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB; // > WQMS (taxed)

    uint256 internal constant T0 = 1_700_000_000;
    uint256 internal constant BIG = 1e30;

    QMSFactoryV2 internal factory;
    QMSRouterV2 internal router;
    MockWETH9 internal wqms = MockWETH9(payable(WQMS));
    DexERC20 internal tokL = DexERC20(TOKL);
    DexERC20 internal tokH = DexERC20(TOKH);
    DexFeeToken internal feeL = DexFeeToken(FEEL);
    DexFeeToken internal feeH = DexFeeToken(FEEH);

    address internal feeSetter = makeAddr("feeSetter");
    address internal feeRecipient = makeAddr("feeRecipient");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal lp;
    uint256 internal lpPk;

    function setUp() public virtual {
        vm.warp(T0);
        vm.etch(WQMS, address(new MockWETH9()).code);
        address erc = address(new DexERC20());
        vm.etch(TOKL, erc.code);
        vm.etch(TOKH, erc.code);
        address tax = address(new DexFeeToken());
        vm.etch(FEEL, tax.code);
        vm.etch(FEEH, tax.code);

        factory = new QMSFactoryV2(feeSetter);
        router = new QMSRouterV2(address(factory), WQMS);

        (lp, lpPk) = makeAddrAndKey("lp");
        address[3] memory users = [lp, alice, bob];
        for (uint256 i; i < users.length; ++i) {
            address u = users[i];
            vm.deal(u, BIG);
            tokL.mint(u, BIG);
            tokH.mint(u, BIG);
            feeL.mint(u, BIG);
            feeH.mint(u, BIG);
            vm.startPrank(u);
            tokL.approve(address(router), type(uint256).max);
            tokH.approve(address(router), type(uint256).max);
            feeL.approve(address(router), type(uint256).max);
            feeH.approve(address(router), type(uint256).max);
            vm.stopPrank();
        }
    }

    // ───────────── helpers ─────────────

    function _dl() internal view returns (uint256) {
        return block.timestamp + 1000;
    }

    function _pair(address a, address b) internal view returns (QMSPairV2) {
        return QMSPairV2(factory.getPair(a, b));
    }

    /// @dev Add token/WQMS liquidity from `lp`; returns LP minted.
    function _seedEth(address token, uint256 tAmt, uint256 eAmt) internal returns (uint256 liq) {
        vm.prank(lp);
        (,, liq) = router.addLiquidityETH{value: eAmt}(token, tAmt, 0, 0, lp, _dl());
    }

    /// @dev Add token/token liquidity from `lp`; returns LP minted.
    function _seedTok(address a, address b, uint256 aAmt, uint256 bAmt) internal returns (uint256 liq) {
        vm.prank(lp);
        (,, liq) = router.addLiquidity(a, b, aAmt, bAmt, 0, 0, lp, _dl());
    }

    /// @dev Reserves oriented as (reserve of tokenA, reserve of tokenB).
    function _res(address tokenA, address tokenB) internal view returns (uint256 rA, uint256 rB) {
        QMSPairV2 p = _pair(tokenA, tokenB);
        (uint112 r0, uint112 r1,) = p.getReserves();
        (rA, rB) = p.token0() == tokenA ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
    }

    /// @dev Independent 0.3%-fee constant-product output formula.
    function _out(uint256 amtIn, uint256 rIn, uint256 rOut) internal pure returns (uint256) {
        uint256 inFee = amtIn * 997;
        return inFee * rOut / (rIn * 1000 + inFee);
    }

    function _in(uint256 amtOut, uint256 rIn, uint256 rOut) internal pure returns (uint256) {
        return rIn * amtOut * 1000 / ((rOut - amtOut) * 997) + 1;
    }

    function _path2(address a, address b) internal pure returns (address[] memory p) {
        p = new address[](2);
        p[0] = a;
        p[1] = b;
    }

    function _path3(address a, address b, address c) internal pure returns (address[] memory p) {
        p = new address[](3);
        p[0] = a;
        p[1] = b;
        p[2] = c;
    }

    function _signPermit(uint256 pk, address pairAddr, address owner_, address spender, uint256 value, uint256 deadline)
        internal
        view
        returns (uint8 v, bytes32 r, bytes32 s)
    {
        QMSPairV2 p = QMSPairV2(pairAddr);
        bytes32 structHash =
            keccak256(abi.encode(p.PERMIT_TYPEHASH(), owner_, spender, value, p.nonces(owner_), deadline));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", p.DOMAIN_SEPARATOR(), structHash));
        (v, r, s) = vm.sign(pk, digest);
    }
}
