import {
  fetchAllLoans,
  getUserReputation,
  fundLoanOnChain,
  repayLoanOnChain,
  cancelLoanOnChain,
  claimCollateralOnChain,
  getReadableError
} from "./web3.js";
const lenderBtn = document.getElementById("switchLenderBtn");
const borrowerBtn = document.getElementById("switchBorrowerBtn");
const lenderCtaBtn = document.getElementById("lenderCtaBtn");
const borrowerCtaBtn = document.getElementById("borrowerCtaBtn");
const dashTitle = document.getElementById("dashTitle");
const dashSubtitle = document.getElementById("dashSubtitle");

const lenderView = document.getElementById("lenderView");
const borrowerView = document.getElementById("borrowerView");

const DASH_CACHE_KEY = "lendkaro_user_cache";
let dashUserId = null;
let manualRoleOverride = false;

function setGreeting(fullName) {
  if (!dashTitle) return;
  const firstName = (fullName || "").trim().split(/\s+/)[0];
  dashTitle.innerHTML = firstName
    ? `Welcome back, <span class="dash-user-name">${firstName.replace(/</g, "&lt;")}</span>`
    : "Welcome back";
}

async function applyDashboardRole(role, persistToDb = false) {
  const normalizedRole = String(role || "lender").toLowerCase() === "borrower" ? "borrower" : "lender";
  const isBorrower = normalizedRole === "borrower";

  lenderView.classList.toggle("hidden", isBorrower);
  borrowerView.classList.toggle("hidden", !isBorrower);

  borrowerBtn.classList.toggle("active", isBorrower);
  lenderBtn.classList.toggle("active", !isBorrower);
  borrowerBtn.setAttribute("aria-selected", String(isBorrower));
  lenderBtn.setAttribute("aria-selected", String(!isBorrower));

  borrowerCtaBtn.classList.toggle("hidden", !isBorrower);
  lenderCtaBtn.classList.toggle("hidden", isBorrower);

  dashSubtitle.textContent = isBorrower
    ? "Monitor your active loans, collateral health, and upcoming repayment dues"
    : "Track your active loans, upcoming Sepolia escrow payouts, and portfolio yield";

  window.LendKaro.setRole(normalizedRole);

  if (persistToDb) {
    manualRoleOverride = true;

    try {
      const cached = JSON.parse(localStorage.getItem(DASH_CACHE_KEY)) || {};
      cached.role = normalizedRole;
      localStorage.setItem(DASH_CACHE_KEY, JSON.stringify(cached));
    } catch (e) { }

    if (typeof supabaseClient !== "undefined") {
      if (!dashUserId) {
        const { data: { session } } = await supabaseClient.auth.getSession();
        dashUserId = session?.user?.id || null;
      }

      if (dashUserId) {
        const { error } = await supabaseClient
          .from("profiles")
          .update({ role: normalizedRole })
          .eq("id", dashUserId);

        if (error) {
          console.error("Failed to sync role:", error);
          window.LendKaro?.showToast("Role save failed: " + error.message, "error");
        } else {
          window.LendKaro?.showToast(
            isBorrower ? "Switched to Borrower View" : "Switched to Lender View"
          );
        }
      }
    }
  }
}

borrowerBtn.addEventListener("click", () => applyDashboardRole("borrower", true));
lenderBtn.addEventListener("click", () => applyDashboardRole("lender", true));

lenderCtaBtn?.addEventListener("click", () => {
  window.location.href = "marketplace.html";
});

// 1. Instant Paint from cache
try {
  const cached = JSON.parse(localStorage.getItem(DASH_CACHE_KEY));
  if (cached?.full_name) setGreeting(cached.full_name);
  applyDashboardRole(cached?.role || window.LendKaro.getRole(), false);
} catch (e) {
  applyDashboardRole(window.LendKaro.getRole(), false);
}

// 2. Sync fresh name & role from Supabase
async function syncDashboardUser() {
  if (typeof supabaseClient === "undefined") return;

  const { data: { session } } = await supabaseClient.auth.getSession();
  if (!session?.user) return;

  dashUserId = session.user.id;

  const { data: profile, error } = await supabaseClient
    .from("profiles")
    .select("full_name, role")
    .eq("id", dashUserId)
    .single();

  if (error || !profile) return;

  setGreeting(profile.full_name);

  if (!manualRoleOverride && profile.role) {
    applyDashboardRole(profile.role, false);
  }
}

document.addEventListener("DOMContentLoaded", syncDashboardUser);

// Pending / Active / Rejected Tabs Logic
function setupTabs(viewBox) {  //funtion change ui for lender and borrower
  const tabs = viewBox.querySelectorAll('.req-tab');
  const panels = viewBox.querySelectorAll('.req-list');

  tabs.forEach(function (clickedTab) {  // funtion for pending/active/rejected ui 
    clickedTab.addEventListener('click', function () {
      tabs.forEach(function (t) {   //remove all ,
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      clickedTab.classList.add('active');  //then set one
      clickedTab.setAttribute('aria-selected', 'true');

      panels.forEach(function (panel) {
        panel.classList.add('hidden');
      });

      const targetId = clickedTab.dataset.target;
      const targetPanel = document.getElementById(targetId);

      if (targetPanel) {
        targetPanel.classList.remove('hidden');
      }
    });
  });
}

setupTabs(lenderView);
setupTabs(borrowerView);

// Tab Counts Auto-Sync Helper

function updateTabCounts(viewBox) {
  const tabs = viewBox.querySelectorAll('.req-tab');

  tabs.forEach(function (tab) {
    const panel = document.getElementById(tab.dataset.target);
    const countBadge = tab.querySelector('.req-tab-count');

    if (panel && countBadge) {
      countBadge.textContent = panel.querySelectorAll('.req-item').length;
    }
  });
}

updateTabCounts(lenderView);
updateTabCounts(borrowerView);

// 4. Real On-Chain Loan Actions (Fund, Repay, Cancel, Claim)
async function handleLoanAction(e) {
  const btn = e.target.closest("button[data-action][data-loan-id]");
  if (!btn) return;

  const action = btn.dataset.action;
  const loanId = Number(btn.dataset.loanId);
  const loan = allLoans.find((l) => l.id === loanId);
  if (!loan) return;

  let paymentEth = null;
  if (action === "repay") {
    const input = prompt(
      `Enter ETH amount to repay for Loan #LK-${loan.id} (Remaining: ${loan.remainingEth} ETH):`,
      loan.remainingEth
    );
    if (input === null) return; // User cancelled prompt
    paymentEth = input.trim();
    if (!paymentEth || Number(paymentEth) <= 0 || Number.isNaN(Number(paymentEth))) {
      window.LendKaro?.showToast("Please enter a valid ETH amount", "warn");
      return;
    }
  }

  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Processing...";

  try {
    if (action === "fund") {
      await fundLoanOnChain(loan.id, loan.amtWei);
      window.LendKaro?.showToast(`Loan #LK-${loan.id} funded successfully!`);
    } else if (action === "repay") {
      await repayLoanOnChain(loan.id, paymentEth);
      window.LendKaro?.showToast(`Repayment confirmed for Loan #LK-${loan.id}!`);
    } else if (action === "cancel") {
      await cancelLoanOnChain(loan.id);
      window.LendKaro?.showToast(`Request #LK-${loan.id} cancelled & collateral refunded`, "warn");
    } else if (action === "claim") {
      await claimCollateralOnChain(loan.id);
      window.LendKaro?.showToast(`Collateral claimed for Loan #LK-${loan.id}!`);
    }

    // Transaction confirm hote hi fresh on-chain state reload karo
    await syncBlockchainDashboard(activeWallet);
  } catch (err) {
    console.error(`Action "${action}" failed:`, err);
    window.LendKaro?.showToast(getReadableError(err), "error");
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

lenderView.addEventListener("click", handleLoanAction);
borrowerView.addEventListener("click", handleLoanAction);

// 5. Live Blockchain State & Sync
let activeWallet = null;
let allLoans = [];
let userReputation = { repaid: 0, defaulted: 0 };

function shortAddr(addr) {
  if (!addr || addr === "0x0000000000000000000000000000000000000000") return "—";
  return addr.slice(0, 6) + "..." + addr.slice(-4);
}

function fmtEth(val, decimals = 4) {
  return Number(val || 0).toFixed(decimals);
}

function sameAddr(a, b) {
  return Boolean(a && b && a.toLowerCase() === b.toLowerCase());
}
function formatDueDate(dueSec) {
  if (!dueSec) return "—";
  return new Date(dueSec * 1000).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short"
  });
}

function getDueBadge(loan) {
  if (loan.isDefaultable) return `<span class="d-pill red">Overdue</span>`;
  const daysLeft = Math.ceil((loan.dueDate * 1000 - Date.now()) / 86400000);
  if (daysLeft <= 2) return `<span class="d-pill amber">Due in ${Math.max(0, daysLeft)}d</span>`;
  return `<span class="d-pill mint">${daysLeft}d Left</span>`;
}

function getEmptyState(msg) {
  return `<div style="padding:20px;text-align:center;color:#64748B;">${msg}</div>`;
}

function setKpiCard(card, pillText, pillClass, valueText, metaHtml) {
  if (!card) return;
  const pill = card.querySelector(".d-pill");
  const val = card.querySelector(".kpi-value");
  const meta = card.querySelector(".kpi-meta");
  if (pill) {
    pill.textContent = pillText;
    pill.className = `d-pill ${pillClass}`;
  }
  if (val) val.textContent = valueText;
  if (meta) meta.innerHTML = metaHtml;
}

function renderLenderDashboard() {
  const myAddr = activeWallet?.address;
  const kpis = lenderView.querySelectorAll(".kpi-card");
  const pendingBox = document.getElementById("lenderPending");
  const activeBox = document.getElementById("lenderActive");
  const closedBox = document.getElementById("lenderRejected");

  // 3rd tab ka label "Closed" kar do taaki on-chain status se match kare
  const closedTabLabel = lenderView.querySelector('[data-target="lenderRejected"] span');
  if (closedTabLabel) closedTabLabel.textContent = "Closed";

  if (!myAddr) {
    setKpiCard(kpis[0], "Offline", "gray", "0.0000 ETH", "Connect wallet to view");
    setKpiCard(kpis[1], "Sepolia", "gray", "+0.0000 ETH", "Repaid & active yield");
    setKpiCard(kpis[2], "No Dues", "gray", "0.0000 ETH", "No active inflows");
    setKpiCard(kpis[3], "Offline", "gray", "0 Requests", "Connect wallet to browse");
    pendingBox.innerHTML = getEmptyState("Connect MetaMask to view open loan requests.");
    activeBox.innerHTML = getEmptyState("Connect MetaMask to view your funded loans.");
    closedBox.innerHTML = getEmptyState("No closed loans yet.");
    updateTabCounts(lenderView);
    return;
  }

  // Filter loans for Lender
  const openMarket = allLoans.filter((l) => l.status === "Open" && !sameAddr(l.borrower, myAddr));
  const myActive = allLoans.filter((l) => l.status === "Funded" && sameAddr(l.lender, myAddr));
  const myClosed = allLoans.filter(
    (l) => (l.status === "Repaid" || l.status === "Defaulted") && sameAddr(l.lender, myAddr)
  );

  // KPI calculations
  const totalLent = myActive.reduce((s, l) => s + Number(l.amtEth), 0);
  const interestEarned = myClosed
    .filter((l) => l.status === "Repaid")
    .reduce((s, l) => s + (Number(l.totalToRepayEth) - Number(l.amtEth)), 0);
  const nextInflowLoan = [...myActive].sort((a, b) => a.dueDate - b.dueDate)[0];
  const openAskTotal = openMarket.reduce((s, l) => s + Number(l.amtEth), 0);

  setKpiCard(
    kpis[0],
    `${myActive.length} Active`,
    myActive.length ? "mint" : "gray",
    `${fmtEth(totalLent)} ETH`,
    `Deployed across <strong>${myActive.length} loan${myActive.length === 1 ? "" : "s"}</strong>`
  );
  setKpiCard(
    kpis[1],
    `${myClosed.filter((l) => l.status === "Repaid").length} Repaid`,
    "mint",
    `+${fmtEth(interestEarned)} ETH`,
    `Completed yield on <strong>Sepolia</strong>`
  );
  setKpiCard(
    kpis[2],
    nextInflowLoan ? formatDueDate(nextInflowLoan.dueDate) : "No Dues",
    nextInflowLoan ? "amber" : "gray",
    nextInflowLoan ? `${fmtEth(nextInflowLoan.remainingEth)} ETH` : "0.0000 ETH",
    nextInflowLoan
      ? `Next from <strong>${shortAddr(nextInflowLoan.borrower)}</strong> (#LK-${nextInflowLoan.id})`
      : "No upcoming repayments"
  );
  setKpiCard(
    kpis[3],
    openMarket.length ? "Action Needed" : "Clear",
    openMarket.length ? "amber" : "gray",
    `${openMarket.length} Request${openMarket.length === 1 ? "" : "s"}`,
    `Total ask: <strong>${fmtEth(openAskTotal)} ETH</strong> on Sepolia`
  );

  // Tab 1: Open Market Requests (Fundable)
  pendingBox.innerHTML = openMarket.length
    ? openMarket
      .map((l) => {
        const ratio = Number(l.amtEth) > 0 ? Math.round((Number(l.collateralEth) / Number(l.amtEth)) * 100) : 0;
        return `
            <article class="req-item">
              <div class="req-left">
                <div class="req-top-line">
                  <span class="req-wallet">${shortAddr(l.borrower)}</span>
                  <span class="req-id-tag">#LK-${l.id}</span>
                  <span class="d-pill gray">${ratio}% Collateral</span>
                </div>
                <div class="req-specs">
                  <span>Amount: <strong>${fmtEth(l.amtEth)} ETH</strong></span>
                  <span>Interest: <strong>${l.interestPercent}%</strong></span>
                  <span>Tenure: <strong>${l.durationDays} Days</strong></span>
                </div>
              </div>
              <div class="req-right">
                <button type="button" class="btn btn-primary btn-dash-sm" data-action="fund" data-loan-id="${l.id}">
                  Fund Loan
                </button>
              </div>
            </article>`;
      })
      .join("")
    : getEmptyState("No open loan requests from other borrowers right now.");

  // Tab 2: Active Funded Loans
  activeBox.innerHTML = myActive.length
    ? myActive
      .map((l) => {
        const pct =
          Number(l.totalToRepayEth) > 0
            ? Math.min(100, Math.round((Number(l.amtRepaidEth) / Number(l.totalToRepayEth)) * 100))
            : 0;
        const actionHtml = l.isDefaultable
          ? `<button type="button" class="btn-danger-soft" data-action="claim" data-loan-id="${l.id}">Claim Collateral</button>`
          : `<span class="d-pill mint">In Escrow</span>`;
        return `
            <article class="req-item">
              <div class="req-left">
                <div class="req-top-line">
                  <span class="req-wallet">${shortAddr(l.borrower)}</span>
                  <span class="req-id-tag">#LK-${l.id}</span>
                  ${getDueBadge(l)}
                </div>
                <div class="req-specs">
                  <span>Lent: <strong>${fmtEth(l.amtEth)} ETH</strong></span>
                  <span>Return: <strong>${fmtEth(l.totalToRepayEth)} ETH</strong></span>
                  <span>Due: <strong>${formatDueDate(l.dueDate)}</strong></span>
                </div>
                <div class="loan-progress-wrap">
                  <div class="loan-progress-track">
                    <div class="loan-progress-fill" style="width: ${pct}%;"></div>
                  </div>
                  <span class="loan-progress-text">${pct}% Repaid</span>
                </div>
              </div>
              <div class="req-right">${actionHtml}</div>
            </article>`;
      })
      .join("")
    : getEmptyState("You have no active funded loans yet.");

  // Tab 3: Closed (Repaid / Defaulted)
  closedBox.innerHTML = myClosed.length
    ? myClosed
      .map((l) => {
        const pill = l.status === "Repaid" ? `<span class="d-pill mint">Repaid</span>` : `<span class="d-pill red">Defaulted</span>`;
        return `
            <article class="req-item">
              <div class="req-left">
                <div class="req-top-line">
                  <span class="req-wallet">${shortAddr(l.borrower)}</span>
                  <span class="req-id-tag">#LK-${l.id}</span>
                  ${pill}
                </div>
                <div class="req-specs">
                  <span>Principal: <strong>${fmtEth(l.amtEth)} ETH</strong></span>
                  <span>Total: <strong>${fmtEth(l.totalToRepayEth)} ETH</strong></span>
                  <span>Collateral: <strong>${fmtEth(l.collateralEth)} ETH</strong></span>
                </div>
              </div>
              <div class="req-right"><span class="d-pill gray">${l.status}</span></div>
            </article>`;
      })
      .join("")
    : getEmptyState("No repaid or defaulted loans yet.");

  updateTabCounts(lenderView);
}

function renderBorrowerDashboard() {
  const myAddr = activeWallet?.address;
  const kpis = borrowerView.querySelectorAll(".kpi-card");
  const activeBox = document.getElementById("borrowerActive");
  const pendingBox = document.getElementById("borrowerPending");
  const closedBox = document.getElementById("borrowerRejected");

  const closedTabLabel = borrowerView.querySelector('[data-target="borrowerRejected"] span');
  if (closedTabLabel) closedTabLabel.textContent = "History";

  if (!myAddr) {
    setKpiCard(kpis[0], "Offline", "gray", "0.0000 ETH", "Connect wallet to view");
    setKpiCard(kpis[1], "Escrow", "gray", "0.0000 ETH", "Locked collateral");
    setKpiCard(kpis[2], "No Dues", "gray", "0.0000 ETH", "No active loans");
    setKpiCard(kpis[3], "Reputation", "gray", "0 Requests", "Connect wallet to view");
    activeBox.innerHTML = getEmptyState("Connect MetaMask to view your active loans.");
    pendingBox.innerHTML = getEmptyState("Connect MetaMask to view your pending requests.");
    closedBox.innerHTML = getEmptyState("No loan history yet.");
    updateTabCounts(borrowerView);
    return;
  }

  // Filter loans for Borrower
  const myActive = allLoans.filter((l) => l.status === "Funded" && sameAddr(l.borrower, myAddr));
  const myPending = allLoans.filter((l) => l.status === "Open" && sameAddr(l.borrower, myAddr));
  const myHistory = allLoans.filter(
    (l) =>
      (l.status === "Repaid" || l.status === "Defaulted" || l.status === "Cancelled") &&
      sameAddr(l.borrower, myAddr)
  );

  // KPI calculations
  const totalBorrowed = myActive.reduce((s, l) => s + Number(l.amtEth), 0);
  const totalRemaining = myActive.reduce((s, l) => s + Number(l.remainingEth), 0);
  const lockedCollateral = [...myActive, ...myPending].reduce((s, l) => s + Number(l.collateralEth), 0);
  const nextDueLoan = [...myActive].sort((a, b) => a.dueDate - b.dueDate)[0];

  setKpiCard(
    kpis[0],
    `${myActive.length} Active`,
    myActive.length ? "mint" : "gray",
    `${fmtEth(totalBorrowed)} ETH`,
    `Remaining payable: <strong>${fmtEth(totalRemaining)} ETH</strong>`
  );
  setKpiCard(
    kpis[1],
    lockedCollateral > 0 ? "Locked" : "None",
    lockedCollateral > 0 ? "mint" : "gray",
    `${fmtEth(lockedCollateral)} ETH`,
    `Secured in <strong>Sepolia Escrow</strong>`
  );
  setKpiCard(
    kpis[2],
    nextDueLoan ? formatDueDate(nextDueLoan.dueDate) : "No Dues",
    nextDueLoan ? (nextDueLoan.isDefaultable ? "red" : "amber") : "gray",
    nextDueLoan ? `${fmtEth(nextDueLoan.remainingEth)} ETH` : "0.0000 ETH",
    nextDueLoan
      ? `Loan <strong>#LK-${nextDueLoan.id}</strong> • Lender ${shortAddr(nextDueLoan.lender)}`
      : "No upcoming dues"
  );
  setKpiCard(
    kpis[3],
    `${userReputation.repaid} Repaid • ${userReputation.defaulted} Default`,
    userReputation.defaulted > 0 ? "amber" : "mint",
    `${myPending.length} Request${myPending.length === 1 ? "" : "s"}`,
    `Awaiting lender funding`
  );

  // Tab 1: Active Loans (Repayable)
  activeBox.innerHTML = myActive.length
    ? myActive
      .map((l) => {
        const pct =
          Number(l.totalToRepayEth) > 0
            ? Math.min(100, Math.round((Number(l.amtRepaidEth) / Number(l.totalToRepayEth)) * 100))
            : 0;
        return `
            <article class="req-item">
              <div class="req-left">
                <div class="req-top-line">
                  <span class="req-wallet">Lender: ${shortAddr(l.lender)}</span>
                  <span class="req-id-tag">#LK-${l.id}</span>
                  ${getDueBadge(l)}
                </div>
                <div class="req-specs">
                  <span>Principal: <strong>${fmtEth(l.amtEth)} ETH</strong></span>
                  <span>Interest: <strong>${l.interestPercent}%</strong></span>
                  <span>Collateral: <strong>${fmtEth(l.collateralEth)} ETH</strong></span>
                </div>
                <div class="loan-progress-wrap">
                  <div class="loan-progress-track">
                    <div class="loan-progress-fill" style="width: ${pct}%;"></div>
                  </div>
                  <span class="loan-progress-text">${fmtEth(l.amtRepaidEth)} / ${fmtEth(l.totalToRepayEth)} ETH Repaid</span>
                </div>
              </div>
              <div class="req-right">
                <button type="button" class="btn btn-primary btn-dash-sm" data-action="repay" data-loan-id="${l.id}">
                  Repay Now
                </button>
              </div>
            </article>`;
      })
      .join("")
    : getEmptyState("You have no active borrowed loans.");

  // Tab 2: Pending Open Requests (Cancellable)
  pendingBox.innerHTML = myPending.length
    ? myPending
      .map((l) => `
          <article class="req-item">
            <div class="req-left">
              <div class="req-top-line">
                <span class="req-wallet">Loan #LK-${l.id}</span>
                <span class="d-pill amber">Waiting for Lender</span>
              </div>
              <div class="req-specs">
                <span>Requested: <strong>${fmtEth(l.amtEth)} ETH</strong></span>
                <span>Interest: <strong>${l.interestPercent}%</strong></span>
                <span>Collateral: <strong>${fmtEth(l.collateralEth)} ETH</strong></span>
                <span>Tenure: <strong>${l.durationDays} Days</strong></span>
              </div>
            </div>
            <div class="req-right">
              <button type="button" class="btn-danger-soft" data-action="cancel" data-loan-id="${l.id}">
                Cancel Request
              </button>
            </div>
          </article>`)
      .join("")
    : getEmptyState("No open borrow requests right now.");

  // Tab 3: History (Repaid / Defaulted / Cancelled)
  closedBox.innerHTML = myHistory.length
    ? myHistory
      .map((l) => {
        const pillCls = l.status === "Repaid" ? "mint" : l.status === "Defaulted" ? "red" : "gray";
        return `
            <article class="req-item">
              <div class="req-left">
                <div class="req-top-line">
                  <span class="req-wallet">Loan #LK-${l.id}</span>
                  <span class="d-pill ${pillCls}">${l.status}</span>
                </div>
                <div class="req-specs">
                  <span>Amount: <strong>${fmtEth(l.amtEth)} ETH</strong></span>
                  <span>Interest: <strong>${l.interestPercent}%</strong></span>
                  <span>Collateral: <strong>${fmtEth(l.collateralEth)} ETH</strong></span>
                </div>
              </div>
              <div class="req-right"><span class="d-pill gray">${l.status}</span></div>
            </article>`;
      })
      .join("")
    : getEmptyState("No past loan history yet.");

  updateTabCounts(borrowerView);
}

function renderDashboard() {
  renderLenderDashboard();
  renderBorrowerDashboard();
}
async function syncBlockchainDashboard(walletData) {
  activeWallet = walletData || null;

  if (!activeWallet?.address) {
    allLoans = [];
    userReputation = { repaid: 0, defaulted: 0 };
    console.log("[Dashboard] Wallet disconnected");
    renderDashboard();
    return;
  }

  try {
    const [loans, rep] = await Promise.all([
      fetchAllLoans(),
      getUserReputation(activeWallet.address)
    ]);

    allLoans = loans;
    userReputation = rep;
    renderDashboard();

    console.log("[Dashboard] Live Sepolia Loans:", allLoans);
    console.log("[Dashboard] My Reputation:", userReputation);
  } catch (err) {
    console.error("Blockchain sync failed:", err);
    window.LendKaro?.showToast(getReadableError(err), "error");
  }
}

// global.js jab bhi wallet connect / disconnect / switch karega, yeh fire hoga
window.addEventListener("lendkaro:walletChanged", (e) => {
  syncBlockchainDashboard(e.detail);
});

// Race-condition guard: agar wallet pehle hi connect ho chuka ho
if (window.LendKaro?.wallet) {
  syncBlockchainDashboard(window.LendKaro.wallet);
} 