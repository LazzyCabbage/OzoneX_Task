import { ethers } from "https://cdnjs.cloudflare.com/ajax/libs/ethers/6.13.5/ethers.min.js";

// Hardcoded for current local node deployment.
const STAKING_CONTRACT = "0x9A676e781A523b5d0C0e43731313A708CB607508";
const OZONE_TOKEN      = "0xB7f8BC63BbcaD18155201308C8f3540b07f84F5e";
const USDT_TOKEN       = "0xA51c1fc2f0D1a1b8494Ed1FE312d7C3a78Ed91C0";

const OWNER_PK = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const USER_PK = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";

const BSC_RPC = "http://127.0.0.1:8545";

const ERC20_ABI = [
  "function approve(address, uint256) returns (bool)",
  "function balanceOf(address) view returns (uint256)"
];

const STAKING_ABI = [
  "function stake(uint256 _poolId, uint256 _amount) external",
  "function unstake(uint256 _stakeIndex) external",
  "function paused() view returns (bool)",
  "function pause() external",
  "function unpause() external",
  "function emergencyWithdrawUSDT(uint256 _amount) external",
  "function emergencyWithdrawOZONE(uint256 _amount) external",
  "function stakingUSDTReserves() view returns (uint256)",
  "function ozoneReserves() view returns (uint256)",
  "function getStakingStats() view returns (uint256, uint256, uint256, uint256, uint256, uint256, uint256)",
  "function getUserStakeCount(address _user) view returns (uint256)",
  "function getUserStake(address _user, uint256 _index) view returns (tuple(uint256 amount, uint256 originalAmount, uint256 poolId, uint256 startTime, uint256 lastClaimTime, uint256 totalClaimedReward, uint256 nextClaimTime, bool isActive, bool isBurned, uint256 totalUsdtClaimed, uint256 totalOzoneClaimed, uint8 preferredRewardType))"
];

let provider = new ethers.JsonRpcProvider(BSC_RPC);
let currentRole = "user"; // "user" or "owner"
let userSigner = new ethers.Wallet(USER_PK, provider);
let ownerSigner = new ethers.Wallet(OWNER_PK, provider);
let activeSigner = userSigner;

let hasFastForwarded = false;

const $ = id => document.getElementById(id);

function log(msg, type = "info") {
  const el = $("logs");
  el.innerHTML += `<div class="log-entry ${type}"><span>${msg}</span></div>`;
  el.scrollTop = el.scrollHeight;
}

function handleError(e) {
    const errStr = JSON.stringify(e);
    if (errStr.includes("0x8dfc202b") || (e.message && e.message.includes("0x8dfc202b"))) {
        log("⚠️ Error: Contract must be Paused first! (Switch to Owner and click 'Pause')", "error");
    } else if (errStr.includes("0xd93c0665") || (e.message && e.message.includes("0xd93c0665"))) {
        log("⚠️ Error: Contract is currently Paused! (Switch to Owner and click 'Unpause')", "error");
    } else if (e.message && e.message.includes("nonce")) {
        log("Transaction Error: Please refresh the page to sync your nonce.", "error");
    } else {
        log(e.reason || e.message, "error"); 
    }
}

async function updateWalletUI() {
    activeSigner = currentRole === "user" ? userSigner : ownerSigner;
    $("walletRoleBadge").textContent = currentRole === "user" ? "STAKER (User 1)" : "ADMIN (Owner)";
    $("walletRoleBadge").style.backgroundColor = currentRole === "user" ? "rgba(59,130,246,0.15)" : "rgba(239,68,68,0.15)";
    $("walletRoleBadge").style.color = currentRole === "user" ? "var(--accent-blue)" : "var(--accent-red)";
    
    const address = await activeSigner.getAddress();
    $("walletAddress").textContent = `${address.slice(0, 6)}...${address.slice(-4)}`;
    
    $("walletETH").innerHTML = "...";
    $("walletUSDT").textContent = "...";
    $("walletOZONE").textContent = "...";

    try {
        const usdt = new ethers.Contract(USDT_TOKEN, ERC20_ABI, provider);
        const ozone = new ethers.Contract(OZONE_TOKEN, ERC20_ABI, provider);

        const ethBal = await provider.getBalance(activeSigner.address);
        const uBal = await usdt.balanceOf(activeSigner.address);
        const oBal = await ozone.balanceOf(activeSigner.address);

        $("walletETH").innerHTML = Number(ethers.formatEther(ethBal)).toFixed(4);
        $("walletUSDT").textContent = Number(ethers.formatUnits(uBal, 18)).toFixed(2);
        $("walletOZONE").textContent = Number(ethers.formatUnits(oBal, 18)).toFixed(2);
    } catch(e) { console.error("Wallet update failed", e); }
}

async function refreshStats() {
    try {
        const sc = new ethers.Contract(STAKING_CONTRACT, STAKING_ABI, provider);
        
        // Update Pause State UX
        const isPaused = await sc.paused();
        const pauseBtn = $("btnPauseContract");
        if(isPaused) {
            pauseBtn.textContent = "Unpause Contract";
            pauseBtn.className = "btn primary full-btn"; // Make it highly visible that it needs unpausing
            pauseBtn.style.backgroundColor = "var(--accent-red)";
            pauseBtn.style.color = "#fff";
        } else {
            pauseBtn.textContent = "Pause Contract";
            pauseBtn.className = "btn secondary full-btn";
            pauseBtn.style.backgroundColor = "";
            pauseBtn.style.color = "";
        }

        const stats = await sc.getStakingStats();
        $("totalStakedLabel").textContent = Number(ethers.formatUnits(stats[0], 18)).toFixed(2);
        $("activeStakesLabel").textContent = stats[4].toString();
        $("usdtReserveLabel").textContent = Number(ethers.formatUnits(stats[5], 18)).toFixed(2);
        $("ozoneReserveLabel").textContent = Number(ethers.formatUnits(stats[6], 18)).toFixed(2);

        // Fetch User logic states for UX grouping
        const activeAddy = currentRole === "user" ? userSigner.address : ownerSigner.address;
        const stakeCount = await sc.getUserStakeCount(activeAddy);
        
        // Reset everything
        const btnStake = $("btnStake");
        const btnEarly = $("btnAttemptUnstake");
        const btnFast = $("btnFastForward");
        const btnFinal = $("btnFinalUnstake");
        
        if (stakeCount > 0n) {
            const stake = await sc.getUserStake(activeAddy, stakeCount - 1n);
            $("userStakeLabel").innerHTML = `${Number(ethers.formatUnits(stake.amount, 18)).toFixed(2)} <span class="dim-text" style="font-size:0.6em;">OZONE</span>`;
            
            const stakeStat = $("stakeStatusLabel");
            if (stake.isActive) {
                stakeStat.textContent = "Locked";
                stakeStat.className = "stat-value small-status active";
                
                // Intuitive UX: They are staked, so Step 1 is done. Emphasize Step 2 & 3.
                btnStake.className = "btn secondary full-btn";
                
                if (hasFastForwarded) {
                    btnEarly.className = "btn secondary full-btn";
                    btnFast.className = "btn secondary full-btn";
                    btnFinal.className = "btn primary full-btn";
                } else {
                    btnEarly.className = "btn primary full-btn";
                    btnFast.className = "btn primary full-btn";
                    btnFinal.className = "btn secondary full-btn outline-active";
                }
                
                btnEarly.disabled = false;
                btnFast.disabled = false;
                btnFinal.disabled = false;
                
            } else {
                stakeStat.textContent = "Unstaked";
                stakeStat.className = "stat-value small-status dim-text";
                
                // Unstaked, everything back to normal.
                btnStake.className = "btn primary full-btn";
                btnEarly.className = "btn secondary full-btn";
                btnFast.className = "btn secondary full-btn";
                btnFinal.className = "btn secondary full-btn";
                btnEarly.disabled = true;
                btnFast.disabled = true;
                btnFinal.disabled = true;
            }
        } else {
            $("userStakeLabel").innerHTML = `0.00 <span class="dim-text" style="font-size:0.6em;">OZONE</span>`;
            $("stakeStatusLabel").textContent = "Inactive";
            $("stakeStatusLabel").className = "stat-value small-status dim-text";
            
            // Baseline UX
            btnStake.className = "btn primary full-btn";
            btnEarly.className = "btn secondary full-btn";
            btnEarly.disabled = true;
            btnFast.className = "btn secondary full-btn";
            btnFast.disabled = true;
            btnFinal.className = "btn secondary full-btn";
            btnFinal.disabled = true;
        }
    } catch(e) {
        console.error(e);
    }
}

// EVENTS
$("toggleUser").onclick = async () => {
    currentRole = "user";
    $("toggleUser").classList.add("active");
    $("toggleOwner").classList.remove("active");
    await updateWalletUI();
    await refreshStats();
};

$("toggleOwner").onclick = async () => {
    currentRole = "owner";
    $("toggleOwner").classList.add("active");
    $("toggleUser").classList.remove("active");
    await updateWalletUI();
    await refreshStats();
};

$("btnConnect").onclick = () => {
    const pk = $("customKey").value.trim();
    if (pk) {
        const wallet = new ethers.Wallet(pk, provider);
        if (currentRole === "user") userSigner = wallet;
        else ownerSigner = wallet;
        updateWalletUI();
        log("Connected custom key.", "success");
    }
}

// Bug 1 Actions
$("btnPauseContract").onclick = async () => {
    if (currentRole !== "owner") {
        log("Only OWNER can toggle pause.", "error"); return;
    }
    const sc = new ethers.Contract(STAKING_CONTRACT, STAKING_ABI, ownerSigner);
    try {
        const paused = await sc.paused();
        log(paused ? "Unpausing tracking..." : "Pausing contract...", "warn");
        const tx = paused ? await sc.unpause() : await sc.pause();
        await tx.wait();
        log(paused ? "Contract Successfully Unpaused!" : "Contract Successfully Paused!", "success");
        await refreshStats();
    } catch(e) { handleError(e); }
};

const emergencyHandler = async (type) => {
    if (currentRole !== "owner") { log("Only OWNER can withdraw.", "error"); return; }
    const sc = new ethers.Contract(STAKING_CONTRACT, STAKING_ABI, ownerSigner);
    const amt = $("emergencyAmount").value;
    try {
        log(`Triggering Emergency ${type}...`, "warn");
        const parsed = ethers.parseUnits(amt, 18);
        const tx = type === "USDT" ? await sc.emergencyWithdrawUSDT(parsed) : await sc.emergencyWithdrawOZONE(parsed);
        await tx.wait();
        log(`Successfully withdrew ${amt} ${type}. Internal reserves updated!`, "success");
        refreshStats();
        updateWalletUI();
    } catch(e) { handleError(e); }
};

$("btnEmergencyUSDT").onclick = () => emergencyHandler("USDT");
$("btnEmergencyOZONE").onclick = () => emergencyHandler("OZONE");

// Bug 2 Actions
$("btnStake").onclick = async () => {
    if (currentRole !== "user") { log("Switch to USER role to stake.", "error"); return; }
    try {
        const ozone = new ethers.Contract(OZONE_TOKEN, ERC20_ABI, userSigner);
        const sc = new ethers.Contract(STAKING_CONTRACT, STAKING_ABI, userSigner);
        const amt = ethers.parseUnits("100", 18);
        
        $("btnStake").textContent = "Approving...";
        let tx = await ozone.approve(STAKING_CONTRACT, ethers.MaxUint256);
        await tx.wait();

        $("btnStake").textContent = "Staking...";
        log("Staking 100 OZONE into Pool 1...", "warn");
        tx = await sc.stake(1, amt);
        await tx.wait();
        log("Staked successfully!", "success");
        $("btnStake").textContent = "1. Stake 100 OZONE";
        await refreshStats(); 
        await updateWalletUI();
    } catch(e) { 
        $("btnStake").textContent = "1. Stake 100 OZONE";
        handleError(e); 
    }
};

$("btnAttemptUnstake").onclick = async () => {
    if (currentRole !== "user") { log("Switch to USER.", "error"); return; }
    try {
        const sc = new ethers.Contract(STAKING_CONTRACT, STAKING_ABI, userSigner);
        const scView = new ethers.Contract(STAKING_CONTRACT, STAKING_ABI, provider);
        const stakeCount = await scView.getUserStakeCount(userSigner.address);
        log(`Attempting early unstake of index ${stakeCount - 1n}...`, "info");
        const tx = await sc.unstake(stakeCount - 1n);
        await tx.wait();
        log("Unstaked successfully! (BUG: Should have failed)", "success");
        await refreshStats();
    } catch(e) { 
        log("Unstake failed as expected: " + (e.reason || "Stake locked"), "success"); 
    }
};

$("btnFastForward").onclick = async () => {
    try {
        log("Calling hardhat node evm_increaseTime...", "warn");
        await provider.send("evm_increaseTime", [86400 * 15]); // 15 days
        await provider.send("evm_mine", []);
        log("Time traveled 15 days into the future! Now try 'Final Unstake'", "success");
        
        hasFastForwarded = true;
        await refreshStats();
    } catch(e) { handleError(e); }
};

$("btnFinalUnstake").onclick = async () => {
    if (currentRole !== "user") { log("Switch to USER.", "error"); return; }
    try {
        const sc = new ethers.Contract(STAKING_CONTRACT, STAKING_ABI, userSigner);
        const scView = new ethers.Contract(STAKING_CONTRACT, STAKING_ABI, provider);
        const stakeCount = await scView.getUserStakeCount(userSigner.address);
        
        $("btnFinalUnstake").textContent = "Unstaking...";
        log(`Final unstake of index ${stakeCount - 1n}...`, "warn");
        const tx = await sc.unstake(stakeCount - 1n);
        await tx.wait();
        log("Unstaked successfully! Funds returned.", "success");
        
        hasFastForwarded = false; // Reset the state
        $("btnFinalUnstake").textContent = "4. Click Here for Final Unstake";
        await refreshStats(); 
        await updateWalletUI();
    } catch(e) { 
        $("btnFinalUnstake").textContent = "4. Click Here for Final Unstake";
        handleError(e); 
    }
};

// Boot
window.onload = () => {
    log("Dashboard mounted. Connecting local node RPC.");
    updateWalletUI();
    refreshStats();
    setInterval(() => {
        refreshStats();
        // optionally update wallet UI without interrupting too much? 
        // Or leave it via actions.
    }, 5000);
};
