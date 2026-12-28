import {
  fetchAllLoans,
  getUserReputation,
  fetchContractEvents,
  getReadableError
} from "./web3.js";
import { CONTRACT_ADDRESS } from "./contractconfig.js";

let activeWallet = null;
let allTxRows = [];
let searchQuery = "";
const STATUS_FILTERS = ["All", "Open", "Funded", "Repaid", "Defaulted", "Cancelled"];
let activeFilterIdx = 0;

// Helpers
function sameAddr(a, b) {
  return Boolean(a && b && a.toLowerCase() === b.toLowerCase());
}

function fmtEth(val, decimals = 4) {
  return Number(val || 0).toFixed(decimals);
}

function shortHash(hash) {
  if (!hash) return "On-Chain";
  return hash.slice(0, 8) + "..." + hash.slice(-6);
}

function formatDate(sec) {
  if (!sec) return "—";
  return new Date(sec * 1000).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}
function getStatusBadge(status) {
  const styles = {
    Open: "background:#FEF3C7;color:#B45309;",
    Funded: "background:#ECFDF5;color:#059669;",
    Repaid: "background:#E0F2FE;color:#0369A1;",
    Confirmed: "background:#ECFDF5;color:#059669;",
    Defaulted: "background:#FEE2E2;color:#DC2626;",
    Cancelled: "background:#F1F5F9;color:#64748B;"
  };
  const styleAttr = styles[status] ? ` style="${styles[status]}"` : "";
  return `<span class="badge-green"${styleAttr}>${status}</span>`;
}
// 1. Sidebar: Wallet & Escrow + Balance With Pending
function renderBalances(walletData, loans) {
  const myAddr = walletData?.address || null;
  if (!myAddr) {
    setText("walletBalance", "0.0000 ETH");
    setText("lockedCollateral", "0.0000 ETH");
    setText("activeLent", "0.0000 ETH");
    setText("activeBorrowed", "0.0000 ETH");
    setText("netPosition", "0.0000 ETH");
    setText("balanceWithPending", "0.0000 ETH");
    return;
  }

  const walletEth = Number(walletData.balanceEth || 0);

  const lockedCollateral = loans
    .filter((l) => sameAddr(l.borrower, myAddr) && (l.status === "Open" || l.status === "Funded"))
    .reduce((sum, l) => sum + Number(l.collateralEth), 0);

  const activeLent = loans
    .filter((l) => sameAddr(l.lender, myAddr) && l.status === "Funded")
    .reduce((sum, l) => sum + Number(l.amtEth), 0);

  const pendingInflow = loans
    .filter((l) => sameAddr(l.lender, myAddr) && l.status === "Funded")
    .reduce((sum, l) => sum + Number(l.remainingEth), 0);

  const activeBorrowed = loans
    .filter((l) => sameAddr(l.borrower, myAddr) && l.status === "Funded")
    .reduce((sum, l) => sum + Number(l.remainingEth), 0);

  const netPosition = walletEth + lockedCollateral + activeLent - activeBorrowed;
  const balanceWithPending = walletEth + pendingInflow - activeBorrowed;

  setText("walletBalance", `${fmtEth(walletEth)} ETH`);
  setText("lockedCollateral", `${fmtEth(lockedCollateral)} ETH`);
  setText("activeLent", `${fmtEth(activeLent)} ETH`);
  setText("activeBorrowed", `${fmtEth(activeBorrowed)} ETH`);
  setText("netPosition", `${fmtEth(netPosition)} ETH`);
  setText("balanceWithPending", `${fmtEth(balanceWithPending)} ETH`);
}

// 2. Sidebar: Trust Milestones (Live Reputation)
function renderMilestones(rep, isConnected) {
  const summaryEl = document.querySelector(".milestone-summary");
  const items = document.querySelectorAll(".milestone-item");

  const repaid = isConnected ? rep.repaid : 0;
  const defaulted = isConnected ? rep.defaulted : 0;
  const totalClosed = repaid + defaulted;

  const m1Count = Math.min(repaid, 3);
  const m1Pct = Math.round((m1Count / 3) * 100);
  const zeroLatePct = !isConnected
    ? 0
    : totalClosed === 0
      ? 100
      : Math.round((repaid / totalClosed) * 100);

  const achieved = (m1Count >= 3 ? 1 : 0) + (isConnected && defaulted === 0 ? 1 : 0);
  if (summaryEl) summaryEl.textContent = `${achieved}/2`;

  if (items[0]) {
    const stat = items[0].querySelector(".milestone-stat");
    const fill = items[0].querySelector(".progress-fill");
    if (stat) stat.textContent = `${m1Count}/3`;
    if (fill) fill.style.width = `${m1Pct}%`;
  }

  if (items[1]) {
    const stat = items[1].querySelector(".milestone-stat");
    const fill = items[1].querySelector(".progress-fill");
    if (stat) stat.textContent = isConnected ? `${zeroLatePct}%` : "—";
    if (fill) fill.style.width = `${zeroLatePct}%`;
  }
}

// 3. Upcoming Repayments Grid
function renderUpcomingRepayments(walletData, loans) {
  const grid = document.getElementById("upcomingRepaymentsGrid");
  if (!grid) return;

  const myAddr = walletData?.address || null;
  if (!myAddr) {
    grid.innerHTML = `
      <article class="card repayment-card">
        <div class="repayment-head">
          <h3 class="loan-id-title">Wallet Disconnected</h3>
          <span class="due-date">—</span>
        </div>
        <div class="repayment-footer">
          <span class="network-chip">Sepolia</span>
          <span class="repayment-amount">- ETH</span>
        </div>
      </article>`;
    return;
  }

  const dueLoans = loans
    .filter((l) => l.status === "Funded" && sameAddr(l.borrower, myAddr))
    .sort((a, b) => a.dueDate - b.dueDate);

  if (dueLoans.length === 0) {
    grid.innerHTML = `
      <article class="card repayment-card">
        <div class="repayment-head">
          <h3 class="loan-id-title">No Upcoming Dues</h3>
          <span class="due-date">All clear</span>
        </div>
        <div class="repayment-footer">
          <span class="network-chip">Sepolia</span>
          <span class="repayment-amount">0.0000 ETH</span>
        </div>
      </article>`;
    return;
  }

  grid.innerHTML = dueLoans
    .slice(0, 3)
    .map((l) => `
      <article class="card repayment-card">
        <div class="repayment-head">
          <h3 class="loan-id-title">Loan #LK-${l.id}</h3>
          <span class="due-date">${l.isDefaultable ? "Overdue" : "Due " + formatDate(l.dueDate)}</span>
        </div>
        <div class="repayment-footer">
          <span class="network-chip">Sepolia</span>
          <span class="repayment-amount">${fmtEth(l.remainingEth)} ETH</span>
        </div>
      </article>
    `)
    .join("");
}

// Build Ledger Rows (Events first, automatic fallback to On-Chain Loan States)
function buildLedgerRows(myAddr, loans, events) {
  const loanById = new Map(loans.map((l) => [l.id, l]));
  const myLoans = loans.filter((l) => sameAddr(l.borrower, myAddr) || sameAddr(l.lender, myAddr));
  const myLoanIds = new Set(myLoans.map((l) => l.id));

  // Try matching real Sepolia event logs first
  const eventRows = [];
  for (const ev of events) {
    const argStrings = ev.args.map((a) => String(a));
    const directAddrMatch = argStrings.some((s) => s.toLowerCase() === myAddr.toLowerCase());

    let matchedLoanId = null;
    const rawId = ev.namedArgs?.loanId ?? ev.namedArgs?.id ?? ev.args[0];
    if (rawId !== undefined && /^\d+$/.test(String(rawId))) {
      const parsedId = Number(rawId);
      if (loanById.has(parsedId)) matchedLoanId = parsedId;
    }

    if (!directAddrMatch && !(matchedLoanId && myLoanIds.has(matchedLoanId))) continue;

    const loan = matchedLoanId ? loanById.get(matchedLoanId) : null;
    const prettyType = ev.eventName.replace(/([a-z])([A-Z])/g, "$1 $2");

    // Detect ETH amount from event args or linked loan
    let amountEth = loan ? loan.amtEth : "0";
    const weiCandidate =
      ev.namedArgs?.amtPaid ??
      ev.namedArgs?.collateralClaimed ??
      ev.namedArgs?.amt ??
      ev.namedArgs?.amount ??
      ev.args.find((a) => typeof a === "bigint" && a >= 1000000000000n);
    if (typeof weiCandidate === "bigint") {
      amountEth = ethers.formatEther(weiCandidate);
    } else if (ev.eventName === "LoanRepaid" && loan) {
      amountEth = loan.totalToRepayEth;
    }

    eventRows.push({
      txHash: ev.txHash,
      explorerUrl: `https://sepolia.etherscan.io/tx/${ev.txHash}`,
      dateText: formatDate(ev.timestamp),
      type: prettyType,
      loanId: matchedLoanId ? `#LK-${matchedLoanId}` : "—",
      status: loan ? loan.status : "Confirmed",
      amountEth: fmtEth(amountEth)
    });
  }

  if (eventRows.length > 0) {
    return eventRows.reverse();
  }

  // Fallback: synthesize ledger directly from user's on-chain loans
  return [...myLoans].reverse().map((l) => {
    const isBorrower = sameAddr(l.borrower, myAddr);
    const typeLabel =
      l.status === "Open"
        ? "Borrow Request"
        : l.status === "Funded"
          ? isBorrower ? "Loan Received" : "Loan Funded"
          : l.status === "Repaid"
            ? isBorrower ? "Loan Repaid" : "Repayment Received"
            : l.status === "Cancelled"
              ? "Request Cancelled"
              : "Collateral Claimed";

    return {
      txHash: null,
      explorerUrl: `https://sepolia.etherscan.io/address/${CONTRACT_ADDRESS}`,
      dateText: l.dueDate ? `Due ${formatDate(l.dueDate)}` : `${l.durationDays}D Tenure`,
      type: typeLabel,
      loanId: `#LK-${l.id}`,
      status: l.status,
      amountEth: fmtEth(l.status === "Repaid" ? l.totalToRepayEth : l.amtEth)
    };
  });
}

function getVisibleRows() {
  const statusFilter = STATUS_FILTERS[activeFilterIdx];
  const q = searchQuery.trim().toLowerCase();

  return allTxRows.filter((row) => {
    if (statusFilter !== "All" && row.status !== statusFilter) return false;
    if (!q) return true;
    return (
      (row.txHash || "").toLowerCase().includes(q) ||
      row.loanId.toLowerCase().includes(q) ||
      row.type.toLowerCase().includes(q) ||
      row.status.toLowerCase().includes(q)
    );
  });
}

function syncToolbarState() {
  const hasData = Boolean(activeWallet?.address) && allTxRows.length > 0;
  const searchEl = document.getElementById("txSearchInput");
  const filterEl = document.getElementById("txFilterBtn");
  const exportEl = document.getElementById("exportCsvBtn");

  if (searchEl) searchEl.disabled = !hasData;
  if (filterEl) filterEl.disabled = !hasData;
  if (exportEl) exportEl.disabled = !hasData;
}

function renderTxTable() {
  const tbody = document.getElementById("txTableBody");
  if (!tbody) return;

  syncToolbarState();

  if (!activeWallet?.address) {
    tbody.innerHTML = `
      <tr class="empty-row">
        <td colspan="6">
          <div class="tx-empty-wrap">
            <span>Connect your wallet to load your Sepolia on-chain transactions.</span>
            <button type="button" class="btn btn-primary" data-action="connect-wallet" style="height:36px;padding:0 16px;font-size:13px;">
              Connect Wallet
            </button>
          </div>
        </td>
      </tr>`;
    return;
  }

  const rows = getVisibleRows();
  if (rows.length === 0) {
    tbody.innerHTML = `
      <tr class="empty-row">
        <td colspan="6">${allTxRows.length === 0
        ? "No on-chain lending activity found for this wallet yet."
        : "No transactions match your current search or filter."}</td>
      </tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map((r) => `
      <tr>
        <td>
          <a href="${r.explorerUrl}" target="_blank" rel="noopener noreferrer" style="color:#007a5c;font-weight:500;text-decoration:none;">
            ${r.txHash ? shortHash(r.txHash) : "Sepolia Escrow"} ↗
          </a>
        </td>
        <td>${r.dateText}</td>
        <td>${r.type}</td>
        <td><strong>${r.loanId}</strong></td>
        <td>${getStatusBadge(r.status)}</td>
        <td class="align-right"><strong>${r.amountEth} ETH</strong></td>
      </tr>
    `)
    .join("");
}
//  Sync Everything on Wallet Connect / Switch
async function syncTransactionsPage(walletData) {
  activeWallet = walletData || null;

  if (!activeWallet?.address) {
    allTxRows = [];
    renderBalances(null, []);
    renderMilestones({ repaid: 0, defaulted: 0 }, false);
    renderUpcomingRepayments(null, []);
    renderTxTable();
    return;
  }

  try {
    const [loans, rep, events] = await Promise.all([
      fetchAllLoans(),
      getUserReputation(activeWallet.address),
      fetchContractEvents()
    ]);

    renderBalances(activeWallet, loans);
    renderMilestones(rep, true);
    renderUpcomingRepayments(activeWallet, loans);

    allTxRows = buildLedgerRows(activeWallet.address, loans, events);
    renderTxTable();
  } catch (err) {
    console.error("Transactions sync failed:", err);
    window.LendKaro?.showToast(getReadableError(err), "error");
  }
}

// 6. Search, Filter & Export CSV Controls
document.getElementById("txSearchInput")?.addEventListener("input", (e) => {
  searchQuery = e.target.value;
  renderTxTable();
});

document.getElementById("txFilterBtn")?.addEventListener("click", (e) => {
  activeFilterIdx = (activeFilterIdx + 1) % STATUS_FILTERS.length;
  const label = STATUS_FILTERS[activeFilterIdx];
  e.currentTarget.title = `Filter: ${label}`;
  renderTxTable();
  window.LendKaro?.showToast(`Filter: ${label} transactions`);
});

document.getElementById("exportCsvBtn")?.addEventListener("click", () => {
  const rows = getVisibleRows();
  if (rows.length === 0) {
    window.LendKaro?.showToast("No transactions to export", "warn");
    return;
  }

  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const header = ["TX Hash", "Date", "Type", "Loan ID", "Status", "Amount (ETH)"];
  const csvLines = [
    header.join(","),
    ...rows.map((r) => [r.txHash || "On-Chain", r.dateText, r.type, r.loanId, r.status, r.amountEth].map(esc).join(","))
  ];

  const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `lendkaro-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);

  window.LendKaro?.showToast("Transactions exported as CSV");
});

// Listen for global wallet changes
window.addEventListener("lendkaro:walletChanged", (e) => {
  syncTransactionsPage(e.detail);
});

if (window.LendKaro?.wallet) {
  syncTransactionsPage(window.LendKaro.wallet);
}
document.getElementById("txTableBody")?.addEventListener("click", (e) => {
  if (e.target.closest('button[data-action="connect-wallet"]')) {
    document.getElementById("navWalletPill")?.click();
  }
});