// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {LaunchpadV2Base} from "./LaunchpadV2.Base.t.sol";
import {QMSLaunchpad, LaunchpadToken} from "../QMSLaunchpad.sol";
import {QMSLaunchpadV2} from "../QMSLaunchpadV2.sol";
import {QMSLPVault} from "../QMSLPVault.sol";
import {QMSFactoryV2} from "../QMSFactoryV2.sol";
import {QMSRouterV2} from "../QMSRouterV2.sol";
import {QMSPairV2} from "../QMSPairV2.sol";
import {DeployLaunchpadV2} from "../script/DeployLaunchpadV2.s.sol";

/// @dev V1 (immutable, audited) and V2 launchpads share one factory/router.
contract LaunchpadV2CoexistTest is LaunchpadV2Base {
    QMSLaunchpad internal v1;

    function setUp() public override {
        super.setUp();
        v1 = new QMSLaunchpad(platform, address(router));
    }

    function _createV1() internal returns (address t) {
        uint256 fee = v1.creationFee();
        vm.prank(creator);
        t = v1.createToken{value: fee}("OldMoon", "OLD");
    }

    function _assertV1Graduated(address t) internal view {
        QMSLaunchpad.TokenInfo memory info = v1.getTokenInfo(t);
        QMSPairV2 pair = _pair(t, WQMS);
        assertTrue(info.graduated, "v1 graduated");
        assertEq(info.pair, address(pair));
        assertTrue(LaunchpadToken(t).tradingEnabled());
        (uint256 rT, uint256 rW) = _res(t, WQMS);
        assertEq(rT, LP_SUPPLY);
        assertEq(rW, GRAD);
        assertEq(pair.balanceOf(DEAD), Math.sqrt(LP_SUPPLY * GRAD) - MIN_LIQ, "V1 LP burned to 0xdEaD");
        assertEq(pair.balanceOf(address(0)), MIN_LIQ);
        assertEq(IERC20(t).balanceOf(address(v1)), 0);
    }

    function test_Coexist_V1PairIsCreatedAtCreationV2PairIsNot() public {
        address t1 = _createV1();
        address t2 = _create();
        assertTrue(factory.getPair(t1, WQMS) != address(0), "V1 behaviour unchanged");
        assertEq(factory.getPair(t2, WQMS), address(0), "V2 defers pair creation");
        assertEq(factory.allPairsLength(), 1);
    }

    function test_Coexist_V1TokenStillGraduatesThroughNewRouterExactlyAsBefore() public {
        address t1 = _createV1();
        address t2 = _create();
        vm.prank(alice);
        v1.buy{value: 2 * GRAD}(t1, 0);
        _assertV1Graduated(t1);
        // V2 token is untouched by V1 activity
        assertFalse(lpad.getTokenInfo(t2).graduated);
        assertEq(factory.getPair(t2, WQMS), address(0));
        _graduateViaBuy(t2);
        _assertGraduatedCommon(t2);
        _assertV1Graduated(t1); // V1 state unaffected by V2 graduation
        assertEq(factory.allPairsLength(), 2);
        assertTrue(address(_pair(t1, WQMS)) != address(_pair(t2, WQMS)));
    }

    function test_Coexist_InterleavedGraduationsAndMultiHopSwap() public {
        address t1 = _createV1();
        address t2 = _create();
        address t3 = _createV1();
        address t4 = _create();
        _graduateViaBuy(t4);
        vm.prank(alice);
        v1.buy{value: 2 * GRAD}(t3, 0);
        _graduateViaBuy(t2);
        vm.prank(alice);
        v1.buy{value: 2 * GRAD}(t1, 0);
        _assertV1Graduated(t1);
        _assertV1Graduated(t3);
        _assertGraduatedCommon(t2);
        _assertGraduatedCommon(t4);
        assertEq(factory.allPairsLength(), 4);

        // V1 token -> WQMS -> V2 token through the shared router, exact quotes
        uint256 amtIn = 1_000_000 ether;
        address[] memory path = _path3(t1, WQMS, t2);
        uint256[] memory q = router.getAmountsOut(amtIn, path);
        (uint256 r1T, uint256 r1W) = _res(t1, WQMS);
        uint256 mid = _out(amtIn, r1T, r1W);
        (uint256 r2T, uint256 r2W) = _res(t2, WQMS);
        uint256 end = _out(mid, r2W, r2T);
        assertEq(q[1], mid);
        assertEq(q[2], end);
        vm.startPrank(alice);
        IERC20(t1).approve(address(router), amtIn);
        uint256 before = IERC20(t2).balanceOf(bob);
        router.swapExactTokensForTokens(amtIn, end, path, bob, _dl());
        vm.stopPrank();
        assertEq(IERC20(t2).balanceOf(bob) - before, end);
    }

    function test_Coexist_V2CannotBeTrickedByV1PairState() public {
        // the V1 launchpad and the V2 one are independent: a V2 token is unknown to V1 and vice versa
        address t1 = _createV1();
        address t2 = _create();
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.UnknownToken.selector, t2));
        v1.getTokenInfo(t2);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.UnknownToken.selector, t1));
        lpad.getTokenInfo(t1);
    }
}

/// @dev Case: run DeployLaunchpadV2 in-process. Env vars are process-global, so every scenario that mutates env lives
/// in ONE test function and runs sequentially.
contract LaunchpadV2ScriptTest is LaunchpadV2Base {
    string internal constant ANVIL_PK = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
    address internal constant ANVIL_ADDR = 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266;
    address internal constant DEF_ROUTER = 0xfD58CC73DFEe8Cd848fEEEDBC6E44f844F5E88F6;
    address internal constant DEF_FACTORY = 0xDA4f4E560A8CD1EaC53b19c0eE3AC230546b00Ec;

    DeployLaunchpadV2 internal script;

    function _baseEnv() internal {
        vm.setEnv("PRIVATE_KEY", ANVIL_PK);
        vm.setEnv("PLATFORM_FEE_RECIPIENT", vm.toString(platform));
        vm.setEnv("WQMS_ADDRESS", vm.toString(WQMS));
        vm.setEnv("ALLOW_ANY_CHAIN", "false");
        vm.setEnv("LP_VAULT", vm.toString(address(0)));
    }

    function test_DeployScript_AllScenarios() public {
        script = new DeployLaunchpadV2();
        vm.chainId(19480);
        _baseEnv();
        vm.setEnv("QWAP_ROUTER", vm.toString(DEF_ROUTER));
        vm.setEnv("FACTORY", vm.toString(DEF_FACTORY));

        // 1) default DEX addresses have no code yet -> constructor rejects them
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.NotAContract.selector, DEF_ROUTER));
        script.run();
        vm.stopBroadcast(); // a revert after startBroadcast leaves the broadcast open inside a test

        // 2) production-default addresses: deploy the real DEX AT the default addresses
        deployCodeTo("QMSFactoryV2.sol:QMSFactoryV2", abi.encode(feeSetter), DEF_FACTORY);
        deployCodeTo("QMSRouterV2.sol:QMSRouterV2", abi.encode(DEF_FACTORY, WQMS), DEF_ROUTER);
        _baseEnv();
        vm.setEnv("QWAP_ROUTER", vm.toString(DEF_ROUTER));
        vm.setEnv("FACTORY", vm.toString(DEF_FACTORY));
        (QMSLaunchpadV2 l, address v) = script.run();
        assertEq(address(l.qwapRouter()), DEF_ROUTER);
        assertEq(l.factory(), DEF_FACTORY);
        assertEq(l.wqms(), WQMS);
        assertEq(l.platformFeeRecipient(), platform);
        assertEq(l.owner(), ANVIL_ADDR, "deployer owns the launchpad");
        assertEq(l.lpVault(), v);
        assertGt(v.code.length, 0, "vault auto-deployed when LP_VAULT is unset");
        assertEq(QMSLPVault(v).lockedBalance(WQMS), 0, "vault is a QMSLPVault");
        assertGt(address(l).code.length, 0);

        // the script-deployed launchpad really works end to end with its auto-deployed vault
        vm.prank(creator);
        address token = l.createToken{value: 0.1 ether}("Scr", "SCR");
        vm.prank(alice);
        l.buy{value: 2000 ether}(token, 0);
        QMSPairV2 pair = QMSPairV2(QMSFactoryV2(DEF_FACTORY).getPair(token, WQMS));
        assertTrue(address(pair) != address(0));
        assertEq(l.getTokenInfo(token).pair, address(pair));
        assertEq(pair.balanceOf(v), pair.totalSupply() - MIN_LIQ);
        assertEq(QMSLPVault(v).lockedBalance(address(pair)), pair.totalSupply() - MIN_LIQ);

        // 3) every run deploys a fresh vault when LP_VAULT is unset
        (QMSLaunchpadV2 l2, address v2) = script.run();
        assertTrue(v2 != v && address(l2) != address(l));

        // 4) LP_VAULT override: burn address and an existing contract are used as is
        vm.setEnv("LP_VAULT", vm.toString(DEAD));
        (QMSLaunchpadV2 l3, address v3) = script.run();
        assertEq(v3, DEAD);
        assertEq(l3.lpVault(), DEAD);
        vm.setEnv("LP_VAULT", vm.toString(v));
        (QMSLaunchpadV2 l4, address v4) = script.run();
        assertEq(v4, v);
        assertEq(l4.lpVault(), v);

        // 5) an EOA vault is rejected by the launchpad constructor
        vm.setEnv("LP_VAULT", vm.toString(makeAddr("walletVault")));
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpadV2.NotAContract.selector, makeAddr("walletVault")));
        script.run();
        vm.stopBroadcast();
        vm.setEnv("LP_VAULT", vm.toString(address(0)));

        // 6) mismatching factory override -> RouterMismatch
        vm.setEnv("FACTORY", vm.toString(address(factory)));
        vm.expectRevert(QMSLaunchpadV2.RouterMismatch.selector);
        script.run();
        vm.stopBroadcast();

        // 7) overrides (router/factory/wqms from the shared fixture)
        vm.setEnv("QWAP_ROUTER", vm.toString(address(router)));
        (QMSLaunchpadV2 l5,) = script.run();
        assertEq(address(l5.qwapRouter()), address(router));
        assertEq(l5.factory(), address(factory));

        // 8) zero fee recipient rejected by the script
        vm.setEnv("PLATFORM_FEE_RECIPIENT", vm.toString(address(0)));
        vm.expectRevert(bytes("DeployLaunchpadV2: ZERO_FEE_RECIPIENT"));
        script.run();
        vm.setEnv("PLATFORM_FEE_RECIPIENT", vm.toString(platform));

        // 9) wrong chain id reverts unless ALLOW_ANY_CHAIN
        vm.setEnv("ALLOW_ANY_CHAIN", "false");
        vm.chainId(1);
        vm.expectRevert(bytes("DeployLaunchpadV2: WRONG_CHAIN"));
        script.run();
        vm.chainId(31337);
        vm.expectRevert(bytes("DeployLaunchpadV2: WRONG_CHAIN"));
        script.run();
        vm.setEnv("ALLOW_ANY_CHAIN", "true");
        (QMSLaunchpadV2 l6, address v6) = script.run();
        assertEq(l6.lpVault(), v6);
        assertGt(v6.code.length, 0);
        vm.setEnv("ALLOW_ANY_CHAIN", "false");
    }
}
