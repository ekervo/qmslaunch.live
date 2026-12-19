// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LaunchpadV2Base, V2Sink, V2Actor} from "./LaunchpadV2.Base.t.sol";
import {QMSLaunchpadV2, LaunchpadTokenV2} from "../QMSLaunchpadV2.sol";

/// @dev Bounded action surface for the invariant fuzzer. The platform recipient is a toggling sink and one creator
/// rejects native payments, so pending-fee accruals are exercised together with curve trades and graduations.
contract LaunchpadV2Handler is Test {
    QMSLaunchpadV2 public lp;
    V2Sink public sink;
    V2Actor public actor;
    address[] public tokens;
    uint256 public graduations;

    constructor(QMSLaunchpadV2 lp_, V2Sink sink_, V2Actor actor_) {
        lp = lp_;
        sink = sink_;
        actor = actor_;
        vm.deal(address(this), 1e12 ether);
        vm.deal(address(actor_), 1e6 ether);
    }

    receive() external payable {}

    function tokensLength() external view returns (uint256) {
        return tokens.length;
    }

    function create(bool byActor) external {
        if (tokens.length >= 12) return;
        address t;
        uint256 fee = lp.creationFee();
        if (byActor) t = actor.create{value: fee}(lp);
        else t = lp.createToken{value: fee}("H", "H");
        tokens.push(t);
    }

    function buy(uint256 idx, uint256 amt, uint256 dt) external {
        if (tokens.length == 0) return;
        address t = tokens[idx % tokens.length];
        if (lp.getTokenInfo(t).graduated) return;
        vm.warp(block.timestamp + bound(dt, 0, 40));
        amt = bound(amt, 1e9, 450 ether);
        lp.buy{value: amt}(t, 0);
        if (lp.getTokenInfo(t).graduated) ++graduations;
    }

    function sell(uint256 idx, uint256 frac) external {
        if (tokens.length == 0) return;
        address t = tokens[idx % tokens.length];
        uint256 bal = IERC20(t).balanceOf(address(this));
        if (bal == 0 || lp.getTokenInfo(t).graduated) return;
        uint256 amt = bound(frac, 1, bal);
        IERC20(t).approve(address(lp), amt);
        lp.sell(t, amt, 0);
    }

    function setSink(uint8 mode) external {
        sink.setMode(V2Sink.Mode(bound(mode, 0, 1))); // Accept or Reject
    }

    function claimPlatform() external {
        if (lp.pendingPlatformFees() == 0) return;
        sink.claimPlatform(lp, payable(address(this)));
    }

    function claimCreator() external {
        if (lp.pendingCreatorFees(address(actor)) == 0) return;
        actor.claim(lp, payable(address(this)));
    }

    function claimCreatorSelf() external {
        if (lp.pendingCreatorFees(address(this)) == 0) return;
        lp.claimCreatorFees(payable(address(this)));
    }
}

/// forge-config: default.invariant.runs = 100
/// forge-config: default.invariant.depth = 250
contract LaunchpadV2InvariantTest is LaunchpadV2Base {
    LaunchpadV2Handler internal handler;
    V2Sink internal sink;
    V2Actor internal actor;

    function setUp() public override {
        super.setUp();
        sink = new V2Sink();
        actor = new V2Actor();
        lpad = new QMSLaunchpadV2(address(sink), address(router), address(factory), WQMS, address(vault));
        handler = new LaunchpadV2Handler(lpad, sink, actor);
        targetContract(address(handler));
        bytes4[] memory sels = new bytes4[](8);
        sels[0] = LaunchpadV2Handler.create.selector;
        sels[1] = LaunchpadV2Handler.buy.selector;
        sels[2] = LaunchpadV2Handler.sell.selector;
        sels[3] = LaunchpadV2Handler.setSink.selector;
        sels[4] = LaunchpadV2Handler.claimPlatform.selector;
        sels[5] = LaunchpadV2Handler.claimCreator.selector;
        sels[6] = LaunchpadV2Handler.claimCreatorSelf.selector;
        sels[7] = LaunchpadV2Handler.buy.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: sels}));
    }

    function invariant_OpenCurveRealQmsEqualsVirtualMinusInit() public view {
        uint256 n = handler.tokensLength();
        for (uint256 i; i < n; ++i) {
            QMSLaunchpadV2.TokenInfo memory info = lpad.getTokenInfo(handler.tokens(i));
            if (!info.graduated) {
                assertEq(info.realQms, info.virtualQms - info.initVirtualQms, "real == virtual - init");
            }
        }
    }

    function invariant_BalanceEqualsRealPlusPendingFees() public view {
        uint256 n = handler.tokensLength();
        uint256 sum;
        for (uint256 i; i < n; ++i) {
            sum += lpad.getTokenInfo(handler.tokens(i)).realQms;
        }
        sum += lpad.pendingCreatorFees(address(handler)) + lpad.pendingCreatorFees(address(actor));
        sum += lpad.pendingPlatformFees();
        assertEq(address(lpad).balance, sum, "contract balance == real QMS + pending fees");
    }

    function invariant_TokenAndPairStateIsConsistent() public view {
        uint256 n = handler.tokensLength();
        for (uint256 i; i < n; ++i) {
            address t = handler.tokens(i);
            QMSLaunchpadV2.TokenInfo memory info = lpad.getTokenInfo(t);
            assertEq(info.pair, lpad.predictPair(t));
            if (!info.graduated) {
                assertEq(factory.getPair(t, WQMS), address(0), "no pair before graduation");
                assertEq(IERC20(t).balanceOf(address(lpad)), LP_SUPPLY + info.curveTokensRemaining, "curve tokens");
                assertFalse(LaunchpadTokenV2(t).tradingEnabled());
            } else {
                assertEq(factory.getPair(t, WQMS), info.pair);
                assertEq(IERC20(t).balanceOf(address(lpad)), 0);
                assertEq(IERC20(t).balanceOf(info.pair), LP_SUPPLY);
                assertEq(IERC20(info.pair).balanceOf(address(vault)), IERC20(info.pair).totalSupply() - MIN_LIQ);
                assertEq(info.realQms, 0);
            }
        }
    }

    function invariant_NoTokenEverEntersAnUngraduatedPair() public view {
        uint256 n = handler.tokensLength();
        for (uint256 i; i < n; ++i) {
            address t = handler.tokens(i);
            if (!lpad.getTokenInfo(t).graduated) {
                assertEq(IERC20(t).balanceOf(lpad.predictPair(t)), 0);
            }
        }
    }
}
