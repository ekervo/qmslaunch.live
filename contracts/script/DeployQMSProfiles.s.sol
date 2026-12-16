// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {QMSProfiles} from "../QMSProfiles.sol";

/// @title DeployQMSProfiles
/// @notice Deploy QMSProfiles using PRIVATE_KEY and log its address.
/// @dev Run with forge script contracts/script/DeployQMSProfiles.s.sol:DeployQMSProfiles
/// --rpc-url https://rpc.testnet.qms.finance --broadcast --legacy
/// Registry labels are unverified, self-chosen, non-unique, and not proof of identity.
contract DeployQMSProfiles is Script {
    /// @notice Broadcast a new, ownerless and non-upgradeable registry deployment.
    /// @dev Reads PRIVATE_KEY only through Foundry's environment cheatcode.
    /// @return profiles Newly deployed registry.
    function run() external returns (QMSProfiles profiles) {
        uint256 privateKey = vm.envUint("PRIVATE_KEY");
        vm.startBroadcast(privateKey);
        profiles = new QMSProfiles();
        vm.stopBroadcast();
        console2.log("QMSProfiles deployed at:", address(profiles));
    }
}
