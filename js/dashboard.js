const lenderBtn = document.getElementById("switchLenderBtn");
const borrowerBtn = document.getElementById("switchBorrowerBtn");
const lenderCtaBtn = document.getElementById("lenderCtaBtn");
const borrowerCtaBtn = document.getElementById("borrowerCtaBtn");
const dashSubtitle = document.getElementById("dashSubtitle");

const lenderView = document.getElementById("lenderView");
const borrowerView = document.getElementById("borrowerView");

function applyDashboardRole(role) {
  const isBorrower = role === "borrower";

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

  window.LendKaro.setRole(role);
}

borrowerBtn.addEventListener("click", () => applyDashboardRole("borrower"));
lenderBtn.addEventListener("click", () => applyDashboardRole("lender"));

// Restore role on reload
applyDashboardRole(window.LendKaro.getRole());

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