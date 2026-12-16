// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {QMSLaunchpad, LaunchpadToken} from "../QMSLaunchpad.sol";

// ───────────────────────── Mock UniswapV2-style infrastructure ─────────────────────────

contract MockWETH {
    string public constant name = "Wrapped QMS";
    mapping(address => uint256) public balanceOf;

    function deposit() external payable {
        balanceOf[msg.sender] += msg.value;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }
}

contract MockPair {
    address public token0;
    address public token1;
    uint112 public reserve0;
    uint112 public reserve1;
    mapping(address => uint256) public lp;
    uint256 public totalLp;
    uint256 public constant MINIMUM_LIQUIDITY = 1000;

    event Mint(address indexed to, uint256 liquidity);

    constructor(address a, address b) {
        token0 = a;
        token1 = b;
    }

    receive() external payable {}

    function getReserves() external view returns (uint112, uint112, uint32) {
        return (reserve0, reserve1, 0);
    }

    /// @dev UniswapV2 semantics: reserves := current token balances.
    function sync() external {
        reserve0 = uint112(IERC20(token0).balanceOf(address(this)));
        reserve1 = uint112(IERC20(token1).balanceOf(address(this)));
    }

    /// @dev UniswapV2-style mint: liquidity from balance deltas over stored reserves.
    function mint(address to) external returns (uint256 liquidity) {
        uint256 b0 = IERC20(token0).balanceOf(address(this));
        uint256 b1 = IERC20(token1).balanceOf(address(this));
        uint256 a0 = b0 - reserve0;
        uint256 a1 = b1 - reserve1;
        if (totalLp == 0) {
            liquidity = Math.sqrt(a0 * a1);
            require(liquidity > MINIMUM_LIQUIDITY, "INSUFFICIENT_LIQUIDITY_MINTED");
            liquidity -= MINIMUM_LIQUIDITY;
            lp[address(0)] += MINIMUM_LIQUIDITY;
            totalLp += MINIMUM_LIQUIDITY;
        } else {
            liquidity = Math.min(a0 * totalLp / reserve0, a1 * totalLp / reserve1);
        }
        require(liquidity > 0, "INSUFFICIENT_LIQUIDITY_MINTED");
        lp[to] += liquidity;
        totalLp += liquidity;
        reserve0 = uint112(b0);
        reserve1 = uint112(b1);
        emit Mint(to, liquidity);
    }

    function mintLp(address to, uint256 liquidity) external {
        lp[to] += liquidity;
        totalLp += liquidity;
        emit Mint(to, liquidity);
    }
}

contract MockFactory {
    mapping(address => mapping(address => address)) public getPair;
    address[] public allPairs;
    uint256 public createPairCalls;

    function allPairsLength() external view returns (uint256) {
        return allPairs.length;
    }

    function createPair(address a, address b) external returns (address pair) {
        require(getPair[a][b] == address(0), "PAIR_EXISTS");
        createPairCalls++;
        pair = address(new MockPair(a, b));
        getPair[a][b] = pair;
        getPair[b][a] = pair;
        allPairs.push(pair);
    }
}

contract MockRouter {
    address public immutable factory;
    address public immutable WETH;

    bool public shouldRevert;
    bool public burnGas;
    uint256 public calls;
    address public lastToken;
    uint256 public lastTokenAmount;
    uint256 public lastEthAmount;
    address public lastTo;
    uint256 public lastLiquidity;

    constructor(address factory_, address weth_) {
        factory = factory_;
        WETH = weth_;
    }

    function setShouldRevert(bool v) external {
        shouldRevert = v;
    }

    function setBurnGas(bool v) external {
        burnGas = v;
    }

    function addLiquidityETH(
        address token,
        uint256 amountTokenDesired,
        uint256 amountTokenMin,
        uint256 amountETHMin,
        address to,
        uint256 deadline
    ) external payable returns (uint256 amountToken, uint256 amountETH, uint256 liquidity) {
        if (burnGas) {
            while (true) {}
        }
        require(!shouldRevert, "ROUTER_DOWN");
        require(deadline >= block.timestamp, "EXPIRED");
        address pair = MockFactory(factory).getPair(token, WETH);
        require(pair != address(0), "NO_PAIR");
        {
            // UniswapV2Library.quote: a one-sided (poisoned) pair has no usable price.
            (uint112 r0, uint112 r1,) = MockPair(payable(pair)).getReserves();
            (uint256 rToken, uint256 rEth) =
                MockPair(payable(pair)).token0() == token ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
            if (rToken != 0 || rEth != 0) require(rToken > 0 && rEth > 0, "INSUFFICIENT_LIQUIDITY");
        }
        amountToken = amountTokenDesired;
        amountETH = msg.value;
        require(amountToken >= amountTokenMin, "INSUFFICIENT_TOKEN_AMOUNT");
        require(amountETH >= amountETHMin, "INSUFFICIENT_ETH_AMOUNT");
        // Pull tokens straight from the caller into the pair (requires allowance).
        require(IERC20(token).transferFrom(msg.sender, pair, amountToken), "TRANSFER_FROM_FAILED");
        (bool ok,) = pair.call{value: amountETH}("");
        require(ok, "ETH_TO_PAIR_FAILED");
        liquidity = Math.sqrt(amountToken * amountETH);
        MockPair(payable(pair)).mintLp(to, liquidity);
        calls++;
        lastToken = token;
        lastTokenAmount = amountToken;
        lastEthAmount = amountETH;
        lastTo = to;
        lastLiquidity = liquidity;
    }
}

/// @dev Actor that can create/buy but always rejects native currency sent to it.
contract Rejector {
    receive() external payable {
        revert("NO_ETH");
    }

    function create(QMSLaunchpad lp, string calldata n, string calldata s) external payable returns (address) {
        return lp.createToken{value: msg.value}(n, s);
    }

    function buy(QMSLaunchpad lp, address token) external payable returns (uint256) {
        return lp.buy{value: msg.value}(token, 0);
    }

    function claim(QMSLaunchpad lp, address payable recipient) external {
        lp.claimCreatorFees(recipient);
    }
}

/// @dev Creator that burns all forwarded gas when paid.
contract GasBurner {
    receive() external payable {
        while (true) {}
    }

    function create(QMSLaunchpad lp, string calldata n, string calldata s) external payable returns (address) {
        return lp.createToken{value: msg.value}(n, s);
    }

    function claim(QMSLaunchpad lp, address payable recipient) external {
        lp.claimCreatorFees(recipient);
    }
}

/// @dev Creator that rejects fee payments until `reject` is cleared; when paid by a claim it tries to re-enter.
contract ReentrantCreator {
    QMSLaunchpad public lp;
    bool public reject = true;
    bool public bubble;
    bool public reentered;
    bool public reentrySucceeded;
    bytes public reentryRevert;
    bool public buyReentrySucceeded;

    constructor(QMSLaunchpad lp_) {
        lp = lp_;
    }

    function setReject(bool v) external {
        reject = v;
    }

    function setBubble(bool v) external {
        bubble = v;
    }

    address public token;

    function create() external payable returns (address) {
        token = lp.createToken{value: msg.value}("Re", "RE");
        return token;
    }

    function claimTo(address payable recipient) external {
        lp.claimCreatorFees(recipient);
    }

    receive() external payable {
        if (reject) revert("NO_ETH");
        reentered = true;
        (bool ok, bytes memory ret) =
            address(lp).call(abi.encodeCall(QMSLaunchpad.claimCreatorFees, (payable(address(this)))));
        reentrySucceeded = ok;
        reentryRevert = ret;
        // A buy would succeed with the 0.07 just received were the guard absent.
        (bool ok2,) = address(lp).call{value: 0.01 ether}(abi.encodeCall(QMSLaunchpad.buy, (token, 0)));
        buyReentrySucceeded = ok2;
        if (bubble && !ok) revert("REENTRY_BLOCKED");
    }
}

// ───────────────────────── Shared base ─────────────────────────

abstract contract QMSLaunchpadTestBase is Test {
    uint256 internal constant T0 = 1_000_000;
    uint256 internal constant CREATION_FEE = 0.1 ether;
    uint256 internal constant SUPPLY = 1_000_000_000 ether;
    uint256 internal constant CURVE = 800_000_000 ether;
    uint256 internal constant LP_SUPPLY = 200_000_000 ether;
    uint256 internal constant GRAD = 1000 ether;
    uint256 internal constant INIT = GRAD / 3;
    uint256 internal constant VT0 = 1_066_666_666_666666666666666667;
    uint256 internal constant K = INIT * VT0;
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;

    QMSLaunchpad internal launchpad;
    MockWETH internal weth;
    MockFactory internal factory;
    MockRouter internal router;

    address internal platform = makeAddr("platform");
    address internal creator = makeAddr("creator");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function setUp() public virtual {
        vm.warp(T0);
        weth = new MockWETH();
        factory = new MockFactory();
        router = new MockRouter(address(factory), address(weth));
        launchpad = new QMSLaunchpad(platform, address(router));
        vm.deal(creator, 100 ether);
        vm.deal(alice, 10_000_000 ether);
        vm.deal(bob, 10_000_000 ether);
    }

    function _create() internal returns (address token) {
        vm.prank(creator);
        token = launchpad.createToken{value: CREATION_FEE}("Moon", "MOON");
    }

    function _buy(address who, address token, uint256 qmsIn) internal returns (uint256 out) {
        vm.prank(who);
        out = launchpad.buy{value: qmsIn}(token, 0);
    }

    function _sell(address who, address token, uint256 amt) internal returns (uint256 out) {
        vm.startPrank(who);
        IERC20(token).approve(address(launchpad), amt);
        out = launchpad.sell(token, amt, 0);
        vm.stopPrank();
    }

    function _feeBps(uint256 elapsed) internal pure returns (uint256) {
        if (elapsed >= 60) return 100;
        return 1000 - elapsed * 15;
    }

    function _ceilDiv(uint256 a, uint256 b) internal pure returns (uint256) {
        return (a + b - 1) / b;
    }

    /// @dev Independent constant-product expectation for an uncapped buy of `qmsIn` gross.
    function _expBuy(address token, uint256 qmsIn, uint256 feeBps)
        internal
        view
        returns (uint256 tokensOut, uint256 fee, uint256 net)
    {
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        fee = qmsIn * feeBps / 10_000;
        net = qmsIn - fee;
        tokensOut = i.virtualTokens - _ceilDiv(K, i.virtualQms + net);
    }

    /// @dev Independent expectation for a sell of `amt` tokens.
    function _expSell(address token, uint256 amt, uint256 feeBps)
        internal
        view
        returns (uint256 qmsOut, uint256 fee, uint256 gross)
    {
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        gross = i.virtualQms - _ceilDiv(K, i.virtualTokens + amt);
        fee = gross * feeBps / 10_000;
        qmsOut = gross - fee;
    }

    /// @dev Drive a token to graduation with an oversized buy by `who` (router must be working).
    function _graduateViaBuy(address who, address token) internal {
        vm.prank(who);
        launchpad.buy{value: 2 * GRAD}(token, 0);
    }
}
