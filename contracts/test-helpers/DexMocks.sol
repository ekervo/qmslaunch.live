// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @dev WETH9-style wrapped native token (deposit/withdraw/receive/fallback). withdraw uses transfer (2300 gas) like WETH9.
contract MockWETH9 {
    string public name = "Wrapped QMS";
    string public symbol = "WQMS";
    uint8 public decimals = 18;

    event Approval(address indexed src, address indexed guy, uint256 wad);
    event Transfer(address indexed src, address indexed dst, uint256 wad);
    event Deposit(address indexed dst, uint256 wad);
    event Withdrawal(address indexed src, uint256 wad);

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    receive() external payable {
        deposit();
    }

    fallback() external payable {
        deposit();
    }

    function deposit() public payable {
        balanceOf[msg.sender] += msg.value;
        emit Deposit(msg.sender, msg.value);
    }

    function withdraw(uint256 wad) public {
        require(balanceOf[msg.sender] >= wad, "WETH9: balance");
        balanceOf[msg.sender] -= wad;
        payable(msg.sender).transfer(wad);
        emit Withdrawal(msg.sender, wad);
    }

    function totalSupply() public view returns (uint256) {
        return address(this).balance;
    }

    function approve(address guy, uint256 wad) public returns (bool) {
        allowance[msg.sender][guy] = wad;
        emit Approval(msg.sender, guy, wad);
        return true;
    }

    function transfer(address dst, uint256 wad) public returns (bool) {
        return transferFrom(msg.sender, dst, wad);
    }

    function transferFrom(address src, address dst, uint256 wad) public returns (bool) {
        require(balanceOf[src] >= wad, "WETH9: balance");
        if (src != msg.sender && allowance[src][msg.sender] != type(uint256).max) {
            require(allowance[src][msg.sender] >= wad, "WETH9: allowance");
            allowance[src][msg.sender] -= wad;
        }
        balanceOf[src] -= wad;
        balanceOf[dst] += wad;
        emit Transfer(src, dst, wad);
        return true;
    }
}

/// @dev Plain mintable ERC-20 with no constructor args and no immutables (safe to vm.etch at a fixed address).
contract DexERC20 {
    string public constant name = "Dex Token";
    string public constant symbol = "DEXT";
    uint8 public constant decimals = 18;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    function mint(address to, uint256 amount) external {
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 a = allowance[from][msg.sender];
        if (a != type(uint256).max) {
            require(a >= amount, "ERC20: allowance");
            allowance[from][msg.sender] = a - amount;
        }
        _transfer(from, to, amount);
        return true;
    }

    function _transfer(address from, address to, uint256 amount) internal virtual {
        require(balanceOf[from] >= amount, "ERC20: balance");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
    }
}

/// @dev Transfer-tax token: 5% of every transfer/transferFrom amount is burned, the recipient gets 95%.
contract DexFeeToken {
    string public constant name = "Tax Token";
    string public constant symbol = "TAX";
    uint8 public constant decimals = 18;
    uint256 public constant TAX_BPS = 500;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    function mint(address to, uint256 amount) external {
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 a = allowance[from][msg.sender];
        if (a != type(uint256).max) {
            require(a >= amount, "TAX: allowance");
            allowance[from][msg.sender] = a - amount;
        }
        _transfer(from, to, amount);
        return true;
    }

    function _transfer(address from, address to, uint256 amount) internal {
        require(balanceOf[from] >= amount, "TAX: balance");
        uint256 tax = amount * TAX_BPS / 10_000;
        balanceOf[from] -= amount;
        balanceOf[to] += amount - tax;
        totalSupply -= tax;
        emit Transfer(from, to, amount - tax);
    }
}

interface IFlashPair {
    function swap(uint256 amount0Out, uint256 amount1Out, address to, bytes calldata data) external;
    function sync() external;
    function token0() external view returns (address);
    function token1() external view returns (address);
}

interface IERC20Min {
    function transfer(address to, uint256 v) external returns (bool);
}

/// @dev Flash-swap borrower implementing ONLY the standard uniswapV2Call hook.
contract FlashBorrower {
    IFlashPair public immutable pair;
    address public lastSender;
    uint256 public lastAmount0;
    uint256 public lastAmount1;
    uint256 public callbacks;
    bool public reenterSync;
    bool public reenterBlocked;

    constructor(address pair_) {
        pair = IFlashPair(pair_);
    }

    function setReenterSync(bool v) external {
        reenterSync = v;
    }

    /// @dev data = abi.encode(repay0, repay1)
    function flash(uint256 amount0, uint256 amount1, uint256 repay0, uint256 repay1) external {
        pair.swap(amount0, amount1, address(this), abi.encode(repay0, repay1));
    }

    function uniswapV2Call(address sender, uint256 amount0, uint256 amount1, bytes calldata data) external {
        require(msg.sender == address(pair), "FlashBorrower: NOT_PAIR");
        callbacks++;
        lastSender = sender;
        lastAmount0 = amount0;
        lastAmount1 = amount1;
        if (reenterSync) {
            try pair.sync() {} catch {
                reenterBlocked = true;
            }
        }
        (uint256 repay0, uint256 repay1) = abi.decode(data, (uint256, uint256));
        if (repay0 > 0) IERC20Min(pair.token0()).transfer(address(pair), repay0);
        if (repay1 > 0) IERC20Min(pair.token1()).transfer(address(pair), repay1);
    }
}
