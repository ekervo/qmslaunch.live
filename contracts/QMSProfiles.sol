// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title QMSProfiles
/// @notice Public wallet display-name registry for QMS Testnet 2 (chain ID 19480).
/// @dev Names are unverified, self-chosen labels, are not unique, and must not be
/// trusted as identity. Non-upgradeable and ownerless; registered names remain mutable.
/// Validation operates on bytes and does not verify UTF-8 encoding.
contract QMSProfiles {
    /// @notice Maximum number of bytes permitted in a name.
    uint256 public constant MAX_NAME_BYTES = 24;

    /// @dev Self-chosen display names indexed by wallet address.
    mapping(address => string) private _names;

    /// @notice The supplied name exceeds the byte limit.
    /// @param length Supplied name length in bytes.
    /// @param max Maximum permitted length in bytes.
    error NameTooLong(uint256 length, uint256 max);

    /// @notice The supplied name contains a forbidden control byte.
    /// @param index Zero-based byte index of the forbidden character.
    error InvalidCharacter(uint256 index);

    /// @notice A nonempty name starts or ends with an ASCII space.
    error InvalidWhitespace();

    /// @notice A batch read exceeds the account limit.
    /// @param length Number of supplied accounts.
    /// @param max Maximum permitted number of accounts.
    error TooManyAccounts(uint256 length, uint256 max);

    /// @notice A wallet set or cleared its unverified, non-unique display name.
    /// @param account Wallet that changed its own label.
    /// @param name New label, or an empty string when cleared; not proof of identity.
    event NameSet(address indexed account, string name);

    /// @notice Set the caller's unverified, non-unique display name, or clear it with an empty string.
    /// @dev Labels must not be trusted as identity. Bytes below 0x20 and 0x7f are
    /// forbidden; bytes at least 0x80 are allowed without UTF-8 validation.
    /// @param name New label, at most 24 bytes, without leading or trailing ASCII spaces.
    function setName(string calldata name) external {
        bytes calldata nameBytes = bytes(name);
        uint256 length = nameBytes.length;
        if (length > MAX_NAME_BYTES) revert NameTooLong(length, MAX_NAME_BYTES);

        if (length == 0) {
            delete _names[msg.sender];
            emit NameSet(msg.sender, name);
            return;
        }

        for (uint256 i = 0; i < length; ++i) {
            if (nameBytes[i] < 0x20 || nameBytes[i] == 0x7f) {
                revert InvalidCharacter(i);
            }
        }
        if (nameBytes[0] == 0x20 || nameBytes[length - 1] == 0x20) {
            revert InvalidWhitespace();
        }

        _names[msg.sender] = name;
        emit NameSet(msg.sender, name);
    }

    /// @notice Read a wallet's unverified, non-unique label; never trust it as identity.
    /// @param account Wallet to query.
    /// @return name Current label, or an empty string if unset or cleared.
    function nameOf(address account) external view returns (string memory name) {
        return _names[account];
    }

    /// @notice Read up to 200 unverified, non-unique labels; never trust them as identity.
    /// @param accounts Wallets to query in order; duplicates are permitted.
    /// @return names Labels in input order, with empty strings for unset or cleared names.
    function namesOf(address[] calldata accounts) external view returns (string[] memory names) {
        uint256 length = accounts.length;
        if (length > 200) revert TooManyAccounts(length, 200);
        names = new string[](length);
        for (uint256 i = 0; i < length; ++i) {
            names[i] = _names[accounts[i]];
        }
    }
}
