// SPDX-License-Identifier: GPL-3.0-or-later
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {console2} from "forge-std/console2.sol";
import {QMSFactoryV2} from "../QMSFactoryV2.sol";
import {QMSRouterV2} from "../QMSRouterV2.sol";

/// @title Deployment script for the QMS Testnet 2 V2 DEX
/// @notice Reads PRIVATE_KEY; FEE_TO_SETTER defaults to its address and WQMS_ADDRESS
/// defaults to the existing QMS Testnet 2 wrapper. ALLOW_ANY_CHAIN defaults to false.
/// @dev Run explicitly with:
/// forge script contracts/script/DeployDexV2.s.sol:DeployDexV2 --rpc-url https://rpc.testnet.qms.finance --chain-id 19480 --broadcast --legacy
contract DeployDexV2 is Script {
    /// @notice Deploy factory and router in one broadcast session and print frontend configuration.
    function run() external returns (QMSFactoryV2 dexFactory, QMSRouterV2 dexRouter) {
        require(block.chainid == 19480 || vm.envOr("ALLOW_ANY_CHAIN", false), "DeployDexV2: WRONG_CHAIN");
        uint256 privateKey = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(privateKey);
        address feeSetter = vm.envOr("FEE_TO_SETTER", deployer);
        address wqms = vm.envOr("WQMS_ADDRESS", address(0x60341e7303606Ed0E5B94a95B56a2150d2314432));
        require(feeSetter != address(0) && wqms != address(0), "DeployDexV2: ZERO_ADDRESS");

        vm.startBroadcast(privateKey);
        dexFactory = new QMSFactoryV2(feeSetter);
        dexRouter = new QMSRouterV2(address(dexFactory), wqms);
        vm.stopBroadcast();

        require(dexRouter.factory() == address(dexFactory), "DeployDexV2: FACTORY_MISMATCH");
        require(dexRouter.WETH() == wqms, "DeployDexV2: WQMS_MISMATCH");
        console2.log("QMSFactoryV2:", address(dexFactory));
        console2.log("QMSRouterV2:", address(dexRouter));
        console2.log(string.concat("NEXT_PUBLIC_DEX_FACTORY_V2_ADDRESS=", vm.toString(address(dexFactory))));
        console2.log(string.concat("NEXT_PUBLIC_DEX_ROUTER_V2_ADDRESS=", vm.toString(address(dexRouter))));
    }
}
