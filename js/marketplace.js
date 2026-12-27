import {
  requestLoanOnChain,
  getUserReputation,
  getReadableError
} from './web3.js';
function fmtEth(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n === 0) return '0.00';
  const rounded = Number(n.toFixed(4));
  const str = String(rounded);
  const decimals = str.includes('.') ? str.split('.')[1].length : 0;
  return decimals < 2 ? rounded.toFixed(2) : str;
}
// Marketplace State & Helpers
let USER_TRUST_SCORE = 80;

let currentUserId = null;
let currentUserProfile = null;
let allOffers = [];
let offersLoaded = false;
const OFFER_COLUMNS = 'id, offer_number, lender_id, lender_name, lender_wallet, amount_eth, interest_rate, duration_days, collateral_ratio, min_trust_score, notes, status, created_at';

const filters = {
  quickAmount: null,
  quickDays: null,
  amount: null,
  interest: null,
  duration: null,
  collateral: 'all',
  eligibleOnly: true,
  myOffersOnly: false,
  sortBy: 'apr-asc'
};

function escapeMpHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shortWallet(addr) {
  if (!addr) return null;
  if (addr.length <= 12) return addr;
  return addr.slice(0, 6) + '...' + addr.slice(-4);
}

function formatOfferId(num) {
  return '#MK-' + (100 + Number(num || 0));
}

// Filter, Sort & Render Offers
function getFilteredOffers() {
  let list = allOffers.filter((offer) => {
    const amt = Number(offer.amount_eth);
    const apr = Number(offer.interest_rate);
    const days = Number(offer.duration_days);
    const coll = Number(offer.collateral_ratio);
    const minScore = Number(offer.min_trust_score || 0);

    // Quick Match inputs
    if (filters.quickAmount && amt < filters.quickAmount) return false;
    if (filters.quickDays && days < filters.quickDays) return false;

    // Chip: Loan Amount
    if (filters.amount === 'lt-0.5' && !(amt < 0.5)) return false;
    if (filters.amount === '0.5-2' && !(amt >= 0.5 && amt <= 2)) return false;
    if (filters.amount === 'gt-2' && !(amt > 2)) return false;

    // Chip: Max Interest
    if (filters.interest === 'lte-6' && !(apr <= 6)) return false;
    if (filters.interest === '6-10' && !(apr > 6 && apr <= 10)) return false;
    if (filters.interest === 'gt-10' && !(apr > 10)) return false;

    // Chip: Duration
    if (filters.duration === '15' && days > 15) return false;
    if (filters.duration === '30' && days !== 30) return false;
    if (filters.duration === '60' && days !== 60) return false;
    if (filters.duration === '90' && days < 90) return false;

    // Chip: Collateral Required
    if (filters.collateral === '125' && coll > 125) return false;
    if (filters.collateral === '150' && coll > 150) return false;

    // Toggles
    if (filters.eligibleOnly && USER_TRUST_SCORE < minScore) return false;
    if (filters.myOffersOnly && offer.lender_id !== currentUserId) return false;

    return true;
  });

  // Sort
  list.sort((a, b) => {
    if (filters.sortBy === 'apr-asc') return Number(a.interest_rate) - Number(b.interest_rate);
    if (filters.sortBy === 'apr-desc') return Number(b.interest_rate) - Number(a.interest_rate);
    if (filters.sortBy === 'amount-desc') return Number(b.amount_eth) - Number(a.amount_eth);
    if (filters.sortBy === 'duration-asc') return Number(a.duration_days) - Number(b.duration_days);
    return 0;
  });

  return list;
}

function updateMarketStats(list) {
  const statsEl = document.getElementById('marketStats');
  if (!statsEl) return;

  const count = list.length;
  const label = count === 1 ? '1 Active Offer' : `${count} Active Offers`;

  if (count === 0) {
    statsEl.innerHTML = `
      <strong>0 Active Offers</strong>
      <span class="stats-dot">•</span>
      Avg. APR: —
      <span class="stats-dot">•</span>
      Avg. Tenure: —
    `;
    return;
  }

  const avgApr = (list.reduce((sum, o) => sum + Number(o.interest_rate), 0) / count).toFixed(1);
  const avgDays = Math.round(list.reduce((sum, o) => sum + Number(o.duration_days), 0) / count);

  statsEl.innerHTML = `
    <strong>${label}</strong>
    <span class="stats-dot">•</span>
    Avg. APR: ${avgApr}%
    <span class="stats-dot">•</span>
    Avg. Tenure: ${avgDays}D
  `;
}

function renderOffers() {
  const grid = document.getElementById('offersGrid');
  if (!grid) return;

  const list = getFilteredOffers();
  updateMarketStats(list);

  if (list.length === 0) {
    grid.innerHTML = `
      <div class="card mp-empty-state">
        <h3>No matching loan offers found</h3>
        <p>${allOffers.length === 0
        ? 'No offers have been listed yet. Click "+ Create Loan Offer" to list the first one!'
        : 'Try adjusting your filters or click Reset to view all available offers.'}</p>
      </div>
    `;
    return;
  }

  grid.innerHTML = list.map((offer) => {
    const isOwn = offer.lender_id === currentUserId;
    const isEligible = USER_TRUST_SCORE >= Number(offer.min_trust_score || 0);
    const lenderLabel = shortWallet(offer.lender_wallet) || escapeMpHtml(offer.lender_name);

    const pillHtml = isOwn
      ? `<span class="badge-own eligible-pill">Your Offer</span>`
      : isEligible
        ? `<span class="badge-green eligible-pill">Eligible ✓</span>`
        : `<span class="badge-muted eligible-pill">Min Score ${offer.min_trust_score}</span>`;

    const actionHtml = isOwn
      ? `<button type="button" class="btn btn-secondary terms-btn" data-action="terms" data-id="${offer.id}">View Terms</button>
         <button type="button" class="btn btn-danger-outline delete-offer-btn" data-action="delete" data-id="${offer.id}">Remove Offer</button>`
      : `<button type="button" class="btn btn-secondary terms-btn" data-action="terms" data-id="${offer.id}">View Terms</button>
         <button type="button" class="btn btn-primary apply-btn" data-action="apply" data-id="${offer.id}" ${isEligible ? '' : 'disabled'}>Apply / Borrow</button>`;

    return `
      <article class="card offer-card" data-offer-id="${offer.id}">
        <div class="offer-top">
          <span class="lender-addr">Lender: ${lenderLabel}</span>
          ${pillHtml}
        </div>

        <div class="offer-main">
          <h2 class="offer-amount">${fmtEth(offer.amount_eth)} ETH</h2>
          <p class="offer-sub">Min. Trust Score: ${offer.min_trust_score}/100 • Instant Escrow</p>
        </div>

        <div class="offer-metrics">
          <div class="metric-item">
            <span class="metric-label">INTEREST</span>
            <span class="metric-val">${Number(offer.interest_rate).toFixed(1)}% APR</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">DURATION</span>
            <span class="metric-val">${offer.duration_days} Days</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">COLLATERAL</span>
            <span class="metric-val">${offer.collateral_ratio}% ETH</span>
          </div>
        </div>

        <div class="offer-meta">
          <span class="offer-id">Offer ${formatOfferId(offer.offer_number)}</span>
          <span class="verified-text">Sepolia Verified</span>
        </div>

        <div class="offer-actions">
          ${actionHtml}
        </div>
      </article>
    `;
  }).join('');
}

// Fetch Live Offers from Supabase
async function loadMarketplaceOffers() {
  if (typeof supabaseClient === 'undefined') return;

  const { data: { session } } = await supabaseClient.auth.getSession();
  if (!session || !session.user) return;

  currentUserId = session.user.id;

  // Cached profile load karo (Section 3 mein lender_name & wallet ke liye)
  try {
    currentUserProfile = JSON.parse(localStorage.getItem('lendkaro_user_cache'));
  } catch (e) {
    currentUserProfile = null;
  }

  const { data, error } = await supabaseClient
    .from('offers')
    .select(OFFER_COLUMNS)
    .eq('status', 'Open')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Failed to load marketplace offers:', error);
    window.LendKaro?.showToast('Could not load offers', 'error');
    return;
  }

  allOffers = data || [];
  offersLoaded = true;
  renderOffers();
}

// Filter, Sort & Card Action Listeners
function syncChipUI() {
  document.querySelectorAll('.chip-grid').forEach((groupEl) => {
    const group = groupEl.dataset.filterGroup;
    groupEl.querySelectorAll('.filter-chip').forEach((chip) => {
      const isSelected = filters[group] === chip.dataset.value;
      chip.classList.toggle('active', isSelected);
    });
  });
}

function initMarketplaceControls() {
  syncChipUI();

  // Filter chips (click active chip again to deselect)
  document.querySelectorAll('.chip-grid').forEach((groupEl) => {
    const group = groupEl.dataset.filterGroup;
    groupEl.addEventListener('click', (e) => {
      const chip = e.target.closest('.filter-chip');
      if (!chip) return;

      const val = chip.dataset.value;
      if (group === 'collateral') {
        filters.collateral = val;
      } else {
        filters[group] = filters[group] === val ? null : val;
      }

      syncChipUI();
      renderOffers();
    });
  });

  // Quick Match inputs
  const quickAmountInput = document.getElementById('quickAmount');
  const quickDaysInput = document.getElementById('quickDays');

  quickAmountInput?.addEventListener('input', () => {
    const v = parseFloat(quickAmountInput.value);
    filters.quickAmount = !isNaN(v) && v > 0 ? v : null;
    renderOffers();
  });

  quickDaysInput?.addEventListener('input', () => {
    const v = parseInt(quickDaysInput.value, 10);
    filters.quickDays = !isNaN(v) && v > 0 ? v : null;
    renderOffers();
  });

  // Toggle switches
  const eligibleToggle = document.getElementById('eligibleOnlyToggle');
  const myOffersToggle = document.getElementById('myOffersToggle');

  if (eligibleToggle) {
    filters.eligibleOnly = eligibleToggle.checked;
    eligibleToggle.addEventListener('change', () => {
      filters.eligibleOnly = eligibleToggle.checked;
      renderOffers();
    });
  }

  if (myOffersToggle) {
    filters.myOffersOnly = myOffersToggle.checked;
    myOffersToggle.addEventListener('change', () => {
      filters.myOffersOnly = myOffersToggle.checked;
      renderOffers();
    });
  }

  // Sort dropdown
  const sortSelect = document.getElementById('sortOffers');
  sortSelect?.addEventListener('change', () => {
    filters.sortBy = sortSelect.value;
    renderOffers();
  });

  // Reset button
  document.getElementById('resetFiltersBtn')?.addEventListener('click', () => {
    filters.quickAmount = null;
    filters.quickDays = null;
    filters.amount = null;
    filters.interest = null;
    filters.duration = null;
    filters.collateral = 'all';
    filters.eligibleOnly = false;
    filters.myOffersOnly = false;
    filters.sortBy = 'apr-asc';

    if (quickAmountInput) quickAmountInput.value = '';
    if (quickDaysInput) quickDaysInput.value = '';
    if (eligibleToggle) eligibleToggle.checked = false;
    if (myOffersToggle) myOffersToggle.checked = false;
    if (sortSelect) sortSelect.value = 'apr-asc';

    syncChipUI();
    renderOffers();
  });

  // Card action buttons (Event Delegation)
  const grid = document.getElementById('offersGrid');
  grid?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;

    const action = btn.dataset.action;
    const offerId = btn.dataset.id;
    const offer = allOffers.find((o) => o.id === offerId);
    if (!offer) return;

    if (action === 'terms') {
      const note = offer.notes ? ` • Note: ${offer.notes}` : '';
      window.LendKaro?.showToast(
        `${formatOfferId(offer.offer_number)}: ${offer.amount_eth} ETH @ ${offer.interest_rate}% APR for ${offer.duration_days}D (${offer.collateral_ratio}% collateral)${note}`
      );
      return;
    }

    if (action === 'apply') {
      const connectedWallet = window.LendKaro?.wallet?.address;
      if (!connectedWallet) {
        window.LendKaro?.showToast('Please connect your MetaMask wallet first', 'warn');
        return;
      }

      if (offer.lender_wallet && offer.lender_wallet.toLowerCase() === connectedWallet.toLowerCase()) {
        window.LendKaro?.showToast('You cannot borrow from your own wallet', 'warn');
        return;
      }

      const amtEth = Number(offer.amount_eth);
      const interestInt = Math.round(Number(offer.interest_rate));
      const durationDays = Number(offer.duration_days);
      const collateralEth = Number(((amtEth * Number(offer.collateral_ratio)) / 100).toFixed(6));

      const ok = confirm(
        `Lock ${collateralEth} ETH collateral on Sepolia to request ${amtEth} ETH @ ${interestInt}% interest for ${durationDays} days?`
      );
      if (!ok) return;

      btn.disabled = true;
      btn.textContent = 'Locking Collateral...';

      try {
        await requestLoanOnChain(amtEth, interestInt, durationDays, collateralEth);
        window.LendKaro?.showToast('Loan request live on Sepolia! Check Dashboard → Pending');

        window.LendKaro?.createNotification({
          category: 'important',
          source: 'Escrow',
          icon_type: 'mint',
          message: `Borrow request submitted (${amtEth} ETH) with ${collateralEth} ETH collateral locked`,
          sub_text: `${interestInt}% Interest • ${durationDays} Days`,
          link_url: 'dashboard.html'
        });

        btn.textContent = 'Requested ✓';
      } catch (err) {
        console.error('requestLoanOnChain failed:', err);
        window.LendKaro?.showToast(getReadableError(err), 'error');
        btn.disabled = false;
        btn.textContent = 'Apply / Borrow';
      }
      return;
    }

    if (action === 'delete') {
      btn.disabled = true;
      btn.textContent = 'Removing...';

      const { error } = await supabaseClient
        .from('offers')
        .delete()
        .eq('id', offerId)
        .eq('lender_id', currentUserId);

      if (error) {
        console.error('Failed to delete offer:', error);
        window.LendKaro?.showToast('Could not remove offer', 'error');
        btn.disabled = false;
        btn.textContent = 'Remove Offer';
        return;
      }

      allOffers = allOffers.filter((o) => o.id !== offerId);
      renderOffers();
      window.LendKaro?.showToast(`Offer ${formatOfferId(offer.offer_number)} removed`, 'warn');
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initMarketplaceControls();
  loadMarketplaceOffers();
});

async function syncOnChainTrustScore(walletData) {
  const foot = document.querySelector('.trust-footnote');

  if (!walletData?.address) {
    USER_TRUST_SCORE = 80;
    if (foot) foot.textContent = 'Connect wallet to sync on-chain Trust Score';
    if (offersLoaded) renderOffers();
    return;
  }

  try {
    const { repaid, defaulted } = await getUserReputation(walletData.address);
    USER_TRUST_SCORE = Math.min(100, Math.max(0, 80 + repaid * 5 - defaulted * 15));
    if (foot) {
      foot.textContent = `On-chain Trust Score (${USER_TRUST_SCORE}/100 • ${repaid} Repaid, ${defaulted} Default)`;
    }
    if (offersLoaded) renderOffers();
  } catch (err) {
    console.error('Trust score sync failed:', err);
  }
}

window.addEventListener('lendkaro:walletChanged', (e) => {
  syncOnChainTrustScore(e.detail);
});

if (window.LendKaro?.wallet) {
  syncOnChainTrustScore(window.LendKaro.wallet);
}

//  Create Loan Offer Modal & Publish
const createOfferBtn = document.getElementById('createOfferBtn');
const createOfferModal = document.getElementById('createOfferModal');
const closeOfferModalBtn = document.getElementById('closeOfferModalBtn');
const cancelOfferModalBtn = document.getElementById('cancelOfferModalBtn');
const createOfferForm = document.getElementById('createOfferForm');
const offerAmountInput = document.getElementById('offerAmount');
const offerAprInput = document.getElementById('offerApr');
const offerDurationInput = document.getElementById('offerDuration');
const offerCollateralInput = document.getElementById('offerCollateral');
const offerMinScoreInput = document.getElementById('offerMinScore');
const offerNotesInput = document.getElementById('offerNotes');
const createOfferError = document.getElementById('createOfferError');
const publishOfferBtn = document.getElementById('publishOfferBtn');

function openOfferModal() {
  createOfferForm.reset();
  offerMinScoreInput.value = '70';
  createOfferError.textContent = '';
  createOfferModal.hidden = false;
  offerAmountInput.focus();
}

function closeOfferModal() {
  createOfferModal.hidden = true;
  createOfferForm.reset();
  createOfferError.textContent = '';
}

if (createOfferBtn) createOfferBtn.addEventListener('click', openOfferModal);
if (closeOfferModalBtn) closeOfferModalBtn.addEventListener('click', closeOfferModal);
if (cancelOfferModalBtn) cancelOfferModalBtn.addEventListener('click', closeOfferModal);

if (createOfferModal) {
  createOfferModal.addEventListener('click', (e) => {
    if (e.target === createOfferModal) closeOfferModal();
  });
}

if (createOfferForm) {
  createOfferForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const amount = parseFloat(offerAmountInput.value);
    const apr = parseFloat(offerAprInput.value);
    const duration = parseInt(offerDurationInput.value, 10);
    const collateral = parseInt(offerCollateralInput.value, 10);
    const minScore = parseInt(offerMinScoreInput.value, 10);
    const notes = offerNotesInput.value.trim();

    // 1. Validation
    if (isNaN(amount) || amount <= 0) {
      createOfferError.textContent = 'Enter a valid loan amount greater than 0 ETH.';
      return;
    }
    if (isNaN(apr) || apr < 0 || apr > 50 || !Number.isInteger(apr)) {
      createOfferError.textContent = 'Enter a whole number APR between 0% and 50%.';
      return;
    }
    if (isNaN(minScore) || minScore < 0 || minScore > 100) {
      createOfferError.textContent = 'Minimum Trust Score must be between 0 and 100.';
      return;
    }

    // 2. Ensure session & lender details exist
    let userId = currentUserId;
    if (!userId) {
      const { data: { session } } = await supabaseClient.auth.getSession();
      userId = session?.user?.id || null;
    }
    if (!userId) {
      createOfferError.textContent = 'Session expired. Please log in again.';
      return;
    }

    if (!currentUserProfile) {
      try {
        currentUserProfile = JSON.parse(localStorage.getItem('lendkaro_user_cache'));
      } catch (err) {
        currentUserProfile = null;
      }
    }

    const lenderName = currentUserProfile?.full_name || 'Verified Lender';
    const lenderWallet = window.LendKaro?.wallet?.address || currentUserProfile?.wallet_address || null;
    publishOfferBtn.disabled = true;
    publishOfferBtn.textContent = 'Publishing...';
    createOfferError.textContent = '';

    try {
      const { data: created, error } = await supabaseClient
        .from('offers')
        .insert({
          lender_id: userId,
          lender_name: lenderName,
          lender_wallet: lenderWallet,
          offer_type: 'lend',
          amount_eth: amount,
          interest_rate: apr,
          duration_days: duration,
          collateral_ratio: collateral,
          min_trust_score: minScore,
          notes: notes || null
        })
        .select(OFFER_COLUMNS)
        .single();

      if (error) throw error;

      // 3. Instant UI update (extra full-table refetch ki zaroorat nahi)
      allOffers.unshift(created);
      renderOffers();
      closeOfferModal();

      const offerCode = formatOfferId(created.offer_number);
      window.LendKaro?.showToast(`Offer ${offerCode} published to Marketplace`);

      // 4. Background mein bell notification bhejo (submit ko slow na kare)
      window.LendKaro?.createNotification({
        category: 'offers',
        source: 'Offers',
        icon_type: 'mint',
        message: `Your loan offer ${offerCode} (${fmtEth(amount)} ETH @ ${apr}% APR) is live`, sub_text: `${duration} Days • ${collateral}% Collateral`,
        link_url: 'marketplace.html'
      });
    } catch (err) {
      console.error('Failed to publish offer:', err);
      createOfferError.textContent = window.LendKaro?.friendlyError(err, 'Could not publish offer. Please try again.');
    } finally {
      publishOfferBtn.disabled = false;
      publishOfferBtn.textContent = 'Publish Offer';
    }
  });
}