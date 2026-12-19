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
    } catch (e) {}

    if (typeof supabaseClient !== "undefined") {
      // Agar dashUserId abhi load nahi hua toh turant session se nikalo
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

  // Sirf tab DB role apply karo jab user ne abhi manually click na kiya ho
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

// 4. Lender Approve / Reject Actions

const lenderPending = document.getElementById('lenderPending');
const lenderActive = document.getElementById('lenderActive');
const lenderRejected = document.getElementById('lenderRejected');

lenderPending.addEventListener('click', function (e) {
    const clickedBtn = e.target.closest('button');
    if (!clickedBtn) return; // Agar button ke bahar khaali jagah click hua toh ruk jao

    const card = clickedBtn.closest('.req-item');
    const rightBox = card.querySelector('.req-right');
    const wallet = card.querySelector('.req-wallet').textContent;

    // Case 1: APPROVE button clicked
    if (clickedBtn.classList.contains('btn-primary')) {
        rightBox.innerHTML = '<span class="d-pill mint">Approved</span>';
        lenderActive.prepend(card);
        updateTabCounts(lenderView);
        window.LendKaro.showToast('Approved loan for ' + wallet, 'success');
    }
    // Case 2: REJECT button clicked
    else if (clickedBtn.classList.contains('btn-danger-soft')) {
        rightBox.innerHTML = '<span class="d-pill gray">Rejected</span>';
        lenderRejected.prepend(card);
        updateTabCounts(lenderView);
        window.LendKaro.showToast('Rejected request from ' + wallet, 'warn');
    }
});