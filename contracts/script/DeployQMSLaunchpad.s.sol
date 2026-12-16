// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {QMSLaunchpad} from "../QMSLaunchpad.sol";

/// @notice Deployment entry point for QMS Testnet 2 (chain ID 19480).
/// @dev Run with --legacy for QMS legacy gas transactions:
/// forge script contracts/script/DeployQMSLaunchpad.s.sol:DeployQMSLaunchpad --rpc-url https://rpc.testnet.qms.finance --broadcast --legacy
contract DeployQMSLaunchpad is Script {
    /// @notice Reads the signing key, platform recipient, and QWAP router from the environment.
    function run() external returns (QMSLaunchpad launchpad) {
        address platformFeeRecipient = vm.envAddress("PLATFORM_FEE_RECIPIENT");
        address router = vm.envAddress("QWAP_ROUTER_ADDRESS");
        uint256 privateKey = vm.envUint("PRIVATE_KEY");

        vm.startBroadcast(privateKey);
        launchpad = new QMSLaunchpad(platformFeeRecipient, router);
        vm.stopBroadcast();

        console2.log("QMSLaunchpad deployed at:", address(launchpad));
        console2.log("Owner:", launchpad.owner());
        console2.log("Default graduation target (QMS wei):", launchpad.graduationTarget());
        console2.log("Default creation fee (QMS wei):", launchpad.creationFee());
    }
}
