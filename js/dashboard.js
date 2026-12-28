import {
  fetchAllLoans,
  getUserReputation,
  fetchContractEvents,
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


//funtion to Greet the user
function setGreeting(fullName) {
  if (!dashTitle) return;
  const rawFirst = (fullName || "").trim().split(/\s+/)[0];
  const firstName = rawFirst
    ? rawFirst.charAt(0).toUpperCase() + rawFirst.slice(1)
    : "";
  dashTitle.innerHTML = firstName
    ? `Welcome back, <span class="dash-user-name">${firstName.replace(/</g, "&lt;")}</span>`
    : "Welcome back";
}


//funtion to change role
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
    manualRoleOverride = true; //check if connection slow and user changed role

    //update role in local storage
    try {
      const cached = JSON.parse(localStorage.getItem(DASH_CACHE_KEY)) || {};
      cached.role = normalizedRole;
      localStorage.setItem(DASH_CACHE_KEY, JSON.stringify(cached));
    } catch (e) { }

    // update supabase database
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

//calling the above function on clicking borrower/lender button
borrowerBtn.addEventListener("click", () => applyDashboardRole("borrower", true));
lenderBtn.addEventListener("click", () => applyDashboardRole("lender", true));

//redirect to marketplace on click on "Create offer"
lenderCtaBtn?.addEventListener("click", () => {
  window.location.href = "marketplace.html";
});


//   Initial UI render from cache
try {
  const cached = JSON.parse(localStorage.getItem(DASH_CACHE_KEY));
  if (cached?.full_name) setGreeting(cached.full_name);
  applyDashboardRole(cached?.role || window.LendKaro.getRole(), false);
} catch (e) {
  applyDashboardRole(window.LendKaro.getRole(), false);
}


//  Sync fresh name & role from Supabase
async function syncDashboardUser() {
  if (typeof supabaseClient === "undefined") return;

  const { data: { session } } = await supabaseClient.auth.getSession();
  if (!session?.user) return;

  dashUserId = session.user.id;

  const { data: profile, error } = await supabaseClient
    .from("profiles")
    .select("full_name, role")
    .eq("id", dashUserId)
    .single();//convert array from .select to an object 

  if (error || !profile) return; // safety check

  setGreeting(profile.full_name); // update/fetch greeting

  //check for user not clicked other role btn and db returned role
  if (!manualRoleOverride && profile.role) {
    applyDashboardRole(profile.role, false);
  }
}

document.addEventListener("DOMContentLoaded", syncDashboardUser); // run above funtion on completing page loading

// Pending / Active / Rejected Tabs
//funtion change ui for lender and borrower
function setupTabs(viewBox) {
  const tabs = viewBox.querySelectorAll('.req-tab');
  const panels = viewBox.querySelectorAll('.req-list');

  // funtion for pending/active/rejected ui 
  tabs.forEach(function (clickedTab) {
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
//calling the above funtion to load the view
setupTabs(lenderView);
setupTabs(borrowerView);

// Tab Counts funtion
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
//calling the above funtion to update tab count(Pending 3)
updateTabCounts(lenderView);
updateTabCounts(borrowerView);


function askRepayAmount(loan) {
  return new Promise((resolve) => {
    const modal = document.getElementById("repayModal");
    const loanIdEl = document.getElementById("repayModalLoanId");
    const remEl = document.getElementById("repayRemainingLabel");
    const input = document.getElementById("repayAmountInput");
    const errEl = document.getElementById("repayModalError");
    const form = document.getElementById("repayModalForm");
    const maxBtn = document.getElementById("repayMaxBtn");
    const closeBtn = document.getElementById("closeRepayModalBtn");
    const cancelBtn = document.getElementById("cancelRepayModalBtn");

    if (!modal || !input || !form) {
      resolve(null);
      return;
    }

    const maxAmt = Number(loan.remainingEth);
    loanIdEl.textContent = `#LK-${loan.id}`;
    remEl.textContent = `${loan.remainingEth} ETH`;
    input.value = loan.remainingEth;
    errEl.textContent = "";
    modal.hidden = false;
    input.focus();
    input.select();

    const finish = (val) => {
      modal.hidden = true;
      document.removeEventListener("keydown", onEsc);
      form.onsubmit = null;
      maxBtn.onclick = null;
      closeBtn.onclick = null;
      cancelBtn.onclick = null;
      modal.onclick = null;
      resolve(val);
    };

    const onEsc = (ev) => {
      if (ev.key === "Escape") finish(null);
    };

    maxBtn.onclick = () => {
      input.value = loan.remainingEth;
      errEl.textContent = "";
    };
    closeBtn.onclick = () => finish(null);
    cancelBtn.onclick = () => finish(null);
    modal.onclick = (ev) => {
      if (ev.target === modal) finish(null);
    };
    document.addEventListener("keydown", onEsc);

    form.onsubmit = (ev) => {
      ev.preventDefault();
      const raw = input.value.trim();
      const num = Number(raw);
      if (!raw || Number.isNaN(num) || num <= 0) {
        errEl.textContent = "Please enter an amount greater than 0 ETH.";
        return;
      }
      if (num > maxAmt + 1e-12) {
        errEl.textContent = `Amount cannot exceed remaining due (${loan.remainingEth} ETH).`;
        return;
      }
      finish(raw);
    };
  });
}

//  Real On-Chain Loan Actions (Fund, Repay, Cancel, Claim)
async function handleLoanAction(e) {
  const btn = e.target.closest("button[data-action][data-loan-id]");
  if (!btn) return; //safety check if btn not found

  const action = btn.dataset.action;
  const loanId = Number(btn.dataset.loanId);
  const loan = allLoans.find((l) => l.id === loanId);
  if (!loan) return;

  //repayment
  let paymentEth = null;
  if (action === "repay") {
    paymentEth = await askRepayAmount(loan);
    if (!paymentEth) return;
  }


  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Processing...";

  //update blockchain ledger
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

    // Reload fresh on-chain data after transaction confirmed
    await syncBlockchainDashboard(activeWallet);
  } catch (err) {
    console.error(`Action "${action}" failed:`, err);
    window.LendKaro?.showToast(getReadableError(err), "error");
    btn.disabled = false;
    btn.textContent = originalText;
  }
}
//call above funtion to handle actions
lenderView.addEventListener("click", handleLoanAction);
borrowerView.addEventListener("click", handleLoanAction);


//  Live Blockchain State & Sync
let activeWallet = null;
let allLoans = [];
let allEvents = [];
let userReputation = { repaid: 0, defaulted: 0 };

//funtion to short addr where it shows
function shortAddr(addr) {
  if (!addr || addr === "0x0000000000000000000000000000000000000000") return "—";
  return addr.slice(0, 6) + "..." + addr.slice(-4);
}
//funtion to format ether amt showed on ui
function fmtEth(val, decimals = 4) {
  return Number(val || 0).toFixed(decimals);
}
//check for 2 wallet have same address
function sameAddr(a, b) {
  return Boolean(a && b && a.toLowerCase() === b.toLowerCase());
}
//format the date showed on ui
function formatDueDate(dueSec) {
  if (!dueSec) return "—";
  return new Date(dueSec * 1000).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short"
  });
}
//funtion check dues date
function getDueBadge(loan) {
  if (loan.isDefaultable) return `<span class="d-pill red">Overdue</span>`;
  const daysLeft = Math.ceil((loan.dueDate * 1000 - Date.now()) / 86400000);
  if (daysLeft <= 2) return `<span class="d-pill amber">Due in ${Math.max(0, daysLeft)}d</span>`;
  return `<span class="d-pill mint">${daysLeft}d Left</span>`;
}
//if no loan (pending,active) found
function getEmptyState(msg, showConnectBtn = false) {
  return `
    <div class="dash-empty-state">
      <span>${msg}</span>
      ${showConnectBtn ? `<button type="button" class="btn btn-secondary btn-dash-sm" data-action="connect-wallet">Connect Wallet</button>` : ""}
    </div>`;
}
//update summary card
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
//update the pie chart
function updateDonutChart(viewBox, centerText, slices) {
  const wrap = viewBox.querySelector(".donut-wrap");
  if (!wrap) return;

  const ring = wrap.querySelector(".donut-ring");
  const centerVal = wrap.querySelector(".donut-center-val");
  const rows = wrap.querySelectorAll(".donut-legend .legend-row");

  if (centerVal) centerVal.textContent = centerText;

  const total = slices.reduce((sum, s) => sum + Math.max(0, Number(s.value) || 0), 0);

  let currentPct = 0;
  const gradientStops = [];

  slices.forEach((slice, idx) => {
    const val = Math.max(0, Number(slice.value) || 0);
    const pct = total > 0 ? (val / total) * 100 : 0;
    const row = rows[idx];

    if (row) {
      const valEl = row.querySelector(".legend-val");
      if (valEl) {
        valEl.innerHTML = `${fmtEth(val)} ETH <span class="legend-pct">${pct.toFixed(1)}%</span>`;
      }

      const dot = row.querySelector(".legend-dot");
      const color = dot ? getComputedStyle(dot).backgroundColor : "#00D09C";
      if (pct > 0) {
        const start = currentPct;
        currentPct += pct;
        gradientStops.push(`${color} ${start.toFixed(2)}% ${currentPct.toFixed(2)}%`);
      }
    }
  });

  if (ring) {
    ring.style.background =
      gradientStops.length > 0 ? `conic-gradient(${gradientStops.join(", ")})` : "#E2E8F0";
  }
}
//format unix timestamp to days and month
function getDayMon(sec) {
  if (!sec) return { day: "—", mon: "—" };
  const d = new Date(sec * 1000);
  return {
    day: String(d.getDate()).padStart(2, "0"),
    mon: d.toLocaleDateString("en-IN", { month: "short" })
  };
}
//convert timestamp to human-friendly language
function formatRelTime(sec) {
  if (!sec) return "On-chain";
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000 - sec));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

function buildRoleActivities(role, myAddr) {
  const isLender = role === "lender";
  const roleLoans = allLoans.filter((l) =>
    isLender ? sameAddr(l.lender, myAddr) : sameAddr(l.borrower, myAddr)
  );
  const loanMap = new Map(roleLoans.map((l) => [l.id, l]));

  // create recent acticities from live sepolia event logs
  const items = [];
  for (const ev of [...allEvents].reverse()) {
    const rawId = ev.namedArgs?.loanId ?? ev.namedArgs?.id ?? ev.args?.[0];
    const parsedId = rawId !== undefined && /^\d+$/.test(String(rawId)) ? Number(rawId) : null;
    const loan = parsedId !== null ? loanMap.get(parsedId) : null;
    if (!loan) continue;

    const nameLower = String(ev.eventName || "").toLowerCase();
    const prettyName = String(ev.eventName || "Activity").replace(/([a-z])([A-Z])/g, "$1 $2");

    let amountEth = loan.amtEth;
    const weiVal =
      ev.namedArgs?.amtPaid ??
      ev.namedArgs?.collateralClaimed ??
      ev.namedArgs?.amt ??
      ev.namedArgs?.amount ??
      ev.args?.find((a) => typeof a === "bigint" && a >= 1000000000000n);
    if (typeof weiVal === "bigint" && window.ethers?.formatEther) {
      amountEth = window.ethers.formatEther(weiVal);
    } else if (ev.eventName === "LoanRepaid") {
      amountEth = loan.totalToRepayEth;
    }

    let iconCls = "warn";
    let iconSym = "•";
    let amtText = `${fmtEth(amountEth)} ETH`;
    let isPositive = false;

    if (nameLower.includes("repa")) {
      iconCls = isLender ? "in" : "out";
      iconSym = isLender ? "↓" : "↑";
      amtText = `${isLender ? "+" : "-"}${fmtEth(amountEth)} ETH`;
      isPositive = isLender;
    } else if (nameLower.includes("fund")) {
      iconCls = isLender ? "out" : "in";
      iconSym = isLender ? "↑" : "↓";
      amtText = `${isLender ? "-" : "+"}${fmtEth(amountEth)} ETH`;
      isPositive = !isLender;
    } else if (nameLower.includes("cancel") || nameLower.includes("default") || nameLower.includes("claim")) {
      iconCls = "rej";
      iconSym = "×";
    } else if (nameLower.includes("request") || nameLower.includes("create")) {
      iconCls = "warn";
      iconSym = "+";
    }

    items.push({
      iconCls,
      iconSym,
      title: `${prettyName} — Loan #LK-${loan.id}`,
      meta: `${isLender ? "Borrower" : "Lender"} ${shortAddr(isLender ? loan.borrower : loan.lender)}`,
      txUrl: `https://sepolia.etherscan.io/tx/${ev.txHash}`,
      amtText,
      isPositive,
      timeText: formatRelTime(ev.timestamp)
    });

    if (items.length >= 5) break;
  }

  if (items.length > 0) return items;

  // 2. Fallback: agar event logs na milen toh on-chain loan states se recent 5 dikhao
  return [...roleLoans]
    .reverse()
    .slice(0, 5)
    .map((l) => {
      let iconCls = "warn";
      let iconSym = "+";
      let title = `Borrow Request — Loan #LK-${l.id}`;
      let amtText = `${fmtEth(l.amtEth)} ETH`;
      let isPositive = false;

      if (l.status === "Funded") {
        iconCls = isLender ? "out" : "in";
        iconSym = isLender ? "↑" : "↓";
        title = isLender
          ? `Funded Loan #LK-${l.id} (${shortAddr(l.borrower)})`
          : `Loan Disbursed #LK-${l.id} (${shortAddr(l.lender)})`;
        amtText = `${isLender ? "-" : "+"}${fmtEth(l.amtEth)} ETH`;
        isPositive = !isLender;
      } else if (l.status === "Repaid") {
        iconCls = isLender ? "in" : "out";
        iconSym = isLender ? "↓" : "✓";
        title = isLender
          ? `Repayment Received — Loan #LK-${l.id}`
          : `Loan Repaid & Collateral Released — #LK-${l.id}`;
        amtText = `${isLender ? "+" : ""}${fmtEth(l.totalToRepayEth)} ETH`;
        isPositive = isLender;
      } else if (l.status === "Defaulted" || l.status === "Cancelled") {
        iconCls = "rej";
        iconSym = "×";
        title = `${l.status} — Loan #LK-${l.id}`;
      }

      return {
        iconCls,
        iconSym,
        title,
        meta: `${l.interestPercent}% Interest • ${l.durationDays} Days`,
        txUrl: "transactions.html",
        amtText,
        isPositive,
        timeText: l.status
      };
    });
}

function renderRow3Widgets(viewBox, role, activeList) {
  const scheduleBox = viewBox.querySelector(".schedule-list");
  const activityBox = viewBox.querySelector(".activity-list");
  const myAddr = activeWallet?.address;
  const isLender = role === "lender";

  //  Upcoming Schedule 
  if (scheduleBox) {
    if (!myAddr) {
      scheduleBox.innerHTML = getEmptyState("Connect your wallet to view schedule.", true);
    } else if (!activeList.length) {
      scheduleBox.innerHTML = getEmptyState(
        isLender ? "No upcoming inflows scheduled." : "No upcoming repayments due."
      );
    } else {
      const nextThree = [...activeList].sort((a, b) => a.dueDate - b.dueDate).slice(0, 3);
      scheduleBox.innerHTML = nextThree
        .map((l) => {
          const { day, mon } = getDayMon(l.dueDate);
          const counterparty = shortAddr(isLender ? l.borrower : l.lender);

          if (isLender) {
            return `
              <div class="schedule-item">
                <div class="schedule-left">
                  <div class="date-chip">
                    <span class="date-chip-day">${day}</span>
                    <span class="date-chip-mon">${mon}</span>
                  </div>
                  <div>
                    <p class="schedule-info-title">${counterparty} • Loan #LK-${l.id}</p>
                    <p class="schedule-info-sub">Principal + ${l.interestPercent}% • ${l.durationDays}D Tenure</p>
                  </div>
                </div>
                <div class="schedule-right">
                  <span class="schedule-amt inflow">+${fmtEth(l.remainingEth)} ETH</span>
                </div>
              </div>`;
          }

          return `
            <div class="schedule-item">
              <div class="schedule-left">
                <div class="date-chip">
                  <span class="date-chip-day">${day}</span>
                  <span class="date-chip-mon">${mon}</span>
                </div>
                <div>
                  <p class="schedule-info-title">Loan #LK-${l.id} • ${counterparty}</p>
                  <p class="schedule-info-sub">${l.isDefaultable ? "Overdue • " : ""}Unlocks ${fmtEth(l.collateralEth)} ETH collateral</p>
                </div>
              </div>
              <div class="schedule-right">
                <span class="schedule-amt">${fmtEth(l.remainingEth)} ETH</span>
                <button type="button" class="btn btn-primary btn-dash-sm" data-action="repay" data-loan-id="${l.id}">Repay</button>
              </div>
            </div>`;
        })
        .join("");
    }
  }

  //  Recent Activities
  if (activityBox) {
    if (!myAddr) {
      activityBox.innerHTML = getEmptyState("Connect your wallet to view recent activities.", true);
      return;
    }

    const acts = buildRoleActivities(role, myAddr);
    if (!acts.length) {
      activityBox.innerHTML = getEmptyState("No on-chain activity recorded for this role yet.");
      return;
    }

    activityBox.innerHTML = acts
      .map((a) => {
        const isExt = a.txUrl.startsWith("http");
        const linkAttrs = isExt ? `target="_blank" rel="noopener noreferrer"` : "";
        return `
          <div class="activity-row">
            <div class="activity-left">
              <div class="act-icon ${a.iconCls}" aria-hidden="true">${a.iconSym}</div>
              <div>
                <p class="act-title">${a.title}</p>
                <p class="act-meta">${a.meta} • <a href="${a.txUrl}" ${linkAttrs} class="act-tx-link">Sepolia ↗</a></p>
              </div>
            </div>
            <div class="activity-right">
              <p class="act-amount ${a.isPositive ? "positive" : ""}">${a.amtText}</p>
              <p class="act-time">${a.timeText}</p>
            </div>
          </div>`;
      })
      .join("");
  }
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
    setKpiCard(kpis[1], "Sepolia", "gray", "0.0000 ETH", "Principal & interest returned"); setKpiCard(kpis[2], "No Dues", "gray", "0.0000 ETH", "No active inflows");
    setKpiCard(kpis[3], "Offline", "gray", "0 Requests", "Connect wallet to browse");
    pendingBox.innerHTML = getEmptyState("Connect your wallet to view open loan requests.", true);
    activeBox.innerHTML = getEmptyState("Connect your wallet to view your funded loans.", true);
    closedBox.innerHTML = getEmptyState("No closed loans yet.");
    updateDonutChart(lenderView, "0.0000 ETH", [
      { value: 0 },
      { value: 0 },
      { value: 0 },
      { value: 0 }
    ]);
    renderRow3Widgets(lenderView, "lender", []);
    updateTabCounts(lenderView);
    return;
  }

  // Filter loans for Lender
  const openMarket = allLoans.filter((l) => l.status === "Open" && !sameAddr(l.borrower, myAddr));
  const myActive = allLoans.filter((l) => l.status === "Funded" && sameAddr(l.lender, myAddr));
  const myClosed = allLoans.filter(
    (l) => (l.status === "Repaid" || l.status === "Defaulted") && sameAddr(l.lender, myAddr)
  );
  const myFundedAll = [...myActive, ...myClosed];

  // KPI calculations
  const totalLent = myActive.reduce((s, l) => s + Number(l.amtEth), 0); // Active lent principal (donut chart ke liye)
  const totalLentAll = myFundedAll.reduce((s, l) => s + Number(l.amtEth), 0); // Cumulative total lent
  const amountReturned = myFundedAll.reduce((s, l) => s + Number(l.amtRepaidEth), 0); // Partial + full repayments
  const repaidCount = myClosed.filter((l) => l.status === "Repaid").length;
  const interestEarned = myClosed
    .filter((l) => l.status === "Repaid")
    .reduce((s, l) => s + Math.max(0, Number(l.totalToRepayEth) - Number(l.amtEth)), 0);
  const nextInflowLoan = [...myActive].sort((a, b) => a.dueDate - b.dueDate)[0];
  const openAskTotal = openMarket.reduce((s, l) => s + Number(l.amtEth), 0);

  setKpiCard(
    kpis[0],
    `${myActive.length} Active`,
    myActive.length ? "mint" : "gray",
    `${fmtEth(totalLentAll)} ETH`,
    `Active: <strong>${fmtEth(totalLent)} ETH</strong> • ${myFundedAll.length} funded loan${myFundedAll.length === 1 ? "" : "s"}`
  );
  setKpiCard(
    kpis[1],
    `${repaidCount} Repaid`,
    amountReturned > 0 ? "mint" : "gray",
    `${fmtEth(amountReturned)} ETH`,
    `Includes <strong>+${fmtEth(interestEarned)} ETH</strong> interest earned`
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

  //  Active Funded Loans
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

  //  Closed (Repaid / Defaulted)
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
  const walletEth = Number(activeWallet?.balanceEth || 0);
  const pendingEscrowInterest = myActive.reduce(
    (s, l) => s + Math.max(0, Number(l.totalToRepayEth) - Number(l.amtEth)),
    0
  );
  const lenderTotalVal = totalLent + walletEth + interestEarned + pendingEscrowInterest;

  updateDonutChart(lenderView, `${fmtEth(lenderTotalVal)} ETH`, [
    { value: totalLent },             // 1. Active Lent Principal
    { value: walletEth },             // 2. Available Wallet
    { value: interestEarned },        // 3. Interest Earned
    { value: pendingEscrowInterest }  // 4. Pending Escrow (expected yield)
  ]);
  renderRow3Widgets(lenderView, "lender", myActive);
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
    activeBox.innerHTML = getEmptyState("Connect your wallet to view your active loans.", true);
    pendingBox.innerHTML = getEmptyState("Connect your wallet to view your pending requests.", true);
    closedBox.innerHTML = getEmptyState("No loan history yet.");
    updateDonutChart(borrowerView, "0.0000 ETH", [
      { value: 0 },
      { value: 0 },
      { value: 0 }
    ]);
    const healthRatioEl = borrowerView.querySelector(".health-ratio");
    const healthFillEl = borrowerView.querySelector(".health-box .loan-progress-fill");
    if (healthRatioEl) healthRatioEl.textContent = "—";
    if (healthFillEl) healthFillEl.style.width = "0%";
    renderRow3Widgets(borrowerView, "borrower", []);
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

  //  Active Loans (Repayable)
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

  //  Pending Open Requests (Cancellable)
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

  //  History (Repaid / Defaulted / Cancelled)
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
  const totalPayable = myActive.reduce((s, l) => s + Number(l.totalToRepayEth), 0);
  const totalRepaid = myActive.reduce((s, l) => s + Number(l.amtRepaidEth), 0);
  const remainingPrincipal = Math.max(0, totalBorrowed - totalRepaid);
  const interestPayable = Math.max(0, totalPayable - totalRepaid - remainingPrincipal);

  updateDonutChart(borrowerView, `${fmtEth(totalPayable)} ETH`, [
    { value: totalRepaid },         // 1. Principal Repaid
    { value: remainingPrincipal },  // 2. Remaining Principal
    { value: interestPayable }      // 3. Interest Payable
  ]);

  // Collateral Health Ratio Bar
  const activeCollateral = myActive.reduce((s, l) => s + Number(l.collateralEth), 0);
  const healthRatioEl = borrowerView.querySelector(".health-ratio");
  const healthFillEl = borrowerView.querySelector(".health-box .loan-progress-fill");

  if (totalRemaining > 0) {
    const ratioPct = Math.round((activeCollateral / totalRemaining) * 100);
    const label = ratioPct >= 125 ? "Safe" : ratioPct >= 100 ? "Moderate" : "Low";
    if (healthRatioEl) healthRatioEl.textContent = `${ratioPct}% ${label}`;
    if (healthFillEl) healthFillEl.style.width = `${Math.min(100, Math.round((ratioPct / 150) * 100))}%`;
  } else {
    if (healthRatioEl) healthRatioEl.textContent = "No Active Debt";
    if (healthFillEl) healthFillEl.style.width = "0%";
  }
  renderRow3Widgets(borrowerView, "borrower", myActive);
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
    renderDashboard();
    return;
  }

  try {
    const [loans, rep, events] = await Promise.all([
      fetchAllLoans(),
      getUserReputation(activeWallet.address),
      fetchContractEvents()
    ]);

    allLoans = loans;
    userReputation = rep;
    allEvents = events;
    renderDashboard();

  } catch (err) {
    console.error("Blockchain sync failed:", err);
    window.LendKaro?.showToast(getReadableError(err), "error");
  }
}

// when wallet connect/disconnect
window.addEventListener("lendkaro:walletChanged", (e) => {
  syncBlockchainDashboard(e.detail);
});

// Race-condition guard: 
if (window.LendKaro?.wallet) {
  syncBlockchainDashboard(window.LendKaro.wallet);
}
//  Empty-state & banner "Connect Wallet" buttons trigger navbar wallet connect
document.querySelector(".dash-main")?.addEventListener("click", (e) => {
  if (e.target.closest('button[data-action="connect-wallet"]')) {
    document.getElementById("navWalletPill")?.click();
  }
});

//  Sync onboarding banner visibility with wallet state
function updateWalletBanner(walletData) {
  const banner = document.getElementById("walletSyncBanner");
  if (banner) banner.classList.toggle("hidden", Boolean(walletData?.address));
}

window.addEventListener("lendkaro:walletChanged", (e) => updateWalletBanner(e.detail));
updateWalletBanner(window.LendKaro?.wallet);