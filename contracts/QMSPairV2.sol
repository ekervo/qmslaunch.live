// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.24;

import {IQMSERC20, IQMSFactoryV2, IQMSCallee} from "./IQMSDex.sol";
import {QMSMath, QMSUQ112x112} from "./QMSDexLibrary.sol";

/// @title QMS constant-product V2 pair and permit-enabled liquidity token
/// @notice Low-level liquidity and swap operations require tokens to be transferred first.
/// @dev Port of Uniswap V2 accounting. Only timestamps and cumulative prices intentionally wrap.
contract QMSPairV2 {
    using QMSUQ112x112 for uint224;

    string public constant name = "QMS LP";
    string public constant symbol = "QMS-LP";
    uint8 public constant decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    uint256 private immutable cachedChainId;
    bytes32 private immutable cachedDomainSeparator;
    bytes32 public constant PERMIT_TYPEHASH = keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");
    mapping(address => uint256) public nonces;

    uint256 public constant MINIMUM_LIQUIDITY = 10 ** 3;
    address public immutable factory;
    address public token0;
    address public token1;
    uint112 private reserve0;
    uint112 private reserve1;
    uint32 private blockTimestampLast;
    uint256 public price0CumulativeLast;
    uint256 public price1CumulativeLast;
    uint256 public kLast;
    uint256 private unlocked = 1;

    event Approval(address indexed owner, address indexed spender, uint256 value);
    event Transfer(address indexed from, address indexed to, uint256 value);
    event Mint(address indexed sender, uint256 amount0, uint256 amount1);
    event Burn(address indexed sender, uint256 amount0, uint256 amount1, address indexed to);
    event Swap(address indexed sender, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out, address indexed to);
    event Sync(uint112 reserve0, uint112 reserve1);

    modifier lock() {
        require(unlocked == 1, "QMSPairV2: LOCKED");
        unlocked = 0;
        _;
        unlocked = 1;
    }

    /// @notice Bind the factory and EIP-712 domain to this deployment and chain.
    constructor() {
        factory = msg.sender;
        cachedChainId = block.chainid;
        cachedDomainSeparator = _computeDomainSeparator();
    }

    /// @notice Return the EIP-712 domain for the current chain, using the deployment cache when valid.
    function DOMAIN_SEPARATOR() public view returns (bytes32) {
        return block.chainid == cachedChainId ? cachedDomainSeparator : _computeDomainSeparator();
    }

    function _computeDomainSeparator() private view returns (bytes32) {
        return keccak256(abi.encode(
            keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
            keccak256(bytes(name)), keccak256(bytes("1")), block.chainid, address(this)
        ));
    }

    /// @notice Initialize sorted underlying tokens once; callable only by the deploying factory.
    function initialize(address token0_, address token1_) external {
        require(msg.sender == factory, "QMSPairV2: FORBIDDEN");
        require(token0 == address(0) && token1 == address(0), "QMSPairV2: FORBIDDEN");
        require(token0_ != address(0) && token0_ < token1_, "QMSPairV2: FORBIDDEN");
        token0 = token0_;
        token1 = token1_;
    }

    /// @notice Return cached balances and last update timestamp modulo 2**32.
    function getReserves() public view returns (uint112 reserve0_, uint112 reserve1_, uint32 blockTimestampLast_) {
        return (reserve0, reserve1, blockTimestampLast);
    }

    function _mint(address to, uint256 value) private {
        // The initial MINIMUM_LIQUIDITY is intentionally minted to address(0).
        totalSupply += value;
        balanceOf[to] += value;
        emit Transfer(address(0), to, value);
    }

    function _burn(address from, uint256 value) private {
        balanceOf[from] -= value;
        totalSupply -= value;
        emit Transfer(from, address(0), value);
    }

    function _approve(address owner, address spender, uint256 value) private {
        allowance[owner][spender] = value;
        emit Approval(owner, spender, value);
    }

    function _transfer(address from, address to, uint256 value) private {
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }

    /// @notice Set LP spending allowance.
    function approve(address spender, uint256 value) external returns (bool) {
        _approve(msg.sender, spender, value);
        return true;
    }

    /// @notice Transfer LP tokens (V2 permits the zero recipient).
    function transfer(address to, uint256 value) external returns (bool) {
        _transfer(msg.sender, to, value);
        return true;
    }

    /// @notice Transfer LP tokens using allowance; maximum allowance is not decremented.
    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        if (allowance[from][msg.sender] != type(uint256).max) {
            allowance[from][msg.sender] -= value;
        }
        _transfer(from, to, value);
        return true;
    }

    /// @notice Set allowance with an EIP-2612 signature, consuming the owner's nonce.
    function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s) external {
        require(deadline >= block.timestamp, "QMSPairV2: EXPIRED");
        bytes32 digest = keccak256(abi.encodePacked(
            hex"1901", DOMAIN_SEPARATOR(),
            keccak256(abi.encode(PERMIT_TYPEHASH, owner, spender, value, nonces[owner]++, deadline))
        ));
        address recoveredAddress = ecrecover(digest, v, r, s);
        require(recoveredAddress != address(0) && recoveredAddress == owner, "QMSPairV2: INVALID_SIGNATURE");
        _approve(owner, spender, value);
    }

    function _safeTransfer(address token, address to, uint256 value) private {
        (bool success, bytes memory data) = token.call(abi.encodeWithSelector(IQMSERC20.transfer.selector, to, value));
        require(success && (data.length == 0 || abi.decode(data, (bool))), "QMSPairV2: TRANSFER_FAILED");
    }

    function _update(uint256 balance0, uint256 balance1, uint112 reserve0_, uint112 reserve1_) private {
        require(balance0 <= type(uint112).max && balance1 <= type(uint112).max, "QMSPairV2: OVERFLOW");
        uint32 blockTimestamp = uint32(block.timestamp % 2 ** 32);
        // V2 oracle semantics: timestamp differences and cumulative sums wrap by design.
        unchecked {
            uint32 timeElapsed = blockTimestamp - blockTimestampLast;
            if (timeElapsed > 0 && reserve0_ != 0 && reserve1_ != 0) {
                price0CumulativeLast += uint256(QMSUQ112x112.encode(reserve1_).uqdiv(reserve0_)) * timeElapsed;
                price1CumulativeLast += uint256(QMSUQ112x112.encode(reserve0_).uqdiv(reserve1_)) * timeElapsed;
            }
        }
        reserve0 = uint112(balance0);
        reserve1 = uint112(balance1);
        blockTimestampLast = blockTimestamp;
        emit Sync(reserve0, reserve1);
    }

    function _mintFee(uint112 reserve0_, uint112 reserve1_) private returns (bool feeOn) {
        address feeTo = IQMSFactoryV2(factory).feeTo();
        feeOn = feeTo != address(0);
        uint256 kLast_ = kLast;
        if (feeOn) {
            if (kLast_ != 0) {
                uint256 rootK = QMSMath.sqrt(uint256(reserve0_) * reserve1_);
                uint256 rootKLast = QMSMath.sqrt(kLast_);
                if (rootK > rootKLast) {
                    uint256 liquidity = totalSupply * (rootK - rootKLast) / (rootK * 5 + rootKLast);
                    if (liquidity > 0) _mint(feeTo, liquidity);
                }
            }
        } else if (kLast_ != 0) {
            kLast = 0;
        }
    }

    /// @notice Mint proportional LP tokens for underlying balances transferred to the pair.
    function mint(address to) external lock returns (uint256 liquidity) {
        (uint112 reserve0_, uint112 reserve1_,) = getReserves();
        uint256 balance0 = IQMSERC20(token0).balanceOf(address(this));
        uint256 balance1 = IQMSERC20(token1).balanceOf(address(this));
        require(balance0 <= type(uint112).max && balance1 <= type(uint112).max, "QMSPairV2: OVERFLOW");
        uint256 amount0 = balance0 - reserve0_;
        uint256 amount1 = balance1 - reserve1_;
        bool feeOn = _mintFee(reserve0_, reserve1_);
        uint256 totalSupply_ = totalSupply;
        if (totalSupply_ == 0) {
            uint256 rootK = QMSMath.sqrt(amount0 * amount1);
            require(rootK > MINIMUM_LIQUIDITY, "QMSPairV2: INSUFFICIENT_LIQUIDITY_MINTED");
            liquidity = rootK - MINIMUM_LIQUIDITY;
            _mint(address(0), MINIMUM_LIQUIDITY);
        } else {
            liquidity = QMSMath.min(amount0 * totalSupply_ / reserve0_, amount1 * totalSupply_ / reserve1_);
        }
        require(liquidity > 0, "QMSPairV2: INSUFFICIENT_LIQUIDITY_MINTED");
        _mint(to, liquidity);
        _update(balance0, balance1, reserve0_, reserve1_);
        if (feeOn) kLast = uint256(reserve0) * reserve1;
        emit Mint(msg.sender, amount0, amount1);
    }

    /// @notice Burn all LP tokens held by the pair and send proportional underlying to to.
    function burn(address to) external lock returns (uint256 amount0, uint256 amount1) {
        (uint112 reserve0_, uint112 reserve1_,) = getReserves();
        address token0_ = token0;
        address token1_ = token1;
        uint256 balance0 = IQMSERC20(token0_).balanceOf(address(this));
        uint256 balance1 = IQMSERC20(token1_).balanceOf(address(this));
        uint256 liquidity = balanceOf[address(this)];
        bool feeOn = _mintFee(reserve0_, reserve1_);
        uint256 totalSupply_ = totalSupply;
        amount0 = liquidity * balance0 / totalSupply_;
        amount1 = liquidity * balance1 / totalSupply_;
        require(amount0 > 0 && amount1 > 0, "QMSPairV2: INSUFFICIENT_LIQUIDITY_BURNED");
        _burn(address(this), liquidity);
        _safeTransfer(token0_, to, amount0);
        _safeTransfer(token1_, to, amount1);
        balance0 = IQMSERC20(token0_).balanceOf(address(this));
        balance1 = IQMSERC20(token1_).balanceOf(address(this));
        _update(balance0, balance1, reserve0_, reserve1_);
        if (feeOn) kLast = uint256(reserve0) * reserve1;
        emit Burn(msg.sender, amount0, amount1, to);
    }

    /// @notice Optimistically send output and enforce the 0.3%-fee constant product.
    /// @dev Nonempty data invokes IQMSCallee(to).uniswapV2Call before checking repayment.
    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata data) external lock {
        require(amount0Out > 0 || amount1Out > 0, "QMSPairV2: INSUFFICIENT_OUTPUT_AMOUNT");
        (uint112 reserve0_, uint112 reserve1_,) = getReserves();
        require(amount0Out < reserve0_ && amount1Out < reserve1_, "QMSPairV2: INSUFFICIENT_LIQUIDITY");
        uint256 balance0;
        uint256 balance1;
        {
            address token0_ = token0;
            address token1_ = token1;
            require(to != token0_ && to != token1_, "QMSPairV2: INVALID_TO");
            if (amount0Out > 0) _safeTransfer(token0_, to, amount0Out);
            if (amount1Out > 0) _safeTransfer(token1_, to, amount1Out);
            if (data.length > 0) IQMSCallee(to).uniswapV2Call(msg.sender, amount0Out, amount1Out, data);
            balance0 = IQMSERC20(token0_).balanceOf(address(this));
            balance1 = IQMSERC20(token1_).balanceOf(address(this));
        }
        // Bounding balances before scaling guarantees checked uint256 K arithmetic headroom.
        require(balance0 <= type(uint112).max && balance1 <= type(uint112).max, "QMSPairV2: OVERFLOW");
        uint256 amount0In = balance0 > uint256(reserve0_) - amount0Out ? balance0 - (uint256(reserve0_) - amount0Out) : 0;
        uint256 amount1In = balance1 > uint256(reserve1_) - amount1Out ? balance1 - (uint256(reserve1_) - amount1Out) : 0;
        require(amount0In > 0 || amount1In > 0, "QMSPairV2: INSUFFICIENT_INPUT_AMOUNT");
        {
            uint256 balance0Adjusted = balance0 * 1000 - amount0In * 3;
            uint256 balance1Adjusted = balance1 * 1000 - amount1In * 3;
            require(balance0Adjusted * balance1Adjusted >= uint256(reserve0_) * reserve1_ * 1000 ** 2, "QMSPairV2: K");
        }
        _update(balance0, balance1, reserve0_, reserve1_);
        emit Swap(msg.sender, amount0In, amount1In, amount0Out, amount1Out, to);
    }

    /// @notice Send only balances exceeding cached reserves to to.
    function skim(address to) external lock {
        address token0_ = token0;
        address token1_ = token1;
        uint256 excess0 = IQMSERC20(token0_).balanceOf(address(this)) - reserve0;
        uint256 excess1 = IQMSERC20(token1_).balanceOf(address(this)) - reserve1;
        // Skip zero transfers: some tokens revert on them, which would block recovering the other side.
        if (excess0 > 0) _safeTransfer(token0_, to, excess0);
        if (excess1 > 0) _safeTransfer(token1_, to, excess1);
    }

    /// @notice Synchronize reserves and TWAP accumulators with current balances.
    function sync() external lock {
        _update(IQMSERC20(token0).balanceOf(address(this)), IQMSERC20(token1).balanceOf(address(this)), reserve0, reserve1);
    }
}
