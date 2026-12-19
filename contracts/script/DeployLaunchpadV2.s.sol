// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {QMSLaunchpadV2} from "../QMSLaunchpadV2.sol";
import {QMSLPVault} from "../QMSLPVault.sol";

/// @title Deployment script for QMSLaunchpadV2 on QMS Testnet 2
/// @notice Reads PRIVATE_KEY and PLATFORM_FEE_RECIPIENT (required). Optional: QWAP_ROUTER, FACTORY and WQMS_ADDRESS
/// (default to the swap-capable DEX deployed on chain 19480) and LP_VAULT (if unset, a permanent QMSLPVault is
/// deployed and used). ALLOW_ANY_CHAIN defaults to false.
/// @dev Run explicitly with:
/// forge script contracts/script/DeployLaunchpadV2.s.sol:DeployLaunchpadV2 --rpc-url https://rpc.testnet.qms.finance --chain-id 19480 --broadcast --legacy
contract DeployLaunchpadV2 is Script {
    function run() external returns (QMSLaunchpadV2 launchpad, address vault) {
        require(block.chainid == 19480 || vm.envOr("ALLOW_ANY_CHAIN", false), "DeployLaunchpadV2: WRONG_CHAIN");
        uint256 privateKey = vm.envUint("PRIVATE_KEY");
        address feeRecipient = vm.envAddress("PLATFORM_FEE_RECIPIENT");
        address router = vm.envOr("QWAP_ROUTER", address(0xfD58CC73DFEe8Cd848fEEEDBC6E44f844F5E88F6));
        address factory = vm.envOr("FACTORY", address(0xDA4f4E560A8CD1EaC53b19c0eE3AC230546b00Ec));
        address wqms = vm.envOr("WQMS_ADDRESS", address(0x60341e7303606Ed0E5B94a95B56a2150d2314432));
        vault = vm.envOr("LP_VAULT", address(0));
        require(feeRecipient != address(0), "DeployLaunchpadV2: ZERO_FEE_RECIPIENT");

        vm.startBroadcast(privateKey);
        if (vault == address(0)) vault = address(new QMSLPVault());
        launchpad = new QMSLaunchpadV2(feeRecipient, router, factory, wqms, vault);
        vm.stopBroadcast();

        require(address(launchpad.qwapRouter()) == router, "DeployLaunchpadV2: ROUTER");
        require(launchpad.factory() == factory && launchpad.wqms() == wqms, "DeployLaunchpadV2: DEX_MISMATCH");
        require(launchpad.lpVault() == vault, "DeployLaunchpadV2: VAULT");
        console2.log("QMSLaunchpadV2:", address(launchpad));
        console2.log("LP vault:", vault);
        console2.log(string.concat("NEXT_PUBLIC_LAUNCHPAD_V2_ADDRESS=", vm.toString(address(launchpad))));
        console2.log(string.concat("NEXT_PUBLIC_LP_VAULT_ADDRESS=", vm.toString(vault)));
    }
}
