// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {QMSLaunchpad, LaunchpadToken} from "../QMSLaunchpad.sol";
import {Rejector} from "./QMSLaunchpad.Base.t.sol";
import {MetadataTestBase, MetaReentrantRecipient} from "./QMSLaunchpad.MetadataBase.t.sol";

contract QMSLaunchpadMetadataTest is MetadataTestBase {
    bytes32 internal constant SIG_CREATED = keccak256("TokenCreated(address,address,string,string,uint256)");
    bytes32 internal constant SIG_META = keccak256("TokenMetadata(address,address,string)");

    function test_MaxMetadataBytesConstant() public view {
        assertEq(launchpad.MAX_METADATA_BYTES(), 16_384);
    }

    // ───── parity: fee handling ─────
    function test_Meta_ForwardsExactFeeImmediately() public {
        uint256 before = platform.balance;
        address token = _createMeta("hello");
        assertEq(platform.balance - before, CREATION_FEE, "platform got exact fee");
        assertEq(address(launchpad).balance, 0, "launchpad retains nothing");
        assertEq(creator.balance, 100 ether - CREATION_FEE);
        assertTrue(token != address(0));
    }

    function test_Meta_RevertsOnWrongFee() public {
        vm.startPrank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.IncorrectCreationFee.selector, 0, CREATION_FEE));
        launchpad.createTokenWithMetadata("Moon", "MOON", "m");
        vm.expectRevert(
            abi.encodeWithSelector(QMSLaunchpad.IncorrectCreationFee.selector, CREATION_FEE + 1, CREATION_FEE)
        );
        launchpad.createTokenWithMetadata{value: CREATION_FEE + 1}("Moon", "MOON", "m");
        vm.expectRevert(
            abi.encodeWithSelector(QMSLaunchpad.IncorrectCreationFee.selector, CREATION_FEE - 1, CREATION_FEE)
        );
        launchpad.createTokenWithMetadata{value: CREATION_FEE - 1}("Moon", "MOON", "m");
        vm.stopPrank();
        assertEq(launchpad.allTokensLength(), 0);
    }

    function test_Meta_FeeFollowsOwnerUpdatedFee() public {
        vm.prank(launchpad.owner());
        launchpad.setLaunchParams(GRAD, 0.5 ether);
        vm.startPrank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.IncorrectCreationFee.selector, CREATION_FEE, 0.5 ether));
        launchpad.createTokenWithMetadata{value: CREATION_FEE}("Moon", "MOON", "m");
        uint256 before = platform.balance;
        launchpad.createTokenWithMetadata{value: 0.5 ether}("Moon", "MOON", "m");
        vm.stopPrank();
        assertEq(platform.balance - before, 0.5 ether);
    }

    function test_Meta_RevertsWhenPlatformRejectsFee() public {
        Rejector bad = new Rejector();
        QMSLaunchpad lp2 = new QMSLaunchpad(address(bad), address(router));
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.QmsTransferFailed.selector, address(bad)));
        lp2.createTokenWithMetadata{value: CREATION_FEE}("Moon", "MOON", "m");
    }

    // ───── parity: name / symbol limits ─────
    function test_Meta_RevertsOnBadNameOrSymbol() public {
        vm.startPrank(creator);
        vm.expectRevert(QMSLaunchpad.InvalidNameLength.selector);
        launchpad.createTokenWithMetadata{value: CREATION_FEE}("", "MOON", "m");
        vm.expectRevert(QMSLaunchpad.InvalidNameLength.selector);
        launchpad.createTokenWithMetadata{value: CREATION_FEE}(string(new bytes(65)), "MOON", "m");
        vm.expectRevert(QMSLaunchpad.InvalidSymbolLength.selector);
        launchpad.createTokenWithMetadata{value: CREATION_FEE}("Moon", "", "m");
        vm.expectRevert(QMSLaunchpad.InvalidSymbolLength.selector);
        launchpad.createTokenWithMetadata{value: CREATION_FEE}("Moon", string(new bytes(17)), "m");
        // boundary lengths are accepted
        address t = launchpad.createTokenWithMetadata{value: CREATION_FEE}(
            _filled(64, "n"), _filled(16, "s"), "m"
        );
        vm.stopPrank();
        assertEq(bytes(launchpad.getTokenInfo(t).name).length, 64);
        assertEq(bytes(launchpad.getTokenInfo(t).symbol).length, 16);
    }

    // ───── parity: stored info + supply ─────
    function test_Meta_StoredInfoIdenticalToPlainCreateApartFromAddresses() public {
        address plain = _create();
        address withMeta = _createMeta("some metadata");
        address withEmpty = _createMeta("");
        _assertSameInfoApartFromAddresses(plain, withMeta);
        _assertSameInfoApartFromAddresses(plain, withEmpty);
        _assertSameInfoApartFromAddresses(withMeta, withEmpty);
        assertEq(launchpad.allTokensLength(), 3);
        assertEq(launchpad.allTokens(1), withMeta);
        assertEq(launchpad.allTokens(2), withEmpty);
    }

    function test_Meta_StoresExpectedInitialInfo() public {
        address token = _createMeta("m");
        QMSLaunchpad.TokenInfo memory i = launchpad.getTokenInfo(token);
        assertEq(i.creator, creator);
        assertEq(i.createdAt, T0);
        assertEq(i.name, "Moon");
        assertEq(i.symbol, "MOON");
        assertEq(i.virtualQms, INIT);
        assertEq(i.virtualTokens, VT0);
        assertEq(i.realQms, 0);
        assertEq(i.curveTokensRemaining, CURVE);
        assertEq(i.graduationTargetAtCreate, GRAD);
        assertEq(i.initVirtualQms, INIT);
        assertFalse(i.graduated);
        assertEq(IERC20(token).totalSupply(), SUPPLY);
        assertEq(IERC20(token).balanceOf(address(launchpad)), SUPPLY);
        assertEq(LaunchpadToken(token).pair(), i.pair);
        assertFalse(LaunchpadToken(token).tradingEnabled());
    }

    function test_Meta_TokenTradesLikePlainToken() public {
        address plain = _create();
        address withMeta = _createMeta(_filled(500, "x"));
        (uint256 a1, uint256 a2, uint256 a3, uint256 a4, uint256 a5) = launchpad.quoteBuy(plain, 3 ether);
        (uint256 b1, uint256 b2, uint256 b3, uint256 b4, uint256 b5) = launchpad.quoteBuy(withMeta, 3 ether);
        assertEq(a1, b1);
        assertEq(a2, b2);
        assertEq(a3, b3);
        assertEq(a4, b4);
        assertEq(a5, b5);
        assertEq(_buy(alice, plain, 3 ether), _buy(alice, withMeta, 3 ether));
    }

    // ───── parity: pair handling ─────
    function test_Meta_CreatesPairExactlyOnceWhenNoneExists() public {
        address token = _createMeta("m");
        assertEq(factory.createPairCalls(), 1);
        assertEq(factory.allPairsLength(), 1);
        assertEq(launchpad.getTokenInfo(token).pair, factory.getPair(token, address(weth)));
        assertTrue(launchpad.getTokenInfo(token).pair != address(0));
    }

    function test_Meta_ReusesPairPrecreatedByAttacker() public {
        address predicted = vm.computeCreateAddress(address(launchpad), vm.getNonce(address(launchpad)));
        vm.prank(makeAddr("attacker"));
        address attackerPair = factory.createPair(predicted, address(weth));

        address token = _createMeta("m"); // must not revert with PAIR_EXISTS
        assertEq(token, predicted);
        assertEq(launchpad.getTokenInfo(token).pair, attackerPair, "existing pair adopted");
        assertEq(LaunchpadToken(token).pair(), attackerPair);
        assertEq(factory.createPairCalls(), 1, "launchpad did not call createPair");
    }

    // ───── events: content and ordering ─────
    function test_Meta_EmitsTokenCreatedThenTokenMetadataAdjacent() public {
        string memory meta = "{\"description\":\"to the moon\"}";
        vm.recordLogs();
        address token = _createMeta(meta);
        Vm.Log[] memory all = vm.getRecordedLogs();

        // locate TokenCreated among all logs; TokenMetadata must immediately follow and be the last log.
        uint256 idx = type(uint256).max;
        for (uint256 i; i < all.length; ++i) {
            if (all[i].emitter == address(launchpad) && all[i].topics[0] == SIG_CREATED) idx = i;
        }
        assertTrue(idx != type(uint256).max, "TokenCreated emitted");
        assertEq(all.length, idx + 2, "TokenMetadata is the last log of the tx");
        Vm.Log memory created = all[idx];
        Vm.Log memory metaLog = all[idx + 1];

        assertEq(metaLog.emitter, address(launchpad));
        assertEq(metaLog.topics.length, 3);
        assertEq(metaLog.topics[0], SIG_META);
        assertEq(address(uint160(uint256(metaLog.topics[1]))), token, "indexed token");
        assertEq(address(uint160(uint256(metaLog.topics[2]))), creator, "indexed creator");
        assertEq(abi.decode(metaLog.data, (string)), meta, "metadata payload");

        assertEq(address(uint160(uint256(created.topics[1]))), token);
        assertEq(address(uint160(uint256(created.topics[2]))), creator);
        (string memory n, string memory s, uint256 ts) = abi.decode(created.data, (string, string, uint256));
        assertEq(n, "Moon");
        assertEq(s, "MOON");
        assertEq(ts, T0);
    }

    function test_Meta_ExpectEmitBothEventsInOrder() public {
        vm.expectEmit(false, true, false, true, address(launchpad));
        emit QMSLaunchpad.TokenCreated(address(0), creator, "Moon", "MOON", T0);
        vm.expectEmit(false, true, false, true, address(launchpad));
        emit QMSLaunchpad.TokenMetadata(address(0), creator, "ipfs://cid");
        _createMeta("ipfs://cid");
    }

    function test_Meta_EmptyMetadataEmitsNoTokenMetadata() public {
        vm.recordLogs();
        _createMeta("");
        Vm.Log[] memory lp = _launchpadLogs(vm.getRecordedLogs());
        assertEq(lp.length, 1, "only TokenCreated from launchpad");
        assertEq(lp[0].topics[0], SIG_CREATED);
    }

    function test_PlainCreate_EmitsNoTokenMetadata() public {
        vm.recordLogs();
        _create();
        Vm.Log[] memory lp = _launchpadLogs(vm.getRecordedLogs());
        assertEq(lp.length, 1);
        assertEq(lp[0].topics[0], SIG_CREATED);
    }

    function test_Meta_NonAsciiAndBinaryMetadataRoundTrips() public {
        string memory meta = unicode"héllo 🚀 \x00 \x01 end";
        vm.recordLogs();
        _createMeta(meta);
        Vm.Log[] memory lp = _launchpadLogs(vm.getRecordedLogs());
        assertEq(lp.length, 2);
        assertEq(abi.decode(lp[1].data, (string)), meta);
    }

    function test_Meta_CreatorIsMsgSenderNotRecipient() public {
        vm.recordLogs();
        vm.prank(alice);
        address token = launchpad.createTokenWithMetadata{value: CREATION_FEE}("A", "A", "mine");
        Vm.Log[] memory lp = _launchpadLogs(vm.getRecordedLogs());
        assertEq(address(uint160(uint256(lp[1].topics[2]))), alice);
        assertEq(launchpad.getTokenInfo(token).creator, alice);
    }

    // ───── size boundary ─────
    function test_Meta_ExactlyMaxSizeAccepted() public {
        string memory meta = _filled(MAX_META, "a");
        assertEq(bytes(meta).length, 16_384);
        vm.recordLogs();
        address token = _createMeta(meta);
        Vm.Log[] memory lp = _launchpadLogs(vm.getRecordedLogs());
        assertEq(lp.length, 2);
        assertEq(abi.decode(lp[1].data, (string)), meta, "full payload emitted");
        assertEq(launchpad.getTokenInfo(token).token, token);
    }

    function test_Meta_OneByteOverMaxReverts() public {
        string memory meta = _filled(MAX_META + 1, "a");
        uint256 pBefore = platform.balance;
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.MetadataTooLarge.selector, 16_385, 16_384));
        launchpad.createTokenWithMetadata{value: CREATION_FEE}("Moon", "MOON", meta);
        assertEq(launchpad.allTokensLength(), 0, "no token created");
        assertEq(platform.balance, pBefore, "fee not charged");
        assertEq(creator.balance, 100 ether);
        assertEq(factory.createPairCalls(), 0);
    }

    function test_Meta_FarOverMaxReverts() public {
        string memory meta = _filled(100_000, "a");
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.MetadataTooLarge.selector, 100_000, 16_384));
        launchpad.createTokenWithMetadata{value: CREATION_FEE}("Moon", "MOON", meta);
    }

    function test_Meta_LimitCountsBytesNotCharacters() public {
        // "€" is 3 bytes in UTF-8: 5461 * 3 = 16383 (+1 ASCII = 16384 ok), 5462 * 3 = 16386 over.
        string memory ok = string.concat(_repeat(unicode"€", 5461), "a");
        assertEq(bytes(ok).length, 16_384);
        _createMeta(ok);
        string memory over = _repeat(unicode"€", 5462);
        assertEq(bytes(over).length, 16_386);
        vm.prank(creator);
        vm.expectRevert(abi.encodeWithSelector(QMSLaunchpad.MetadataTooLarge.selector, 16_386, 16_384));
        launchpad.createTokenWithMetadata{value: CREATION_FEE}("Moon", "MOON", over);
    }

    function _repeat(string memory s, uint256 n) internal pure returns (string memory out) {
        bytes memory u = bytes(s);
        bytes memory b = new bytes(u.length * n);
        for (uint256 i; i < n; ++i) {
            for (uint256 j; j < u.length; ++j) {
                b[i * u.length + j] = u[j];
            }
        }
        return string(b);
    }

    // ───── nonReentrant ─────
    function _reentrantSetup() internal returns (MetaReentrantRecipient rec) {
        rec = new MetaReentrantRecipient();
        launchpad = new QMSLaunchpad(address(rec), address(router));
        rec.arm(true);
    }

    function test_Meta_NonReentrantAgainstReentrantPlatformRecipient() public {
        MetaReentrantRecipient rec = _reentrantSetup();
        address token = _createMeta("outer");
        assertEq(rec.receiveCount(), 1, "recipient was paid and tried to re-enter");
        assertFalse(rec.metaOk(), "re-entrant createTokenWithMetadata blocked");
        assertEq(rec.metaSel(), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertFalse(rec.plainOk(), "re-entrant createToken blocked");
        assertEq(rec.plainSel(), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(launchpad.allTokensLength(), 1, "only the outer token exists");
        assertEq(launchpad.allTokens(0), token);
        // the recipient keeps the forwarded fee(s): just the outer one
        assertEq(address(rec).balance, CREATION_FEE);
        assertEq(address(launchpad).balance, 0);
    }

    function test_PlainCreate_NonReentrantAgainstReentrantRecipientUsingMetaPath() public {
        MetaReentrantRecipient rec = _reentrantSetup();
        _create();
        assertFalse(rec.metaOk(), "meta path cannot be entered from plain create");
        assertEq(rec.metaSel(), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(launchpad.allTokensLength(), 1);
    }

    function test_Meta_GuardReleasedAfterCreate() public {
        MetaReentrantRecipient rec = _reentrantSetup();
        _createMeta("one");
        rec.arm(false);
        _createMeta("two");
        _create();
        assertEq(launchpad.allTokensLength(), 3);
    }
}
