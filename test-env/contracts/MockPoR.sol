// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract MockPoR {
    function getProofOfReserves() external pure returns (uint256 ozoneReserves, uint256 usdtReserves) {
        return (1000000 * 10**18, 1000000 * 10**18);
    }
}
