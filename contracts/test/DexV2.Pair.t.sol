// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {DexV2TestBase} from "./DexV2.Base.t.sol";
import {QMSPairV2} from "../QMSPairV2.sol";
import {QMSFactoryV2} from "../QMSFactoryV2.sol";
import {FlashBorrower} from "../test-helpers/DexMocks.sol";

/// @dev Case (6): pair-level behaviour driven directly (mint/burn/swap/skim/sync), TWAP, protocol fee, permit domain, flash swap.
contract DexV2PairTest is DexV2TestBase {
    QMSPairV2 internal pair; // token0 = TOKL, token1 = TOKH
    uint256 internal constant Q112 = 2 ** 112;

    function setUp() public override {
        super.setUp();
        pair = QMSPairV2(factory.createPair(TOKL, TOKH));
        assertEq(pair.token0(), TOKL);
    }

    function _mintTo(address to, uint256 a0, uint256 a1) internal returns (uint256 liq) {
        vm.startPrank(lp);
        tokL.transfer(address(pair), a0);
        tokH.transfer(address(pair), a1);
        vm.stopPrank();
        liq = pair.mint(to);
    }

    function _swapIn0(uint256 amtIn, address to) internal returns (uint256 out1) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        out1 = _out(amtIn, r0, r1);
        vm.prank(lp);
        tokL.transfer(address(pair), amtIn);
        pair.swap(0, out1, to, "");
    }

    function _swapIn1(uint256 amtIn, address to) internal returns (uint256 out0) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        out0 = _out(amtIn, r1, r0);
        vm.prank(lp);
        tokH.transfer(address(pair), amtIn);
        pair.swap(out0, 0, to, "");
    }

    function _balanced() internal view {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        assertEq(tokL.balanceOf(address(pair)), r0);
        assertEq(tokH.balanceOf(address(pair)), r1);
    }

    // ───────── mint / burn ─────────

    function test_Mint_First_LocksMinimumLiquidity() public {
        vm.startPrank(lp);
        tokL.transfer(address(pair), 1000e18);
        tokH.transfer(address(pair), 4000e18);
        vm.stopPrank();
        vm.expectEmit(true, false, false, true, address(pair));
        emit QMSPairV2.Mint(address(this), 1000e18, 4000e18);
        uint256 liq = pair.mint(alice);
        assertEq(liq, Math.sqrt(4_000_000e36) - 1000);
        assertEq(pair.balanceOf(alice), liq);
        assertEq(pair.balanceOf(address(0)), 1000);
        assertEq(pair.totalSupply(), liq + 1000);
        (uint112 r0, uint112 r1,) = pair.getReserves();
        assertEq(r0, 1000e18);
        assertEq(r1, 4000e18);
        _balanced();
    }

    function test_Mint_Subsequent_Proportional_MinOfBothSides() public {
        _mintTo(lp, 1000e18, 1000e18);
        uint256 supply = pair.totalSupply();
        uint256 liq = _mintTo(alice, 100e18, 50e18); // unbalanced -> limited by the smaller side
        assertEq(liq, 50e18 * supply / 1000e18);
        _balanced();
    }

    function test_Revert_Mint_InsufficientLiquidity() public {
        vm.expectRevert(bytes("QMSPairV2: INSUFFICIENT_LIQUIDITY_MINTED"));
        pair.mint(alice); // nothing transferred
        vm.startPrank(lp);
        tokL.transfer(address(pair), 1000);
        tokH.transfer(address(pair), 1000);
        vm.stopPrank();
        vm.expectRevert(bytes("QMSPairV2: INSUFFICIENT_LIQUIDITY_MINTED")); // sqrt == MINIMUM_LIQUIDITY
        pair.mint(alice);
        _mintTo(alice, 1, 1); // sqrt(1001*1001) = 1001 > 1000
        assertEq(pair.balanceOf(alice), 1);
    }

    function test_Revert_Mint_SubsequentRoundsToZero() public {
        _mintTo(lp, 1000e18, 1000e18);
        vm.prank(lp);
        tokL.transfer(address(pair), 1);
        vm.expectRevert(bytes("QMSPairV2: INSUFFICIENT_LIQUIDITY_MINTED"));
        pair.mint(alice);
    }

    function test_Burn_ReturnsProportionalAndEmits() public {
        uint256 liq = _mintTo(lp, 1000e18, 2000e18);
        uint256 supply = pair.totalSupply();
        vm.prank(lp);
        pair.transfer(address(pair), liq / 2);
        uint256 e0 = (liq / 2) * 1000e18 / supply;
        uint256 e1 = (liq / 2) * 2000e18 / supply;
        vm.expectEmit(true, true, false, true, address(pair));
        emit QMSPairV2.Burn(address(this), e0, e1, bob);
        (uint256 a0, uint256 a1) = pair.burn(bob);
        assertEq(a0, e0);
        assertEq(a1, e1);
        assertEq(tokL.balanceOf(bob) - BIG, e0);
        assertEq(tokH.balanceOf(bob) - BIG, e1);
        assertEq(pair.totalSupply(), supply - liq / 2);
        _balanced();
    }

    function test_Revert_Burn_NoLiquiditySent() public {
        _mintTo(lp, 1000e18, 1000e18);
        vm.expectRevert(bytes("QMSPairV2: INSUFFICIENT_LIQUIDITY_BURNED"));
        pair.burn(bob);
    }

    // ───────── swap ─────────

    function test_Swap_ExactOutAndEvent() public {
        _mintTo(lp, 1000e18, 1000e18);
        (uint112 r0, uint112 r1,) = pair.getReserves();
        uint256 out = _out(100e18, r0, r1);
        vm.prank(lp);
        tokL.transfer(address(pair), 100e18);
        vm.expectEmit(true, true, false, true, address(pair));
        emit QMSPairV2.Swap(address(this), 100e18, 0, 0, out, bob);
        pair.swap(0, out, bob, "");
        assertEq(tokH.balanceOf(bob) - BIG, out);
        assertGe(uint256(1100e18) * (1000e18 - out), uint256(1000e18) * 1000e18);
        _balanced();
    }

    function test_Revert_Swap_KInvariantViolated() public {
        _mintTo(lp, 1000e18, 1000e18);
        (uint112 r0, uint112 r1,) = pair.getReserves();
        uint256 out = _out(100e18, r0, r1);
        vm.prank(lp);
        tokL.transfer(address(pair), 100e18);
        vm.expectRevert(bytes("QMSPairV2: K"));
        pair.swap(0, out + 1, bob, "");
        // 0.3% fee is enforced: a 1:1 swap with no fee headroom fails
        vm.expectRevert(bytes("QMSPairV2: K"));
        pair.swap(0, 100e18 * 997 / 1000 + 1e18, bob, "");
    }

    function test_Revert_Swap_Guards() public {
        _mintTo(lp, 1000e18, 1000e18);
        vm.expectRevert(bytes("QMSPairV2: INSUFFICIENT_OUTPUT_AMOUNT"));
        pair.swap(0, 0, bob, "");
        vm.expectRevert(bytes("QMSPairV2: INSUFFICIENT_LIQUIDITY"));
        pair.swap(1000e18, 0, bob, "");
        vm.expectRevert(bytes("QMSPairV2: INSUFFICIENT_LIQUIDITY"));
        pair.swap(0, 1001e18, bob, "");
        vm.expectRevert(bytes("QMSPairV2: INVALID_TO"));
        pair.swap(0, 1, TOKL, "");
        vm.expectRevert(bytes("QMSPairV2: INVALID_TO"));
        pair.swap(1, 0, TOKH, "");
        vm.expectRevert(bytes("QMSPairV2: INSUFFICIENT_INPUT_AMOUNT"));
        pair.swap(0, 1, bob, "");
    }

    // ───────── skim / sync ─────────

    function test_Skim_OnlyExcessSent_OneSidedZeroExcess() public {
        _mintTo(lp, 1000e18, 1000e18);
        vm.prank(lp);
        tokL.transfer(address(pair), 5e18);
        uint256 h0 = tokH.balanceOf(bob);
        pair.skim(bob);
        assertEq(tokL.balanceOf(bob) - BIG, 5e18);
        assertEq(tokH.balanceOf(bob), h0, "no transfer on the zero-excess side");
        _balanced();
        // other side only
        vm.prank(lp);
        tokH.transfer(address(pair), 3e18);
        pair.skim(alice);
        assertEq(tokH.balanceOf(alice) - BIG, 3e18);
        _balanced();
    }

    function test_Skim_NothingToSkimIsNoop() public {
        _mintTo(lp, 1000e18, 1000e18);
        pair.skim(bob);
        assertEq(tokL.balanceOf(bob), BIG);
        assertEq(tokH.balanceOf(bob), BIG);
        _balanced();
    }

    function test_Sync_AfterDonationUpdatesReserves() public {
        _mintTo(lp, 1000e18, 1000e18);
        vm.prank(lp);
        tokH.transfer(address(pair), 7e18);
        (, uint112 r1Before,) = pair.getReserves();
        assertEq(r1Before, 1000e18, "donation not in reserves yet");
        vm.expectEmit(false, false, false, true, address(pair));
        emit QMSPairV2.Sync(1000e18, 1007e18);
        pair.sync();
        (uint112 r0, uint112 r1,) = pair.getReserves();
        assertEq(r0, 1000e18);
        assertEq(r1, 1007e18);
        pair.skim(bob);
        assertEq(tokH.balanceOf(bob), BIG, "nothing left to skim after sync");
    }

    function test_Revert_Overflow_Uint112() public {
        _mintTo(lp, 1000e18, 1000e18);
        tokL.mint(address(pair), 2 ** 112);
        vm.expectRevert(bytes("QMSPairV2: OVERFLOW"));
        pair.sync();
        vm.expectRevert(bytes("QMSPairV2: OVERFLOW"));
        pair.mint(alice);
    }

    // ───────── TWAP ─────────

    function test_Twap_CumulativePricesAccrueOverTime() public {
        _mintTo(lp, 1000e18, 4000e18);
        assertEq(pair.price0CumulativeLast(), 0, "no accrual on first mint");
        uint256 t0 = block.timestamp;
        skip(100);
        pair.sync();
        // price0 = reserve1/reserve0 = 4 ; price1 = 1/4
        assertEq(pair.price0CumulativeLast(), 4 * Q112 * 100);
        assertEq(pair.price1CumulativeLast(), Q112 / 4 * 100);
        (,, uint32 ts) = pair.getReserves();
        assertEq(uint256(ts), uint256(uint32(t0 + 100)));

        // change the price, then accrue 50 more seconds at the NEW reserves
        _swapIn0(500e18, bob);
        (uint112 r0, uint112 r1,) = pair.getReserves();
        uint256 p0 = pair.price0CumulativeLast();
        uint256 p1 = pair.price1CumulativeLast();
        skip(50);
        pair.sync();
        assertEq(pair.price0CumulativeLast() - p0, uint256(r1) * Q112 / r0 * 50);
        assertEq(pair.price1CumulativeLast() - p1, uint256(r0) * Q112 / r1 * 50);
    }

    function test_Twap_SameBlockUpdatesDoNotAccrue() public {
        _mintTo(lp, 1000e18, 1000e18);
        skip(10);
        pair.sync();
        uint256 p = pair.price0CumulativeLast();
        pair.sync();
        _swapIn0(10e18, bob);
        assertEq(pair.price0CumulativeLast(), p);
    }

    function test_Twap_TimestampWrapAround() public {
        vm.warp(2 ** 32 - 10);
        _mintTo(lp, 1000e18, 1000e18);
        vm.warp(2 ** 32 + 20); // 30 seconds later, crossing the uint32 boundary
        pair.sync();
        assertEq(pair.price0CumulativeLast(), Q112 * 30);
        (,, uint32 ts) = pair.getReserves();
        assertEq(uint256(ts), 20);
    }

    // ───────── protocol fee ─────────

    function _growK() internal {
        for (uint256 i; i < 5; ++i) {
            _swapIn0(100e18, bob);
            _swapIn1(100e18, bob);
        }
    }

    function _expectedFeeLp() internal view returns (uint256) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        uint256 rootK = Math.sqrt(uint256(r0) * r1);
        uint256 rootKLast = Math.sqrt(pair.kLast());
        return pair.totalSupply() * (rootK - rootKLast) / (rootK * 5 + rootKLast);
    }

    function test_ProtocolFee_MintSendsOneSixthGrowthToFeeTo() public {
        vm.prank(feeSetter);
        factory.setFeeTo(feeRecipient);
        _mintTo(lp, 1000e18, 1000e18);
        assertEq(pair.kLast(), 1000e18 * 1000e18);
        _growK();
        uint256 expFee = _expectedFeeLp();
        assertGt(expFee, 0);
        (uint112 r0, uint112 r1,) = pair.getReserves();
        uint256 rootK = Math.sqrt(uint256(r0) * r1);
        uint256 rootKLast = Math.sqrt(pair.kLast());
        uint256 supplyBefore = pair.totalSupply();
        _mintTo(lp, 10e18, 10e18);
        assertEq(pair.balanceOf(feeRecipient), expFee);
        // feeTo's claim at mint time is worth one sixth of the sqrt(k) growth (within rounding)
        assertApproxEqAbs(expFee * rootK / (supplyBefore + expFee), (rootK - rootKLast) / 6, 1e6);
        assertEq(pair.kLast(), _kNow());
    }

    function _kNow() internal view returns (uint256) {
        (uint112 r0, uint112 r1,) = pair.getReserves();
        return uint256(r0) * r1;
    }

    function test_ProtocolFee_BurnAlsoMintsFee() public {
        vm.prank(feeSetter);
        factory.setFeeTo(feeRecipient);
        uint256 liq = _mintTo(lp, 1000e18, 1000e18);
        _growK();
        uint256 expFee = _expectedFeeLp();
        vm.prank(lp);
        pair.transfer(address(pair), liq / 2);
        pair.burn(bob);
        assertEq(pair.balanceOf(feeRecipient), expFee);
        assertEq(pair.kLast(), _kNow());
    }

    function test_ProtocolFee_NoGrowthNoFee_AndDisabledClearsKLast() public {
        vm.prank(feeSetter);
        factory.setFeeTo(feeRecipient);
        _mintTo(lp, 1000e18, 1000e18);
        _mintTo(lp, 100e18, 100e18);
        assertEq(pair.balanceOf(feeRecipient), 0, "no swaps -> no fee");
        vm.prank(feeSetter);
        factory.setFeeTo(address(0));
        _growK();
        _mintTo(lp, 100e18, 100e18);
        assertEq(pair.balanceOf(feeRecipient), 0, "fee off");
        assertEq(pair.kLast(), 0, "kLast cleared when fee is disabled");
    }

    function test_ProtocolFee_DisabledByDefault() public {
        _mintTo(lp, 1000e18, 1000e18);
        _growK();
        _mintTo(lp, 100e18, 100e18);
        assertEq(pair.kLast(), 0);
        assertEq(pair.balanceOf(address(0)), 1000);
    }

    // ───────── factory authority ─────────

    function test_SetFeeTo_OnlySetter_WithEvents() public {
        vm.prank(alice);
        vm.expectRevert(bytes("QMSFactoryV2: FORBIDDEN"));
        factory.setFeeTo(alice);

        vm.expectEmit(true, true, false, false, address(factory));
        emit QMSFactoryV2.FeeToChanged(address(0), feeRecipient);
        vm.prank(feeSetter);
        factory.setFeeTo(feeRecipient);
        assertEq(factory.feeTo(), feeRecipient);

        vm.expectEmit(true, true, false, false, address(factory));
        emit QMSFactoryV2.FeeToChanged(feeRecipient, address(0));
        vm.prank(feeSetter);
        factory.setFeeTo(address(0));
        assertEq(factory.feeTo(), address(0));
    }

    function test_SetFeeToSetter_TransferAndRenounce() public {
        vm.prank(alice);
        vm.expectRevert(bytes("QMSFactoryV2: FORBIDDEN"));
        factory.setFeeToSetter(alice);

        vm.expectEmit(true, true, false, false, address(factory));
        emit QMSFactoryV2.FeeToSetterChanged(feeSetter, alice);
        vm.prank(feeSetter);
        factory.setFeeToSetter(alice);
        assertEq(factory.feeToSetter(), alice);

        vm.prank(feeSetter);
        vm.expectRevert(bytes("QMSFactoryV2: FORBIDDEN"));
        factory.setFeeTo(bob);
        vm.prank(alice);
        factory.setFeeTo(bob);
        assertEq(factory.feeTo(), bob);

        vm.prank(alice);
        factory.setFeeToSetter(address(0)); // irrevocable renounce
        vm.prank(alice);
        vm.expectRevert(bytes("QMSFactoryV2: FORBIDDEN"));
        factory.setFeeTo(address(0));
        assertEq(factory.feeToSetter(), address(0));
    }

    // ───────── domain separator ─────────

    function _domain(uint256 chainId) internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes("QMS LP")),
                keccak256(bytes("1")),
                chainId,
                address(pair)
            )
        );
    }

    function test_DomainSeparator_FollowsChainId() public {
        bytes32 original = pair.DOMAIN_SEPARATOR();
        assertEq(original, _domain(block.chainid));
        vm.chainId(19480);
        assertEq(pair.DOMAIN_SEPARATOR(), _domain(19480));
        assertTrue(pair.DOMAIN_SEPARATOR() != original);
        vm.chainId(1);
        assertEq(pair.DOMAIN_SEPARATOR(), _domain(1));
        vm.chainId(31337);
        assertEq(pair.DOMAIN_SEPARATOR(), original);
    }

    function test_Permit_SignatureBoundToChainId() public {
        uint256 dl = block.timestamp + 100;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(lpPk, address(pair), lp, bob, 5e18, dl);
        vm.chainId(19480); // replay on a different chain must fail
        vm.expectRevert(bytes("QMSPairV2: INVALID_SIGNATURE"));
        pair.permit(lp, bob, 5e18, dl, v, r, s);
        (v, r, s) = _signPermit(lpPk, address(pair), lp, bob, 5e18, dl); // fresh signature for new domain
        pair.permit(lp, bob, 5e18, dl, v, r, s);
        assertEq(pair.allowance(lp, bob), 5e18);
    }

    // ───────── flash swap ─────────

    function _flashSetup() internal returns (FlashBorrower b) {
        _mintTo(lp, 1000e18, 1000e18);
        b = new FlashBorrower(address(pair));
        tokL.mint(address(b), 10e18);
        tokH.mint(address(b), 10e18);
    }

    function test_FlashSwap_RepaySameTokenWithFee() public {
        FlashBorrower b = _flashSetup();
        uint256 amt = 100e18;
        uint256 repay = amt * 1000 / 997 + 1;
        vm.expectEmit(true, true, false, true, address(pair));
        emit QMSPairV2.Swap(address(b), repay, 0, amt, 0, address(b));
        b.flash(amt, 0, repay, 0);
        assertEq(b.callbacks(), 1);
        assertEq(b.lastSender(), address(b));
        assertEq(b.lastAmount0(), amt);
        assertEq(b.lastAmount1(), 0);
        (uint112 r0, uint112 r1,) = pair.getReserves();
        assertEq(r0, 1000e18 + (repay - amt));
        assertEq(r1, 1000e18);
        assertGt(uint256(r0) * r1, 1000e18 * 1000e18);
        _balanced();
    }

    function test_FlashSwap_RepayWithOtherToken() public {
        FlashBorrower b = _flashSetup();
        uint256 need1 = _in(100e18, 1000e18, 1000e18);
        tokH.mint(address(b), 200e18);
        b.flash(100e18, 0, 0, need1);
        (uint112 r0, uint112 r1,) = pair.getReserves();
        assertEq(r0, 900e18);
        assertEq(r1, 1000e18 + need1);
    }

    function test_Revert_FlashSwap_UnderRepaid() public {
        FlashBorrower b = _flashSetup();
        uint256 amt = 100e18;
        vm.expectRevert(bytes("QMSPairV2: K"));
        b.flash(amt, 0, amt, 0); // no fee paid
        vm.expectRevert(bytes("QMSPairV2: K"));
        b.flash(amt, 0, amt * 1000 / 997 - 1e15, 0);
        vm.expectRevert(bytes("QMSPairV2: INSUFFICIENT_INPUT_AMOUNT"));
        b.flash(amt, 0, 0, 0);
    }

    function test_FlashSwap_PairIsLockedDuringCallback() public {
        FlashBorrower b = _flashSetup();
        b.setReenterSync(true);
        b.flash(100e18, 0, uint256(100e18) * 1000 / 997 + 1, 0);
        assertTrue(b.reenterBlocked(), "sync() inside callback hits the reentrancy lock");
    }

    // ───────── LP ERC-20 ─────────

    function test_LpToken_TransferApproveTransferFrom() public {
        uint256 liq = _mintTo(lp, 100e18, 100e18);
        vm.prank(lp);
        pair.transfer(alice, 10e18);
        assertEq(pair.balanceOf(alice), 10e18);
        vm.prank(alice);
        pair.approve(bob, 4e18);
        vm.prank(bob);
        pair.transferFrom(alice, bob, 3e18);
        assertEq(pair.allowance(alice, bob), 1e18);
        vm.prank(alice);
        pair.approve(bob, type(uint256).max);
        vm.prank(bob);
        pair.transferFrom(alice, bob, 1e18);
        assertEq(pair.allowance(alice, bob), type(uint256).max, "max allowance not decremented");
        assertEq(pair.balanceOf(lp), liq - 10e18);
        vm.prank(bob);
        vm.expectRevert(); // exceeds balance
        pair.transferFrom(alice, bob, 100e18);
    }
}
