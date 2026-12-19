// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.24;

import {IQMSERC20, IQMSPairV2, IQMSFactoryV2, IWQMS} from "./IQMSDex.sol";
import {QMSDexLibrary, QMSTransferHelper} from "./QMSDexLibrary.sol";

/// @title QMS V2 Router02-compatible liquidity and swap router
/// @notice ETH-named entry points use native QMS; WETH is the existing wrapped QMS.
/// @dev No administrator, upgrade mechanism, or intentional custody between calls.
///      As with Router02, unsolicited transfers are not attributed to individual users.
contract QMSRouterV2 {
    address public immutable factory;
    address public immutable WETH;

    modifier ensure(uint256 deadline) {
        require(deadline >= block.timestamp, "QMSRouterV2: EXPIRED");
        _;
    }

    /// @notice Bind this router to a deployed factory and an existing WETH9-style WQMS (both must have code).
    constructor(address factory_, address wqms_) {
        require(factory_ != address(0) && wqms_ != address(0), "QMSRouterV2: ZERO_ADDRESS");
        require(factory_.code.length > 0 && wqms_.code.length > 0, "QMSRouterV2: NOT_A_CONTRACT");
        factory = factory_;
        WETH = wqms_;
    }

    /// @notice Accept native QMS only when unwrapping WQMS.
    receive() external payable {
        require(msg.sender == WETH, "QMSRouterV2: ONLY_WQMS");
    }

    /// @notice Explicit alias for the Router02 WETH getter.
    function WQMS() external view returns (address) {
        return WETH;
    }

    function _addLiquidity(
        address tokenA, address tokenB, uint256 amountADesired, uint256 amountBDesired,
        uint256 amountAMin, uint256 amountBMin
    ) internal returns (uint256 amountA, uint256 amountB) {
        if (IQMSFactoryV2(factory).getPair(tokenA, tokenB) == address(0)) {
            IQMSFactoryV2(factory).createPair(tokenA, tokenB);
        }
        (uint256 reserveA, uint256 reserveB) = QMSDexLibrary.getReserves(factory, tokenA, tokenB);
        if (reserveA == 0 && reserveB == 0) {
            (amountA, amountB) = (amountADesired, amountBDesired);
        } else {
            uint256 amountBOptimal = QMSDexLibrary.quote(amountADesired, reserveA, reserveB);
            if (amountBOptimal <= amountBDesired) {
                (amountA, amountB) = (amountADesired, amountBOptimal);
            } else {
                uint256 amountAOptimal = QMSDexLibrary.quote(amountBDesired, reserveB, reserveA);
                assert(amountAOptimal <= amountADesired);
                (amountA, amountB) = (amountAOptimal, amountBDesired);
            }
        }
        // Apply both minima even on initial liquidity and on the non-optimized side.
        require(amountA >= amountAMin, "QMSRouterV2: INSUFFICIENT_A_AMOUNT");
        require(amountB >= amountBMin, "QMSRouterV2: INSUFFICIENT_B_AMOUNT");
    }

    /// @notice Add proportional token/token liquidity, creating the pair if missing.
    function addLiquidity(
        address tokenA, address tokenB, uint256 amountADesired, uint256 amountBDesired,
        uint256 amountAMin, uint256 amountBMin, address to, uint256 deadline
    ) external ensure(deadline) returns (uint256 amountA, uint256 amountB, uint256 liquidity) {
        (amountA, amountB) = _addLiquidity(tokenA, tokenB, amountADesired, amountBDesired, amountAMin, amountBMin);
        address pair = QMSDexLibrary.pairFor(factory, tokenA, tokenB);
        QMSTransferHelper.safeTransferFrom(tokenA, msg.sender, pair, amountA);
        QMSTransferHelper.safeTransferFrom(tokenB, msg.sender, pair, amountB);
        liquidity = IQMSPairV2(pair).mint(to);
    }

    /// @notice Add token/native QMS liquidity; refund unused native QMS to the caller.
    function addLiquidityETH(
        address token, uint256 amountTokenDesired, uint256 amountTokenMin,
        uint256 amountETHMin, address to, uint256 deadline
    ) external payable ensure(deadline) returns (uint256 amountToken, uint256 amountETH, uint256 liquidity) {
        (amountToken, amountETH) = _addLiquidity(token, WETH, amountTokenDesired, msg.value, amountTokenMin, amountETHMin);
        address pair = QMSDexLibrary.pairFor(factory, token, WETH);
        QMSTransferHelper.safeTransferFrom(token, msg.sender, pair, amountToken);
        IWQMS(WETH).deposit{value: amountETH}();
        QMSTransferHelper.safeTransfer(WETH, pair, amountETH);
        liquidity = IQMSPairV2(pair).mint(to);
        if (msg.value > amountETH) QMSTransferHelper.safeTransferETH(msg.sender, msg.value - amountETH);
    }

    /// @notice Burn caller-authorized LP tokens for token/token underlying balances.
    function removeLiquidity(
        address tokenA, address tokenB, uint256 liquidity, uint256 amountAMin,
        uint256 amountBMin, address to, uint256 deadline
    ) public ensure(deadline) returns (uint256 amountA, uint256 amountB) {
        address pair = QMSDexLibrary.pairFor(factory, tokenA, tokenB);
        QMSTransferHelper.safeTransferFrom(pair, msg.sender, pair, liquidity);
        (uint256 amount0, uint256 amount1) = IQMSPairV2(pair).burn(to);
        (address token0,) = QMSDexLibrary.sortTokens(tokenA, tokenB);
        (amountA, amountB) = tokenA == token0 ? (amount0, amount1) : (amount1, amount0);
        require(amountA >= amountAMin, "QMSRouterV2: INSUFFICIENT_A_AMOUNT");
        require(amountB >= amountBMin, "QMSRouterV2: INSUFFICIENT_B_AMOUNT");
    }

    /// @notice Remove token/native liquidity, unwrapping WQMS before payout.
    function removeLiquidityETH(
        address token, uint256 liquidity, uint256 amountTokenMin,
        uint256 amountETHMin, address to, uint256 deadline
    ) public ensure(deadline) returns (uint256 amountToken, uint256 amountETH) {
        (amountToken, amountETH) = removeLiquidity(token, WETH, liquidity, amountTokenMin, amountETHMin, address(this), deadline);
        QMSTransferHelper.safeTransfer(token, to, amountToken);
        IWQMS(WETH).withdraw(amountETH);
        QMSTransferHelper.safeTransferETH(to, amountETH);
    }

    /// @notice Authorize LP spending by permit and remove token/token liquidity.
    function removeLiquidityWithPermit(
        address tokenA, address tokenB, uint256 liquidity, uint256 amountAMin,
        uint256 amountBMin, address to, uint256 deadline, bool approveMax, uint8 v, bytes32 r, bytes32 s
    ) external returns (uint256 amountA, uint256 amountB) {
        address pair = QMSDexLibrary.pairFor(factory, tokenA, tokenB);
        try IQMSPairV2(pair).permit(msg.sender, address(this), approveMax ? type(uint256).max : liquidity, deadline, v, r, s) {
        } catch {
            require(
                IQMSPairV2(pair).allowance(msg.sender, address(this)) >= (approveMax ? type(uint256).max : liquidity),
                "QMSRouterV2: PERMIT_FAILED"
            );
        }
        (amountA, amountB) = removeLiquidity(tokenA, tokenB, liquidity, amountAMin, amountBMin, to, deadline);
    }

    /// @notice Authorize LP spending by permit and remove token/native liquidity.
    function removeLiquidityETHWithPermit(
        address token, uint256 liquidity, uint256 amountTokenMin, uint256 amountETHMin,
        address to, uint256 deadline, bool approveMax, uint8 v, bytes32 r, bytes32 s
    ) external returns (uint256 amountToken, uint256 amountETH) {
        address pair = QMSDexLibrary.pairFor(factory, token, WETH);
        try IQMSPairV2(pair).permit(msg.sender, address(this), approveMax ? type(uint256).max : liquidity, deadline, v, r, s) {
        } catch {
            require(
                IQMSPairV2(pair).allowance(msg.sender, address(this)) >= (approveMax ? type(uint256).max : liquidity),
                "QMSRouterV2: PERMIT_FAILED"
            );
        }
        (amountToken, amountETH) = removeLiquidityETH(token, liquidity, amountTokenMin, amountETHMin, to, deadline);
    }

    /// @notice Remove token/native liquidity with Router02 transfer-tax handling.
    /// @dev amountTokenMin also checks the recipient's net token balance increase after both payouts.
    function removeLiquidityETHSupportingFeeOnTransferTokens(
        address token, uint256 liquidity, uint256 amountTokenMin,
        uint256 amountETHMin, address to, uint256 deadline
    ) public ensure(deadline) returns (uint256 amountETH) {
        require(to != address(this) && to != QMSDexLibrary.pairFor(factory, token, WETH), "QMSRouterV2: INVALID_TO");
        uint256 balanceBefore = IQMSERC20(token).balanceOf(to);
        (, amountETH) = removeLiquidity(token, WETH, liquidity, amountTokenMin, amountETHMin, address(this), deadline);
        QMSTransferHelper.safeTransfer(token, to, IQMSERC20(token).balanceOf(address(this)));
        IWQMS(WETH).withdraw(amountETH);
        QMSTransferHelper.safeTransferETH(to, amountETH);
        uint256 balanceAfter = IQMSERC20(token).balanceOf(to);
        require(
            balanceAfter >= balanceBefore && balanceAfter - balanceBefore >= amountTokenMin,
            "QMSRouterV2: INSUFFICIENT_TOKEN_RECEIVED"
        );
    }

    /// @notice Permit-based transfer-tax-compatible token/native liquidity removal.
    function removeLiquidityETHWithPermitSupportingFeeOnTransferTokens(
        address token, uint256 liquidity, uint256 amountTokenMin, uint256 amountETHMin,
        address to, uint256 deadline, bool approveMax, uint8 v, bytes32 r, bytes32 s
    ) external returns (uint256 amountETH) {
        address pair = QMSDexLibrary.pairFor(factory, token, WETH);
        try IQMSPairV2(pair).permit(msg.sender, address(this), approveMax ? type(uint256).max : liquidity, deadline, v, r, s) {
        } catch {
            require(
                IQMSPairV2(pair).allowance(msg.sender, address(this)) >= (approveMax ? type(uint256).max : liquidity),
                "QMSRouterV2: PERMIT_FAILED"
            );
        }
        amountETH = removeLiquidityETHSupportingFeeOnTransferTokens(token, liquidity, amountTokenMin, amountETHMin, to, deadline);
    }

    function _swap(uint256[] memory amounts, address[] memory path, address to_) internal {
        for (uint256 i; i < path.length - 1; i++) {
            (address input, address output) = (path[i], path[i + 1]);
            (address token0,) = QMSDexLibrary.sortTokens(input, output);
            uint256 amountOut = amounts[i + 1];
            (uint256 amount0Out, uint256 amount1Out) = input == token0 ? (uint256(0), amountOut) : (amountOut, uint256(0));
            address to = i < path.length - 2 ? QMSDexLibrary.pairFor(factory, output, path[i + 2]) : to_;
            IQMSPairV2(QMSDexLibrary.pairFor(factory, input, output)).swap(amount0Out, amount1Out, to, new bytes(0));
        }
    }

    function _validatePath(address[] memory path) private pure {
        require(path.length >= 2, "QMSRouterV2: INVALID_PATH");
    }

    /// @notice Swap exact tokens for at least amountOutMin tokens along path.
    function swapExactTokensForTokens(
        uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline
    ) external ensure(deadline) returns (uint256[] memory amounts) {
        _validatePath(path);
        amounts = QMSDexLibrary.getAmountsOut(factory, amountIn, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "QMSRouterV2: INSUFFICIENT_OUTPUT_AMOUNT");
        QMSTransferHelper.safeTransferFrom(path[0], msg.sender, QMSDexLibrary.pairFor(factory, path[0], path[1]), amounts[0]);
        _swap(amounts, path, to);
    }

    /// @notice Swap at most amountInMax tokens for exact amountOut tokens.
    function swapTokensForExactTokens(
        uint256 amountOut, uint256 amountInMax, address[] calldata path, address to, uint256 deadline
    ) external ensure(deadline) returns (uint256[] memory amounts) {
        _validatePath(path);
        amounts = QMSDexLibrary.getAmountsIn(factory, amountOut, path);
        require(amounts[0] <= amountInMax, "QMSRouterV2: EXCESSIVE_INPUT_AMOUNT");
        QMSTransferHelper.safeTransferFrom(path[0], msg.sender, QMSDexLibrary.pairFor(factory, path[0], path[1]), amounts[0]);
        _swap(amounts, path, to);
    }

    /// @notice Wrap and swap all attached native QMS for tokens; path must start with WQMS.
    function swapExactETHForTokens(
        uint256 amountOutMin, address[] calldata path, address to, uint256 deadline
    ) external payable ensure(deadline) returns (uint256[] memory amounts) {
        _validatePath(path);
        require(path[0] == WETH, "QMSRouterV2: INVALID_PATH");
        amounts = QMSDexLibrary.getAmountsOut(factory, msg.value, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "QMSRouterV2: INSUFFICIENT_OUTPUT_AMOUNT");
        IWQMS(WETH).deposit{value: amounts[0]}();
        QMSTransferHelper.safeTransfer(WETH, QMSDexLibrary.pairFor(factory, path[0], path[1]), amounts[0]);
        _swap(amounts, path, to);
    }

    /// @notice Swap tokens for exact native QMS output; path must end with WQMS.
    function swapTokensForExactETH(
        uint256 amountOut, uint256 amountInMax, address[] calldata path, address to, uint256 deadline
    ) external ensure(deadline) returns (uint256[] memory amounts) {
        _validatePath(path);
        require(path[path.length - 1] == WETH, "QMSRouterV2: INVALID_PATH");
        amounts = QMSDexLibrary.getAmountsIn(factory, amountOut, path);
        require(amounts[0] <= amountInMax, "QMSRouterV2: EXCESSIVE_INPUT_AMOUNT");
        QMSTransferHelper.safeTransferFrom(path[0], msg.sender, QMSDexLibrary.pairFor(factory, path[0], path[1]), amounts[0]);
        _swap(amounts, path, address(this));
        IWQMS(WETH).withdraw(amounts[amounts.length - 1]);
        QMSTransferHelper.safeTransferETH(to, amounts[amounts.length - 1]);
    }

    /// @notice Swap exact tokens for at least amountOutMin native QMS.
    function swapExactTokensForETH(
        uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline
    ) external ensure(deadline) returns (uint256[] memory amounts) {
        _validatePath(path);
        require(path[path.length - 1] == WETH, "QMSRouterV2: INVALID_PATH");
        amounts = QMSDexLibrary.getAmountsOut(factory, amountIn, path);
        require(amounts[amounts.length - 1] >= amountOutMin, "QMSRouterV2: INSUFFICIENT_OUTPUT_AMOUNT");
        QMSTransferHelper.safeTransferFrom(path[0], msg.sender, QMSDexLibrary.pairFor(factory, path[0], path[1]), amounts[0]);
        _swap(amounts, path, address(this));
        IWQMS(WETH).withdraw(amounts[amounts.length - 1]);
        QMSTransferHelper.safeTransferETH(to, amounts[amounts.length - 1]);
    }

    /// @notice Swap native QMS for exact tokens and refund unused native QMS to the caller.
    function swapETHForExactTokens(
        uint256 amountOut, address[] calldata path, address to, uint256 deadline
    ) external payable ensure(deadline) returns (uint256[] memory amounts) {
        _validatePath(path);
        require(path[0] == WETH, "QMSRouterV2: INVALID_PATH");
        amounts = QMSDexLibrary.getAmountsIn(factory, amountOut, path);
        require(amounts[0] <= msg.value, "QMSRouterV2: EXCESSIVE_INPUT_AMOUNT");
        IWQMS(WETH).deposit{value: amounts[0]}();
        QMSTransferHelper.safeTransfer(WETH, QMSDexLibrary.pairFor(factory, path[0], path[1]), amounts[0]);
        _swap(amounts, path, to);
        if (msg.value > amounts[0]) QMSTransferHelper.safeTransferETH(msg.sender, msg.value - amounts[0]);
    }

    function _swapSupportingFeeOnTransferTokens(address[] memory path, address to_) internal {
        for (uint256 i; i < path.length - 1; i++) {
            (address input, address output) = (path[i], path[i + 1]);
            (address token0,) = QMSDexLibrary.sortTokens(input, output);
            IQMSPairV2 pair = IQMSPairV2(QMSDexLibrary.pairFor(factory, input, output));
            uint256 amountOutput;
            {
                (uint112 reserve0, uint112 reserve1,) = pair.getReserves();
                (uint256 reserveInput, uint256 reserveOutput) = input == token0 ? (reserve0, reserve1) : (reserve1, reserve0);
                uint256 amountInput = IQMSERC20(input).balanceOf(address(pair)) - reserveInput;
                amountOutput = QMSDexLibrary.getAmountOut(amountInput, reserveInput, reserveOutput);
            }
            (uint256 amount0Out, uint256 amount1Out) = input == token0 ? (uint256(0), amountOutput) : (amountOutput, uint256(0));
            address to = i < path.length - 2 ? QMSDexLibrary.pairFor(factory, output, path[i + 2]) : to_;
            pair.swap(amount0Out, amount1Out, to, new bytes(0));
        }
    }

    /// @notice Swap exact transfer-tax tokens, enforcing net tokens received by to.
    function swapExactTokensForTokensSupportingFeeOnTransferTokens(
        uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline
    ) external ensure(deadline) {
        _validatePath(path);
        QMSTransferHelper.safeTransferFrom(path[0], msg.sender, QMSDexLibrary.pairFor(factory, path[0], path[1]), amountIn);
        uint256 balanceBefore = IQMSERC20(path[path.length - 1]).balanceOf(to);
        _swapSupportingFeeOnTransferTokens(path, to);
        require(IQMSERC20(path[path.length - 1]).balanceOf(to) - balanceBefore >= amountOutMin, "QMSRouterV2: INSUFFICIENT_OUTPUT_AMOUNT");
    }

    /// @notice Swap exact native QMS, supporting taxed outputs and enforcing net receipt.
    function swapExactETHForTokensSupportingFeeOnTransferTokens(
        uint256 amountOutMin, address[] calldata path, address to, uint256 deadline
    ) external payable ensure(deadline) {
        _validatePath(path);
        require(path[0] == WETH, "QMSRouterV2: INVALID_PATH");
        IWQMS(WETH).deposit{value: msg.value}();
        QMSTransferHelper.safeTransfer(WETH, QMSDexLibrary.pairFor(factory, path[0], path[1]), msg.value);
        uint256 balanceBefore = IQMSERC20(path[path.length - 1]).balanceOf(to);
        _swapSupportingFeeOnTransferTokens(path, to);
        require(IQMSERC20(path[path.length - 1]).balanceOf(to) - balanceBefore >= amountOutMin, "QMSRouterV2: INSUFFICIENT_OUTPUT_AMOUNT");
    }

    /// @notice Swap exact transfer-tax tokens for native QMS, enforcing minimum native output.
    function swapExactTokensForETHSupportingFeeOnTransferTokens(
        uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline
    ) external ensure(deadline) {
        _validatePath(path);
        require(path[path.length - 1] == WETH, "QMSRouterV2: INVALID_PATH");
        QMSTransferHelper.safeTransferFrom(path[0], msg.sender, QMSDexLibrary.pairFor(factory, path[0], path[1]), amountIn);
        _swapSupportingFeeOnTransferTokens(path, address(this));
        uint256 amountOut = IWQMS(WETH).balanceOf(address(this));
        require(amountOut >= amountOutMin, "QMSRouterV2: INSUFFICIENT_OUTPUT_AMOUNT");
        IWQMS(WETH).withdraw(amountOut);
        QMSTransferHelper.safeTransferETH(to, amountOut);
    }

    /// @notice Quote proportional amounts without applying a swap fee.
    function quote(uint256 amountA, uint256 reserveA, uint256 reserveB) external pure returns (uint256 amountB) {
        return QMSDexLibrary.quote(amountA, reserveA, reserveB);
    }

    /// @notice Quote output after the 0.3% swap fee.
    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) external pure returns (uint256 amountOut) {
        return QMSDexLibrary.getAmountOut(amountIn, reserveIn, reserveOut);
    }

    /// @notice Quote rounded-up input for exact output including the 0.3% fee.
    function getAmountIn(uint256 amountOut, uint256 reserveIn, uint256 reserveOut) external pure returns (uint256 amountIn) {
        return QMSDexLibrary.getAmountIn(amountOut, reserveIn, reserveOut);
    }

    /// @notice Quote all path amounts for exact input using registered pair reserves.
    function getAmountsOut(uint256 amountIn, address[] calldata path) external view returns (uint256[] memory amounts) {
        _validatePath(path);
        return QMSDexLibrary.getAmountsOut(factory, amountIn, path);
    }

    /// @notice Quote all path amounts for exact output using registered pair reserves.
    function getAmountsIn(uint256 amountOut, address[] calldata path) external view returns (uint256[] memory amounts) {
        _validatePath(path);
        return QMSDexLibrary.getAmountsIn(factory, amountOut, path);
    }
}
