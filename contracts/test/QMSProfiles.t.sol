// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {QMSProfiles} from "../QMSProfiles.sol";

contract QMSProfilesTest is Test {
    QMSProfiles internal p;
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    function setUp() public {
        p = new QMSProfiles();
    }

    // ---------- helpers ----------
    function _set(address who, string memory n) internal {
        vm.prank(who);
        p.setName(n);
    }

    function _rep(bytes1 c, uint256 n) internal pure returns (string memory) {
        bytes memory b = new bytes(n);
        for (uint256 i = 0; i < n; i++) {
            b[i] = c;
        }
        return string(b);
    }

    function _expectInvalidChar(bytes memory name, uint256 idx) internal {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QMSProfiles.InvalidCharacter.selector, idx));
        p.setName(string(name));
    }

    // ---------- constants ----------
    function test_MaxNameBytesIs24() public view {
        assertEq(p.MAX_NAME_BYTES(), 24);
    }

    // ---------- setName basics ----------
    function test_SetNameStoresName() public {
        _set(alice, "Alice");
        assertEq(p.nameOf(alice), "Alice");
    }

    function test_SetNameEmitsNameSet() public {
        vm.expectEmit(true, false, false, true, address(p));
        emit QMSProfiles.NameSet(alice, "Alice");
        _set(alice, "Alice");
    }

    function test_CallerOnlyChangesOwnLabel() public {
        _set(bob, "Bob");
        _set(alice, "Alice");
        assertEq(p.nameOf(bob), "Bob");
        assertEq(p.nameOf(alice), "Alice");
        _set(alice, "Alice2");
        assertEq(p.nameOf(bob), "Bob");
        assertEq(p.nameOf(carol), "");
    }

    function test_OverwriteReplacesName() public {
        _set(alice, "first name that is long");
        _set(alice, "second");
        assertEq(p.nameOf(alice), "second");
    }

    function test_OverwriteWithLongerThanPreviousShort() public {
        _set(alice, "a");
        _set(alice, _rep("b", 24));
        assertEq(p.nameOf(alice), _rep("b", 24));
        _set(alice, "c");
        assertEq(p.nameOf(alice), "c");
    }

    function test_EmptyStringClearsAndEmits() public {
        _set(alice, "Alice");
        vm.expectEmit(true, false, false, true, address(p));
        emit QMSProfiles.NameSet(alice, "");
        _set(alice, "");
        assertEq(p.nameOf(alice), "");
    }

    function test_EmptyStringOnUnsetEmits() public {
        vm.expectEmit(true, false, false, true, address(p));
        emit QMSProfiles.NameSet(alice, "");
        _set(alice, "");
        assertEq(p.nameOf(alice), "");
    }

    function test_ClearDoesNotAffectOthers() public {
        _set(alice, "Alice");
        _set(bob, "Bob");
        _set(alice, "");
        assertEq(p.nameOf(bob), "Bob");
    }

    // ---------- length ----------
    function test_Exactly24BytesAccepted() public {
        string memory n = _rep("a", 24);
        _set(alice, n);
        assertEq(p.nameOf(alice), n);
    }

    function test_25BytesReverts() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QMSProfiles.NameTooLong.selector, 25, 24));
        p.setName(_rep("a", 25));
    }

    function test_25BytesRevertDoesNotChangeExisting() public {
        _set(alice, "keep");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QMSProfiles.NameTooLong.selector, 25, 24));
        p.setName(_rep("a", 25));
        assertEq(p.nameOf(alice), "keep");
    }

    function test_TooLongTakesPrecedenceOverInvalidChar() public {
        bytes memory b = new bytes(30); // all 0x00
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QMSProfiles.NameTooLong.selector, 30, 24));
        p.setName(string(b));
    }

    // ---------- multibyte UTF-8 ----------
    function test_VietnameseWithin24BytesAccepted() public {
        // "Nguyễn Văn Ạ" : multibyte accents, well within 24 bytes
        string memory n = unicode"Nguyễn Văn Ạ";
        assertLe(bytes(n).length, 24);
        assertGt(bytes(n).length, 12); // more bytes than characters
        _set(alice, n);
        assertEq(p.nameOf(alice), n);
    }

    function test_VietnameseExactly24BytesAccepted() public {
        // 'ễ' = 3 bytes (E1 BB 85); 8 x 3 = 24
        string memory n = unicode"ễễễễễễễễ";
        assertEq(bytes(n).length, 24);
        _set(alice, n);
        assertEq(p.nameOf(alice), n);
    }

    function test_VietnameseBeyond24BytesReverts() public {
        // 9 x 3 = 27 bytes though only 9 characters
        string memory n = unicode"ễễễễễễễễễ";
        assertEq(bytes(n).length, 27);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QMSProfiles.NameTooLong.selector, 27, 24));
        p.setName(n);
    }

    function test_EmojiSixTimes4BytesAccepted() public {
        string memory n = unicode"😀😀😀😀😀😀"; // 6 * 4 = 24 bytes
        assertEq(bytes(n).length, 24);
        _set(alice, n);
        assertEq(p.nameOf(alice), n);
    }

    function test_EmojiSevenReverts() public {
        string memory n = unicode"😀😀😀😀😀😀😀"; // 28 bytes
        assertEq(bytes(n).length, 28);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QMSProfiles.NameTooLong.selector, 28, 24));
        p.setName(n);
    }

    function test_MixedAsciiAndEmoji25BytesReverts() public {
        // 21 ascii + 1 emoji (4) = 25 bytes
        string memory n = string.concat(_rep("a", 21), unicode"😀");
        assertEq(bytes(n).length, 25);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QMSProfiles.NameTooLong.selector, 25, 24));
        p.setName(n);
    }

    function test_MixedAsciiAndEmoji24BytesAccepted() public {
        string memory n = string.concat(_rep("a", 20), unicode"😀");
        assertEq(bytes(n).length, 24);
        _set(alice, n);
        assertEq(p.nameOf(alice), n);
    }

    // ---------- control characters ----------
    function test_NulByteAtIndex0Reverts() public {
        _expectInvalidChar(hex"00", 0);
    }

    function test_NulByteMiddleReverts() public {
        _expectInvalidChar(hex"61620063", 2);
    }

    function test_0x1fByteReverts() public {
        _expectInvalidChar(hex"6161611f", 3);
    }

    function test_0x7fByteReverts() public {
        _expectInvalidChar(hex"617f", 1);
    }

    function test_NewlineReverts() public {
        _expectInvalidChar("ab\ncd", 2);
    }

    function test_TabReverts() public {
        _expectInvalidChar("a\tb", 1);
    }

    function test_CarriageReturnReverts() public {
        _expectInvalidChar("ab\r", 2);
    }

    function test_FirstInvalidIndexReported() public {
        _expectInvalidChar(hex"6161096162007f", 2);
    }

    function test_ControlByteAtIndex23Reverts() public {
        bytes memory b = bytes(_rep("a", 24));
        b[23] = 0x0a;
        _expectInvalidChar(b, 23);
    }

    function test_InvalidCharBeforeWhitespaceCheck() public {
        // leading space AND control byte: character check runs first
        _expectInvalidChar(hex"200a", 1);
    }

    function test_0x20And0x7eAccepted() public {
        // 0x20 inner and 0x7e are the valid boundaries
        bytes memory b = hex"617e206162";
        _set(alice, string(b));
        assertEq(bytes(p.nameOf(alice)), b);
    }

    function test_HighBytesAccepted() public {
        // bytes >= 0x80 accepted without UTF-8 validation (incl. invalid UTF-8)
        bytes memory b = hex"80ff8081fe";
        _set(alice, string(b));
        assertEq(bytes(p.nameOf(alice)), b);
    }

    function test_InvalidCharRevertDoesNotChangeExisting() public {
        _set(alice, "keep");
        _expectInvalidChar("a\nb", 1);
        assertEq(p.nameOf(alice), "keep");
    }

    // ---------- whitespace ----------
    function test_LeadingSpaceReverts() public {
        vm.prank(alice);
        vm.expectRevert(QMSProfiles.InvalidWhitespace.selector);
        p.setName(" abc");
    }

    function test_TrailingSpaceReverts() public {
        vm.prank(alice);
        vm.expectRevert(QMSProfiles.InvalidWhitespace.selector);
        p.setName("abc ");
    }

    function test_InnerSpacesAccepted() public {
        _set(alice, "a b  c   d");
        assertEq(p.nameOf(alice), "a b  c   d");
    }

    function test_LoneSingleSpaceReverts() public {
        vm.prank(alice);
        vm.expectRevert(QMSProfiles.InvalidWhitespace.selector);
        p.setName(" ");
    }

    function test_AllSpacesReverts() public {
        vm.prank(alice);
        vm.expectRevert(QMSProfiles.InvalidWhitespace.selector);
        p.setName("     ");
    }

    function test_WhitespaceRevertDoesNotChangeExisting() public {
        _set(alice, "keep");
        vm.prank(alice);
        vm.expectRevert(QMSProfiles.InvalidWhitespace.selector);
        p.setName(" x");
        assertEq(p.nameOf(alice), "keep");
    }

    // ---------- nameOf / namesOf ----------
    function test_NameOfUnsetIsEmpty() public view {
        assertEq(p.nameOf(alice), "");
        assertEq(p.nameOf(address(0)), "");
    }

    function test_NamesOfInputOrderDuplicatesAndUnset() public {
        _set(alice, "Alice");
        _set(bob, "Bob");
        address[] memory a = new address[](5);
        a[0] = bob;
        a[1] = carol; // unset
        a[2] = alice;
        a[3] = bob; // duplicate
        a[4] = alice; // duplicate
        string[] memory r = p.namesOf(a);
        assertEq(r.length, 5);
        assertEq(r[0], "Bob");
        assertEq(r[1], "");
        assertEq(r[2], "Alice");
        assertEq(r[3], "Bob");
        assertEq(r[4], "Alice");
    }

    function test_NamesOfEmptyArray() public view {
        address[] memory a = new address[](0);
        assertEq(p.namesOf(a).length, 0);
    }

    function test_NamesOfExactly200Ok() public {
        _set(alice, "Alice");
        address[] memory a = new address[](200);
        for (uint256 i = 0; i < 200; i++) {
            a[i] = i % 2 == 0 ? alice : carol;
        }
        string[] memory r = p.namesOf(a);
        assertEq(r.length, 200);
        assertEq(r[0], "Alice");
        assertEq(r[1], "");
        assertEq(r[198], "Alice");
        assertEq(r[199], "");
    }

    function test_NamesOf201Reverts() public {
        address[] memory a = new address[](201);
        vm.expectRevert(abi.encodeWithSelector(QMSProfiles.TooManyAccounts.selector, 201, 200));
        p.namesOf(a);
    }

    function test_NamesOfReflectsClear() public {
        _set(alice, "Alice");
        _set(alice, "");
        address[] memory a = new address[](1);
        a[0] = alice;
        assertEq(p.namesOf(a)[0], "");
    }

    // ---------- fuzz ----------
    function _sanitize(bytes memory b) internal pure returns (bytes memory) {
        for (uint256 i = 0; i < b.length; i++) {
            if (b[i] < 0x20 || b[i] == 0x7f) b[i] = 0x61;
        }
        if (b.length > 0) {
            if (b[0] == 0x20) b[0] = 0x62;
            if (b[b.length - 1] == 0x20) b[b.length - 1] = 0x62;
        }
        return b;
    }

    function testFuzz_ValidNameRoundTrips(address who, bytes memory raw) public {
        vm.assume(who != address(0));
        if (raw.length > 24) {
            assembly {
                mstore(raw, 24)
            }
        }
        bytes memory b = _sanitize(raw);
        vm.expectEmit(true, false, false, true, address(p));
        emit QMSProfiles.NameSet(who, string(b));
        _set(who, string(b));
        assertEq(bytes(p.nameOf(who)), b);
    }

    function testFuzz_OverLimitReverts(uint256 len, bytes1 fill) public {
        len = bound(len, 25, 400);
        bytes memory b = new bytes(len);
        for (uint256 i = 0; i < len; i++) {
            b[i] = fill;
        }
        _set(alice, "keep");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(QMSProfiles.NameTooLong.selector, len, 24));
        p.setName(string(b));
        assertEq(p.nameOf(alice), "keep");
    }

    function testFuzz_SetNameNeverAffectsOthers(address a, address other, bytes memory rawA, bytes memory rawO) public {
        vm.assume(a != other);
        if (rawA.length > 24) {
            assembly {
                mstore(rawA, 24)
            }
        }
        if (rawO.length > 24) {
            assembly {
                mstore(rawO, 24)
            }
        }
        bytes memory nameA = _sanitize(rawA);
        bytes memory nameO = _sanitize(rawO);
        _set(other, string(nameO));
        _set(a, string(nameA));
        assertEq(bytes(p.nameOf(other)), nameO);
        assertEq(bytes(p.nameOf(a)), nameA);
        // clearing `a` leaves `other` intact
        _set(a, "");
        assertEq(bytes(p.nameOf(other)), nameO);
        assertEq(p.nameOf(a), "");
    }

    function testFuzz_UnrelatedAccountStaysUnset(address a, address other, bytes memory raw) public {
        vm.assume(a != other);
        if (raw.length > 24) {
            assembly {
                mstore(raw, 24)
            }
        }
        _set(a, string(_sanitize(raw)));
        assertEq(p.nameOf(other), "");
    }
}
