// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {QMSLaunchpad} from "../QMSLaunchpad.sol";
import {QMSLaunchpadTestBase} from "./QMSLaunchpad.Base.t.sol";

/// @dev Platform fee recipient that, when armed, tries to re-enter every creation path while being paid the fee.
contract MetaReentrantRecipient {
    bool public armed;
    uint256 public receiveCount;
    bool public metaOk;
    bytes4 public metaSel;
    bool public plainOk;
    bytes4 public plainSel;

    function arm(bool v) external {
        armed = v;
    }

    receive() external payable {
        if (!armed) return;
        receiveCount++;
        QMSLaunchpad lp = QMSLaunchpad(payable(msg.sender));
        uint256 fee = lp.creationFee();
        bytes memory ret;
        (metaOk, ret) = msg.sender.call{value: fee}(
            abi.encodeCall(QMSLaunchpad.createTokenWithMetadata, ("Evil", "EVIL", "evil-metadata"))
        );
        metaSel = ret.length >= 4 ? bytes4(ret) : bytes4(0);
        (plainOk, ret) = msg.sender.call{value: fee}(abi.encodeCall(QMSLaunchpad.createToken, ("Evil", "EVIL")));
        plainSel = ret.length >= 4 ? bytes4(ret) : bytes4(0);
    }
}

/// @dev Shared helpers for metadata / block-tracking tests.
abstract contract MetadataTestBase is QMSLaunchpadTestBase {
    uint256 internal constant MAX_META = 16_384;

    function _createMeta(string memory meta) internal returns (address token) {
        vm.prank(creator);
        token = launchpad.createTokenWithMetadata{value: CREATION_FEE}("Moon", "MOON", meta);
    }

    function _filled(uint256 len, bytes1 fill) internal pure returns (string memory) {
        bytes memory b = new bytes(len);
        for (uint256 i; i < len; ++i) {
            b[i] = fill;
        }
        return string(b);
    }

    function _pseudoRandom(uint256 len, uint256 seed) internal pure returns (string memory) {
        bytes memory b = new bytes(len);
        for (uint256 i; i < len; i += 32) {
            bytes32 w = keccak256(abi.encode(seed, i));
            for (uint256 j; j < 32 && i + j < len; ++j) {
                b[i + j] = w[j];
            }
        }
        return string(b);
    }

    /// @dev Logs emitted by the launchpad itself, in order.
    function _launchpadLogs(Vm.Log[] memory all) internal view returns (Vm.Log[] memory out) {
        uint256 n;
        for (uint256 i; i < all.length; ++i) {
            if (all[i].emitter == address(launchpad)) n++;
        }
        out = new Vm.Log[](n);
        n = 0;
        for (uint256 i; i < all.length; ++i) {
            if (all[i].emitter == address(launchpad)) out[n++] = all[i];
        }
    }

    function _assertSameInfoApartFromAddresses(address a, address b) internal view {
        QMSLaunchpad.TokenInfo memory x = launchpad.getTokenInfo(a);
        QMSLaunchpad.TokenInfo memory y = launchpad.getTokenInfo(b);
        assertEq(x.token, a);
        assertEq(y.token, b);
        assertTrue(x.token != y.token, "tokens differ");
        assertTrue(x.pair != y.pair, "pairs differ");
        assertEq(x.creator, y.creator, "creator");
        assertEq(x.createdAt, y.createdAt, "createdAt");
        assertEq(x.name, y.name, "name");
        assertEq(x.symbol, y.symbol, "symbol");
        assertEq(x.virtualQms, y.virtualQms, "virtualQms");
        assertEq(x.virtualTokens, y.virtualTokens, "virtualTokens");
        assertEq(x.realQms, y.realQms, "realQms");
        assertEq(x.curveTokensRemaining, y.curveTokensRemaining, "curveTokensRemaining");
        assertEq(x.graduated, y.graduated, "graduated");
        assertEq(x.graduationTargetAtCreate, y.graduationTargetAtCreate, "target");
        assertEq(x.initVirtualQms, y.initVirtualQms, "initVirtualQms");
        assertEq(x.createdBlock, y.createdBlock, "createdBlock");
        assertEq(x.graduatedBlock, y.graduatedBlock, "graduatedBlock");
    }
}
