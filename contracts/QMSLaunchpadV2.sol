// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IQMSRouterV2, IQMSFactoryV2, IQMSPairV2, IWQMS} from "./IQMSDex.sol";

/// @notice Fixed-supply launch token whose (predicted) QMS DEX pair cannot receive tokens before graduation.
contract LaunchpadTokenV2 is ERC20 {
    error OnlyLaunchpad();
    error ZeroAddress();
    error PairAlreadyInitialized();
    error PairNotInitialized();
    error PairTradingDisabled();

    address public immutable launchpad;
    address public pair;
    bool public tradingEnabled;

    constructor(string memory name_, string memory symbol_, address launchpad_) ERC20(name_, symbol_) {
        if (launchpad_ == address(0)) revert ZeroAddress();
        launchpad = launchpad_;
        _mint(launchpad_, 1_000_000_000 ether);
    }

    modifier onlyLaunchpad() {
        if (msg.sender != launchpad) revert OnlyLaunchpad();
        _;
    }

    /// @notice Permanently records the protected QWAP pair.
    function initPair(address pair_) external onlyLaunchpad {
        if (pair != address(0)) revert PairAlreadyInitialized();
        if (pair_ == address(0)) revert ZeroAddress();
        pair = pair_;
    }

    /// @notice Unlocks transfers into the pair immediately before liquidity provisioning.
    function enableTrading() external onlyLaunchpad {
        if (pair == address(0)) revert PairNotInitialized();
        tradingEnabled = true;
    }

    function _update(address from, address to, uint256 value) internal override {
        if (pair != address(0) && to == pair && !tradingEnabled) revert PairTradingDisabled();
        super._update(from, to, value);
    }
}

/// @title QMSLaunchpadV2
/// @notice Permissionless QMS bonding curves with decaying fees. The DEX pair is created and funded only when a
/// curve graduates, at the final curve price, and the LP tokens are sent to a pre-configured vault.
/// @dev Native amounts are QMS wei. The owner sets defaults; existing curves retain their target.
/// Deployed beside the immutable V1 launchpad; V1 tokens are unaffected by this contract.
contract QMSLaunchpadV2 is ReentrancyGuard, Ownable2Step {
    using SafeERC20 for IERC20;

    uint256 public creationFee = 0.1 ether;
    uint256 public graduationTarget = 1000 ether;
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000 ether;
    uint256 public constant CURVE_SUPPLY = 800_000_000 ether;
    uint256 public constant LP_SUPPLY = 200_000_000 ether;
    uint256 public constant INITIAL_VIRTUAL_TOKENS = 1_066_666_666_666666666666666667;
    uint256 public constant BPS = 10_000;
    uint256 public constant START_FEE_BPS = 1000;
    uint256 public constant END_FEE_BPS = 100;
    uint256 public constant FEE_DECAY_BPS_PER_SEC = 15;
    uint256 public constant FEE_DECAY_SECONDS = 60;
    uint256 public constant CREATOR_FEE_SHARE_BPS = 7000;
    uint256 public constant PLATFORM_FEE_SHARE_BPS = 3000;
    // Covers CREATE2 pair creation (~2M gas) plus liquidity provisioning.
    uint256 public constant GRADUATION_MIN_GAS = 3_000_000;
    uint256 public constant MAX_METADATA_BYTES = 16_384;

    /// @notice The conventional burn address, accepted as an LP recipient besides contracts.
    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;

    // Bound a rejecting creator's gas consumption and retain gas after a failed router call.
    uint256 private constant CREATOR_PAYMENT_GAS = 50_000;
    uint256 private constant PLATFORM_PAYMENT_GAS = 50_000;
    uint256 private constant GRADUATION_GAS_RESERVE = 150_000;

    address public immutable platformFeeRecipient;
    IQMSRouterV2 public immutable qwapRouter;
    address public immutable factory;
    address public immutable wqms;
    /// @notice Recipient of all graduation LP tokens: a permanent vault/locker contract (or the burn address)
    /// chosen at deployment. A custom locker must itself be permanent; this contract cannot verify its release policy.
    address public immutable lpVault;
    bytes32 public immutable pairCodeHash;

    struct TokenInfo {
        address token;
        address creator;
        uint256 createdAt;
        string name;
        string symbol;
        uint256 virtualQms;
        uint256 virtualTokens;
        uint256 realQms;
        uint256 curveTokensRemaining;
        bool graduated;
        address pair;
        uint256 graduationTargetAtCreate;
        uint256 initVirtualQms;
        uint256 createdBlock;
        uint256 graduatedBlock;
    }

    struct BuyCalculation {
        uint256 tokensOut;
        uint256 feeQms;
        uint256 qmsUsed;
        uint256 refund;
        uint256 feeBps;
        uint256 netQms;
    }

    struct SellCalculation {
        uint256 qmsOut;
        uint256 feeQms;
        uint256 feeBps;
        uint256 grossQms;
        uint256 newX;
        uint256 newY;
    }

    mapping(address => TokenInfo) private _tokenInfo;
    address[] public allTokens;
    mapping(address => uint256) public pendingCreatorFees;
    uint256 public pendingPlatformFees;

    error ZeroAddress();
    error IncorrectCreationFee(uint256 provided, uint256 required);
    error InvalidGraduationTarget(uint256 provided);
    error InvalidCreationFee(uint256 provided);
    error InvalidNameLength();
    error InvalidSymbolLength();
    error MetadataTooLarge(uint256 length, uint256 max);
    error UnknownToken(address token);
    error AlreadyGraduated();
    error CurveClosed();
    error ZeroAmount();
    error ZeroTokensOut();
    error SlippageExceeded(uint256 actual, uint256 minimum);
    error TooManyTokens();
    error InsufficientCurveReserves();
    error QmsTransferFailed(address recipient);
    error RefundFailed();
    error NotEligibleForGraduation();
    error InsufficientGraduationGas();
    error OnlySelf();
    error OnlyRouter();
    error InvalidLiquidityResult();
    error NoPendingCreatorFees();
    error OnlyPlatformFeeRecipient();
    error NoPendingPlatformFees();
    error NotAContract(address account);
    error RouterMismatch();
    error PairAddressMismatch(address expected, address actual);
    /// @notice Unsynced third-party WQMS skimmed from the pair to the platform recipient at graduation.
    event DonationSkimmed(address indexed token, uint256 skimmedWqms);
    /// @notice Synced third-party WQMS found in the pair reserves at graduation. `donatedWqms` is the synced amount,
    /// `retainedQms` the curve QMS credited to pendingPlatformFees to offset it, `poolWqmsAfter` the real opening pool WQMS.
    event DonationNeutralized(address indexed token, uint256 donatedWqms, uint256 retainedQms, uint256 poolWqmsAfter);

    event TokenCreated(address indexed token, address indexed creator, string name, string symbol, uint256 createdAt);
    event TokenMetadata(address indexed token, address indexed creator, string metadata);
    event Trade(
        address indexed token,
        address indexed trader,
        bool isBuy,
        uint256 qmsAmount,
        uint256 tokenAmount,
        uint256 feeQms,
        uint256 feeBps,
        uint256 virtualQms,
        uint256 virtualTokens,
        uint256 realQms,
        uint256 timestamp
    );
    event Graduated(address indexed token, uint256 qmsLiquidity, uint256 lpTokens, address pair, address lpRecipient);
    event GraduationFailed(address indexed token);
    event CreatorFeeAccrued(address indexed creator, uint256 amount);
    event CreatorFeesClaimed(address indexed creator, address indexed recipient, uint256 amount);
    event PlatformFeeAccrued(uint256 amount);
    event PlatformFeesClaimed(address indexed recipient, uint256 amount);
    event LaunchParamsUpdated(uint256 graduationTarget, uint256 creationFee);

    constructor(address platformFeeRecipient_, address router_, address factory_, address wqms_, address lpVault_)
        Ownable(msg.sender)
    {
        if (
            platformFeeRecipient_ == address(0) || router_ == address(0) || factory_ == address(0)
                || wqms_ == address(0) || lpVault_ == address(0)
        ) revert ZeroAddress();
        if (router_.code.length == 0) revert NotAContract(router_);
        if (factory_.code.length == 0) revert NotAContract(factory_);
        if (wqms_.code.length == 0) revert NotAContract(wqms_);
        // A wallet (EOA) could withdraw the LP: only a contract or the burn address may receive it.
        if (lpVault_ != DEAD && lpVault_.code.length == 0) revert NotAContract(lpVault_);
        if (IQMSRouterV2(router_).factory() != factory_ || IQMSRouterV2(router_).WETH() != wqms_) {
            revert RouterMismatch();
        }
        bytes32 codeHash = IQMSFactoryV2(factory_).pairCodeHash();
        if (codeHash == bytes32(0)) revert ZeroAddress();
        platformFeeRecipient = platformFeeRecipient_;
        qwapRouter = IQMSRouterV2(router_);
        factory = factory_;
        wqms = wqms_;
        lpVault = lpVault_;
        pairCodeHash = codeHash;
    }

    /// @notice Updates the creation fee and target defaults without changing existing curves.
    /// @param _graduationTarget Target between 1 and 1,000,000 QMS, inclusive, in QMS wei.
    /// @param _creationFee Creation fee of at most 100 QMS, in QMS wei; zero is allowed.
    function setLaunchParams(uint256 _graduationTarget, uint256 _creationFee) external onlyOwner {
        if (_graduationTarget < 1 ether || _graduationTarget > 1_000_000 ether) {
            revert InvalidGraduationTarget(_graduationTarget);
        }
        if (_creationFee > 100 ether) revert InvalidCreationFee(_creationFee);
        graduationTarget = _graduationTarget;
        creationFee = _creationFee;
        emit LaunchParamsUpdated(graduationTarget, creationFee);
    }

    /// @notice Creates a fixed-supply token whose future DEX pair address is transfer-locked, at the current defaults.
    function createToken(string calldata name, string calldata symbol) external payable nonReentrant returns (address token) {
        return _createToken(name, symbol, "");
    }

    /// @notice Creates a token with optional creator-supplied metadata recorded only in event logs.
    function createTokenWithMetadata(string calldata name, string calldata symbol, string calldata metadata)
        external payable nonReentrant returns (address token)
    {
        return _createToken(name, symbol, metadata);
    }

    function _createToken(string calldata name, string calldata symbol, string memory metadata)
        internal returns (address token)
    {
        if (msg.value != creationFee) revert IncorrectCreationFee(msg.value, creationFee);
        if (bytes(name).length == 0 || bytes(name).length > 64) revert InvalidNameLength();
        if (bytes(symbol).length == 0 || bytes(symbol).length > 16) revert InvalidSymbolLength();
        uint256 metadataLength = bytes(metadata).length;
        if (metadataLength > MAX_METADATA_BYTES) revert MetadataTooLarge(metadataLength, MAX_METADATA_BYTES);

        // Snapshot before any external calls, including a possible owner/recipient callback.
        uint256 target = graduationTarget;
        uint256 initVirtualQms = target / 3;
        token = address(new LaunchpadTokenV2(name, symbol, address(this)));
        _pay(platformFeeRecipient, msg.value);
        // The pair is NOT created now: its CREATE2 address is predicted and transfer-locked until graduation.
        address pair = predictPair(token);
        LaunchpadTokenV2(token).initPair(pair);
        _tokenInfo[token] = TokenInfo({
            token: token,
            creator: msg.sender,
            createdAt: block.timestamp,
            name: name,
            symbol: symbol,
            virtualQms: initVirtualQms,
            virtualTokens: INITIAL_VIRTUAL_TOKENS,
            realQms: 0,
            curveTokensRemaining: CURVE_SUPPLY,
            graduated: false,
            pair: pair,
            graduationTargetAtCreate: target,
            initVirtualQms: initVirtualQms,
            createdBlock: block.number,
            graduatedBlock: 0
        });
        allTokens.push(token);
        emit TokenCreated(token, msg.sender, name, symbol, block.timestamp);
        if (metadataLength > 0) emit TokenMetadata(token, msg.sender, metadata);
    }

    /// @notice Purchases curve tokens, refunding native currency beyond the token's snapshotted target.
    function buy(address token, uint256 minTokensOut) external payable nonReentrant returns (uint256 tokensOut) {
        TokenInfo storage info = _requireOpen(token);
        if (msg.value == 0) revert ZeroAmount();
        BuyCalculation memory result = _calculateBuy(info, msg.value);
        tokensOut = result.tokensOut;
        if (tokensOut == 0) revert ZeroTokensOut();
        if (tokensOut < minTokensOut) revert SlippageExceeded(tokensOut, minTokensOut);

        info.virtualQms += result.netQms;
        info.virtualTokens -= tokensOut;
        info.realQms += result.netQms;
        info.curveTokensRemaining -= tokensOut;
        IERC20(token).safeTransfer(msg.sender, tokensOut);
        _distributeFee(info.creator, result.feeQms);
        _emitTrade(info, true, result.qmsUsed, tokensOut, result.feeQms, result.feeBps);

        if (_atTarget(info)) {
            if (gasleft() < GRADUATION_MIN_GAS) revert InsufficientGraduationGas();
            // Reserve gas even when the router exhausts all gas forwarded to it.
            try this.graduateFromBuy{gas: gasleft() - GRADUATION_GAS_RESERVE}(token) {} catch {
                emit GraduationFailed(token);
            }
        }
        // The buyer's refund is the final external interaction.
        if (result.refund != 0) {
            (bool success,) = payable(msg.sender).call{value: result.refund}("");
            if (!success) revert RefundFailed();
        }
    }

    /// @notice Sells previously purchased tokens; approval to this contract is required.
    function sell(address token, uint256 tokenAmount, uint256 minQmsOut) external nonReentrant returns (uint256 qmsOut) {
        TokenInfo storage info = _requireOpen(token);
        if (tokenAmount == 0) revert ZeroAmount();
        if (tokenAmount > CURVE_SUPPLY - info.curveTokensRemaining) revert TooManyTokens();
        SellCalculation memory result = _calculateSell(info, tokenAmount);
        if (result.grossQms > info.realQms) revert InsufficientCurveReserves();
        qmsOut = result.qmsOut;
        if (qmsOut < minQmsOut) revert SlippageExceeded(qmsOut, minQmsOut);

        info.virtualQms = result.newX;
        info.virtualTokens = result.newY;
        info.realQms -= result.grossQms;
        info.curveTokensRemaining += tokenAmount;
        IERC20(token).safeTransferFrom(msg.sender, address(this), tokenAmount);
        _pay(msg.sender, qmsOut);
        _distributeFee(info.creator, result.feeQms);
        _emitTrade(info, false, result.grossQms, tokenAmount, result.feeQms, result.feeBps);
    }

    /// @notice Claims the caller's accrued creator fees to a chosen recipient.
    function claimCreatorFees(address payable recipient) external nonReentrant {
        if (recipient == address(0)) revert ZeroAddress();
        uint256 amount = pendingCreatorFees[msg.sender];
        if (amount == 0) revert NoPendingCreatorFees();
        pendingCreatorFees[msg.sender] = 0;
        _pay(recipient, amount);
        emit CreatorFeesClaimed(msg.sender, recipient, amount);
    }

    /// @notice Claims accrued platform fees to a chosen recipient.
    function claimPlatformFees(address payable recipient) external nonReentrant {
        if (msg.sender != platformFeeRecipient) revert OnlyPlatformFeeRecipient();
        if (recipient == address(0)) revert ZeroAddress();
        uint256 amount = pendingPlatformFees;
        if (amount == 0) revert NoPendingPlatformFees();
        pendingPlatformFees = 0;
        _pay(recipient, amount);
        emit PlatformFeesClaimed(recipient, amount);
    }

    /// @notice Retries graduation after an unsuccessful automatic attempt.
    function graduate(address token) external nonReentrant {
        _graduate(token);
    }

    /// @dev Self-call boundary isolates router failures from the final purchase.
    function graduateFromBuy(address token) external {
        if (msg.sender != address(this)) revert OnlySelf();
        _graduate(token);
    }

    /// @dev This contract creates the pair only here, but anyone can permissionlessly create or donate to the
    /// predicted pair earlier; the token transfer lock (no token can enter before graduation) and the donation
    /// policy below contain that.
    ///
    /// Opening price: the pool is funded with the curve's `realQms` (== the token's graduation target `T`) against the
    /// 200M reserved tokens (plus rounding dust), i.e. the final curve price `T / 200M`.
    ///
    /// Donation policy (WQMS already in the pair can only be a third-party donation, never part of the raise):
    ///  - unsynced donation (balance above reserves): skimmed to `platformFeeRecipient` as WQMS;
    ///  - synced donation `D < T`: the same amount of curve QMS is retained and credited to `pendingPlatformFees`,
    ///    so the pool still opens with exactly `T` WQMS (price == final curve price);
    ///  - synced donation `D >= T`: the pair's reserves cannot be reduced without LP tokens, so the retained amount is
    ///    capped at `T - 1` (at least 1 wei must be added for the first mint); the pool then opens with `D + 1` WQMS,
    ///    i.e. a HIGHER price than the curve's. Such a donation costs the donor at least the whole raise, never makes
    ///    the token cheaper, and cannot block graduation. `DonationNeutralized` reports the real opening balance.
    /// For one-sided WQMS reserves the router's quote would revert, so the pair is minted directly.
    function _graduate(address token) internal {
        TokenInfo storage info = _requireToken(token);
        if (info.graduated) revert AlreadyGraduated();
        if (!_atTarget(info)) revert NotEligibleForGraduation();
        info.graduated = true;
        info.graduatedBlock = block.number;
        uint256 lpTokens = LP_SUPPLY + info.curveTokensRemaining;
        uint256 qmsLiquidity = info.realQms;
        info.curveTokensRemaining = 0;
        info.realQms = 0;

        address pair = IQMSFactoryV2(factory).getPair(token, wqms);
        if (pair == address(0)) pair = IQMSFactoryV2(factory).createPair(token, wqms);
        if (pair != info.pair) revert PairAddressMismatch(info.pair, pair);

        // WQMS already held by a not-yet-launched pair can only be a third-party donation: neutralise it so the
        // pool opens at exactly the final curve price (target QMS / 200M tokens). Unsynced donations are skimmed to
        // the platform recipient; synced ones stay in the pair and are offset by retaining the same amount of curve
        // QMS (credited to platform fees), always leaving at least 1 wei to add so the first mint can succeed.
        uint256 qmsToAdd = qmsLiquidity;
        bool poisoned;
        {
            (uint112 reserve0, uint112 reserve1,) = IQMSPairV2(pair).getReserves();
            bool tokenIsToken0 = IQMSPairV2(pair).token0() == token;
            uint256 wqmsReserve = tokenIsToken0 ? reserve1 : reserve0;
            uint256 donated = IERC20(wqms).balanceOf(pair);
            if (donated > wqmsReserve) {
                IQMSPairV2(pair).skim(platformFeeRecipient);
                emit DonationSkimmed(token, donated - wqmsReserve);
                donated = wqmsReserve;
            }
            if (donated != 0) {
                uint256 offset = donated < qmsLiquidity ? donated : qmsLiquidity - 1;
                qmsToAdd = qmsLiquidity - offset;
                pendingPlatformFees += offset;
                emit PlatformFeeAccrued(offset);
                emit DonationNeutralized(token, donated, offset, donated + qmsToAdd);
            }
            poisoned = (tokenIsToken0 ? reserve0 : reserve1) == 0 && wqmsReserve > 0;
        }
        LaunchpadTokenV2(token).enableTrading();
        if (poisoned) {
            IERC20(token).safeTransfer(pair, lpTokens);
            IWQMS wrapped = IWQMS(wqms);
            wrapped.deposit{value: qmsToAdd}();
            if (!wrapped.transfer(pair, qmsToAdd)) revert InvalidLiquidityResult();
            if (IQMSPairV2(pair).mint(lpVault) == 0) revert InvalidLiquidityResult();
        } else {
            IERC20(token).forceApprove(address(qwapRouter), lpTokens);
            (uint256 amountToken, uint256 amountQms, uint256 liquidity) = qwapRouter.addLiquidityETH{value: qmsToAdd}(
                token, lpTokens, lpTokens, qmsToAdd, lpVault, block.timestamp
            );
            if (amountToken != lpTokens || amountQms != qmsToAdd || liquidity == 0) revert InvalidLiquidityResult();
        }
        IERC20(token).forceApprove(address(qwapRouter), 0);
        emit Graduated(token, qmsLiquidity, lpTokens, pair, lpVault);
    }

    /// @notice Deterministic CREATE2 address of the DEX pair of `token` against WQMS (may not exist yet).
    function predictPair(address token) public view returns (address) {
        (address token0, address token1) = token < wqms ? (token, wqms) : (wqms, token);
        bytes32 salt = keccak256(abi.encodePacked(token0, token1));
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), factory, salt, pairCodeHash)))));
    }

    /// @notice Returns all stored launch metadata, including the target snapshot; unknown tokens revert.
    function getTokenInfo(address token) external view returns (TokenInfo memory) {
        return _requireToken(token);
    }

    /// @notice Number of tokens created by this launchpad.
    function allTokensLength() external view returns (uint256) {
        return allTokens.length;
    }

    /// @notice Returns token addresses in creation order, bounded by the available range.
    function getTokens(uint256 offset, uint256 limit) external view returns (address[] memory tokens) {
        uint256 length = allTokens.length;
        if (offset >= length) return new address[](0);
        uint256 count = Math.min(limit, length - offset);
        tokens = new address[](count);
        for (uint256 i; i < count; ++i) tokens[i] = allTokens[offset + i];
    }

    /// @notice Current fee of a known token, including after graduation.
    function currentFeeBps(address token) public view returns (uint256) {
        return feeBpsAt(_requireToken(token).createdAt, block.timestamp);
    }

    /// @notice Fee at a timestamp; timestamps preceding creation use the starting fee.
    function feeBpsAt(uint256 createdAt, uint256 timestamp) public pure returns (uint256) {
        if (timestamp <= createdAt) return START_FEE_BPS;
        uint256 elapsed = timestamp - createdAt;
        if (elapsed >= FEE_DECAY_SECONDS) return END_FEE_BPS;
        return START_FEE_BPS - elapsed * FEE_DECAY_BPS_PER_SEC;
    }

    /// @notice Quotes a buy against the token's snapshotted curve. Closed or unknown curves return five zeros.
    /// @return tokensOut Curve tokens received.
    /// @return feeQms Fee on the gross amount actually spent.
    /// @return qmsUsed Gross QMS consumed (net curve deposit plus fee).
    /// @return refund Unused portion of qmsIn.
    /// @return feeBps Applicable fee in basis points.
    function quoteBuy(address token, uint256 qmsIn) external view returns (
        uint256 tokensOut, uint256 feeQms, uint256 qmsUsed, uint256 refund, uint256 feeBps
    ) {
        TokenInfo storage info = _tokenInfo[token];
        if (!_isOpen(info)) return (0, 0, 0, 0, 0);
        BuyCalculation memory result = _calculateBuy(info, qmsIn);
        return (result.tokensOut, result.feeQms, result.qmsUsed, result.refund, result.feeBps);
    }

    /// @notice Quotes a sell. Closed/unknown curves and invalid sell sizes return zeros.
    function quoteSell(address token, uint256 tokenAmount) external view returns (
        uint256 qmsOut, uint256 feeQms, uint256 feeBps
    ) {
        TokenInfo storage info = _tokenInfo[token];
        if (!_isOpen(info) || tokenAmount == 0) return (0, 0, 0);
        if (tokenAmount > CURVE_SUPPLY - info.curveTokensRemaining) return (0, 0, 0);
        SellCalculation memory result = _calculateSell(info, tokenAmount);
        if (result.grossQms > info.realQms) return (0, 0, 0);
        return (result.qmsOut, result.feeQms, result.feeBps);
    }

    /// @notice Virtual reserve spot price, in QMS wei per whole token (not a DEX quote).
    function spotPrice(address token) external view returns (uint256) {
        TokenInfo storage info = _requireToken(token);
        return Math.mulDiv(info.virtualQms, 1 ether, info.virtualTokens);
    }

    function _calculateBuy(TokenInfo storage info, uint256 qmsIn) internal view returns (BuyCalculation memory result) {
        result.feeBps = feeBpsAt(info.createdAt, block.timestamp);
        result.feeQms = Math.mulDiv(qmsIn, result.feeBps, BPS);
        result.netQms = qmsIn - result.feeQms;
        uint256 remainingQms = info.graduationTargetAtCreate - info.realQms;
        if (result.netQms > remainingQms) {
            result.netQms = remainingQms;
            result.feeQms = Math.mulDiv(remainingQms, result.feeBps, BPS - result.feeBps, Math.Rounding.Ceil);
        }
        result.qmsUsed = result.netQms + result.feeQms;
        result.refund = qmsIn - result.qmsUsed;
        uint256 k = info.initVirtualQms * INITIAL_VIRTUAL_TOKENS;
        uint256 newY = Math.ceilDiv(k, info.virtualQms + result.netQms);
        result.tokensOut = info.virtualTokens > newY ? info.virtualTokens - newY : 0;
        if (result.netQms == remainingQms || result.tokensOut > info.curveTokensRemaining) {
            result.tokensOut = info.curveTokensRemaining;
        }
    }

    function _calculateSell(TokenInfo storage info, uint256 tokenAmount) internal view returns (SellCalculation memory result) {
        result.feeBps = feeBpsAt(info.createdAt, block.timestamp);
        result.newY = info.virtualTokens + tokenAmount;
        uint256 k = info.initVirtualQms * INITIAL_VIRTUAL_TOKENS;
        // Rounding up keeps newX >= initVirtualQms, even when the target is not divisible by 3.
        // For valid sells, newY <= INITIAL_VIRTUAL_TOKENS and newX <= virtualQms.
        result.newX = Math.ceilDiv(k, result.newY);
        result.grossQms = info.virtualQms - result.newX;
        result.feeQms = Math.mulDiv(result.grossQms, result.feeBps, BPS);
        result.qmsOut = result.grossQms - result.feeQms;
    }

    function _requireToken(address token) internal view returns (TokenInfo storage info) {
        info = _tokenInfo[token];
        if (info.token == address(0)) revert UnknownToken(token);
    }

    function _requireOpen(address token) internal view returns (TokenInfo storage info) {
        info = _requireToken(token);
        if (info.graduated) revert AlreadyGraduated();
        if (_atTarget(info)) revert CurveClosed();
    }

    function _isOpen(TokenInfo storage info) internal view returns (bool) {
        return info.token != address(0) && !info.graduated && !_atTarget(info);
    }

    function _atTarget(TokenInfo storage info) internal view returns (bool) {
        return info.realQms >= info.graduationTargetAtCreate || info.curveTokensRemaining == 0;
    }

    function _distributeFee(address creator, uint256 fee) internal {
        uint256 creatorShare = Math.mulDiv(fee, CREATOR_FEE_SHARE_BPS, BPS);
        uint256 platformShare = fee - creatorShare;
        if (creatorShare != 0) {
            (bool success,) = payable(creator).call{value: creatorShare, gas: CREATOR_PAYMENT_GAS}("");
            if (!success) {
                pendingCreatorFees[creator] += creatorShare;
                emit CreatorFeeAccrued(creator, creatorShare);
            }
        }
        if (platformShare != 0) {
            (bool success,) = payable(platformFeeRecipient).call{value: platformShare, gas: PLATFORM_PAYMENT_GAS}("");
            if (!success) {
                pendingPlatformFees += platformShare;
                emit PlatformFeeAccrued(platformShare);
            }
        }
    }

    function _pay(address recipient, uint256 amount) internal {
        if (amount == 0) return;
        (bool success,) = payable(recipient).call{value: amount}("");
        if (!success) revert QmsTransferFailed(recipient);
    }

    function _emitTrade(
        TokenInfo storage info, bool isBuy, uint256 qmsAmount, uint256 tokenAmount, uint256 fee, uint256 feeBps
    ) internal {
        emit Trade(
            info.token, msg.sender, isBuy, qmsAmount, tokenAmount, fee, feeBps,
            info.virtualQms, info.virtualTokens, info.realQms, block.timestamp
        );
    }

    /// @dev Only the configured router may send native-currency liquidity refunds.
    receive() external payable {
        if (msg.sender != address(qwapRouter)) revert OnlyRouter();
    }
}
