// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {QMSLaunchpad} from "../QMSLaunchpad.sol";
import {QMSLaunchpadTestBase} from "./QMSLaunchpad.Base.t.sol";

/// @dev Switchable platformFeeRecipient. Accept: take QMS. Reject: revert. Burn: consume all gas.
/// Reenter: record state and try to re-enter the launchpad (used while the launchpad pays it on a claim).
contract PlatformRecipient {
    enum Mode {
        Accept,
        Reject,
        Burn,
        Reenter
    }

    Mode public mode;
    address public token;

    bool public reentered;
    uint256 public pendingSeen;
    bool public claimOk;
    bytes4 public claimRetSel;
    bool public creatorClaimOk;
    bool public buyOk;
    bool public sellOk;
    bool public createOk;
    uint256 public receiveCount;

    function setMode(Mode m) external {
        mode = m;
    }

    function setToken(address t) external {
        token = t;
    }

    function claim(QMSLaunchpad lp, address payable recipient) external {
        lp.claimPlatformFees(recipient);
    }

    receive() external payable {
        Mode m = mode;
        if (m == Mode.Accept) return;
        if (m == Mode.Reject) revert("NO_ETH");
        if (m == Mode.Burn) {
            while (true) {}
        }
        // Reenter
        QMSLaunchpad lp = QMSLaunchpad(payable(msg.sender));
        reentered = true;
        receiveCount++;
        pendingSeen = lp.pendingPlatformFees();
        (bool ok, bytes memory ret) =
            msg.sender.call(abi.encodeCall(QMSLaunchpad.claimPlatformFees, (payable(address(this)))));
        claimOk = ok;
        claimRetSel = ret.length >= 4 ? bytes4(ret) : bytes4(0);
        (ok,) = msg.sender.call(abi.encodeCall(QMSLaunchpad.claimCreatorFees, (payable(address(this)))));
        creatorClaimOk = ok;
        (ok,) = msg.sender.call{value: 0.01 ether}(abi.encodeCall(QMSLaunchpad.buy, (token, 0)));
        buyOk = ok;
        (ok,) = msg.sender.call(abi.encodeCall(QMSLaunchpad.sell, (token, 1, 0)));
        sellOk = ok;
        (ok,) = msg.sender.call{value: lp.creationFee()}(abi.encodeCall(QMSLaunchpad.createToken, ("X", "X")));
        createOk = ok;
    }
}

/// @dev Shared fixture: launchpad whose platformFeeRecipient is a switchable contract.
abstract contract PlatformFeesBase is QMSLaunchpadTestBase {
    PlatformRecipient internal pr;
    address internal token;
    address payable internal sink = payable(makeAddr("platformSink"));

    event PlatformFeeAccrued(uint256 amount);
    event PlatformFeesClaimed(address indexed recipient, uint256 amount);

    function setUp() public virtual override {
        super.setUp();
        pr = new PlatformRecipient();
        launchpad = new QMSLaunchpad(address(pr), address(router));
        token = _create(); // creation fee accepted by pr while in Accept mode
    }

    function _split(uint256 fee) internal pure returns (uint256 creatorShare, uint256 platformShare) {
        creatorShare = fee * 7000 / 10_000;
        platformShare = fee - creatorShare;
    }

    function _reject() internal {
        pr.setMode(PlatformRecipient.Mode.Reject);
    }

    function _burn() internal {
        pr.setMode(PlatformRecipient.Mode.Burn);
    }

    function _accept() internal {
        pr.setMode(PlatformRecipient.Mode.Accept);
    }

    /// @dev Rejecting platform + a 1 ether buy at 10% fee => 0.03 ether accrued.
    function _accrueOneBuy() internal {
        _reject();
        _buy(alice, token, 1 ether);
    }
}
