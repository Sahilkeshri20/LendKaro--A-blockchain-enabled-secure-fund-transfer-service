import {
  fetchAllLoans,
  requestLoanOnChain,
  fundLoanOnChain,
  cancelLoanOnChain,
  claimCollateralOnChain,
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
const OFFER_COLUMNS =
  'id, offer_number, lender_id, lender_name, lender_wallet, amount_eth, interest_rate, duration_days, collateral_ratio, min_trust_score, notes, status, created_at';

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
    if (filters.duration === '30' && !(days > 15 && days <= 30)) return false;
    if (filters.duration === '60' && !(days > 30 && days <= 60)) return false;
    if (filters.duration === '90' && days < 90) return false;

    // Chip: Collateral Required
    if (filters.collateral === '125' && coll > 125) return false;
    if (filters.collateral === '150' && coll > 150) return false;

    // Toggles
    const isOwn = offer.lender_id === currentUserId;
    if (filters.eligibleOnly && !isOwn && USER_TRUST_SCORE < minScore) return false;
    if (filters.myOffersOnly && !isOwn) return false;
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
      Avg. Duration: —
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
    Avg. Duration: ${avgDays}D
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
    const lenderLabel = shortWallet(offer.lender_wallet) || 'Verified Lender';
    const pillHtml = isOwn
      ? `<span class="badge-own eligible-pill">Your Offer</span>`
      : isEligible
        ? `<span class="badge-green eligible-pill">Eligible ✓</span>`
        : `<span class="badge-muted eligible-pill">Min Score ${offer.min_trust_score}</span>`;

    const actionHtml = isOwn
      ? `<button type="button" class="btn btn-secondary edit-offer-btn" data-action="edit" data-id="${offer.id}">Edit Offer</button>
         <button type="button" class="btn btn-danger-outline delete-offer-btn" data-action="delete" data-id="${offer.id}">Remove Offer</button>`
      : `<button type="button" class="btn btn-secondary terms-btn" data-action="terms" data-id="${offer.id}">View Terms</button>
         <button type="button" class="btn btn-primary apply-btn${isEligible ? '' : ' is-ineligible'}" data-action="apply" data-id="${offer.id}" ${isEligible ? '' : 'aria-disabled="true"'}>Borrow</button>`;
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

async function ensureCurrentUserProfile() {
  if (typeof supabaseClient === 'undefined') return currentUserProfile;

  if (!currentUserId) {
    const { data: { session } } = await supabaseClient.auth.getSession();
    currentUserId = session?.user?.id || null;
  }

  try {
    const cached = JSON.parse(localStorage.getItem('lendkaro_user_cache'));
    if (cached && cached.id === currentUserId) {
      currentUserProfile = cached;
    }
  } catch (e) {
    // ignore invalid cache
  }

  if (
    currentUserId &&
    (!currentUserProfile || !currentUserProfile.full_name || currentUserProfile.loan_purpose === undefined)
  ) {
    const { data } = await supabaseClient
      .from('profiles')
      .select('id, full_name, email, role, wallet_address, loan_purpose')
      .eq('id', currentUserId)
      .single();

    if (data) {
      currentUserProfile = data;
      localStorage.setItem('lendkaro_user_cache', JSON.stringify(data));
    }
  }

  return currentUserProfile;
}

async function saveLoanMetadata(loanId, walletAddress, purposeText) {
  if (!loanId || !walletAddress || typeof supabaseClient === 'undefined') return;

  const profile = await ensureCurrentUserProfile();
  if (!currentUserId) return;

  const cleanPurpose = String(purposeText || '').trim();
  const finalPurpose = cleanPurpose || profile?.loan_purpose || null;

  const { error: metaErr } = await supabaseClient
    .from('loan_metadata')
    .upsert(
      {
        loan_id: Number(loanId),
        borrower_id: currentUserId,
        borrower_wallet: walletAddress.toLowerCase(),
        borrower_name: profile?.full_name || null,
        purpose: finalPurpose
      },
      { onConflict: 'loan_id' }
    );

  if (metaErr) {
    console.warn('Loan metadata save failed:', metaErr);
  }

  if (cleanPurpose && profile && !profile.loan_purpose) {
    const { error: profErr } = await supabaseClient
      .from('profiles')
      .update({ loan_purpose: cleanPurpose })
      .eq('id', currentUserId);

    if (!profErr) {
      profile.loan_purpose = cleanPurpose;
      currentUserProfile = profile;
      localStorage.setItem('lendkaro_user_cache', JSON.stringify(profile));
    }
  }
}

// Reusable Action Modal (Terms / Borrow Confirm / Remove Confirm)
const offerActionModal = document.getElementById('offerActionModal');
const actionModalTitle = document.getElementById('actionModalTitle');
const actionModalBody = document.getElementById('actionModalBody');
const actionModalError = document.getElementById('actionModalError');
const closeActionModalBtn = document.getElementById('closeActionModalBtn');
const actionModalCancelBtn = document.getElementById('actionModalCancelBtn');
const actionModalConfirmBtn = document.getElementById('actionModalConfirmBtn');

let activeConfirmHandler = null;
let isActionBusy = false;

function modalRow(label, value, highlight = false) {
  return `
    <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;">
      <span style="color:#64748B;font-size:13px;">${escapeMpHtml(label)}</span>
      <strong style="color:${highlight ? '#059669' : '#0F172A'};font-size:13.5px;">${escapeMpHtml(value)}</strong>
    </div>
  `;
}

function closeActionModal() {
  if (isActionBusy) return;
  if (offerActionModal) offerActionModal.hidden = true;
  activeConfirmHandler = null;
  if (actionModalError) actionModalError.textContent = '';
}

function openActionModal({
  title,
  bodyHtml,
  confirmText = null,
  cancelText = 'Close',
  danger = false,
  onConfirm = null
}) {
  if (!offerActionModal) return;
  actionModalTitle.textContent = title;
  actionModalBody.innerHTML = bodyHtml;
  actionModalError.textContent = '';
  actionModalCancelBtn.textContent = cancelText;
  activeConfirmHandler = onConfirm;

  if (confirmText && onConfirm) {
    actionModalConfirmBtn.hidden = false;
    actionModalConfirmBtn.disabled = false;
    actionModalConfirmBtn.textContent = confirmText;
    actionModalConfirmBtn.style.backgroundColor = danger ? '#DC2626' : '';
    actionModalConfirmBtn.style.borderColor = danger ? '#DC2626' : '';
  } else {
    actionModalConfirmBtn.hidden = true;
  }

  offerActionModal.hidden = false;
}

closeActionModalBtn?.addEventListener('click', closeActionModal);
actionModalCancelBtn?.addEventListener('click', closeActionModal);
offerActionModal?.addEventListener('click', (e) => {
  if (e.target === offerActionModal) closeActionModal();
});

actionModalConfirmBtn?.addEventListener('click', async () => {
  if (!activeConfirmHandler || isActionBusy) return;
  isActionBusy = true;
  actionModalConfirmBtn.disabled = true;
  actionModalCancelBtn.disabled = true;
  actionModalError.textContent = '';

  try {
    await activeConfirmHandler();
    isActionBusy = false;
    closeActionModal();
  } catch (err) {
    isActionBusy = false;
    actionModalError.textContent = err?.uiMessage || 'Action failed. Please try again.';
    actionModalConfirmBtn.disabled = false;
  } finally {
    actionModalCancelBtn.disabled = false;
  }
});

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

    const amtEth = Number(offer.amount_eth);
    const interestInt = Math.round(Number(offer.interest_rate));
    const durationDays = Number(offer.duration_days);
    const collateralEth = Number(((amtEth * Number(offer.collateral_ratio)) / 100).toFixed(6));
    const totalRepayEth = Number((amtEth * (1 + interestInt / 100)).toFixed(6));

    if (action === 'terms') {
      const lenderLabel = shortWallet(offer.lender_wallet) || offer.lender_name || 'Verified Lender';
      const notesHtml = offer.notes
        ? `<div style="padding:10px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;font-size:13px;color:#334155;">
             <div style="color:#64748B;font-size:12px;margin-bottom:4px;">Lender Notes</div>
             ${escapeMpHtml(offer.notes)}
           </div>`
        : '';

      openActionModal({
        title: `Offer Terms — ${formatOfferId(offer.offer_number)}`,
        bodyHtml: `
          ${modalRow('Lender', lenderLabel)}
          ${modalRow('Loan Amount', `${fmtEth(amtEth)} ETH`, true)}
          ${modalRow('Interest Rate', `${Number(offer.interest_rate).toFixed(1)}% APR`)}
          ${modalRow('Duration', `${durationDays} Days`)}
          ${modalRow('Collateral Required', `${offer.collateral_ratio}% (${fmtEth(collateralEth)} ETH)`)}
          ${modalRow('Est. Total Repayment', `${fmtEth(totalRepayEth)} ETH`)}
          ${modalRow('Min. Trust Score', `${offer.min_trust_score}/100`)}
          ${notesHtml}
        `,
        cancelText: 'Close'
      });
      return;
    }

    if (action === 'edit') {
      openOfferModal(offer);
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

      const minScore = Number(offer.min_trust_score || 0);
      if (USER_TRUST_SCORE < minScore) {
        window.LendKaro?.showToast(
          `Low Trust Score: Requires ${minScore}/100, yours is ${USER_TRUST_SCORE}/100. Repay loans on time to boost it.`,
          'warn'
        );
        return;
      }

      const profile = await ensureCurrentUserProfile();
      const defaultPurpose = profile?.loan_purpose || '';

      openActionModal({
        title: `Confirm Borrow Request — ${formatOfferId(offer.offer_number)}`,
        bodyHtml: `
          <p style="margin:0 0 4px;color:#475569;font-size:13.5px;">
            Review the on-chain escrow terms before locking collateral on Sepolia:
          </p>
          ${modalRow('You Request', `${fmtEth(amtEth)} ETH`, true)}
          ${modalRow('Collateral to Lock Now', `${fmtEth(collateralEth)} ETH (${offer.collateral_ratio}%)`)}
          ${modalRow('Interest & Duration', `${interestInt}% APR • ${durationDays} Days`)}
          ${modalRow('Total Repayment Due', `${fmtEth(totalRepayEth)} ETH`)}
          <div class="lk-form-group" style="margin-top:6px;">
            <label for="applyLoanPurpose">Loan Purpose (Shown to Lenders)</label>
            <textarea id="applyLoanPurpose" rows="2" maxlength="200" placeholder="e.g., Semester tuition fees, laptop upgrade, business inventory">${escapeMpHtml(defaultPurpose)}</textarea>
          </div>
        `,
        cancelText: 'Cancel',
        confirmText: `Lock ${fmtEth(collateralEth)} ETH`,
        onConfirm: async () => {
          const typedPurpose = document.getElementById('applyLoanPurpose')?.value.trim() || '';
          actionModalConfirmBtn.textContent = 'Locking Collateral...';
          btn.disabled = true;
          btn.textContent = 'Locking Collateral...';

          try {
            const { loanId } = await requestLoanOnChain(amtEth, interestInt, durationDays, collateralEth);
            await saveLoanMetadata(
              loanId,
              connectedWallet,
              typedPurpose || `Borrow request via Offer ${formatOfferId(offer.offer_number)}`
            );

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
            loadOnChainMarketplaceData(window.LendKaro?.wallet);
          } catch (err) {
            console.error('requestLoanOnChain failed:', err);
            const readable = getReadableError(err);
            window.LendKaro?.showToast(readable, 'error');
            btn.disabled = false;
            btn.textContent = 'Borrow';
            actionModalConfirmBtn.textContent = `Lock ${fmtEth(collateralEth)} ETH`;
            err.uiMessage = readable;
            throw err;
          }
        }
      });
      return;
    }

    if (action === 'delete') {
      openActionModal({
        title: `Remove Offer ${formatOfferId(offer.offer_number)}?`,
        bodyHtml: `
          <p style="margin:0;color:#475569;font-size:13.5px;">
            This will remove your <strong>${escapeMpHtml(fmtEth(amtEth))} ETH</strong> offer from the Marketplace. Existing on-chain loans are unaffected.
          </p>
        `,
        cancelText: 'Keep Offer',
        confirmText: 'Remove Offer',
        danger: true,
        onConfirm: async () => {
          actionModalConfirmBtn.textContent = 'Removing...';
          const { error } = await supabaseClient
            .from('offers')
            .delete()
            .eq('id', offerId)
            .eq('lender_id', currentUserId);

          if (error) {
            console.error('Failed to delete offer:', error);
            actionModalConfirmBtn.textContent = 'Remove Offer';
            const uiMsg =
              window.LendKaro?.friendlyError(error, 'Could not remove offer.') ||
              'Could not remove offer.';
            error.uiMessage = uiMsg;
            throw error;
          }

          allOffers = allOffers.filter((o) => o.id !== offerId);
          renderOffers();
          window.LendKaro?.showToast(`Offer ${formatOfferId(offer.offer_number)} removed`, 'warn');
        }
      });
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

// Create / Edit Loan Offer Modal & Publish
const createOfferBtn = document.getElementById('createOfferBtn');
const createOfferModal = document.getElementById('createOfferModal');
const createOfferTitle = document.getElementById('createOfferTitle');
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

let editingOfferId = null;

function syncOfferPresetChips() {
  document.querySelectorAll('#createOfferForm .lk-preset-row').forEach((row) => {
    const input = document.getElementById(row.dataset.presetTarget);
    const val = input ? String(input.value).trim() : '';
    row.querySelectorAll('.lk-preset-chip').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.value === val);
    });
  });
}

document.querySelectorAll('#createOfferForm .lk-preset-row').forEach((row) => {
  const input = document.getElementById(row.dataset.presetTarget);
  row.addEventListener('click', (e) => {
    const chip = e.target.closest('.lk-preset-chip');
    if (!chip || !input) return;
    input.value = chip.dataset.value;
    syncOfferPresetChips();
  });
  input?.addEventListener('input', syncOfferPresetChips);
});

function openOfferModal(existingOffer = null) {
  createOfferForm.reset();
  createOfferError.textContent = '';

  if (existingOffer && existingOffer.id) {
    editingOfferId = existingOffer.id;
    if (createOfferTitle) {
      createOfferTitle.textContent = `Edit Loan Offer (${formatOfferId(existingOffer.offer_number)})`;
    }
    publishOfferBtn.textContent = 'Save Changes';

    offerAmountInput.value = existingOffer.amount_eth ?? '';
    offerAprInput.value = Math.round(Number(existingOffer.interest_rate ?? 0));
    offerDurationInput.value = String(existingOffer.duration_days ?? 30);
    offerCollateralInput.value = String(existingOffer.collateral_ratio ?? 150);
    offerMinScoreInput.value = String(existingOffer.min_trust_score ?? 70);
    offerNotesInput.value = existingOffer.notes || '';
  } else {
    editingOfferId = null;
    if (createOfferTitle) createOfferTitle.textContent = 'Create Loan Offer';
    publishOfferBtn.textContent = 'Publish Offer';
    offerDurationInput.value = '30';
    offerCollateralInput.value = '150';
    offerMinScoreInput.value = '70';
  }

  syncOfferPresetChips();
  createOfferModal.hidden = false;
  offerAmountInput.focus();
}

function closeOfferModal() {
  editingOfferId = null;
  createOfferModal.hidden = true;
  createOfferForm.reset();
  createOfferError.textContent = '';
}

if (createOfferBtn) createOfferBtn.addEventListener('click', () => openOfferModal(null));
if (closeOfferModalBtn) closeOfferModalBtn.addEventListener('click', closeOfferModal);
if (cancelOfferModalBtn) cancelOfferModalBtn.addEventListener('click', closeOfferModal);

if (createOfferModal) {
  createOfferModal.addEventListener('click', (e) => {
    if (e.target === createOfferModal) closeOfferModal();
  });
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (offerActionModal && !offerActionModal.hidden) closeActionModal();
    if (createOfferModal && !createOfferModal.hidden) closeOfferModal();
  }
});

if (createOfferForm) {
  createOfferForm.addEventListener('submit', async (e) => {
    e.preventDefault();

   const amount = parseFloat(offerAmountInput.value);
    const apr = parseFloat(offerAprInput.value);
    const duration = Number(offerDurationInput.value);
    const collateral = Number(offerCollateralInput.value);
    const minScore = parseInt(offerMinScoreInput.value, 10);
    const notes = offerNotesInput.value.trim();

    if (isNaN(amount) || amount <= 0) {
      createOfferError.textContent = 'Enter a valid loan amount greater than 0 ETH.';
      return;
    }
    if (isNaN(apr) || apr < 0 || apr > 50 || !Number.isInteger(apr)) {
      createOfferError.textContent = 'Enter a whole number APR between 0% and 50%.';
      return;
    }
    if (!Number.isInteger(duration) || duration < 1 || duration > 365) {
      createOfferError.textContent = 'Duration must be a whole number between 1 and 365 days.';
      return;
    }
    if (!Number.isInteger(collateral) || collateral < 100 || collateral > 300) {
      createOfferError.textContent = 'Collateral required must be a whole number between 100% and 300%.';
      return;
    }
    if (isNaN(minScore) || minScore < 0 || minScore > 100) {
      createOfferError.textContent = 'Minimum Trust Score must be between 0 and 100.';
      return;
    }

    let userId = currentUserId;
    if (!userId) {
      const { data: { session } } = await supabaseClient.auth.getSession();
      userId = session?.user?.id || null;
    }
    if (!userId) {
      createOfferError.textContent = 'Session expired. Please log in again.';
      return;
    }

    const isEditing = Boolean(editingOfferId);
    publishOfferBtn.disabled = true;
    publishOfferBtn.textContent = isEditing ? 'Saving...' : 'Publishing...';
    createOfferError.textContent = '';

    try {
      if (isEditing) {
        const { data: updated, error } = await supabaseClient
          .from('offers')
          .update({
            amount_eth: amount,
            interest_rate: apr,
            duration_days: duration,
            collateral_ratio: collateral,
            min_trust_score: minScore,
            notes: notes || null
          })
          .eq('id', editingOfferId)
          .eq('lender_id', userId)
          .select(OFFER_COLUMNS)
          .single();

        if (error) throw error;

        const idx = allOffers.findIndex((o) => o.id === editingOfferId);
        if (idx !== -1) allOffers[idx] = updated;
        renderOffers();
        closeOfferModal();

        window.LendKaro?.showToast(`Offer ${formatOfferId(updated.offer_number)} updated`);
      } else {
        if (!currentUserProfile) {
          try {
            currentUserProfile = JSON.parse(localStorage.getItem('lendkaro_user_cache'));
          } catch (err) {
            currentUserProfile = null;
          }
        }

        const lenderName = currentUserProfile?.full_name || 'Verified Lender';
        const lenderWallet =
          window.LendKaro?.wallet?.address || currentUserProfile?.wallet_address || null;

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

        allOffers.unshift(created);
        renderOffers();
        closeOfferModal();

        const offerCode = formatOfferId(created.offer_number);
        window.LendKaro?.showToast(`Offer ${offerCode} published to Marketplace`);

        window.LendKaro?.createNotification({
          category: 'offers',
          source: 'Offers',
          icon_type: 'mint',
          message: `Your loan offer ${offerCode} (${fmtEth(amount)} ETH @ ${apr}% APR) is live`,
          sub_text: `${duration} Days • ${collateral}% Collateral`,
          link_url: 'marketplace.html'
        });
      }
    } catch (err) {
      console.error(isEditing ? 'Failed to update offer:' : 'Failed to publish offer:', err);
      createOfferError.textContent =
        window.LendKaro?.friendlyError(
          err,
          isEditing
            ? 'Could not update offer. Please try again.'
            : 'Could not publish offer. Please try again.'
        ) || 'Something went wrong. Please try again.';
    } finally {
      publishOfferBtn.disabled = false;
      publishOfferBtn.textContent = isEditing ? 'Save Changes' : 'Publish Offer';
    }
  });
}
// Direct Custom Loan Request Modal (Borrower -> On-Chain + Supabase Purpose)
const requestLoanBtn = document.getElementById('requestLoanBtn');
const requestLoanModal = document.getElementById('requestLoanModal');
const closeRequestModalBtn = document.getElementById('closeRequestModalBtn');
const cancelRequestModalBtn = document.getElementById('cancelRequestModalBtn');
const requestLoanForm = document.getElementById('requestLoanForm');
const reqAmountInput = document.getElementById('reqAmount');
const reqAprInput = document.getElementById('reqApr');
const reqDurationInput = document.getElementById('reqDuration');
const reqCollateralInput = document.getElementById('reqCollateral');
const reqPurposeInput = document.getElementById('reqPurpose');
const reqTotalPreview = document.getElementById('reqTotalPreview');
const reqRatioPreview = document.getElementById('reqRatioPreview');
const requestLoanError = document.getElementById('requestLoanError');
const submitRequestLoanBtn = document.getElementById('submitRequestLoanBtn');

function updateRequestPreview() {
  const amt = parseFloat(reqAmountInput?.value);
  const apr = parseFloat(reqAprInput?.value);
  const col = parseFloat(reqCollateralInput?.value);

  if (reqTotalPreview) {
    if (!isNaN(amt) && amt > 0 && !isNaN(apr) && apr >= 0) {
      const total = amt + (amt * Math.round(apr)) / 100;
      reqTotalPreview.textContent = `${total.toFixed(4)} ETH`;
    } else {
      reqTotalPreview.textContent = '0.0000 ETH';
    }
  }

  if (reqRatioPreview) {
    if (!isNaN(amt) && amt > 0 && !isNaN(col) && col > 0) {
      reqRatioPreview.textContent = `${Math.round((col / amt) * 100)}%`;
    } else {
      reqRatioPreview.textContent = '—';
    }
  }
}

async function openRequestModal() {
  if (!requestLoanModal) return;
  requestLoanForm?.reset();
  requestLoanError.textContent = '';
  if (reqDurationInput) reqDurationInput.value = '30';
  updateRequestPreview();
  requestLoanModal.hidden = false;

  const profile = await ensureCurrentUserProfile();
  if (reqPurposeInput && profile?.loan_purpose && !reqPurposeInput.value.trim()) {
    reqPurposeInput.value = profile.loan_purpose;
  }
  reqAmountInput?.focus();
}

function closeRequestModal() {
  if (!requestLoanModal) return;
  requestLoanModal.hidden = true;
  requestLoanError.textContent = '';
}

requestLoanBtn?.addEventListener('click', openRequestModal);
closeRequestModalBtn?.addEventListener('click', closeRequestModal);
cancelRequestModalBtn?.addEventListener('click', closeRequestModal);
requestLoanModal?.addEventListener('click', (e) => {
  if (e.target === requestLoanModal) closeRequestModal();
});

[reqAmountInput, reqAprInput, reqCollateralInput].forEach((el) => {
  el?.addEventListener('input', updateRequestPreview);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && requestLoanModal && !requestLoanModal.hidden) {
    closeRequestModal();
  }
});

requestLoanForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  requestLoanError.textContent = '';

  const connectedWallet = window.LendKaro?.wallet?.address;
  if (!connectedWallet) {
    requestLoanError.textContent = 'Please connect your MetaMask wallet first.';
    return;
  }

  const amount = parseFloat(reqAmountInput.value);
  const apr = parseFloat(reqAprInput.value);
  const duration = parseInt(reqDurationInput.value, 10);
  const collateral = parseFloat(reqCollateralInput.value);
  const purpose = reqPurposeInput.value.trim();

  if (isNaN(amount) || amount <= 0) {
    requestLoanError.textContent = 'Enter a valid loan amount greater than 0 ETH.';
    return;
  }
  if (isNaN(apr) || apr < 0 || apr > 50 || !Number.isInteger(apr)) {
    requestLoanError.textContent = 'Interest must be a whole percentage between 0% and 50%.';
    return;
  }
  if (isNaN(duration) || duration < 1 || duration > 365) {
    requestLoanError.textContent = 'Duration must be between 1 and 365 days.';
    return;
  }
  if (isNaN(collateral) || collateral <= 0) {
    requestLoanError.textContent = 'Enter ETH collateral greater than 0 to lock in escrow.';
    return;
  }
  if (purpose.length < 5) {
    requestLoanError.textContent = 'Please enter a brief loan purpose (at least 5 characters).';
    return;
  }

  submitRequestLoanBtn.disabled = true;
  submitRequestLoanBtn.textContent = 'Locking Collateral...';

 try {
    const { loanId } = await requestLoanOnChain(amount, apr, duration, collateral);
    await saveLoanMetadata(loanId, connectedWallet, purpose);

    closeRequestModal();
    window.LendKaro?.showToast(`Loan #LK-${loanId} requested on Sepolia!`);

    window.LendKaro?.createNotification({
      category: 'important',
      source: 'Escrow',
      icon_type: 'mint',
      message: `Custom loan request #LK-${loanId} (${fmtEth(amount)} ETH) posted`,
      sub_text: `${apr}% Interest • ${duration} Days • ${fmtEth(collateral)} ETH collateral`,
      link_url: 'dashboard.html'
    });

    loadOnChainMarketplaceData(window.LendKaro?.wallet);
  } catch (err) {
    console.error('Custom requestLoan failed:', err);
    requestLoanError.textContent = getReadableError(err);
  } finally {
    submitRequestLoanBtn.disabled = false;
    submitRequestLoanBtn.textContent = 'Lock Collateral & Post';
  }
});

//  Marketplace Tabs, All On-Chain Loans & Leaderboard
let allOnChainLoans = [];
let loanMetaMap = new Map();
let borrowerRepMap = new Map();
let borrowerNameMap = new Map();
let borrowerPurposeMap = new Map();
let onChainLoading = false;

const loanFilters = {
  search: '',
  status: 'All',
  minAmt: null,
  maxAmt: null,
  maxApr: null,
  sortBy: 'newest'
};

const mpViewTabs = document.getElementById('mpViewTabs');
const offersViewSection = document.getElementById('offersViewSection');
const onchainLoansSection = document.getElementById('onchainLoansSection');
const leaderboardSection = document.getElementById('leaderboardSection');
const onChainLoansCount = document.getElementById('onChainLoansCount');
const leaderboardCount = document.getElementById('leaderboardCount');
const onChainLoansGrid = document.getElementById('onChainLoansGrid');
const onChainLoansStats = document.getElementById('onChainLoansStats');
const leaderboardBody = document.getElementById('leaderboardBody');

function sameWallet(a, b) {
  return Boolean(a && b && a.toLowerCase() === b.toLowerCase());
}

function getTimeLeftInfo(loan) {
  if (loan.status === 'Open') {
    return { text: `${loan.durationDays}d term • Open`, cls: '' };
  }
  if (loan.status === 'Repaid') {
    return { text: 'Repaid in full', cls: 'done' };
  }
  if (loan.status === 'Defaulted') {
    return { text: 'Defaulted', cls: 'overdue' };
  }
  if (loan.status === 'Cancelled') {
    return { text: 'Cancelled', cls: '' };
  }
  if (loan.isDefaultable) {
    return { text: 'Overdue • Collateral Claimable', cls: 'overdue' };
  }
  const diffMs = loan.dueDate * 1000 - Date.now();
  if (diffMs <= 0) {
    return { text: 'Due passed • Grace period', cls: 'urgent' };
  }
  const totalHours = Math.ceil(diffMs / 3600000);
  if (totalHours < 24) {
    return { text: `${totalHours}h left`, cls: 'urgent' };
  }
  const days = Math.floor(diffMs / 86400000);
  const hours = Math.floor((diffMs % 86400000) / 3600000);
  return {
    text: `${days}d ${hours}h left`,
    cls: days <= 2 ? 'urgent' : 'done'
  };
}

function switchMarketplaceView(view) {
  if (!mpViewTabs) return;
  mpViewTabs.querySelectorAll('.mp-view-tab').forEach((btn) => {
    const active = btn.dataset.view === view;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  offersViewSection?.classList.toggle('hidden', view !== 'offers');
  onchainLoansSection?.classList.toggle('hidden', view !== 'loans');
  leaderboardSection?.classList.toggle('hidden', view !== 'leaderboard');
}

mpViewTabs?.addEventListener('click', (e) => {
  const tab = e.target.closest('.mp-view-tab');
  if (!tab) return;
  switchMarketplaceView(tab.dataset.view);
});

function getFilteredOnChainLoans() {
  const tokens = loanFilters.search.trim().toLowerCase().split(/\s+/).filter(Boolean);

  const list = allOnChainLoans.filter((loan) => {
    const amt = Number(loan.amtEth);
    const apr = Number(loan.interestPercent);
    const meta = loanMetaMap.get(loan.id);
    const addrLower = loan.borrower.toLowerCase();
    const borrowerName = meta?.borrower_name || borrowerNameMap.get(addrLower) || 'Borrower';
   const purpose = meta?.purpose || borrowerPurposeMap.get(addrLower) || 'General peer-to-peer micro-loan';

    if (loanFilters.status !== 'All' && loan.status !== loanFilters.status) return false;
    if (loanFilters.minAmt !== null && amt < loanFilters.minAmt) return false;
    if (loanFilters.maxAmt !== null && amt > loanFilters.maxAmt) return false;
    if (loanFilters.maxApr !== null && apr > loanFilters.maxApr) return false;

    if (tokens.length) {
      const lenderStr =
        loan.lender && !/^0x0+$/i.test(loan.lender)
          ? `${loan.lender} ${shortWallet(loan.lender) || ''}`
          : '';

      const hay = [
        `#lk-${loan.id}`,
        `lk ${loan.id}`,
        loan.borrower,
        shortWallet(loan.borrower) || '',
        lenderStr,
        borrowerName,
        purpose,
        loan.status,
        fmtEth(loan.amtEth),
        `${loan.amtEth} eth`,
        `${loan.interestPercent}%`
      ]
        .join(' ')
        .toLowerCase();

      if (!tokens.every((t) => hay.includes(t))) return false;
    }

    return true;
  });

  list.sort((a, b) => {
    if (loanFilters.sortBy === 'amount-desc') return Number(b.amtEth) - Number(a.amtEth);
    if (loanFilters.sortBy === 'amount-asc') return Number(a.amtEth) - Number(b.amtEth);
    if (loanFilters.sortBy === 'apr-asc') return a.interestPercent - b.interestPercent;
    if (loanFilters.sortBy === 'apr-desc') return b.interestPercent - a.interestPercent;
    return b.id - a.id;
  });

  return list;
}

function renderOnChainLoans() {
  if (!onChainLoansGrid) return;
  const myAddr = window.LendKaro?.wallet?.address;

  if (!myAddr) {
    if (onChainLoansStats) onChainLoansStats.textContent = 'Wallet disconnected';
    onChainLoansGrid.innerHTML = `
      <div class="card mp-empty-state">
        <h3>Connect Wallet to Browse On-Chain Loans</h3>
        <p style="margin-bottom:14px;">Connect MetaMask on Sepolia to view all Open, Funded, Repaid, and Defaulted loans.</p>
        <button type="button" class="btn btn-primary btn-xs" data-onchain-action="connect">Connect Wallet</button>
      </div>`;
    return;
  }

  const list = getFilteredOnChainLoans();
  const openCnt = allOnChainLoans.filter((l) => l.status === 'Open').length;
  const fundedCnt = allOnChainLoans.filter((l) => l.status === 'Funded').length;
  const repaidCnt = allOnChainLoans.filter((l) => l.status === 'Repaid').length;

  if (onChainLoansCount) onChainLoansCount.textContent = String(allOnChainLoans.length);
  if (onChainLoansStats) {
    onChainLoansStats.innerHTML = `
      <strong>${list.length} of ${allOnChainLoans.length} Loans</strong>
      <span class="stats-dot">•</span> Open: ${openCnt}
      <span class="stats-dot">•</span> Funded: ${fundedCnt}
      <span class="stats-dot">•</span> Repaid: ${repaidCnt}
    `;
  }

  if (list.length === 0) {
    const isInvalidRange =
      loanFilters.minAmt !== null &&
      loanFilters.maxAmt !== null &&
      loanFilters.minAmt > loanFilters.maxAmt;

    onChainLoansGrid.innerHTML = `
      <div class="card mp-empty-state">
        <h3>${isInvalidRange ? 'Invalid ETH range' : 'No matching on-chain loans'}</h3>
        <p>${
          isInvalidRange
            ? `Min ETH (${escapeMpHtml(loanFilters.minAmt)}) cannot be greater than Max ETH (${escapeMpHtml(loanFilters.maxAmt)}).`
            : allOnChainLoans.length === 0
              ? 'No loans have been posted on Sepolia yet. Click "+ Request Loan" to post the first one!'
              : 'Try clearing or widening your search, amount, interest, or status filters.'
        }</p>
      </div>`;
    return;
  }

  onChainLoansGrid.innerHTML = list.map((loan) => {
    const meta = loanMetaMap.get(loan.id);
    const addrLower = loan.borrower.toLowerCase();
    const borrowerName = meta?.borrower_name || borrowerNameMap.get(addrLower) || 'Borrower';
    const purposeText = meta?.purpose || borrowerPurposeMap.get(addrLower) || 'General peer-to-peer micro-loan';
    const rep = borrowerRepMap.get(addrLower) || { repaid: 0, defaulted: 0 };

    const totalPayable = Number(loan.totalToRepayEth) || 0;
    const repaidEth = Number(loan.amtRepaidEth) || 0;
    const pct = totalPayable > 0 ? Math.min(100, Math.round((repaidEth / totalPayable) * 100)) : 0;
    const timeInfo = getTimeLeftInfo(loan);
    const statusCls = `status-${loan.status.toLowerCase()}`;

    const isBorrower = sameWallet(loan.borrower, myAddr);
    const isLender = sameWallet(loan.lender, myAddr);

    let actionBtnHtml = '';
    if (loan.status === 'Open' && !isBorrower) {
      actionBtnHtml = `<button type="button" class="btn btn-primary btn-xs" data-onchain-action="fund" data-loan-id="${loan.id}">Fund ${fmtEth(loan.amtEth)} ETH</button>`;
    } else if (loan.status === 'Open' && isBorrower) {
      actionBtnHtml = `<button type="button" class="btn btn-danger-outline btn-xs" data-onchain-action="cancel" data-loan-id="${loan.id}">Cancel Request</button>`;
    } else if (loan.status === 'Funded' && loan.isDefaultable && isLender) {
      actionBtnHtml = `<button type="button" class="btn btn-danger-outline btn-xs" data-onchain-action="claim" data-loan-id="${loan.id}">Claim Collateral</button>`;
    } else if (loan.status === 'Funded' && isBorrower) {
      actionBtnHtml = `<a href="dashboard.html" class="btn btn-secondary btn-xs">Repay on Dashboard</a>`;
    }

    return `
      <article class="card loan-card">
        <div class="loan-card-top">
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="loan-id-badge">#LK-${loan.id}</span>
            <strong style="font-size:18px;color:#0F172A;">${fmtEth(loan.amtEth)} ETH</strong>
          </div>
          <span class="loan-status-badge ${statusCls}">${escapeMpHtml(loan.status)}</span>
        </div>

        <div class="loan-borrower-line">
          <span>
            <span class="loan-borrower-name">${escapeMpHtml(borrowerName)}</span>
            • ${escapeMpHtml(shortWallet(loan.borrower))}
            ${isBorrower ? '<span class="lb-you-tag">You</span>' : ''}
          </span>
          <span class="loan-rep-pill">${rep.repaid} Repaid • ${rep.defaulted} Default</span>
        </div>

        <div class="loan-purpose-box">
          <span class="loan-purpose-label">Loan Purpose</span>
          ${escapeMpHtml(purposeText)}
        </div>

        <div class="offer-metrics">
          <div class="metric-item">
            <span class="metric-label">INTEREST</span>
            <span class="metric-val">${loan.interestPercent}%</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">COLLATERAL</span>
            <span class="metric-val">${fmtEth(loan.collateralEth)} ETH</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">TOTAL DUE</span>
            <span class="metric-val">${fmtEth(loan.totalToRepayEth)} ETH</span>
          </div>
        </div>

        <div class="loan-progress-block">
          <div class="loan-progress-meta">
            <span>Amount Repaid: <strong>${fmtEth(repaidEth)} / ${fmtEth(totalPayable)} ETH</strong></span>
            <strong>${pct}%</strong>
          </div>
          <div class="loan-progress-track">
            <div class="loan-progress-fill" style="width:${pct}%;"></div>
          </div>
        </div>

        <div class="loan-card-foot">
          <span class="time-left-pill ${timeInfo.cls}">${escapeMpHtml(timeInfo.text)}</span>
          <div>${actionBtnHtml}</div>
        </div>
      </article>
    `;
  }).join('');
}

function renderBorrowerLeaderboard() {
  if (!leaderboardBody) return;
  const myAddr = window.LendKaro?.wallet?.address;

  if (!myAddr) {
    leaderboardBody.innerHTML = `
      <div class="mp-empty-state">
        <h3>Connect Wallet to View Leaderboard</h3>
        <p style="margin-bottom:14px;">Connect MetaMask on Sepolia to rank borrowers by verified on-chain repayments.</p>
        <button type="button" class="btn btn-primary btn-xs" data-onchain-action="connect">Connect Wallet</button>
      </div>`;
    return;
  }

  const borrowerStats = new Map();
  for (const loan of allOnChainLoans) {
    const key = loan.borrower.toLowerCase();
    if (!borrowerStats.has(key)) {
      const rep = borrowerRepMap.get(key) || { repaid: 0, defaulted: 0 };
      borrowerStats.set(key, {
        wallet: loan.borrower,
        name: borrowerNameMap.get(key) || 'Verified Borrower',
        repaid: rep.repaid,
        defaulted: rep.defaulted,
        totalLoans: 0,
        totalRepaidEth: 0
      });
    }
    const entry = borrowerStats.get(key);
    entry.totalLoans += 1;
    entry.totalRepaidEth += Number(loan.amtRepaidEth || 0);
  }

  const ranked = Array.from(borrowerStats.values()).sort((a, b) => {
    if (b.repaid !== a.repaid) return b.repaid - a.repaid;
    if (a.defaulted !== b.defaulted) return a.defaulted - b.defaulted;
    return b.totalRepaidEth - a.totalRepaidEth;
  });

  if (leaderboardCount) leaderboardCount.textContent = String(ranked.length);

  if (ranked.length === 0) {
    leaderboardBody.innerHTML = `
      <div class="mp-empty-state">
        <h3>No borrowers ranked yet</h3>
        <p>Borrowers will appear here automatically once loans are requested and repaid on Sepolia.</p>
      </div>`;
    return;
  }

  leaderboardBody.innerHTML = `
    <table class="lb-table">
      <thead>
        <tr>
          <th>Rank</th>
          <th>Borrower</th>
          <th>Loans Repaid</th>
          <th>Defaults</th>
          <th>Total Repaid</th>
          <th>Trust Score</th>
        </tr>
      </thead>
      <tbody>
        ${ranked.map((row, idx) => {
    const rank = idx + 1;
    const rankCls = rank <= 3 ? `rank-${rank}` : '';
    const trust = Math.min(100, Math.max(0, 80 + row.repaid * 5 - row.defaulted * 15));
    const isMe = sameWallet(row.wallet, myAddr);
    return `
            <tr>
              <td><span class="lb-rank ${rankCls}">#${rank}</span></td>
              <td>
                <div class="lb-user-cell">
                  <strong>
                    ${escapeMpHtml(row.name)}
                    ${isMe ? '<span class="lb-you-tag">You</span>' : ''}
                  </strong>
                  <span class="lb-wallet">${escapeMpHtml(shortWallet(row.wallet))} • ${row.totalLoans} loan${row.totalLoans === 1 ? '' : 's'}</span>
                </div>
              </td>
              <td><span class="loan-status-badge status-repaid">${row.repaid} Repaid</span></td>
              <td><span class="loan-status-badge ${row.defaulted > 0 ? 'status-defaulted' : 'status-cancelled'}">${row.defaulted}</span></td>
              <td><strong>${fmtEth(row.totalRepaidEth)} ETH</strong></td>
              <td><strong>${trust}/100</strong></td>
            </tr>
          `;
  }).join('')}
      </tbody>
    </table>
  `;
}

async function loadOnChainMarketplaceData(walletData) {
  if (!walletData?.address) {
    allOnChainLoans = [];
    if (onChainLoansCount) onChainLoansCount.textContent = '0';
    if (leaderboardCount) leaderboardCount.textContent = '0';
    renderOnChainLoans();
    renderBorrowerLeaderboard();
    return;
  }

  if (onChainLoading) return;
  onChainLoading = true;
  if (onChainLoansStats) onChainLoansStats.textContent = 'Syncing Sepolia loans...';

  try {
    const loans = await fetchAllLoans();
    allOnChainLoans = loans;

    // Fetch loan purposes & borrower names from Supabase loan_metadata + public borrower profiles
    loanMetaMap = new Map();
    borrowerNameMap = new Map();
    borrowerPurposeMap = new Map();
    const uniqueBorrowers = [...new Set(loans.map((l) => l.borrower))];

    if (typeof supabaseClient !== 'undefined') {
      try {
        const [{ data: metaRows }, { data: publicProfiles, error: rpcErr }] = await Promise.all([
          supabaseClient
            .from('loan_metadata')
            .select('loan_id, borrower_wallet, borrower_name, purpose'),
          uniqueBorrowers.length
            ? supabaseClient.rpc('get_public_borrower_info', { p_wallets: uniqueBorrowers })
            : Promise.resolve({ data: [], error: null })
        ]);

        if (rpcErr) console.warn('Could not load public borrower profiles:', rpcErr);

        (publicProfiles || []).forEach((p) => {
          const key = p.wallet_address?.toLowerCase();
          if (!key) return;
          if (p.full_name) borrowerNameMap.set(key, p.full_name);
          if (p.loan_purpose) borrowerPurposeMap.set(key, p.loan_purpose);
        });

        (metaRows || []).forEach((m) => {
          loanMetaMap.set(Number(m.loan_id), m);
          const key = m.borrower_wallet?.toLowerCase();
          if (key && m.borrower_name && !borrowerNameMap.has(key)) {
            borrowerNameMap.set(key, m.borrower_name);
          }
        });
      } catch (e) {
        console.warn('Could not load loan_metadata:', e);
      }

      if (currentUserProfile?.full_name && walletData.address) {
        borrowerNameMap.set(walletData.address.toLowerCase(), currentUserProfile.full_name);
      }
      if (currentUserProfile?.loan_purpose && walletData.address) {
        borrowerPurposeMap.set(walletData.address.toLowerCase(), currentUserProfile.loan_purpose);
      }
    }

    // Fetch on-chain reputation for every unique borrower
    borrowerRepMap = new Map();
    await Promise.all(
      uniqueBorrowers.map(async (addr) => {
        try {
          const rep = await getUserReputation(addr);
          borrowerRepMap.set(addr.toLowerCase(), rep);
        } catch {
          borrowerRepMap.set(addr.toLowerCase(), { repaid: 0, defaulted: 0 });
        }
      })
    );

    renderOnChainLoans();
    renderBorrowerLeaderboard();
  } catch (err) {
    console.error('Failed to sync on-chain marketplace loans:', err);
    window.LendKaro?.showToast(getReadableError(err), 'error');
  } finally {
    onChainLoading = false;
  }
}

// On-Chain Loans Filter Controls
document.getElementById('loanSearchInput')?.addEventListener('input', (e) => {
  loanFilters.search = e.target.value;
  renderOnChainLoans();
});

document.getElementById('loanMinAmt')?.addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  loanFilters.minAmt = !isNaN(v) && v >= 0 ? v : null;
  renderOnChainLoans();
});

document.getElementById('loanMaxAmt')?.addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  loanFilters.maxAmt = !isNaN(v) && v >= 0 ? v : null;
  renderOnChainLoans();
});

document.getElementById('loanMaxApr')?.addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  loanFilters.maxApr = !isNaN(v) && v >= 0 ? v : null;
  renderOnChainLoans();
});

['loanMinAmt', 'loanMaxAmt', 'loanMaxApr'].forEach((id) => {
  document.getElementById(id)?.addEventListener(
    'wheel',
    (e) => {
      if (document.activeElement === e.currentTarget) {
        e.currentTarget.blur();
      }
    },
    { passive: true }
  );
});

document.getElementById('sortOnChainLoans')?.addEventListener('change', (e) => {
  loanFilters.sortBy = e.target.value;
  renderOnChainLoans();
});

document.getElementById('loanStatusPills')?.addEventListener('click', (e) => {
  const pill = e.target.closest('.status-filter-pill');
  if (!pill) return;
  loanFilters.status = pill.dataset.status;
  document.querySelectorAll('#loanStatusPills .status-filter-pill').forEach((p) => {
    p.classList.toggle('active', p === pill);
  });
  renderOnChainLoans();
});

document.getElementById('resetLoanFiltersBtn')?.addEventListener('click', () => {
  loanFilters.search = '';
  loanFilters.status = 'All';
  loanFilters.minAmt = null;
  loanFilters.maxAmt = null;
  loanFilters.maxApr = null;
  loanFilters.sortBy = 'newest';

  ['loanSearchInput', 'loanMinAmt', 'loanMaxAmt', 'loanMaxApr'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const sortEl = document.getElementById('sortOnChainLoans');
  if (sortEl) sortEl.value = 'newest';
  document.querySelectorAll('#loanStatusPills .status-filter-pill').forEach((p) => {
    p.classList.toggle('active', p.dataset.status === 'All');
  });
  renderOnChainLoans();
});

document.getElementById('refreshOnChainBtn')?.addEventListener('click', () => {
  loadOnChainMarketplaceData(window.LendKaro?.wallet);
});
document.getElementById('refreshLeaderboardBtn')?.addEventListener('click', () => {
  loadOnChainMarketplaceData(window.LendKaro?.wallet);
});

// On-Chain Card & Empty-State Actions (Connect / Fund / Cancel / Claim)
function handleOnChainClick(e) {
  const btn = e.target.closest('button[data-onchain-action]');
  if (!btn) return;
  const action = btn.dataset.onchainAction;

  if (action === 'connect') {
    document.getElementById('navWalletPill')?.click();
    return;
  }

  const loanId = Number(btn.dataset.loanId);
  const loan = allOnChainLoans.find((l) => l.id === loanId);
  if (!loan) return;

  if (action === 'fund') {
    openActionModal({
      title: `Fund Loan #LK-${loan.id}`,
      bodyHtml: `
        ${modalRow('Borrower', shortWallet(loan.borrower))}
        ${modalRow('Amount to Fund', `${fmtEth(loan.amtEth)} ETH`, true)}
        ${modalRow('Collateral Locked', `${fmtEth(loan.collateralEth)} ETH`)}
        ${modalRow('Expected Return', `${fmtEth(loan.totalToRepayEth)} ETH (${loan.interestPercent}% • ${loan.durationDays}d)`)}
      `,
      cancelText: 'Cancel',
      confirmText: `Fund ${fmtEth(loan.amtEth)} ETH`,
      onConfirm: async () => {
        actionModalConfirmBtn.textContent = 'Funding...';
        try {
          await fundLoanOnChain(loan.id, loan.amtWei);
          window.LendKaro?.showToast(`Loan #LK-${loan.id} funded on Sepolia!`);
          await loadOnChainMarketplaceData(window.LendKaro?.wallet);
        } catch (err) {
          err.uiMessage = getReadableError(err);
          actionModalConfirmBtn.textContent = `Fund ${fmtEth(loan.amtEth)} ETH`;
          throw err;
        }
      }
    });
  } else if (action === 'cancel') {
    openActionModal({
      title: `Cancel Loan Request #LK-${loan.id}?`,
      bodyHtml: `<p style="margin:0;color:#475569;">Your locked <strong>${fmtEth(loan.collateralEth)} ETH</strong> collateral will be refunded to your wallet.</p>`,
      cancelText: 'Keep Open',
      confirmText: 'Cancel & Refund',
      danger: true,
      onConfirm: async () => {
        actionModalConfirmBtn.textContent = 'Cancelling...';
        try {
          await cancelLoanOnChain(loan.id);
          window.LendKaro?.showToast(`Loan #LK-${loan.id} cancelled & collateral refunded`, 'warn');
          await loadOnChainMarketplaceData(window.LendKaro?.wallet);
        } catch (err) {
          err.uiMessage = getReadableError(err);
          actionModalConfirmBtn.textContent = 'Cancel & Refund';
          throw err;
        }
      }
    });
  } else if (action === 'claim') {
    openActionModal({
      title: `Claim Collateral — #LK-${loan.id}`,
      bodyHtml: `<p style="margin:0;color:#475569;">Loan is past grace period. Claim <strong>${fmtEth(loan.collateralEth)} ETH</strong> collateral and mark loan defaulted.</p>`,
      cancelText: 'Cancel',
      confirmText: 'Claim Collateral',
      danger: true,
      onConfirm: async () => {
        actionModalConfirmBtn.textContent = 'Claiming...';
        try {
          await claimCollateralOnChain(loan.id);
          window.LendKaro?.showToast(`Collateral claimed for #LK-${loan.id}!`);
          await loadOnChainMarketplaceData(window.LendKaro?.wallet);
        } catch (err) {
          err.uiMessage = getReadableError(err);
          actionModalConfirmBtn.textContent = 'Claim Collateral';
          throw err;
        }
      }
    });
  }
}

onChainLoansGrid?.addEventListener('click', handleOnChainClick);
leaderboardBody?.addEventListener('click', handleOnChainClick);

window.addEventListener('lendkaro:walletChanged', (e) => {
  loadOnChainMarketplaceData(e.detail);
});

if (window.LendKaro?.wallet) {
  loadOnChainMarketplaceData(window.LendKaro.wallet);
}