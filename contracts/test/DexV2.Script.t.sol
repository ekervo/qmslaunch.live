// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {DexV2TestBase} from "./DexV2.Base.t.sol";
import {DeployDexV2} from "../script/DeployDexV2.s.sol";
import {QMSFactoryV2} from "../QMSFactoryV2.sol";
import {QMSRouterV2} from "../QMSRouterV2.sol";

/// @dev Case (8): run DeployDexV2 in-process. Env vars are process-global and forge runs test functions in
///      parallel, so every scenario that mutates env lives in ONE test function and runs sequentially.
contract DexV2ScriptTest is DexV2TestBase {
    // well-known anvil account #0
    string internal constant ANVIL_PK = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
    address internal constant ANVIL_ADDR = 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266;

    function test_DeployScript_AllScenarios() public {
        DeployDexV2 script = new DeployDexV2();
        vm.setEnv("PRIVATE_KEY", ANVIL_PK);

        // 1) happy path on chain 19480: defaults (feeSetter = deployer, WQMS = production address)
        vm.chainId(19480);
        (QMSFactoryV2 f, QMSRouterV2 r) = script.run();
        assertGt(address(f).code.length, 0);
        assertGt(address(r).code.length, 0);
        assertEq(r.factory(), address(f));
        assertEq(r.WETH(), WQMS);
        assertEq(r.WQMS(), WQMS);
        assertEq(f.feeToSetter(), ANVIL_ADDR, "default feeToSetter is the deployer");
        assertEq(f.feeTo(), address(0));
        assertEq(f.allPairsLength(), 0);

        // the deployed pair is fully functional through the deployed router
        vm.startPrank(alice);
        tokL.approve(address(r), type(uint256).max);
        r.addLiquidityETH{value: 10 ether}(TOKL, 100e18, 0, 0, alice, _dl());
        vm.stopPrank();
        assertEq(f.allPairsLength(), 1);

        // 2) wrong chain id reverts while ALLOW_ANY_CHAIN is unset
        vm.chainId(1);
        vm.expectRevert(bytes("DeployDexV2: WRONG_CHAIN"));
        script.run();
        vm.chainId(31337);
        vm.expectRevert(bytes("DeployDexV2: WRONG_CHAIN"));
        script.run();

        // 3) ALLOW_ANY_CHAIN=false explicitly still reverts
        vm.setEnv("ALLOW_ANY_CHAIN", "false");
        vm.expectRevert(bytes("DeployDexV2: WRONG_CHAIN"));
        script.run();

        // 4) ALLOW_ANY_CHAIN=true permits any chain; FEE_TO_SETTER override is honoured
        vm.setEnv("ALLOW_ANY_CHAIN", "true");
        vm.setEnv("FEE_TO_SETTER", vm.toString(feeSetter));
        (QMSFactoryV2 f2, QMSRouterV2 r2) = script.run();
        assertEq(f2.feeToSetter(), feeSetter);
        assertEq(r2.factory(), address(f2));
        assertEq(r2.WETH(), WQMS);
        assertTrue(address(f2) != address(f));

        // 5) WQMS_ADDRESS override: custom wrapper with code is bound; no-code address is rejected by the router
        address customWqms = address(new_weth());
        vm.setEnv("WQMS_ADDRESS", vm.toString(customWqms));
        (, QMSRouterV2 r3) = script.run();
        assertEq(r3.WETH(), customWqms);
        vm.setEnv("WQMS_ADDRESS", vm.toString(makeAddr("nocode")));
        vm.expectRevert(bytes("QMSRouterV2: NOT_A_CONTRACT"));
        script.run();

        // 6) zero addresses rejected by the script
        vm.setEnv("WQMS_ADDRESS", vm.toString(address(0)));
        vm.expectRevert(bytes("DeployDexV2: ZERO_ADDRESS"));
        script.run();
        vm.setEnv("WQMS_ADDRESS", vm.toString(WQMS));
        vm.setEnv("FEE_TO_SETTER", vm.toString(address(0)));
        vm.expectRevert(bytes("DeployDexV2: ZERO_ADDRESS"));
        script.run();
    }

    function new_weth() internal returns (address) {
        return address(new CodeStub());
    }
}

contract CodeStub {
    function ping() external pure returns (uint256) {
        return 1;
    }
}
