// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {QMSLaunchpad} from "../QMSLaunchpad.sol";
import {MetadataTestBase} from "./QMSLaunchpad.MetadataBase.t.sol";

contract QMSLaunchpadBlocksTest is MetadataTestBase {
    // ───── createdBlock ─────
    function test_CreatedBlock_EqualsBlockNumberAtCreation_Plain() public {
        vm.roll(12_345);
        address token = _create();
        assertEq(launchpad.getTokenInfo(token).createdBlock, 12_345);
        assertEq(launchpad.getTokenInfo(token).createdBlock, block.number);
    }

    function test_CreatedBlock_EqualsBlockNumberAtCreation_WithMetadata() public {
        vm.roll(54_321);
        address token = _createMeta("meta");
        assertEq(launchpad.getTokenInfo(token).createdBlock, 54_321);
        address empty = _createMeta("");
        assertEq(launchpad.getTokenInfo(empty).createdBlock, 54_321);
    }

    function test_CreatedBlock_TracksEachCreationBlock() public {
        vm.roll(100);
        address a = _create();
        vm.roll(250);
        address b = _createMeta("x");
        vm.roll(251);
        address c = _create();
        assertEq(launchpad.getTokenInfo(a).createdBlock, 100);
        assertEq(launchpad.getTokenInfo(b).createdBlock, 250);
        assertEq(launchpad.getTokenInfo(c).createdBlock, 251);
    }

    function test_CreatedBlock_UnchangedByTradingAndGraduation() public {
        vm.roll(500);
        address token = _create();
        vm.roll(510);
        _buy(alice, token, 1 ether);
        vm.roll(520);
        _graduateViaBuy(bob, token);
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertEq(i.createdBlock, 500);
        assertEq(i.graduatedBlock, 520);
    }

    // ───── graduatedBlock ─────
    function test_GraduatedBlock_ZeroBeforeGraduation() public {
        vm.roll(700);
        address token = _create();
        assertEq(launchpad.getTokenInfo(token).graduatedBlock, 0, "fresh");
        vm.roll(701);
        _buy(alice, token, 1 ether);
        assertEq(launchpad.getTokenInfo(token).graduatedBlock, 0, "after trade");
        vm.roll(702);
        _sell(alice, token, IERC20(token).balanceOf(alice) / 2);
        assertEq(launchpad.getTokenInfo(token).graduatedBlock, 0, "after sell");
    }

    function test_GraduatedBlock_SetOnAutoGraduation() public {
        vm.roll(800);
        address token = _create();
        vm.roll(900);
        _graduateViaBuy(alice, token);
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertTrue(i.graduated);
        assertEq(i.graduatedBlock, 900);
        assertEq(i.graduatedBlock, block.number);
        assertEq(i.createdBlock, 800);
    }

    function test_GraduatedBlock_WithMetadataTokenSetOnAutoGraduation() public {
        vm.roll(10);
        address token = _createMeta(_filled(2000, "z"));
        vm.roll(20);
        _graduateViaBuy(alice, token);
        assertEq(launchpad.getTokenInfo(token).graduatedBlock, 20);
        assertEq(launchpad.getTokenInfo(token).createdBlock, 10);
    }

    function test_GraduatedBlock_OnlyAffectsGraduatingToken() public {
        vm.roll(30);
        address a = _create();
        address b = _createMeta("b");
        vm.roll(40);
        _graduateViaBuy(alice, a);
        assertEq(launchpad.getTokenInfo(a).graduatedBlock, 40);
        assertEq(launchpad.getTokenInfo(b).graduatedBlock, 0);
        assertFalse(launchpad.getTokenInfo(b).graduated);
    }

    function test_GraduatedBlock_StaysZeroWhenRouterFailsThenSetAfterRetry() public {
        vm.roll(1000);
        address token = _create();
        router.setShouldRevert(true);

        vm.roll(1010);
        vm.expectEmit(true, false, false, false, address(launchpad));
        emit QMSLaunchpad.GraduationFailed(token);
        _buy(alice, token, 2 * GRAD);
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertFalse(i.graduated);
        assertEq(i.graduatedBlock, 0, "self-call rolled back graduatedBlock");

        // a manual retry while the router is still down reverts and leaves it zero
        vm.roll(1020);
        vm.expectRevert(bytes("ROUTER_DOWN"));
        launchpad.graduate(token);
        assertEq(launchpad.getTokenInfo(token).graduatedBlock, 0, "failed retry rolled back");

        // router recovers; a later graduate() records the block of the successful call
        router.setShouldRevert(false);
        vm.roll(1030);
        vm.prank(bob);
        launchpad.graduate(token);
        i = launchpad.getTokenInfo(token);
        assertTrue(i.graduated);
        assertEq(i.graduatedBlock, 1030, "graduation block, not the failed-attempt block");
        assertEq(i.createdBlock, 1000);
    }

    function test_GraduatedBlock_ZeroWhenLiquidityResultInvalidThenSet() public {
        vm.roll(50);
        address token = _create();
        vm.mockCall(
            address(router),
            abi.encodeWithSelector(bytes4(keccak256("addLiquidityETH(address,uint256,uint256,uint256,address,uint256)"))),
            abi.encode(1, 1, 1)
        );
        vm.roll(60);
        _buy(alice, token, 2 * GRAD);
        assertEq(launchpad.getTokenInfo(token).graduatedBlock, 0);
        vm.clearMockedCalls();
        vm.roll(70);
        launchpad.graduate(token);
        assertEq(launchpad.getTokenInfo(token).graduatedBlock, 70);
    }

    function test_GraduatedBlock_UnchangedAfterGraduation() public {
        vm.roll(5);
        address token = _create();
        vm.roll(6);
        _graduateViaBuy(alice, token);
        vm.roll(99);
        vm.expectRevert(QMSLaunchpad.AlreadyGraduated.selector);
        launchpad.graduate(token);
        assertEq(launchpad.getTokenInfo(token).graduatedBlock, 6);
    }

    // ───── fuzz: metadata never changes token accounting ─────
    function _assertAccountingEqualToPlain(address plain, address withMeta, uint256 pBefore) internal {
        assertEq(platform.balance - pBefore, 2 * CREATION_FEE, "only the fee went to platform");
        assertEq(address(launchpad).balance, 0, "launchpad holds no QMS");
        assertEq(launchpad.pendingPlatformFees(), 0);
        assertEq(launchpad.pendingCreatorFees(creator), 0);
        assertEq(IERC20(withMeta).totalSupply(), SUPPLY);
        assertEq(IERC20(withMeta).balanceOf(address(launchpad)), SUPPLY);
        assertEq(IERC20(withMeta).totalSupply(), IERC20(plain).totalSupply());
        assertEq(launchpad.allTokensLength(), 2);
        assertEq(launchpad.allTokens(1), withMeta);
        _assertSameInfoApartFromAddresses(plain, withMeta);
    }

    function _assertTradesEqualPlain(address plain, address withMeta) internal {
        assertEq(_buy(alice, plain, 5 ether), _buy(alice, withMeta, 5 ether), "same tokens out");
        QMSLaunchpad.TokenInfo memory x = launchpad.getTokenInfo(plain);
        QMSLaunchpad.TokenInfo memory y = launchpad.getTokenInfo(withMeta);
        assertEq(x.realQms, y.realQms);
        assertEq(x.virtualQms, y.virtualQms);
        assertEq(x.virtualTokens, y.virtualTokens);
        assertEq(x.curveTokensRemaining, y.curveTokensRemaining);
        assertEq(IERC20(plain).balanceOf(alice), IERC20(withMeta).balanceOf(alice));
        assertEq(address(launchpad).balance, x.realQms + y.realQms, "balance == reserves");
    }

    /// PROPERTY: any string metadata within the limit leaves token accounting identical to a plain create.
    function testFuzz_ArbitraryMetadataStringDoesNotChangeAccounting(string calldata metadata) public {
        vm.assume(bytes(metadata).length <= MAX_META);
        uint256 pBefore = platform.balance;
        address plain = _create();
        address withMeta = _createMeta(metadata);
        _assertAccountingEqualToPlain(plain, withMeta, pBefore);
        _assertTradesEqualPlain(plain, withMeta);
    }

    /// PROPERTY: same, across the full size range (up to and including the limit) with pseudo-random bytes.
    function testFuzz_MetadataUpToLimitDoesNotChangeAccounting(uint256 len, uint256 seed) public {
        len = bound(len, 0, MAX_META);
        string memory metadata = _pseudoRandom(len, seed);
        uint256 pBefore = platform.balance;
        address plain = _create();
        address withMeta = _createMeta(metadata);
        _assertAccountingEqualToPlain(plain, withMeta, pBefore);
        _assertTradesEqualPlain(plain, withMeta);
    }

    /// PROPERTY: any length above the limit reverts with the exact length and creates nothing.
    function testFuzz_OversizedMetadataAlwaysReverts(uint256 len) public {
        len = bound(len, MAX_META + 1, MAX_META + 20_000);
        string memory metadata = _filled(len, "q");
        uint256 pBefore = platform.balance;
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.MetadataTooLarge.selector, len, MAX_META));
        launchpad.createTokenWithMetadata{value: CREATION_FEE}("Moon", "MOON", metadata);
        assertEq(launchpad.allTokensLength(), 0);
        assertEq(platform.balance, pBefore);
    }
}
