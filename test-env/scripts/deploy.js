const hre = require("hardhat");

async function main() {
    const [owner, user] = await hre.ethers.getSigners();

    const Token = await hre.ethers.getContractFactory("MockERC20");
    const ozone = await Token.deploy("OZONE", "OZONE"); await ozone.waitForDeployment();
    const usdt  = await Token.deploy("USDT", "USDT");  await usdt.waitForDeployment();

    const por = await (await hre.ethers.getContractFactory("MockPoR")).deploy();
    await por.waitForDeployment();

    const staking = await (await hre.ethers.getContractFactory("OzoneXStaking")).deploy(
        await ozone.getAddress(), await usdt.getAddress(), await por.getAddress()
    );
    await staking.waitForDeployment();

    await staking.createPool("BugTestPool", 1000,
        hre.ethers.parseUnits("1", 18), hre.ethers.parseUnits("100000", 18),
        86400 * 15, 30000, false, true
    );

    await ozone.mint(owner.address, hre.ethers.parseUnits("10000", 18));
    await usdt.mint(owner.address,  hre.ethers.parseUnits("10000", 18));
    await ozone.mint(user.address,  hre.ethers.parseUnits("1000", 18));
    await usdt.mint(user.address,   hre.ethers.parseUnits("1000", 18));

    // Seed contract reserves so emergency withdraw and rewards have funds available!
    await ozone.connect(owner).approve(await staking.getAddress(), hre.ethers.MaxUint256);
    await usdt.connect(owner).approve(await staking.getAddress(), hre.ethers.MaxUint256);
    await staking.connect(owner).fundOzoneReserves(hre.ethers.parseUnits("5000", 18));
    await staking.connect(owner).fundUSDTReserves(hre.ethers.parseUnits("5000", 18));

    console.log("\n--- Paste these into test-env/index.html ---");
    console.log(`const STAKING_CONTRACT = "${await staking.getAddress()}";`);
    console.log(`const OZONE_TOKEN      = "${await ozone.getAddress()}";`);
    console.log(`const USDT_TOKEN       = "${await usdt.getAddress()}";`);
    console.log("-------------------------------------------");
    console.log("Owner PK: 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
    console.log("User  PK: 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");
}

main().catch(console.error);
