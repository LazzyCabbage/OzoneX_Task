const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("OzoneXStaking Bug Verification Tests", function () {
    let ozone, usdt, por, staking;
    let owner, user1, user2;

    const parseEther = ethers.parseEther || ethers.utils.parseEther;

    beforeEach(async function () {
        [owner, user1, user2] = await ethers.getSigners();

        const Token = await ethers.getContractFactory("MockERC20");
        ozone = await Token.deploy("OZONE", "OZONE");
        await ozone.waitForDeployment();
        
        usdt = await Token.deploy("USDT", "USDT");
        await usdt.waitForDeployment();

        const MockPoR = await ethers.getContractFactory("MockPoR");
        por = await MockPoR.deploy();
        await por.waitForDeployment();

        const Staking = await ethers.getContractFactory("OzoneXStaking");
        staking = await Staking.deploy(
            await ozone.getAddress(), 
            await usdt.getAddress(), 
            await por.getAddress()
        );
        await staking.waitForDeployment();

        // Create Pool
        await staking.createPool("BugTestPool", 1000,
            ethers.parseUnits("1", 18), ethers.parseUnits("100000", 18),
            86400 * 15, 30000, false, true
        );

        // Mint and approve tokens
        await ozone.mint(owner.address, ethers.parseUnits("10000", 18));
        await usdt.mint(owner.address,  ethers.parseUnits("10000", 18));

        await ozone.mint(user1.address,  ethers.parseUnits("1000", 18));
        await usdt.mint(user1.address,   ethers.parseUnits("1000", 18));

        // Note: Ethers v6 requires explicitly passing the contract type for connecting, but signers can connect easily.
        await ozone.connect(user1).approve(await staking.getAddress(), ethers.MaxUint256);
        await ozone.connect(owner).approve(await staking.getAddress(), ethers.MaxUint256);
        await usdt.connect(owner).approve(await staking.getAddress(), ethers.MaxUint256);

        // Fund contract reserves so that claims and unstakes that trigger claims do not revert
        await staking.fundUSDTReserves(ethers.parseUnits("5000", 18));
        await staking.fundOzoneReserves(ethers.parseUnits("5000", 18));
    });

    describe("Bug 1: Emergency Withdraw Reserves", function () {
        it("Should accurately decrease internal reserves upon emergency withdrawal", async function () {
            // Fund reserves
            const fundAmount = ethers.parseUnits("1000", 18);
            await staking.fundUSDTReserves(fundAmount);
            await staking.fundOzoneReserves(fundAmount);

            let initialUSDTReserves = await staking.stakingUSDTReserves();
            let initialOzoneReserves = await staking.ozoneReserves();

            const baseFund = ethers.parseUnits("5000", 18);
            expect(initialUSDTReserves).to.equal(fundAmount + baseFund);
            expect(initialOzoneReserves).to.equal(fundAmount + baseFund);

            // Pause the contract
            await staking.pause();
            expect(await staking.paused()).to.be.true;

            // Emergency withdraw
            const withdrawAmount = ethers.parseUnits("100", 18);
            await staking.emergencyWithdrawUSDT(withdrawAmount);
            await staking.emergencyWithdrawOZONE(withdrawAmount);

            // Verify reserves decremented accurately
            let finalUSDTReserves = await staking.stakingUSDTReserves();
            let finalOzoneReserves = await staking.ozoneReserves();

            expect(finalUSDTReserves).to.equal(baseFund + fundAmount - withdrawAmount);
            expect(finalOzoneReserves).to.equal(baseFund + fundAmount - withdrawAmount);
        });
    });

    describe("Bug 2: Unstake Lock Period", function () {
        it("Should properly enforce the 15-day lock period to prevent early unstaking", async function () {
            // User stakes 100 OZONE
            const stakeAmount = ethers.parseUnits("100", 18);
            await staking.connect(user1).stake(1, stakeAmount);
            
            // Expected after-tax stake amount (1% tax in the smart contract implementation)
            const afterTaxAmount = stakeAmount * 99n / 100n;

            // Index 0 represents the first stake
            const stakeIndex = 0;

            // 1. Attempt early unstake
            await expect(
                staking.connect(user1).unstake(stakeIndex)
            ).to.be.revertedWith("Stake is still locked");

            // 2. Fast forward 15 days (15 * 24 * 60 * 60 = 1296000 seconds)
            await time.increase(1296000);

            // 3. Final unstake should succeed now
            await expect(
                staking.connect(user1).unstake(stakeIndex)
            ).to.emit(staking, "UserUnstaked")
             .withArgs(user1.address, stakeIndex, afterTaxAmount);
        });
    });
});
