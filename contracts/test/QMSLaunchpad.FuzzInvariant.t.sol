// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {QMSLaunchpad} from "../QMSLaunchpad.sol";
import {QMSLaunchpadTestBase, Rejector, GasBurner} from "./QMSLaunchpad.Base.t.sol";
import {PlatformRecipient} from "./QMSLaunchpad.PlatformBase.t.sol";

contract QMSLaunchpadFuzzTest is QMSLaunchpadTestBase {
    address internal token;

    function setUp() public override {
        super.setUp();
        token = _create();
    }

    /// PROPERTY: a trader who buys and then sells (any fraction, any later time) never gets back more QMS than paid.
    function testFuzz_BuyThenSellNeverReturnsMoreThanPaid(uint256 amt, uint256 dt1, uint256 dt2, uint256 fracBps)
        public
    {
        amt = bound(amt, 1e6, 900 ether); // below the target cap at every fee level
        dt1 = bound(dt1, 0, 120);
        dt2 = bound(dt2, 0, 120);
        fracBps = bound(fracBps, 1, 10_000);

        vm.warp(T0 + dt1);
        uint256 got = _buy(alice, token, amt);
        assertGt(got, 0);

        uint256 sellAmt = got * fracBps / 10_000;
        if (sellAmt == 0) sellAmt = got;
        vm.warp(T0 + dt1 + dt2);
        uint256 out = _sell(alice, token, sellAmt);

        assertLe(out, amt, "sell proceeds exceed buy cost");
        if (fracBps == 10_000) {
            assertLt(out, amt, "full round trip must cost fees");
        }
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertEq(i.realQms, i.virtualQms - i.initVirtualQms);
        assertGe(address(launchpad).balance, i.realQms);
        assertGe(i.virtualQms * i.virtualTokens, K, "k never shrinks");
    }

    /// PROPERTY: two traders buying then selling in any order cannot extract value from the curve.
    function testFuzz_TwoTradersCannotDrainReserves(uint256 a, uint256 b, uint256 order) public {
        a = bound(a, 1e9, 300 ether);
        b = bound(b, 1e9, 300 ether);
        uint256 ta = _buy(alice, token, a);
        uint256 tb = _buy(bob, token, b);
        uint256 outA;
        uint256 outB;
        if (order % 2 == 0) {
            outA = _sell(alice, token, ta);
            outB = _sell(bob, token, tb);
        } else {
            outB = _sell(bob, token, tb);
            outA = _sell(alice, token, ta);
        }
        assertLe(outA + outB, a + b);
        assertEq(launchpad.getTokenInfo(token).curveTokensRemaining, CURVE);
        assertGe(address(launchpad).balance, launchpad.getTokenInfo(token).realQms);
    }

    /// PROPERTY: quoteBuy equals the executed buy (tokens, gross used, refund) for any size, including capped.
    function testFuzz_QuoteBuyEqualsActual(uint256 amt, uint256 dt) public {
        amt = bound(amt, 1e6, 2500 ether);
        dt = bound(dt, 0, 90);
        vm.warp(T0 + dt);
        (uint256 qOut, uint256 qFee, uint256 qUsed, uint256 qRefund, uint256 qBps) = launchpad.quoteBuy(token, amt);
        assertEq(qBps, _feeBps(dt));
        assertEq(qUsed + qRefund, amt);
        uint256 aBefore = alice.balance;
        uint256 feeRecv = platform.balance + creator.balance;
        vm.prank(alice);
        uint256 out = launchpad.buy{value: amt}(token, 0);
        assertEq(out, qOut);
        assertEq(aBefore - alice.balance, qUsed);
        assertEq(platform.balance + creator.balance - feeRecv, qFee);
    }

    /// PROPERTY: quoteSell equals the executed sell.
    function testFuzz_QuoteSellEqualsActual(uint256 amt, uint256 dt, uint256 fracBps) public {
        amt = bound(amt, 1e6, 900 ether);
        dt = bound(dt, 0, 90);
        fracBps = bound(fracBps, 1, 10_000);
        uint256 got = _buy(alice, token, amt);
        uint256 sellAmt = got * fracBps / 10_000;
        if (sellAmt == 0) sellAmt = got;
        vm.warp(T0 + dt);
        (uint256 qOut, uint256 qFee,) = launchpad.quoteSell(token, sellAmt);
        uint256 aBefore = alice.balance;
        uint256 feeRecv = platform.balance + creator.balance;
        uint256 out = _sell(alice, token, sellAmt);
        assertEq(out, qOut);
        assertEq(alice.balance - aBefore, qOut);
        assertEq(platform.balance + creator.balance - feeRecv, qFee);
    }

    /// PROPERTY: for a rejecting creator, the quoted fee is split exactly into platform payout + accrued creator fee,
    /// and claiming pays out exactly the accrued amount.
    function testFuzz_RejectingCreatorFeeSplitConserved(uint256 amt, uint256 dt, bool sellBack) public {
        amt = bound(amt, 1e6, 900 ether);
        dt = bound(dt, 0, 90);
        Rejector rej = new Rejector();
        address t = rej.create{value: CREATION_FEE}(launchpad, "R", "R");
        vm.warp(T0 + dt);
        (, uint256 qFee,,,) = launchpad.quoteBuy(t, amt);
        uint256 pBefore = platform.balance;
        uint256 got = _buy(alice, t, amt);
        uint256 totalFee = qFee;
        assertEq(platform.balance - pBefore + launchpad.pendingCreatorFees(address(rej)), qFee, "buy fee conserved");
        if (sellBack) {
            (, uint256 sFee,) = launchpad.quoteSell(t, got);
            _sell(alice, t, got);
            totalFee += sFee;
        }
        uint256 pending = launchpad.pendingCreatorFees(address(rej));
        assertEq(platform.balance - pBefore + pending, totalFee, "all fees accounted for");
        assertGe(address(launchpad).balance, launchpad.getTokenInfo(t).realQms + pending, "solvent incl. pending");
        address payable sink = payable(makeAddr("sink"));
        if (pending > 0) {
            rej.claim(launchpad, sink);
            assertEq(sink.balance, pending);
            assertEq(launchpad.pendingCreatorFees(address(rej)), 0);
        }
    }

    /// PROPERTY: fee schedule is non-increasing and bounded in [100, 1000].
    function testFuzz_FeeScheduleMonotonic(uint256 t1, uint256 t2) public view {
        t1 = bound(t1, 0, 10_000);
        t2 = bound(t2, t1, 10_000);
        uint256 f1 = launchpad.feeBpsAt(T0, T0 + t1);
        uint256 f2 = launchpad.feeBpsAt(T0, T0 + t2);
        assertGe(f1, f2);
        assertLe(f1, 1000);
        assertGe(f2, 100);
        assertEq(f1, _feeBps(t1));
    }
}

/// @dev Bounded action surface for the invariant fuzzer.
contract QMSLaunchpadHandler is Test {
    QMSLaunchpad public immutable lp;
    address[] public tokens;
    address[] public actors;
    uint256 public buys;
    uint256 public sells;
    uint256 public graduations;
    uint256 public claims;
    Rejector public immutable rej;
    GasBurner public immutable gb;
    address payable public immutable sink;
    PlatformRecipient public immutable pr;
    address payable public immutable platformSink;
    /// Platform shares (30% of every fee) of successful trades, counted independently of the contract's accounting.
    uint256 public ghostPlatformShare;
    uint256 public platformClaims;
    uint256 public platformBaseline;

    constructor(QMSLaunchpad lp_, address[] memory tokens_, Rejector rej_, GasBurner gb_, PlatformRecipient pr_) {
        lp = lp_;
        tokens = tokens_;
        rej = rej_;
        gb = gb_;
        pr = pr_;
        platformBaseline = address(pr_).balance;
        sink = payable(makeAddr("handlerSink"));
        platformSink = payable(makeAddr("handlerPlatformSink"));
        for (uint256 i; i < 3; i++) {
            address a = makeAddr(string.concat("actor", vm.toString(i)));
            vm.deal(a, 10_000_000 ether);
            actors.push(a);
        }
    }

    function buy(uint256 tSeed, uint256 aSeed, uint256 amt) external {
        address t = tokens[tSeed % tokens.length];
        address a = actors[aSeed % actors.length];
        amt = bound(amt, 1e6, amt % 3 == 0 ? 600 ether : 5 ether);
        (, uint256 qFee,,,) = lp.quoteBuy(t, amt);
        vm.prank(a);
        try lp.buy{value: amt}(t, 0) {
            ghostPlatformShare += qFee - qFee * lp.CREATOR_FEE_SHARE_BPS() / lp.BPS();
            buys++;
            if (lp.getTokenInfo(t).graduated) graduations++;
        } catch {}
    }

    function sell(uint256 tSeed, uint256 aSeed, uint256 fracBps) external {
        address t = tokens[tSeed % tokens.length];
        address a = actors[aSeed % actors.length];
        uint256 bal = IERC20(t).balanceOf(a);
        if (bal == 0) return;
        uint256 amt = bal * bound(fracBps, 1, 10_000) / 10_000;
        if (amt == 0) amt = bal;
        (, uint256 qFee,) = lp.quoteSell(t, amt);
        vm.startPrank(a);
        IERC20(t).approve(address(lp), amt);
        try lp.sell(t, amt, 0) {
            ghostPlatformShare += qFee - qFee * lp.CREATOR_FEE_SHARE_BPS() / lp.BPS();
            sells++;
        } catch {}
        vm.stopPrank();
    }

    /// Rejecting / gas-burning creators claim their accrued fees to a plain EOA sink.
    function claim(uint256 who) external {
        if (who % 2 == 0) {
            try rej.claim(lp, sink) {
                claims++;
            } catch {}
        } else {
            try gb.claim(lp, sink) {
                claims++;
            } catch {}
        }
    }

    /// Flip the platform recipient between accepting (0), rejecting (1) and gas-burning (2).
    function setPlatformMode(uint256 m) external {
        pr.setMode(PlatformRecipient.Mode(m % 3));
    }

    /// The platform recipient claims whatever accrued to a plain EOA sink.
    function claimPlatform() external {
        try pr.claim(lp, platformSink) {
            platformClaims++;
        } catch {}
    }

    function warp(uint256 dt) external {
        vm.warp(block.timestamp + bound(dt, 0, 25));
    }

    function tokenCount() external view returns (uint256) {
        return tokens.length;
    }
}

contract QMSLaunchpadInvariantTest is QMSLaunchpadTestBase {
    QMSLaunchpadHandler internal handler;
    address[] internal toks;
    Rejector internal rej;
    GasBurner internal gb;
    PlatformRecipient internal pr;

    function setUp() public override {
        super.setUp();
        // The platform recipient is a switchable contract so platform fees can accrue.
        pr = new PlatformRecipient();
        launchpad = new QMSLaunchpad(address(pr), address(router));
        rej = new Rejector();
        gb = new GasBurner();
        // Tokens snapshot different targets: 1000 (default), 10 QMS + 1 wei (not divisible by 3), 300, 1.
        toks.push(_create());
        launchpad.setLaunchParams(10 ether + 1, CREATION_FEE);
        toks.push(_create());
        launchpad.setLaunchParams(300 ether, CREATION_FEE);
        toks.push(rej.create{value: CREATION_FEE}(launchpad, "R", "R")); // creator rejects -> fees accrue
        launchpad.setLaunchParams(1 ether, CREATION_FEE);
        toks.push(gb.create{value: CREATION_FEE}(launchpad, "G", "G")); // creator burns gas -> fees accrue
        handler = new QMSLaunchpadHandler(launchpad, toks, rej, gb, pr);
        targetContract(address(handler));
    }

    function _sumPending() internal view returns (uint256) {
        return launchpad.pendingCreatorFees(creator) + launchpad.pendingCreatorFees(address(rej))
            + launchpad.pendingCreatorFees(address(gb));
    }

    /// realQms == virtualQms - initVirtualQms while the curve is live (graduation zeroes realQms by design).
    function invariant_RealQmsEqualsVirtualMinusInit() public view {
        for (uint256 i; i < toks.length; i++) {
            QMSLaunchpad.TokenInfo memory t = launchpad.getTokenInfo(toks[i]);
            if (!t.graduated) {
                assertEq(t.realQms, t.virtualQms - t.initVirtualQms, "realQms != virtualQms - initVirtualQms");
            } else {
                assertEq(t.realQms, 0);
            }
        }
    }

    /// balance covers realQms of every token PLUS all pending creator AND platform fees.
    function invariant_ContractBalanceCoversRealReservesPlusPendingFees() public view {
        uint256 sum;
        for (uint256 i; i < toks.length; i++) {
            sum += launchpad.getTokenInfo(toks[i]).realQms;
        }
        assertGe(address(launchpad).balance, sum + _sumPending() + launchpad.pendingPlatformFees(), "insolvent");
    }

    /// Stronger: no QMS is stranded or created — balance is exactly reserves + pending creator fees + pending platform fees.
    function invariant_BalanceExactlyReservesPlusPending() public view {
        uint256 sum;
        for (uint256 i; i < toks.length; i++) {
            sum += launchpad.getTokenInfo(toks[i]).realQms;
        }
        assertEq(address(launchpad).balance, sum + _sumPending() + launchpad.pendingPlatformFees(), "accounting drift");
    }

    /// Every platform share is either paid to the recipient, accrued in pendingPlatformFees, or claimed — never lost.
    function invariant_PlatformSharesConserved() public view {
        assertEq(
            address(pr).balance + launchpad.pendingPlatformFees() + handler.platformSink().balance,
            handler.platformBaseline() + handler.ghostPlatformShare(),
            "platform shares leaked"
        );
    }

    /// A working EOA creator never accrues pending fees.
    function invariant_WorkingCreatorNeverAccrues() public view {
        assertEq(launchpad.pendingCreatorFees(creator), 0);
    }

    function invariant_ConstantProductAndTokenConservation() public view {
        for (uint256 i; i < toks.length; i++) {
            QMSLaunchpad.TokenInfo memory t = launchpad.getTokenInfo(toks[i]);
            if (t.graduated) continue;
            assertEq(t.initVirtualQms, t.graduationTargetAtCreate / 3, "init virtual snapshot");
            assertGe(t.virtualQms * t.virtualTokens, t.initVirtualQms * VT0, "k shrank");
            assertEq(
                IERC20(toks[i]).balanceOf(address(launchpad)),
                SUPPLY - (CURVE - t.curveTokensRemaining),
                "token conservation"
            );
            assertLe(t.realQms, t.graduationTargetAtCreate, "real reserves above snapshotted target");
        }
    }
}
