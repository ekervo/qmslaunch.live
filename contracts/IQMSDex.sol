// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.24;

/// @notice Minimal ERC-20 surface used by the QMS DEX.
interface IQMSERC20 {
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event Transfer(address indexed from, address indexed to, uint256 value);
    /// @notice Token supply in base units.
    function totalSupply() external view returns (uint256);
    /// @notice Balance in base units.
    function balanceOf(address owner) external view returns (uint256);
    /// @notice Remaining spending authorization.
    function allowance(address owner, address spender) external view returns (uint256);
    /// @notice Authorize a spender.
    function approve(address spender, uint256 value) external returns (bool);
    /// @notice Transfer tokens.
    function transfer(address to, uint256 value) external returns (bool);
    /// @notice Transfer authorized tokens.
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

/// @notice QMS V2 pair and its ERC-20 LP token.
interface IQMSPairV2 is IQMSERC20 {
    event Mint(address indexed sender, uint256 amount0, uint256 amount1);
    event Burn(address indexed sender, uint256 amount0, uint256 amount1, address indexed to);
    event Swap(address indexed sender, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out, address indexed to);
    event Sync(uint112 reserve0, uint112 reserve1);
    /// @notice LP token name.
    function name() external pure returns (string memory);
    /// @notice LP token symbol.
    function symbol() external pure returns (string memory);
    /// @notice LP token decimals.
    function decimals() external pure returns (uint8);
    /// @notice EIP-712 permit domain.
    function DOMAIN_SEPARATOR() external view returns (bytes32);
    /// @notice EIP-2612 permit type hash.
    function PERMIT_TYPEHASH() external pure returns (bytes32);
    /// @notice Next permit nonce.
    function nonces(address owner) external view returns (uint256);
    /// @notice Authorize LP spending using an EIP-2612 signature.
    function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s) external;
    /// @notice Permanently locked initial liquidity.
    function MINIMUM_LIQUIDITY() external pure returns (uint256);
    /// @notice Deploying factory.
    function factory() external view returns (address);
    /// @notice Lower-address token.
    function token0() external view returns (address);
    /// @notice Higher-address token.
    function token1() external view returns (address);
    /// @notice Reserves and last update timestamp modulo 2**32.
    function getReserves() external view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast);
    /// @notice Cumulative token0 price in UQ112x112-seconds.
    function price0CumulativeLast() external view returns (uint256);
    /// @notice Cumulative token1 price in UQ112x112-seconds.
    function price1CumulativeLast() external view returns (uint256);
    /// @notice Reserve product at the last liquidity event with fees enabled.
    function kLast() external view returns (uint256);
    /// @notice Mint LP tokens against previously transferred underlying tokens.
    function mint(address to) external returns (uint256 liquidity);
    /// @notice Burn LP tokens previously transferred to the pair.
    function burn(address to) external returns (uint256 amount0, uint256 amount1);
    /// @notice Swap, optionally invoking uniswapV2Call on the recipient.
    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata data) external;
    /// @notice Transfer balances in excess of reserves.
    function skim(address to) external;
    /// @notice Update reserves to current balances.
    function sync() external;
    /// @notice Initialize once, exclusively through the factory.
    function initialize(address token0_, address token1_) external;
}

/// @notice Permissionless pair registry and protocol fee configuration.
interface IQMSFactoryV2 {
    event PairCreated(address indexed token0, address indexed token1, address pair, uint256 allPairsLength);
    event FeeToSetterChanged(address indexed previous, address indexed next);
    event FeeToChanged(address indexed previous, address indexed next);
    /// @notice Protocol fee recipient, or zero to disable fees.
    function feeTo() external view returns (address);
    /// @notice Fee configuration authority.
    function feeToSetter() external view returns (address);
    /// @notice Pair for either token ordering, or zero.
    function getPair(address tokenA, address tokenB) external view returns (address);
    /// @notice Enumerate a pair by index.
    function allPairs(uint256 index) external view returns (address);
    /// @notice Number of created pairs.
    function allPairsLength() external view returns (uint256);
    /// @notice Deploy and register a new pair.
    function createPair(address tokenA, address tokenB) external returns (address pair);
    /// @notice Configure the protocol fee recipient.
    function setFeeTo(address recipient) external;
    /// @notice Transfer fee configuration authority.
    function setFeeToSetter(address setter) external;
    /// @notice Hash of the actual pair creation bytecode.
    function pairCodeHash() external pure returns (bytes32);
}

/// @notice Existing WETH9-style wrapped native QMS.
interface IWQMS {
    /// @notice Wrap the attached native QMS.
    function deposit() external payable;
    /// @notice Unwrap tokens to native QMS.
    function withdraw(uint256 amount) external;
    /// @notice Transfer wrapped QMS.
    function transfer(address to, uint256 amount) external returns (bool);
    /// @notice Wrapped QMS balance.
    function balanceOf(address owner) external view returns (uint256);
}

/// @notice Standard Uniswap V2-compatible recipient hook for QMS flash swaps.
interface IQMSCallee {
    /// @notice Repay the pair before returning; sender is the swap initiator.
    function uniswapV2Call(address sender, uint256 amount0, uint256 amount1, bytes calldata data) external;
}

/// @notice Uniswap V2 Router02 ABI; ETH-named methods operate on native QMS.
interface IQMSRouterV2 {
    /// @notice Pair factory.
    function factory() external view returns (address);
    /// @notice Wrapped native QMS, using the canonical Router02 getter name.
    function WETH() external view returns (address);
    /// @notice Explicit wrapped native QMS alias.
    function WQMS() external view returns (address);
    /// @notice Add token/token liquidity, creating the pair if absent.
    function addLiquidity(address tokenA, address tokenB, uint256 amountADesired, uint256 amountBDesired, uint256 amountAMin, uint256 amountBMin, address to, uint256 deadline) external returns (uint256 amountA, uint256 amountB, uint256 liquidity);
    /// @notice Add token/native QMS liquidity and refund unused native QMS.
    function addLiquidityETH(address token, uint256 amountTokenDesired, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) external payable returns (uint256 amountToken, uint256 amountETH, uint256 liquidity);
    /// @notice Remove token/token liquidity.
    function removeLiquidity(address tokenA, address tokenB, uint256 liquidity, uint256 amountAMin, uint256 amountBMin, address to, uint256 deadline) external returns (uint256 amountA, uint256 amountB);
    /// @notice Remove token/native QMS liquidity.
    function removeLiquidityETH(address token, uint256 liquidity, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) external returns (uint256 amountToken, uint256 amountETH);
    /// @notice Remove token/token liquidity using an LP permit.
    function removeLiquidityWithPermit(address tokenA, address tokenB, uint256 liquidity, uint256 amountAMin, uint256 amountBMin, address to, uint256 deadline, bool approveMax, uint8 v, bytes32 r, bytes32 s) external returns (uint256 amountA, uint256 amountB);
    /// @notice Remove token/native liquidity using an LP permit.
    function removeLiquidityETHWithPermit(address token, uint256 liquidity, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline, bool approveMax, uint8 v, bytes32 r, bytes32 s) external returns (uint256 amountToken, uint256 amountETH);
    /// @notice Remove token/native liquidity supporting transfer-tax tokens.
    function removeLiquidityETHSupportingFeeOnTransferTokens(address token, uint256 liquidity, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline) external returns (uint256 amountETH);
    /// @notice Permit-based transfer-tax-compatible token/native removal.
    function removeLiquidityETHWithPermitSupportingFeeOnTransferTokens(address token, uint256 liquidity, uint256 amountTokenMin, uint256 amountETHMin, address to, uint256 deadline, bool approveMax, uint8 v, bytes32 r, bytes32 s) external returns (uint256 amountETH);
    /// @notice Swap exact token input along a path.
    function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external returns (uint256[] memory amounts);
    /// @notice Swap tokens for exact token output.
    function swapTokensForExactTokens(uint256 amountOut, uint256 amountInMax, address[] calldata path, address to, uint256 deadline) external returns (uint256[] memory amounts);
    /// @notice Swap exact native QMS input for tokens.
    function swapExactETHForTokens(uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external payable returns (uint256[] memory amounts);
    /// @notice Swap tokens for exact native QMS output.
    function swapTokensForExactETH(uint256 amountOut, uint256 amountInMax, address[] calldata path, address to, uint256 deadline) external returns (uint256[] memory amounts);
    /// @notice Swap exact tokens for native QMS.
    function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external returns (uint256[] memory amounts);
    /// @notice Swap native QMS for exact tokens, refunding unused input.
    function swapETHForExactTokens(uint256 amountOut, address[] calldata path, address to, uint256 deadline) external payable returns (uint256[] memory amounts);
    /// @notice Swap exact tokens, checking the recipient's net output.
    function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external;
    /// @notice Swap exact native QMS, checking the recipient's net tokens.
    function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external payable;
    /// @notice Swap exact transfer-tax tokens for native QMS.
    function swapExactTokensForETHSupportingFeeOnTransferTokens(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external;
    /// @notice Quote proportional liquidity amounts without fees.
    function quote(uint256 amountA, uint256 reserveA, uint256 reserveB) external pure returns (uint256 amountB);
    /// @notice Quote output including the 0.3% swap fee.
    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) external pure returns (uint256 amountOut);
    /// @notice Quote rounded-up input including the 0.3% swap fee.
    function getAmountIn(uint256 amountOut, uint256 reserveIn, uint256 reserveOut) external pure returns (uint256 amountIn);
    /// @notice Quote outputs across a path.
    function getAmountsOut(uint256 amountIn, address[] calldata path) external view returns (uint256[] memory amounts);
    /// @notice Quote inputs across a path.
    function getAmountsIn(uint256 amountOut, address[] calldata path) external view returns (uint256[] memory amounts);
}
