// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Vm} from "forge-std/Vm.sol";
import {QMSLaunchpad} from "../QMSLaunchpad.sol";
import {PlatformFeesBase, PlatformRecipient} from "./QMSLaunchpad.PlatformBase.t.sol";

/// @dev Platform recipient rejects QMS / burns gas: trades and graduation still succeed, fees accrue.
contract QMSLaunchpadPlatformAccrualTest is PlatformFeesBase {
    function test_Setup_PlatformRecipientIsContractAndGotCreationFee() public view {
        assertEq(launchpad.platformFeeRecipient(), address(pr));
        assertEq(address(pr).balance, CREATION_FEE);
        assertEq(launchpad.pendingPlatformFees(), 0);
    }

    // ───── buy ─────

    function test_Buy_RejectingPlatformStillSucceedsAndAccrues() public {
        _reject();
        uint256 cBefore = creator.balance;
        vm.expectEmit(false, false, false, true, address(launchpad));
        emit QMSLaunchpad.PlatformFeeAccrued(0.03 ether);
        uint256 got = _buy(alice, token, 1 ether);

        assertGt(got, 0, "tokens delivered");
        assertEq(IERC20(token).balanceOf(alice), got);
        assertEq(launchpad.pendingPlatformFees(), 0.03 ether, "platform share accrued");
        assertEq(creator.balance - cBefore, 0.07 ether, "creator still paid directly");
        assertEq(launchpad.pendingCreatorFees(creator), 0, "creator not accrued");
        assertEq(address(pr).balance, CREATION_FEE, "platform recipient received nothing");
        assertEq(address(launchpad).balance, launchpad.getTokenInfo(token).realQms + 0.03 ether, "exact holdings");
    }

    function test_Buy_RejectingPlatformStillEmitsTrade() public {
        _reject();
        vm.recordLogs();
        _buy(alice, token, 1 ether);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool sawTrade;
        bool sawAccrued;
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].emitter != address(launchpad)) continue;
            if (logs[i].topics[0] == QMSLaunchpad.Trade.selector) sawTrade = true;
            if (logs[i].topics[0] == QMSLaunchpad.PlatformFeeAccrued.selector) sawAccrued = true;
        }
        assertTrue(sawTrade, "Trade emitted");
        assertTrue(sawAccrued, "PlatformFeeAccrued emitted");
    }

    function test_Buy_GasBurningPlatformStillSucceedsAndAccrues() public {
        _burn();
        uint256 g = gasleft();
        uint256 got = _buy(alice, token, 1 ether);
        uint256 used = g - gasleft();
        assertGt(got, 0);
        assertEq(launchpad.pendingPlatformFees(), 0.03 ether);
        assertEq(address(launchpad).balance, launchpad.getTokenInfo(token).realQms + 0.03 ether);
        assertLt(used, 600_000, "burn bounded by the 50k payment cap");
    }

    function test_Buy_AcceptingPlatformIsPaidDirectlyAndNeverAccrues() public {
        uint256 got = _buy(alice, token, 1 ether);
        assertGt(got, 0);
        assertEq(address(pr).balance, CREATION_FEE + 0.03 ether);
        assertEq(launchpad.pendingPlatformFees(), 0);
    }

    function test_Buy_PlatformShareMatchesQuote() public {
        _reject();
        vm.warp(T0 + 20);
        (, uint256 fee,,,) = launchpad.quoteBuy(token, 3 ether);
        _buy(alice, token, 3 ether);
        (, uint256 pShare) = _split(fee);
        assertEq(launchpad.pendingPlatformFees(), pShare);
    }

    // ───── sell ─────

    function test_Sell_RejectingPlatformStillSucceedsAndAccrues() public {
        uint256 got = _buy(alice, token, 1 ether); // platform accepting here
        assertEq(launchpad.pendingPlatformFees(), 0);
        _reject();
        (uint256 expOut, uint256 fee,) = _expSell(token, got, 1000);
        (, uint256 pShare) = _split(fee);
        uint256 aBefore = alice.balance;

        vm.startPrank(alice);
        IERC20(token).approve(address(launchpad), got);
        vm.expectEmit(false, false, false, true, address(launchpad));
        emit QMSLaunchpad.PlatformFeeAccrued(pShare);
        uint256 out = launchpad.sell(token, got, 0);
        vm.stopPrank();

        assertEq(out, expOut);
        assertEq(alice.balance - aBefore, expOut, "seller paid in full");
        assertEq(IERC20(token).balanceOf(alice), 0);
        assertEq(launchpad.pendingPlatformFees(), pShare);
        assertEq(address(launchpad).balance, launchpad.getTokenInfo(token).realQms + pShare);
    }

    function test_Sell_GasBurningPlatformStillSucceedsAndAccrues() public {
        uint256 got = _buy(alice, token, 1 ether);
        _burn();
        (, uint256 fee,) = _expSell(token, got, 1000);
        (, uint256 pShare) = _split(fee);
        uint256 out = _sell(alice, token, got);
        assertGt(out, 0);
        assertEq(launchpad.pendingPlatformFees(), pShare);
    }

    // ───── accumulation / mixed ─────

    function test_Accrual_AccumulatesAcrossBuysAndSells() public {
        _reject();
        uint256 got = _buy(alice, token, 1 ether); // 0.03
        uint256 got2 = _buy(bob, token, 2 ether); // 0.06
        assertEq(launchpad.pendingPlatformFees(), 0.09 ether);
        (, uint256 f1,) = _expSell(token, got, 1000);
        (, uint256 p1) = _split(f1);
        _sell(alice, token, got);
        (, uint256 f2,) = _expSell(token, got2, 1000);
        (, uint256 p2) = _split(f2);
        _sell(bob, token, got2);
        assertEq(launchpad.pendingPlatformFees(), 0.09 ether + p1 + p2);
        assertEq(address(launchpad).balance, launchpad.getTokenInfo(token).realQms + 0.09 ether + p1 + p2);
    }

    function test_Accrual_PendingPersistsAndNewFeesPayDirectlyAfterRecovery() public {
        _accrueOneBuy();
        _accept();
        uint256 pBefore = address(pr).balance;
        _buy(bob, token, 1 ether);
        assertEq(address(pr).balance - pBefore, 0.03 ether, "new fee paid directly");
        assertEq(launchpad.pendingPlatformFees(), 0.03 ether, "old pending untouched");
    }

    function test_Accrual_RejectingCreatorAndPlatformAccrueIndependently() public {
        PlatformRejectingCreator rc = new PlatformRejectingCreator();
        // Creation fee needs an accepting platform; reject only afterwards.
        address t = rc.create{value: CREATION_FEE}(launchpad);
        _reject();
        _buy(alice, t, 1 ether);
        assertEq(launchpad.pendingCreatorFees(address(rc)), 0.07 ether);
        assertEq(launchpad.pendingPlatformFees(), 0.03 ether);
        assertEq(address(launchpad).balance, launchpad.getTokenInfo(t).realQms + 0.1 ether);
    }

    // ───── createToken ─────

    function test_Create_RevertsWhenPlatformRejectsCreationFee() public {
        _reject();
        uint256 n = launchpad.allTokensLength();
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.QmsTransferFailed.selector, address(pr)));
        launchpad.createToken{value: CREATION_FEE}("Moon2", "MOON2");
        assertEq(launchpad.allTokensLength(), n, "no token registered");
        assertEq(launchpad.pendingPlatformFees(), 0, "creation fee never accrues");
        assertEq(address(launchpad).balance, 0);
    }

    function test_Create_RevertsWhenPlatformBurnsGas() public {
        _burn();
        uint256 n = launchpad.allTokensLength();
        vm.prank(creator);
        vm.expectRevert();
        launchpad.createToken{value: CREATION_FEE, gas: 3_000_000}("Moon2", "MOON2");
        assertEq(launchpad.allTokensLength(), n);
        assertEq(launchpad.pendingPlatformFees(), 0);
    }

    function test_Create_ZeroCreationFeeSucceedsEvenIfPlatformRejects() public {
        launchpad.setLaunchParams(GRAD, 0);
        _reject();
        vm.prank(creator);
        address t = launchpad.createToken("Free", "FREE");
        assertEq(launchpad.getTokenInfo(t).creator, creator);
        assertEq(launchpad.pendingPlatformFees(), 0);
    }

    function test_Create_RecoversWhenPlatformAcceptsAgain() public {
        _reject();
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.QmsTransferFailed.selector, address(pr)));
        launchpad.createToken{value: CREATION_FEE}("Moon2", "MOON2");
        _accept();
        vm.prank(creator);
        address t = launchpad.createToken{value: CREATION_FEE}("Moon2", "MOON2");
        assertEq(launchpad.getTokenInfo(t).creator, creator);
    }

    function test_Create_ReentrantPlatformIsBlockedByGuard() public {
        vm.deal(address(pr), 10 ether);
        pr.setToken(token);
        pr.setMode(PlatformRecipient.Mode.Reenter);
        vm.prank(creator);
        address t = launchpad.createToken{value: CREATION_FEE}("Moon2", "MOON2");
        assertTrue(launchpad.getTokenInfo(t).token == t);
        assertTrue(pr.reentered(), "hook ran");
        assertFalse(pr.claimOk(), "claim blocked");
        assertFalse(pr.creatorClaimOk(), "creator claim blocked");
        assertFalse(pr.buyOk(), "buy blocked");
        assertFalse(pr.sellOk(), "sell blocked");
        assertFalse(pr.createOk(), "nested create blocked");
    }

    // ───── graduation never touches accrued fees ─────

    function test_Graduation_DoesNotTouchAccruedFees() public {
        _accrueOneBuy(); // 0.03 pending
        (, uint256 fee,,,) = launchpad.quoteBuy(token, 2 * GRAD);
        (, uint256 pShare) = _split(fee);
        _graduateViaBuy(bob, token);

        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertTrue(i.graduated);
        assertEq(router.calls(), 1);
        assertEq(launchpad.pendingPlatformFees(), 0.03 ether + pShare, "pending = old + graduating buy share only");
        assertEq(address(launchpad).balance, launchpad.pendingPlatformFees(), "all reserves left; only fees remain");
    }

    function test_Graduation_RetryLeavesAccruedFeesIntact() public {
        _accrueOneBuy();
        router.setShouldRevert(true);
        _graduateViaBuy(bob, token); // GraduationFailed, curve closed
        uint256 pending = launchpad.pendingPlatformFees();
        assertGt(pending, 0.03 ether);
        assertFalse(launchpad.getTokenInfo(token).graduated);
        assertEq(address(launchpad).balance, launchpad.getTokenInfo(token).realQms + pending);

        router.setShouldRevert(false);
        launchpad.graduate(token);
        assertTrue(launchpad.getTokenInfo(token).graduated);
        assertEq(launchpad.pendingPlatformFees(), pending, "unchanged by retry graduation");
        assertEq(address(launchpad).balance, pending);
    }

    function test_Graduation_BurningPlatformDoesNotBlockGraduation() public {
        _burn();
        _graduateViaBuy(bob, token);
        assertTrue(launchpad.getTokenInfo(token).graduated);
        assertGt(launchpad.pendingPlatformFees(), 0);
        assertEq(address(launchpad).balance, launchpad.pendingPlatformFees());
    }

    function test_Graduation_AccruedFeesStillClaimableAfterwards() public {
        _accrueOneBuy();
        _graduateViaBuy(bob, token);
        uint256 pending = launchpad.pendingPlatformFees();
        pr.claim(launchpad, sink);
        assertEq(sink.balance, pending);
        assertEq(address(launchpad).balance, 0);
    }

    // ───── fuzz ─────

    /// PROPERTY: with a failing platform, total platform shares of every quoted fee are exactly pending; none leak.
    function testFuzz_PlatformShareConserved(uint256 amt, uint256 dt, bool burn, bool sellBack) public {
        amt = bound(amt, 1e6, 900 ether);
        dt = bound(dt, 0, 90);
        if (burn) _burn();
        else _reject();
        vm.warp(T0 + dt);
        (, uint256 fee,,,) = launchpad.quoteBuy(token, amt);
        (, uint256 expected) = _split(fee);
        uint256 got = _buy(alice, token, amt);
        if (sellBack) {
            (, uint256 sFee,) = launchpad.quoteSell(token, got);
            (, uint256 sShare) = _split(sFee);
            expected += sShare;
            _sell(alice, token, got);
        }
        assertEq(launchpad.pendingPlatformFees(), expected, "pending == sum of platform shares");
        assertEq(address(pr).balance, CREATION_FEE, "recipient received nothing");
        assertEq(address(launchpad).balance, launchpad.getTokenInfo(token).realQms + expected, "exact holdings");
    }
}

/// @dev Creator that rejects QMS; created while the platform is rejecting would revert, so it is created via a helper.
contract PlatformRejectingCreator {
    function create(QMSLaunchpad lp) external payable returns (address) {
        return lp.createToken{value: msg.value}("R", "R");
    }

    receive() external payable {
        revert("NO_ETH");
    }
}
