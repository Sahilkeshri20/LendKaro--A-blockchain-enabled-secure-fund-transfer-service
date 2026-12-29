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
    const receipt = await tx.wait();

    let loanId = null;
    for (const log of receipt.logs || []) {
        try {
            const parsed = c.interface.parseLog(log);
            if (parsed?.name === "LoanRequested") {
                loanId = Number(parsed.args.loanId ?? parsed.args[0]);
                break;
            }
        } catch { }
    }
    if (!loanId) {
        loanId = Number(await c.loanCount());
    }

    return { receipt, loanId };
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
export async function fetchContractEvents(maxLookbackBlocks = 80000) {
    const c = requireContract();
    const CHUNK_SIZE = 9500;

    async function fetchRange(from, to, depth = 0) {
        try {
            return await provider.getLogs({
                address: CONTRACT_ADDRESS,
                fromBlock: from,
                toBlock: to,
            });
        } catch (err) {
            if (to - from > 1000 && depth < 3) {
                const mid = Math.floor((from + to) / 2);
                const [older, newer] = await Promise.all([
                    fetchRange(from, mid, depth + 1),
                    fetchRange(mid + 1, to, depth + 1),
                ]);
                return [...older, ...newer];
            }
            console.warn(`Event chunk [${from}-${to}] skipped:`, err);
            return [];
        }
    }

    try {
        const latestBlock = await provider.getBlockNumber();
        const startBlock = Math.max(0, latestBlock - maxLookbackBlocks);

        const ranges = [];
        for (let to = latestBlock; to >= startBlock; to -= CHUNK_SIZE + 1) {
            const from = Math.max(startBlock, to - CHUNK_SIZE);
            ranges.push([from, to]);
        }

        const rawLogs = [];
        for (let i = 0; i < ranges.length; i += 3) {
            const batch = ranges.slice(i, i + 3);
            const results = await Promise.all(
                batch.map(([from, to]) => fetchRange(from, to))
            );
            results.forEach((r) => rawLogs.push(...r));
        }

        const parsedLogs = [];
        for (const log of rawLogs) {
            try {
                const parsed = c.interface.parseLog(log);
                if (!parsed) continue;
                const namedArgs = {};
                parsed.fragment.inputs.forEach((inp, idx) => {
                    if (inp.name) namedArgs[inp.name] = parsed.args[idx];
                });
                parsedLogs.push({
                    txHash: log.transactionHash,
                    blockNumber: log.blockNumber,
                    logIndex: log.index ?? 0,
                    eventName: parsed.name,
                    args: Array.from(parsed.args),
                    namedArgs,
                });
            } catch {
                // Skip non-matching logs
            }
        }

        parsedLogs.sort((a, b) =>
            a.blockNumber !== b.blockNumber
                ? a.blockNumber - b.blockNumber
                : a.logIndex - b.logIndex
        );

        const uniqueBlocks = [...new Set(parsedLogs.map((l) => l.blockNumber))];
        const blockMap = new Map();

        await Promise.all(
            uniqueBlocks.map(async (bn) => {
                try {
                    const blk = await provider.getBlock(bn);
                    if (blk) blockMap.set(bn, Number(blk.timestamp));
                } catch { }
            })
        );

        return parsedLogs.map((item) => ({
            txHash: item.txHash,
            blockNumber: item.blockNumber,
            timestamp: blockMap.get(item.blockNumber) || null,
            eventName: item.eventName,
            args: item.args,
            namedArgs: item.namedArgs,
        }));
    } catch (err) {
        console.warn("Contract event query skipped:", err);
        return [];
    }
}