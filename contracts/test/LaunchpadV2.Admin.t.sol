// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LaunchpadV2Base, ToggleRouter, BadHashFactory} from "./LaunchpadV2.Base.t.sol";
import {QMSLaunchpadV2, LaunchpadTokenV2} from "../QMSLaunchpadV2.sol";
import {QMSLPVault} from "../QMSLPVault.sol";
import {QMSFactoryV2} from "../QMSFactoryV2.sol";
import {QMSRouterV2} from "../QMSRouterV2.sol";
import {QMSPairV2} from "../QMSPairV2.sol";

/// @dev Constructor validation, Ownable2Step, setLaunchParams and the LP vault.
contract LaunchpadV2AdminTest is LaunchpadV2Base {
    address internal newOwner = makeAddr("newOwner");

    function _deploy(address p, address r, address f, address w, address v) internal returns (QMSLaunchpadV2) {
        return new QMSLaunchpadV2(p, r, f, w, v);
    }

    // ───────── constructor ─────────

    function test_Ctor_StoresConfig() public view {
        assertEq(lpad.platformFeeRecipient(), platform);
        assertEq(address(lpad.qwapRouter()), address(router));
        assertEq(lpad.factory(), address(factory));
        assertEq(lpad.wqms(), WQMS);
        assertEq(lpad.lpVault(), address(vault));
        assertEq(lpad.pairCodeHash(), factory.pairCodeHash());
        assertEq(lpad.owner(), address(this));
        assertEq(lpad.pendingOwner(), address(0));
        assertEq(lpad.creationFee(), 0.1 ether);
        assertEq(lpad.graduationTarget(), 1000 ether);
        assertEq(lpad.allTokensLength(), 0);
    }

    function test_Ctor_RevertsOnEachZeroAddress() public {
        address r = address(router);
        address f = address(factory);
        address v = address(vault);
        vm.expectRevert(QMSLaunchpadV2.ZeroAddress.selector);
        _deploy(address(0), r, f, WQMS, v);
        vm.expectRevert(QMSLaunchpadV2.ZeroAddress.selector);
        _deploy(platform, address(0), f, WQMS, v);
        vm.expectRevert(QMSLaunchpadV2.ZeroAddress.selector);
        _deploy(platform, r, address(0), WQMS, v);
        vm.expectRevert(QMSLaunchpadV2.ZeroAddress.selector);
        _deploy(platform, r, f, address(0), v);
        vm.expectRevert(QMSLaunchpadV2.ZeroAddress.selector);
        _deploy(platform, r, f, WQMS, address(0));
    }

    function test_Ctor_RevertsWhenRouterFactoryOrWqmsHaveNoCode() public {
        address nocode = makeAddr("nocode");
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.NotAContract.selector, nocode));
        _deploy(platform, nocode, address(factory), WQMS, address(vault));
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.NotAContract.selector, nocode));
        _deploy(platform, address(router), nocode, WQMS, address(vault));
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.NotAContract.selector, nocode));
        _deploy(platform, address(router), address(factory), nocode, address(vault));
    }

    function test_Ctor_RevertsWhenFactoryMismatch() public {
        QMSFactoryV2 other = new QMSFactoryV2(feeSetter);
        vm.expectRevert(QMSLaunchpadV2.RouterMismatch.selector);
        _deploy(platform, address(router), address(other), WQMS, address(vault));
    }

    function test_Ctor_RevertsWhenWqmsMismatch() public {
        // a second contract with code that is not the router's WETH
        vm.expectRevert(QMSLaunchpadV2.RouterMismatch.selector);
        _deploy(platform, address(router), address(factory), address(vault), address(vault));
    }

    function test_Ctor_RevertsWhenZeroPairCodeHash() public {
        vm.mockCall(address(factory), abi.encodeWithSelector(QMSFactoryV2.pairCodeHash.selector), abi.encode(bytes32(0)));
        vm.expectRevert(QMSLaunchpadV2.ZeroAddress.selector);
        _deploy(platform, address(router), address(factory), WQMS, address(vault));
    }

    function test_Ctor_EoaVaultReverts() public {
        address eoa = makeAddr("walletVault");
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.NotAContract.selector, eoa));
        _deploy(platform, address(router), address(factory), WQMS, eoa);
    }

    function test_Ctor_DeadAndContractVaultsAccepted() public {
        QMSLaunchpadV2 a = _deploy(platform, address(router), address(factory), WQMS, DEAD);
        assertEq(a.lpVault(), DEAD);
        QMSLaunchpadV2 b = _deploy(platform, address(router), address(factory), WQMS, address(router));
        assertEq(b.lpVault(), address(router));
    }

    // ───────── Ownable2Step ─────────

    function test_Ownership_TwoStepTransfer() public {
        vm.expectEmit(true, true, false, true, address(lpad));
        emit Ownable2Step.OwnershipTransferStarted(address(this), newOwner);
        lpad.transferOwnership(newOwner);
        assertEq(lpad.owner(), address(this), "owner unchanged until accepted");
        assertEq(lpad.pendingOwner(), newOwner);

        // pending owner has no power yet
        vm.prank(newOwner);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, newOwner));
        lpad.setLaunchParams(10 ether, 1 ether);

        vm.expectEmit(true, true, false, true, address(lpad));
        emit Ownable.OwnershipTransferred(address(this), newOwner);
        vm.prank(newOwner);
        lpad.acceptOwnership();
        assertEq(lpad.owner(), newOwner);
        assertEq(lpad.pendingOwner(), address(0));

        // old owner lost power, new owner has it
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        lpad.setLaunchParams(10 ether, 1 ether);
        vm.prank(newOwner);
        lpad.setLaunchParams(10 ether, 1 ether);
        assertEq(lpad.graduationTarget(), 10 ether);
    }

    function test_Ownership_OnlyPendingOwnerCanAccept() public {
        lpad.transferOwnership(newOwner);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        lpad.acceptOwnership();
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(this)));
        lpad.acceptOwnership();
        assertEq(lpad.owner(), address(this));
    }

    function test_Ownership_OnlyOwnerCanStartTransfer() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        lpad.transferOwnership(attacker);
    }

    function test_Ownership_TransferToUnknownAddressCanBeOverwritten() public {
        lpad.transferOwnership(attacker);
        lpad.transferOwnership(newOwner);
        assertEq(lpad.pendingOwner(), newOwner);
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        lpad.acceptOwnership();
    }

    // ───────── setLaunchParams ─────────

    function test_SetLaunchParams_HappyPathEmitsAndStores() public {
        vm.expectEmit(false, false, false, true, address(lpad));
        emit QMSLaunchpadV2.LaunchParamsUpdated(500 ether, 2 ether);
        lpad.setLaunchParams(500 ether, 2 ether);
        assertEq(lpad.graduationTarget(), 500 ether);
        assertEq(lpad.creationFee(), 2 ether);
    }

    function test_SetLaunchParams_OnlyOwner() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        lpad.setLaunchParams(500 ether, 2 ether);
    }

    function test_SetLaunchParams_Bounds() public {
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.InvalidGraduationTarget.selector, 1 ether - 1));
        lpad.setLaunchParams(1 ether - 1, 0);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.InvalidGraduationTarget.selector, 0));
        lpad.setLaunchParams(0, 0);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.InvalidGraduationTarget.selector, 1_000_000 ether + 1));
        lpad.setLaunchParams(1_000_000 ether + 1, 0);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.InvalidCreationFee.selector, 100 ether + 1));
        lpad.setLaunchParams(1000 ether, 100 ether + 1);
        // inclusive edges accepted
        lpad.setLaunchParams(1 ether, 0);
        lpad.setLaunchParams(1_000_000 ether, 100 ether);
        assertEq(lpad.graduationTarget(), 1_000_000 ether);
        assertEq(lpad.creationFee(), 100 ether);
    }

    function test_SetLaunchParams_ZeroCreationFeeAllowsFreeCreate() public {
        lpad.setLaunchParams(1000 ether, 0);
        vm.prank(creator);
        address token = lpad.createToken("Free", "FREE");
        assertEq(lpad.getTokenInfo(token).creator, creator);
        assertEq(platform.balance, 0);
    }

    function test_SetLaunchParams_ExistingTokenKeepsTargetSnapshot() public {
        address oldToken = _create();
        lpad.setLaunchParams(10 ether, 0.5 ether);
        vm.prank(creator);
        address newToken = lpad.createToken{value: 0.5 ether}("New", "NEW");
        QMSLaunchpadV2.TokenInfo memory o = lpad.getTokenInfo(oldToken);
        QMSLaunchpadV2.TokenInfo memory n = lpad.getTokenInfo(newToken);
        assertEq(o.graduationTargetAtCreate, 1000 ether);
        assertEq(o.initVirtualQms, uint256(1000 ether) / 3);
        assertEq(n.graduationTargetAtCreate, 10 ether);
        assertEq(n.initVirtualQms, uint256(10 ether) / 3);
        // the old curve still closes only at its original target
        _buy(alice, oldToken, 20 ether);
        assertFalse(lpad.getTokenInfo(oldToken).graduated, "old curve not graduated by 20 QMS");
        _buy(alice, newToken, 20 ether);
        assertTrue(lpad.getTokenInfo(newToken).graduated, "new curve graduated at its own target");
    }

    // ───────── LP vault ─────────

    function test_Vault_StartsEmptyAndTracksOnlyBalance() public {
        address token = _create();
        address pair = _createPairAsAttacker(token);
        assertEq(vault.lockedBalance(pair), 0);
    }

    function test_Vault_HoldsGraduationLpForever() public {
        address token = _create();
        _graduateViaBuy(token);
        QMSPairV2 pair = _pair(token, WQMS);
        uint256 locked = vault.lockedBalance(address(pair));
        assertEq(locked, pair.totalSupply() - MIN_LIQ);

        // arbitrary calls from anyone (incl. known token-moving selectors) cannot change the vault's LP balance
        bytes4[6] memory sels = [
            IERC20.transfer.selector,
            IERC20.approve.selector,
            bytes4(keccak256("withdraw(address,uint256)")),
            bytes4(keccak256("execute(address,uint256,bytes)")),
            bytes4(keccak256("release(address)")),
            bytes4(keccak256("sweep(address,address)"))
        ];
        for (uint256 i; i < sels.length; ++i) {
            vm.prank(attacker);
            (bool ok,) = address(vault).call(abi.encodeWithSelector(sels[i], attacker, uint256(1)));
            assertFalse(ok, "no such function");
        }
        vm.prank(attacker);
        (bool okEth,) = address(vault).call{value: 1}("");
        assertFalse(okEth, "vault does not accept native coin");
        assertEq(pair.balanceOf(address(vault)), locked);
        assertEq(pair.balanceOf(attacker), 0);
    }

    function testFuzz_Vault_NoCalldataMovesLp(address caller, bytes calldata data) public {
        address token = _create();
        _graduateViaBuy(token);
        QMSPairV2 pair = _pair(token, WQMS);
        uint256 locked = pair.balanceOf(address(vault));
        vm.assume(caller != address(vault) && caller != address(vm));
        vm.prank(caller);
        (bool ok,) = address(vault).call(data);
        ok;
        assertEq(pair.balanceOf(address(vault)), locked);
    }

    function test_Vault_OnlyExposesLockedBalance() public view {
        // the selector set of the runtime is tiny: lockedBalance and nothing else dispatches successfully
        assertLt(address(vault).code.length, 400);
    }

    // ───────── bad hash factory ─────────

    function test_Graduate_RevertsWhenPredictedPairMismatchesFactory() public {
        BadHashFactory bad = new BadHashFactory(address(factory));
        ToggleRouter tr = new ToggleRouter(router, address(bad), WQMS);
        QMSLaunchpadV2 l = _deploy(platform, address(tr), address(bad), WQMS, address(vault));
        address token = _createOn(l, creator);
        vm.prank(alice);
        l.buy{value: 2000 ether}(token, 0); // graduation fails softly inside the buy
        assertFalse(l.getTokenInfo(token).graduated);
        address predicted = l.predictPair(token);
        address actual = factory.getPair(token, WQMS);
        assertEq(actual, address(0), "reverted graduation left no pair behind");
        vm.expectRevert(); // PairAddressMismatch(predicted, actual-created)
        l.graduate(token);
        assertTrue(predicted != address(0));
    }
}
