// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {DexV2TestBase} from "./DexV2.Base.t.sol";
import {QMSPairV2} from "../QMSPairV2.sol";
import {QMSRouterV2} from "../QMSRouterV2.sol";
import {QMSLaunchpadV2, LaunchpadTokenV2} from "../QMSLaunchpadV2.sol";
import {QMSLPVault} from "../QMSLPVault.sol";

/// @dev Router wrapper with switchable failure modes that forwards to the real router otherwise.
contract ToggleRouter {
    address public immutable factory;
    address public immutable WETH;
    QMSRouterV2 public immutable real;
    bool public fail;
    bool public burn;

    constructor(QMSRouterV2 real_, address factory_, address weth_) {
        real = real_;
        factory = factory_;
        WETH = weth_;
    }

    function setFail(bool v) external {
        fail = v;
    }

    function setBurn(bool v) external {
        burn = v;
    }

    function addLiquidityETH(address token, uint256 amt, uint256 aMin, uint256 eMin, address to, uint256 deadline)
        external
        payable
        returns (uint256 a, uint256 e, uint256 l)
    {
        if (burn) {
            while (true) {}
        }
        require(!fail, "ROUTER_DOWN");
        IERC20(token).transferFrom(msg.sender, address(this), amt);
        IERC20(token).approve(address(real), amt);
        (a, e, l) = real.addLiquidityETH{value: msg.value}(token, amt, aMin, eMin, to, deadline);
        if (address(this).balance > 0) {
            (bool ok,) = msg.sender.call{value: address(this).balance}("");
            require(ok, "REFUND");
        }
    }

    receive() external payable {}
}

/// @dev Fake factory that forwards to a real one but reports a wrong pairCodeHash.
contract BadHashFactory {
    QMSFactoryLike public immutable real;

    constructor(address real_) {
        real = QMSFactoryLike(real_);
    }

    function pairCodeHash() external pure returns (bytes32) {
        return bytes32(uint256(1));
    }

    function getPair(address a, address b) external view returns (address) {
        return real.getPair(a, b);
    }

    function createPair(address a, address b) external returns (address) {
        return real.createPair(a, b);
    }
}

interface QMSFactoryLike {
    function getPair(address a, address b) external view returns (address);
    function createPair(address a, address b) external returns (address);
}

/// @dev Switchable fee/creation-fee recipient. Reenter mode records whether every re-entry into the launchpad failed.
contract V2Sink {
    enum Mode {
        Accept,
        Reject,
        Burn,
        Reenter
    }

    Mode public mode;
    address public token;
    bool public reentered;
    bool public claimPlatformOk;
    bool public claimCreatorOk;
    bool public buyOk;
    bool public sellOk;
    bool public createOk;
    bool public graduateOk;
    uint256 public pendingSeen;

    function setMode(Mode m) external {
        mode = m;
    }

    function setToken(address t) external {
        token = t;
    }

    function claimPlatform(QMSLaunchpadV2 lp, address payable to) external {
        lp.claimPlatformFees(to);
    }

    function claimCreator(QMSLaunchpadV2 lp, address payable to) external {
        lp.claimCreatorFees(to);
    }

    receive() external payable {
        Mode m = mode;
        if (m == Mode.Accept) return;
        if (m == Mode.Reject) revert("NO_QMS");
        if (m == Mode.Burn) {
            while (true) {}
        }
        QMSLaunchpadV2 lp = QMSLaunchpadV2(payable(msg.sender));
        reentered = true;
        pendingSeen = lp.pendingPlatformFees();
        bool ok;
        (ok,) = msg.sender.call(abi.encodeCall(QMSLaunchpadV2.claimPlatformFees, (payable(address(this)))));
        claimPlatformOk = ok;
        (ok,) = msg.sender.call(abi.encodeCall(QMSLaunchpadV2.claimCreatorFees, (payable(address(this)))));
        claimCreatorOk = ok;
        (ok,) = msg.sender.call{value: 0.01 ether}(abi.encodeCall(QMSLaunchpadV2.buy, (token, 0)));
        buyOk = ok;
        (ok,) = msg.sender.call(abi.encodeCall(QMSLaunchpadV2.sell, (token, 1, 0)));
        sellOk = ok;
        (ok,) = msg.sender.call{value: lp.creationFee()}(abi.encodeCall(QMSLaunchpadV2.createToken, ("X", "X")));
        createOk = ok;
        (ok,) = msg.sender.call(abi.encodeCall(QMSLaunchpadV2.graduate, (token)));
        graduateOk = ok;
    }
}

/// @dev Creator/buyer actor. `reject`: revert on receive; `burn`: burn all gas on receive.
contract V2Actor {
    bool public reject = true;
    bool public burn;

    function setReject(bool v) external {
        reject = v;
    }

    function setBurn(bool v) external {
        burn = v;
    }

    function create(QMSLaunchpadV2 lp) external payable returns (address) {
        return lp.createToken{value: msg.value}("Act", "ACT");
    }

    function buy(QMSLaunchpadV2 lp, address token) external payable returns (uint256) {
        return lp.buy{value: msg.value}(token, 0);
    }

    function claim(QMSLaunchpadV2 lp, address payable to) external {
        lp.claimCreatorFees(to);
    }

    receive() external payable {
        if (burn) {
            while (true) {}
        }
        if (reject) revert("NO_QMS");
    }
}

/// @dev Creator whose receive() (while claiming) tries to re-enter claim and buy.
contract V2ReentrantCreator {
    QMSLaunchpadV2 public lp;
    bool public reject = true;
    bool public reentered;
    bool public reentryClaimOk;
    bool public reentryBuyOk;
    address public token;

    constructor(QMSLaunchpadV2 lp_) {
        lp = lp_;
    }

    function setReject(bool v) external {
        reject = v;
    }

    function create() external payable returns (address) {
        token = lp.createToken{value: msg.value}("Re", "RE");
        return token;
    }

    function claimTo(address payable to) external {
        lp.claimCreatorFees(to);
    }

    receive() external payable {
        if (reject) revert("NO_QMS");
        reentered = true;
        (bool ok,) = address(lp).call(abi.encodeCall(QMSLaunchpadV2.claimCreatorFees, (payable(address(this)))));
        reentryClaimOk = ok;
        (ok,) = address(lp).call{value: 0.01 ether}(abi.encodeCall(QMSLaunchpadV2.buy, (token, 0)));
        reentryBuyOk = ok;
    }
}

abstract contract LaunchpadV2Base is DexV2TestBase {
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;
    uint256 internal constant CURVE = 800_000_000 ether;
    uint256 internal constant LP_SUPPLY = 200_000_000 ether;
    uint256 internal constant GRAD = 1000 ether;
    uint256 internal constant CREATION_FEE = 0.1 ether;
    uint256 internal constant VT0 = 1_066_666_666_666666666666666667;
    uint256 internal constant MIN_LIQ = 1000;

    QMSLaunchpadV2 internal lpad;
    QMSLPVault internal vault;
    address internal platform = makeAddr("platform");
    address internal creator = makeAddr("creator");
    address internal attacker = makeAddr("attacker");

    function setUp() public virtual override {
        super.setUp();
        vault = new QMSLPVault();
        lpad = new QMSLaunchpadV2(platform, address(router), address(factory), WQMS, address(vault));
        vm.deal(creator, 100 ether);
        vm.deal(attacker, 100_000_000 ether);
    }

    // ───────── actions ─────────

    function _create() internal returns (address token) {
        return _createOn(lpad, creator);
    }

    function _createOn(QMSLaunchpadV2 l, address who) internal returns (address token) {
        uint256 fee = l.creationFee(); // read BEFORE the prank (a view call would consume it)
        vm.prank(who);
        token = l.createToken{value: fee}("Moon", "MOON");
    }

    function _buy(address who, address token, uint256 qmsIn) internal returns (uint256 out) {
        vm.prank(who);
        out = lpad.buy{value: qmsIn}(token, 0);
    }

    function _sell(address who, address token, uint256 amt) internal returns (uint256 out) {
        vm.startPrank(who);
        IERC20(token).approve(address(lpad), amt);
        out = lpad.sell(token, amt, 0);
        vm.stopPrank();
    }

    function _target(address token) internal view returns (uint256) {
        return lpad.getTokenInfo(token).graduationTargetAtCreate;
    }

    /// @dev alice buys 2x target: the final buy graduates the curve and refunds the excess.
    function _graduateViaBuy(address token) internal {
        _buy(alice, token, 2 * _target(token));
    }

    function _createPairAsAttacker(address token) internal returns (address pair) {
        vm.prank(attacker);
        pair = factory.createPair(token, WQMS);
    }

    function _donate(address pairAddr, uint256 amount, bool doSync) internal {
        vm.startPrank(attacker);
        wqms.deposit{value: amount}();
        wqms.transfer(pairAddr, amount);
        if (doSync) QMSPairV2(pairAddr).sync();
        vm.stopPrank();
    }

    // ───────── independent expectations ─────────

    function _feeBps(uint256 elapsed) internal pure returns (uint256) {
        if (elapsed >= 60) return 100;
        return 1000 - elapsed * 15;
    }

    function _ceilDiv(uint256 a, uint256 b) internal pure returns (uint256) {
        return (a + b - 1) / b;
    }

    function _expBuy(address token, uint256 qmsIn, uint256 feeBps)
        internal
        view
        returns (uint256 tokensOut, uint256 fee, uint256 net)
    {
        QMSLaunchpadV2.TokenInfo memory i = lpad.getTokenInfo(token);
        fee = qmsIn * feeBps / 10_000;
        net = qmsIn - fee;
        tokensOut = i.virtualTokens - _ceilDiv(i.initVirtualQms * VT0, i.virtualQms + net);
    }

    function _expSell(address token, uint256 amt, uint256 feeBps)
        internal
        view
        returns (uint256 qmsOut, uint256 fee, uint256 gross)
    {
        QMSLaunchpadV2.TokenInfo memory i = lpad.getTokenInfo(token);
        uint256 newY = i.virtualTokens + amt;
        uint256 newX = _ceilDiv(i.initVirtualQms * VT0, newY);
        gross = i.virtualQms - newX;
        fee = gross * feeBps / 10_000;
        qmsOut = gross - fee;
    }

    function _split(uint256 fee) internal pure returns (uint256 creatorShare, uint256 platformShare) {
        creatorShare = fee * 7000 / 10_000;
        platformShare = fee - creatorShare;
    }

    /// @dev pool price (WQMS per token, 1e36 scaled) of the pair of `token`.
    function _poolPrice(address token) internal view returns (uint256) {
        (uint256 rT, uint256 rW) = _res(token, WQMS);
        return Math.mulDiv(rW, 1e36, rT);
    }

    function _curvePrice(address token) internal view returns (uint256) {
        QMSLaunchpadV2.TokenInfo memory i = lpad.getTokenInfo(token);
        return Math.mulDiv(i.virtualQms, 1e36, i.virtualTokens);
    }

    /// @dev Common post-graduation assertions: pair address, LP custody, nothing stranded.
    function _assertGraduatedCommon(address token) internal view returns (QMSPairV2 pair) {
        QMSLaunchpadV2.TokenInfo memory info = lpad.getTokenInfo(token);
        pair = _pair(token, WQMS);
        assertTrue(info.graduated, "graduated");
        assertEq(address(pair), lpad.predictPair(token), "pair == predicted");
        assertEq(info.pair, address(pair), "info.pair");
        assertEq(info.realQms, 0);
        assertEq(info.curveTokensRemaining, 0);
        assertTrue(LaunchpadTokenV2(token).tradingEnabled());
        assertEq(pair.balanceOf(address(0)), MIN_LIQ, "min liquidity locked");
        assertEq(pair.balanceOf(address(vault)), pair.totalSupply() - MIN_LIQ, "all LP in vault");
        assertEq(vault.lockedBalance(address(pair)), pair.totalSupply() - MIN_LIQ, "vault locked");
        assertEq(pair.balanceOf(address(lpad)), 0);
        assertEq(pair.balanceOf(DEAD), 0);
        assertEq(IERC20(token).balanceOf(address(lpad)), 0, "no token stranded");
        assertEq(IERC20(token).allowance(address(lpad), address(router)), 0);
        assertEq(wqms.balanceOf(address(lpad)), 0);
        assertEq(wqms.balanceOf(address(router)), 0);
        assertEq(address(router).balance, 0);
    }
}
