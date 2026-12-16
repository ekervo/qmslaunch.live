#!/usr/bin/env bash
# Makes sure the Solidity dependencies listed in remappings.txt exist in lib/.
# They normally ship with the project; this only repairs a copy where lib/ is empty.
set -euo pipefail

if [ ! -f lib/openzeppelin-contracts/contracts/token/ERC20/ERC20.sol ]; then
  echo "Installing OpenZeppelin Contracts v5.6.1..."
  rm -rf lib/openzeppelin-contracts
  forge install OpenZeppelin/openzeppelin-contracts@v5.6.1 --no-git
fi

if [ ! -f lib/forge-std/src/Script.sol ]; then
  echo "Installing forge-std..."
  rm -rf lib/forge-std
  forge install foundry-rs/forge-std --no-git
fi

echo "Contract dependencies are ready. Run: forge build"
