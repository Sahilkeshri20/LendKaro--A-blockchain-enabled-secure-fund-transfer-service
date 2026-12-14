const lenderBtn = document.getElementById("switchLenderBtn");
const borrowerBtn = document.getElementById("switchBorrowerBtn");
const lenderCtaBtn = document.getElementById("lenderCtaBtn");
const borrowerCtaBtn = document.getElementById("borrowerCtaBtn");
const dashSubtitle = document.getElementById("dashSubtitle");

const lenderView = document.getElementById("lenderView");
const borrowerView = document.getElementById("borrowerView");

borrowerBtn.addEventListener("click", function () {
    lenderView.classList.add("hidden"); // Lender page hide
    borrowerView.classList.remove("hidden"); // Borrower page show
    borrowerBtn.classList.add("active");
    lenderBtn.classList.remove("active");
    borrowerCtaBtn.classList.remove("hidden");
    lenderCtaBtn.classList.add("hidden");
    dashSubtitle.textContent =
        "Monitor your active loans, collateral health, and upcoming repayment dues";
    window.LendKaro.setRole("borrower");
});

lenderBtn.addEventListener("click", function () {
    lenderView.classList.remove("hidden"); // Lender page show
    borrowerView.classList.add("hidden"); // Borrower page hide
    borrowerBtn.classList.remove("active");
    lenderBtn.classList.add("active");
    borrowerCtaBtn.classList.add("hidden");
    lenderCtaBtn.classList.remove("hidden");
    dashSubtitle.textContent =
        "Track your active loans, upcoming Sepolia escrow payouts, and portfolio yield";
    window.LendKaro.setRole("lender");
});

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
        rightBox.innerHTML = '<span class="d-pill mint">Rejected</span>';
        lenderRejected.prepend(card);
        updateTabCounts(lenderView);
        window.LendKaro.showToast('Rejected request from ' + wallet, 'warn');
    }
});