// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.24;

import {QMSPairV2} from "./QMSPairV2.sol";

/// @title QMS V2 permissionless CREATE2 pair factory
/// @dev Started from the OpenZeppelin custom-contract scaffold; V2-specific behavior is custom.
contract QMSFactoryV2 {
    address public feeTo;
    address public feeToSetter;
    mapping(address => mapping(address => address)) public getPair;
    address[] public allPairs;

    event PairCreated(address indexed token0, address indexed token1, address pair, uint256 allPairsLength);
    event FeeToSetterChanged(address indexed previous, address indexed next);
    event FeeToChanged(address indexed previous, address indexed next);

    /// @notice Initialize the nonzero protocol-fee configuration authority.
    constructor(address feeToSetter_) {
        require(feeToSetter_ != address(0), "QMSFactoryV2: ZERO_ADDRESS");
        feeToSetter = feeToSetter_;
    }

    /// @notice Return the total number of registered pairs.
    function allPairsLength() external view returns (uint256) {
        return allPairs.length;
    }

    /// @notice Deploy a unique pair for two distinct nonzero tokens and register both orders.
    function createPair(address tokenA, address tokenB) external returns (address pair) {
        require(tokenA != tokenB, "QMSFactoryV2: IDENTICAL_ADDRESSES");
        (address token0, address token1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        require(token0 != address(0), "QMSFactoryV2: ZERO_ADDRESS");
        require(getPair[token0][token1] == address(0), "QMSFactoryV2: PAIR_EXISTS");
        bytes32 salt = keccak256(abi.encodePacked(token0, token1));
        pair = address(new QMSPairV2{salt: salt}());
        QMSPairV2(pair).initialize(token0, token1);
        getPair[token0][token1] = pair;
        getPair[token1][token0] = pair;
        allPairs.push(pair);
        emit PairCreated(token0, token1, pair, allPairs.length);
    }

    /// @notice Set the protocol fee recipient; zero disables protocol fees.
    function setFeeTo(address feeTo_) external {
        require(msg.sender == feeToSetter, "QMSFactoryV2: FORBIDDEN");
        emit FeeToChanged(feeTo, feeTo_);
        feeTo = feeTo_;
    }

    /// @notice Transfer fee authority; as in V2, zero irrevocably renounces authority.
    function setFeeToSetter(address feeToSetter_) external {
        require(msg.sender == feeToSetter, "QMSFactoryV2: FORBIDDEN");
        emit FeeToSetterChanged(feeToSetter, feeToSetter_);
        feeToSetter = feeToSetter_;
    }

    /// @notice Return the hash of the pair's actual CREATE2 initialization code.
    function pairCodeHash() external pure returns (bytes32) {
        return keccak256(type(QMSPairV2).creationCode);
    }
}
