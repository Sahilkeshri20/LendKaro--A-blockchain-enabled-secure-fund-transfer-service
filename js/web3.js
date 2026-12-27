import { CONTRACT_ADDRESS, CONTRACT_ABI, SEPOLIA_CHAIN_ID } from "./contractconfig.js";
export const LOAN_STATUS = ["Open", "Funded", "Defaulted", "Repaid", "Cancelled"];

let signer = null;
let provider = null;
let contract = null;
let currentAccount = null;

function resetWalletState() {
    signer = null;
    provider = null;
    contract = null;
    currentAccount = null;
}

async function ensureSepoliaNetwork() {
    let network = await provider.getNetwork();
    if (network.chainId === 11155111n) {
        return true;
    }

    try {
        await window.ethereum.request({
            method: "wallet_switchEthereumChain",
            params: [{ chainId: SEPOLIA_CHAIN_ID }],
        });
        provider = new ethers.BrowserProvider(window.ethereum);
        return true;
    } catch (switchErr) {
        if (switchErr.code === 4902) {
            window.LendKaro?.showToast("Please add Sepolia Testnet in MetaMask", "warn");
        } else {
            window.LendKaro?.showToast("Please switch MetaMask to Sepolia Testnet", "warn");
        }
        return false;
    }
}

async function setupWalletState() {
    provider = new ethers.BrowserProvider(window.ethereum);
    const onSepolia = await ensureSepoliaNetwork();
    if (!onSepolia) {
        resetWalletState();
        return null;
    }

    signer = await provider.getSigner();
    let address = await signer.getAddress();
    currentAccount = address;
    contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);

    let balance = await provider.getBalance(address);
    let balanceEth = Number(ethers.formatEther(balance)).toFixed(4);
    const walletData = { address, balanceEth, chainId: 11155111n };

    return walletData;
}

export async function connectWallet() {
    try {
        if (window.ethereum == null) {
            window.LendKaro?.showToast("Please install MetaMask to connect", "error");
            return null;
        } else {
            await window.ethereum.request({ method: "eth_requestAccounts" });
            const walletData = await setupWalletState();
            if (walletData) {
                window.LendKaro?.showToast("Wallet connected!");
            }
            return walletData;
        }
    } catch (err) {
        if (err.code === "ACTION_REJECTED" || err.code === 4001) {
            window.LendKaro?.showToast("Wallet connection cancelled", "warn");
        } else {
            window.LendKaro?.showToast("Wallet connection failed", "error");
        }
        resetWalletState();
        return null;
    }
}

export async function checkWalletConnection() {
    if (window.ethereum == null) {
        return null;
    }

    try {
        const accounts = await window.ethereum.request({ method: "eth_accounts" });
        if (!accounts || accounts.length === 0) {
            return null;
        }
        return await setupWalletState();
    } catch (err) {
        resetWalletState();
        return null;
    }
}

export function listenWalletEvents(onChange) {
    if (window.ethereum == null) return;

    window.ethereum.on("accountsChanged", async (accounts) => {
        if (accounts.length === 0) {
            resetWalletState();
            onChange?.(null);
        } else {
            try {
                const data = await setupWalletState();
                onChange?.(data);
            } catch (err) {
                resetWalletState();
                onChange?.(null);
            }
        }
    });

    window.ethereum.on("chainChanged", () => {
        window.location.reload();
    });
}
function requireContract() {
    if (!contract || !signer) {
        throw new Error("Please connect your wallet first");
    }
    return contract;
}
export async function getUserReputation(address) {
    const c = requireContract();
    const target = address || currentAccount;
    const [repaid, defaulted] = await c.getReputation(target);

    return {
        repaid: Number(repaid),
        defaulted: Number(defaulted),
    };
}

export async function fetchAllLoans() {
    const c = requireContract();
    const count = Number(await c.loanCount());
    const list = [];

    for (let i = 1; i <= count; i++) {
        const raw = await c.loans(i);
        const statusIndex = Number(raw.status);
        const remainingWei = statusIndex === 1 ? await c.getRemainingAmount(i) : 0n;
        const defaultable = statusIndex === 1 ? await c.isLoanDefaultable(i) : false;

        list.push({
            id: Number(raw.id),
            borrower: raw.borrower,
            lender: raw.lender,
            amtWei: raw.amt,
            amtEth: ethers.formatEther(raw.amt),
            collateralWei: raw.collateral,
            collateralEth: ethers.formatEther(raw.collateral),
            interestPercent: Number(raw.interestPercent),
            totalToRepayWei: raw.totalToRepay,
            totalToRepayEth: ethers.formatEther(raw.totalToRepay),
            amtRepaidWei: raw.amtRepaid,
            amtRepaidEth: ethers.formatEther(raw.amtRepaid),
            remainingWei,
            remainingEth: ethers.formatEther(remainingWei),
            dueDate: Number(raw.dueDate),
            durationDays: Number(raw.durationDays),
            statusIndex,
            status: LOAN_STATUS[statusIndex],
            isDefaultable: defaultable,
        });
    }

    return list;
}

export function getReadableError(err) {
    if (err?.code === "ACTION_REJECTED" || err?.code === 4001) {
        return "Transaction cancelled by user";
    }
    if (err?.reason) return err.reason; // Solidity require(...) message
    if (err?.shortMessage) return err.shortMessage;
    return err?.message || "Something went wrong";
}

export async function requestLoanOnChain(amtEth, interestPercent, durationDays, collateralEth) {
    const c = requireContract();
    const amtWei = ethers.parseEther(String(amtEth));
    const collateralWei = ethers.parseEther(String(collateralEth));

    const tx = await c.requestLoan(amtWei, BigInt(interestPercent), BigInt(durationDays), {
        value: collateralWei,
    });
    return await tx.wait();
}

export async function fundLoanOnChain(loanId, exactAmtWei) {
    const c = requireContract();
    const tx = await c.fundLoan(BigInt(loanId), {
        value: exactAmtWei,
    });
    return await tx.wait();
}

export async function repayLoanOnChain(loanId, paymentEth) {
    const c = requireContract();
    const tx = await c.repayLoan(BigInt(loanId), {
        value: ethers.parseEther(String(paymentEth)),
    });
    return await tx.wait();
}

export async function cancelLoanOnChain(loanId) {
    const c = requireContract();
    const tx = await c.cancelLoan(BigInt(loanId));
    return await tx.wait();
}

export async function claimCollateralOnChain(loanId) {
    const c = requireContract();
    const tx = await c.claimCollateral(BigInt(loanId));
    return await tx.wait();
}
export async function fetchContractEvents(maxLookbackBlocks = 50000) {
    const c = requireContract();
    try {
        const latestBlock = await provider.getBlockNumber();
        const fromBlock = Math.max(0, latestBlock - maxLookbackBlocks);
        const logs = await c.queryFilter("*", fromBlock, "latest");

        const uniqueBlocks = [...new Set(logs.map((l) => l.blockNumber))];
        const blockMap = new Map();

        await Promise.all(
            uniqueBlocks.map(async (bn) => {
                try {
                    const blk = await provider.getBlock(bn);
                    if (blk) blockMap.set(bn, Number(blk.timestamp));
                } catch { }
            })
        );

        return logs.map((log) => ({
            txHash: log.transactionHash,
            blockNumber: log.blockNumber,
            timestamp: blockMap.get(log.blockNumber) || null,
            eventName: log.fragment?.name || log.eventName || "ContractEvent",
            args: log.args ? Array.from(log.args) : [],
            namedArgs: log.args || {},
        }));
    } catch (err) {
        console.warn("Contract event query skipped:", err);
        return [];
    }
}