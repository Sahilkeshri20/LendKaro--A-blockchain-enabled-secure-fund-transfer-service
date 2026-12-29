import {
  fetchAllLoans,
  getUserReputation,
  repayLoanOnChain,
  getReadableError
} from './web3.js';

let activeWallet = null;
let nextDueLoan = null;
let currentProfile = null;
const CACHE_KEY = 'lendkaro_user_cache';

// Formatting Helpers
function getInitials(name) {
  if (!name) return 'LK';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function toTitleCase(name) {
  return String(name || '')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function shortenAddress(addr) {
  if (!addr) return 'Not Connected';
  return addr.slice(0, 6) + '...' + addr.slice(-4);
}

function formatDob(dobStr) {
  if (!dobStr) return 'Not Provided';
  const parts = dobStr.split('-');
  if (parts.length !== 3) return dobStr;
  return `${parts[2]} / ${parts[1]} / ${parts[0]}`;
}

function extractFileName(path) {
  if (!path) return 'Not Uploaded';
  const filePart = path.split('/').pop();
  return filePart.replace(/^\d+_/, '');
}

function getUrlAuthError() {
  const searchParams = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  return hashParams.get('error_description') || searchParams.get('error_description') || null;
}

// UI & Navbar Sync
function updateRoleUI(role) {
  const normalizedRole = String(role || 'borrower').toLowerCase() === 'lender' ? 'lender' : 'borrower';
  const isLender = normalizedRole === 'lender';
  const roleLabel = isLender ? 'Lender' : 'Borrower';

  const roleBadge = document.getElementById('profileRoleBadge');
  const isFullyVerified = Boolean(currentProfile?.email_verified && currentProfile?.gov_id_path);
  if (roleBadge) {
    roleBadge.textContent = isFullyVerified ? `Verified ${roleLabel}` : `${roleLabel} • Pending Verification`;
    roleBadge.classList.toggle('pending', !isFullyVerified);
  }
  document.getElementById('detailRole').textContent = roleLabel;
  document.getElementById('switchRoleBtn').textContent = isLender
    ? 'Switch to Borrower'
    : 'Switch to Lender';

  if (window.LendKaro) {
    window.LendKaro.setRole(normalizedRole);
  }
}

function updateEmailVerifyUI(isVerified) {
  const badge = document.getElementById('emailVerifyBadge');
  const btn = document.getElementById('verifyEmailBtn');

  if (badge) {
    badge.textContent = isVerified ? 'Verified ✓' : 'Unverified';
    badge.classList.toggle('mint', isVerified);
    badge.classList.toggle('amber', !isVerified);
  }

  if (btn) {
    btn.classList.toggle('hidden', isVerified);
  }
}

function renderProfile(profile) {
  const displayName = toTitleCase(profile.full_name);
  const initials = getInitials(profile.full_name);

  // Left Identity Card
  document.getElementById('profileAvatarInitials').textContent = initials;
  document.getElementById('profileDisplayName').textContent = displayName;

  // Account Verification Card
  document.getElementById('verifyEmailText').textContent = profile.email;
  document.getElementById('verifyKycFile').textContent = extractFileName(profile.gov_id_path);
  updateEmailVerifyUI(Boolean(profile.email_verified));

  // Personal Details Card
  document.getElementById('detailFullName').textContent = displayName;
  document.getElementById('detailEmail').textContent = profile.email;
  document.getElementById('detailDob').textContent = formatDob(profile.dob);
  const purposeEl = document.getElementById('detailLoanPurpose');
  if (purposeEl) {
    purposeEl.textContent = profile.loan_purpose || 'Not specified — click Edit Profile to add';
  }

  // Navbar Sync (Avatar & Dropdown only )
  const profileBtn = document.getElementById('profileBtn');
  if (profileBtn) {
    profileBtn.textContent = initials;
    profileBtn.title = displayName;
  }

  const ddName = document.querySelector('.profile-dd-name');
  if (ddName) ddName.textContent = displayName;

  const ddEmail = document.querySelector('.profile-dd-email');
  if (ddEmail) ddEmail.textContent = profile.email;

  // Role badges & switch button sync
  updateRoleUI(profile.role || 'borrower');
}

// Email Verification Return Handler 
async function handleEmailVerificationReturn(session, profile) {
  const urlParams = new URLSearchParams(window.location.search);
  const authError = getUrlAuthError();

  if (authError) {
    window.LendKaro?.showToast('Verification link expired or invalid. Please try again.', 'error');
    window.history.replaceState({}, document.title, window.location.pathname);
    return profile;
  }

  if (urlParams.get('verify_email') === '1') {
    if (!profile.email_verified) {
      const { error } = await supabaseClient
        .from('profiles')
        .update({ email_verified: true })
        .eq('id', session.user.id);

      if (error) {
        console.error('Failed to mark email verified:', error);
        window.LendKaro?.showToast('Could not save email verification status', 'error');
      } else {
        profile.email_verified = true;
        window.LendKaro?.showToast('Email verified successfully!');

        // Background bell notification
        window.LendKaro?.createNotification({
          category: 'important',
          source: 'Security',
          icon_type: 'mint',
          message: 'Your email address has been verified successfully',
          sub_text: profile.email,
          link_url: 'profile.html'
        });
      }
    }


    window.history.replaceState({}, document.title, window.location.pathname);
  }

  return profile;
}

// Load Profile from Supabase
async function loadUserProfile() {
  const { data: { session } } = await supabaseClient.auth.getSession();

  if (!session || !session.user) {
    window.location.href = 'login.html';
    return;
  }

  const { data: profile, error } = await supabaseClient
    .from('profiles')
    .select('id, full_name, email, dob, role, wallet_address, gov_id_path, email_verified,loan_purpose')
    .eq('id', session.user.id)
    .single();

  if (error) {
    console.error('Profile fetch failed:', error);
    return;
  }

  const finalProfile = await handleEmailVerificationReturn(session, profile);

  currentProfile = finalProfile;
  localStorage.setItem(CACHE_KEY, JSON.stringify(finalProfile));
  renderProfile(finalProfile);
}

// 0ms Instant Paint (cache se, bina network wait kiye)
try {
  const cachedProfile = JSON.parse(localStorage.getItem(CACHE_KEY));
  if (cachedProfile) {
    currentProfile = cachedProfile;
    renderProfile(cachedProfile);
  }
} catch (e) {
  localStorage.removeItem(CACHE_KEY);
}

document.addEventListener('DOMContentLoaded', loadUserProfile);

// Verify Email Button (Magic Link Flow)
const verifyEmailBtn = document.getElementById('verifyEmailBtn');

if (verifyEmailBtn) {
  verifyEmailBtn.addEventListener('click', async function () {
    if (!currentProfile || !currentProfile.email || currentProfile.email_verified) return;

    const redirectUrl = `${window.location.origin}${window.location.pathname}?verify_email=1`;

    verifyEmailBtn.disabled = true;
    verifyEmailBtn.textContent = 'Sending link...';

    try {
      const { error } = await supabaseClient.auth.signInWithOtp({
        email: currentProfile.email,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: redirectUrl
        }
      });

      if (error) throw error;

      verifyEmailBtn.textContent = 'Verification Link Sent';
      window.LendKaro?.showToast('Verification link sent! Check your inbox or spam folder.');
    } catch (err) {
      console.error('Verify email error:', err);
      const msg = String(err.message || '').toLowerCase();
      const friendlyMsg = msg.includes('rate limit')
        ? 'Email limit reached (2/hr on free tier). Please wait a bit and retry.'
        : (window.LendKaro?.friendlyError(err, 'Could not send verification email.') || 'Could not send verification email.');

      window.LendKaro?.showToast(friendlyMsg, 'error');
      verifyEmailBtn.disabled = false;
      verifyEmailBtn.textContent = 'Verify Email';
    }
  });
}

// Copy Wallet Address
const copyWalletBtn = document.getElementById('copyWalletBtn');

if (copyWalletBtn) {
  copyWalletBtn.addEventListener('click', async function () {
    const addrToCopy = activeWallet?.address || currentProfile?.wallet_address;
    if (!addrToCopy) {
      window.LendKaro?.showToast('No wallet connected yet', 'warn');
      return;
    }

    try {
      await navigator.clipboard.writeText(addrToCopy);
      copyWalletBtn.textContent = 'Copied!';
      window.LendKaro?.showToast('Wallet address copied');

      setTimeout(function () {
        copyWalletBtn.textContent = 'Copy';
      }, 1500);
    } catch (err) {
      console.error('Copy failed:', err);
      window.LendKaro?.showToast('Failed to copy address', 'error');
    }
  });
}

// Connect / Disconnect Wallet Button
const walletActionBtn = document.getElementById('walletActionBtn');

if (walletActionBtn) {
  walletActionBtn.addEventListener('click', async function () {
    walletActionBtn.disabled = true;
    try {
      if (activeWallet?.address) {
        await window.LendKaro?.disconnectWallet?.();
      } else {
        await window.LendKaro?.connectMyWallet?.();
      }
    } finally {
      walletActionBtn.disabled = false;
    }
  });
}

// Live Role Switch (Supabase)
const switchRoleBtn = document.getElementById('switchRoleBtn');

if (switchRoleBtn) {
  switchRoleBtn.addEventListener('click', async function () {
    if (!currentProfile) return;

    const currentRole = String(currentProfile.role || 'borrower').toLowerCase();
    const newRole = currentRole === 'lender' ? 'borrower' : 'lender';
    switchRoleBtn.disabled = true;

    try {
      const { error } = await supabaseClient
        .from('profiles')
        .update({ role: newRole })
        .eq('id', currentProfile.id);

      if (error) throw error;

      currentProfile.role = newRole;
      localStorage.setItem(CACHE_KEY, JSON.stringify(currentProfile));
      updateRoleUI(newRole);

      const label = newRole === 'lender' ? 'Lender' : 'Borrower';
      window.LendKaro?.showToast('Switched role to ' + label);
    } catch (err) {
      console.error('Role switch failed:', err);
      window.LendKaro?.showToast(
        window.LendKaro?.friendlyError(err, 'Could not switch role.') || 'Could not switch role.',
        'error'
      );
    } finally {
      switchRoleBtn.disabled = false;
    }
  });
}

//  Edit Profile Modal & Update
const editProfileBtn = document.getElementById('editProfileBtn');
const editProfileModal = document.getElementById('editProfileModal');
const closeEditModalBtn = document.getElementById('closeEditModalBtn');
const cancelEditModalBtn = document.getElementById('cancelEditModalBtn');
const editProfileForm = document.getElementById('editProfileForm');
const editFullNameInput = document.getElementById('editFullName');
const editDobInput = document.getElementById('editDob');
const editLoanPurposeInput = document.getElementById('editLoanPurpose');
const editProfileError = document.getElementById('editProfileError');
const saveProfileBtn = document.getElementById('saveProfileBtn');

function applyDobLimits(dobEl) {
  if (!dobEl) return;
  const today = new Date();
  const maxDate = new Date(today.getFullYear() - 18, today.getMonth(), today.getDate());
  const yyyy = maxDate.getFullYear();
  const mm = String(maxDate.getMonth() + 1).padStart(2, '0');
  const dd = String(maxDate.getDate()).padStart(2, '0');

  dobEl.min = '1900-01-01';
  dobEl.max = `${yyyy}-${mm}-${dd}`;
}

function validateDob(dobStr) {
  if (!dobStr) return 'Please select your date of birth.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dobStr)) {
    return 'Please enter a valid 4-digit year for Date of Birth.';
  }

  const [year, month, day] = dobStr.split('-').map(Number);
  const dob = new Date(year, month - 1, day);

  if (dob.getFullYear() !== year || dob.getMonth() !== month - 1 || dob.getDate() !== day) {
    return 'Please enter a valid calendar date.';
  }

  const today = new Date();
  if (dob > today) return 'Date of Birth cannot be in the future.';

  let age = today.getFullYear() - year;
  const monthDiff = today.getMonth() - (month - 1);
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < day)) {
    age--;
  }

  if (year < 1900 || age > 120) return 'Please enter a realistic Date of Birth.';
  if (age < 18) return 'You must be at least 18 years old to use LendKaro.';

  return null;
}

applyDobLimits(editDobInput);
function openEditModal() {
  if (!currentProfile) return;
  editProfileError.textContent = '';
  editFullNameInput.value = currentProfile.full_name || '';
  editDobInput.value = currentProfile.dob || '';
  if (editLoanPurposeInput) editLoanPurposeInput.value = currentProfile.loan_purpose || '';
  editProfileModal.hidden = false;
  editFullNameInput.focus();
}

function closeEditModal() {
  editProfileModal.hidden = true;
  editProfileError.textContent = '';
}

if (editProfileBtn) editProfileBtn.addEventListener('click', openEditModal);
if (closeEditModalBtn) closeEditModalBtn.addEventListener('click', closeEditModal);
if (cancelEditModalBtn) cancelEditModalBtn.addEventListener('click', closeEditModal);

if (editProfileModal) {
  editProfileModal.addEventListener('click', function (e) {
    if (e.target === editProfileModal) closeEditModal();
  });
}

if (editProfileForm) {
  editProfileForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!currentProfile) return;

    const updatedName = editFullNameInput.value.trim();
    const updatedDob = editDobInput.value;
    const updatedPurpose = editLoanPurposeInput ? editLoanPurposeInput.value.trim() : '';

    if (!updatedName || updatedName.length < 2) {
      editProfileError.textContent = 'Please enter a valid full name (at least 2 characters).';
      return;
    }
    if (updatedName.includes('@') || !/^[a-zA-Z\s.'-]{2,60}$/.test(updatedName)) {
      editProfileError.textContent = 'Full name should only contain letters and spaces.';
      return;
    }

    const dobErr = validateDob(updatedDob);
    if (dobErr) {
      editProfileError.textContent = dobErr;
      return;
    }

    if (
      updatedName === currentProfile.full_name &&
      updatedDob === (currentProfile.dob || '') &&
      updatedPurpose === (currentProfile.loan_purpose || '')
    ) {
      closeEditModal();
      return;
    }

    saveProfileBtn.disabled = true;
    saveProfileBtn.textContent = 'Saving...';
    editProfileError.textContent = '';

    try {
      const { error } = await supabaseClient
        .from('profiles')
        .update({
          full_name: updatedName,
          dob: updatedDob,
          loan_purpose: updatedPurpose || null // <-- Yeh DB mein save karega
        })
        .eq('id', currentProfile.id);

      if (error) throw error;

      currentProfile.full_name = updatedName;
      currentProfile.dob = updatedDob;
      currentProfile.loan_purpose = updatedPurpose || null; // <-- Yeh local cache update karega
      localStorage.setItem(CACHE_KEY, JSON.stringify(currentProfile));

      renderProfile(currentProfile);
      closeEditModal();
      window.LendKaro?.showToast('Profile details updated');
    } catch (err) {
      console.error('Profile update failed:', err);
      editProfileError.textContent =
        window.LendKaro?.friendlyError(err, 'Could not update profile.') ||
        'Could not update profile.';
    } finally {
      saveProfileBtn.disabled = false;
      saveProfileBtn.textContent = 'Save Changes';
    }
  });
}

//  Change Password Modal & Update
const changePasswordBtn = document.getElementById('changePasswordBtn');
const changePasswordModal = document.getElementById('changePasswordModal');
const closePasswordModalBtn = document.getElementById('closePasswordModalBtn');
const cancelPasswordModalBtn = document.getElementById('cancelPasswordModalBtn');
const changePasswordForm = document.getElementById('changePasswordForm');
const newPasswordInput = document.getElementById('newPasswordInput');
const confirmPasswordInput = document.getElementById('confirmPasswordInput');
const changePasswordError = document.getElementById('changePasswordError');
const savePasswordBtn = document.getElementById('savePasswordBtn');

function openPasswordModal() {
  if (!currentProfile) return;
  changePasswordForm.reset();
  changePasswordError.textContent = '';
  changePasswordModal.hidden = false;
  newPasswordInput.focus();
}

function closePasswordModal() {
  changePasswordModal.hidden = true;
  changePasswordForm.reset();
  changePasswordError.textContent = '';
}

if (changePasswordBtn) changePasswordBtn.addEventListener('click', openPasswordModal);
if (closePasswordModalBtn) closePasswordModalBtn.addEventListener('click', closePasswordModal);
if (cancelPasswordModalBtn) cancelPasswordModalBtn.addEventListener('click', closePasswordModal);

if (changePasswordModal) {
  changePasswordModal.addEventListener('click', function (e) {
    if (e.target === changePasswordModal) closePasswordModal();
  });
}

if (changePasswordForm) {
  changePasswordForm.addEventListener('submit', async function (e) {
    e.preventDefault();

    const newPassword = newPasswordInput.value;
    const confirmPassword = confirmPasswordInput.value;

    if (newPassword.length < 8) {
      changePasswordError.textContent = 'Password must be at least 8 characters long.';
      return;
    }

    if (newPassword !== confirmPassword) {
      changePasswordError.textContent = 'Both passwords do not match.';
      return;
    }

    savePasswordBtn.disabled = true;
    savePasswordBtn.textContent = 'Updating...';
    changePasswordError.textContent = '';

    try {
      const { error } = await supabaseClient.auth.updateUser({
        password: newPassword
      });

      if (error) throw error;

      closePasswordModal();
      window.LendKaro?.showToast('Password updated successfully');
    } catch (err) {
      console.error('Password update failed:', err);
      changePasswordError.textContent = window.LendKaro?.friendlyError(err, 'Could not update password') || 'Could not update password';
    } finally {
      savePasswordBtn.disabled = false;
      savePasswordBtn.textContent = 'Update Password';
    }
  });
}
// Live Web3 Sync (Sepolia)
function sameAddr(a, b) {
  return Boolean(a && b && a.toLowerCase() === b.toLowerCase());
}

function fmtEth(val, decimals = 4) {
  return Number(val || 0).toFixed(decimals);
}

function formatDueDate(dueSec) {
  if (!dueSec) return '—';
  return new Date(dueSec * 1000).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

function paintProfileWalletBox(walletData) {
  const shortEl = document.getElementById('profileWalletShort');
  const copyBtn = document.getElementById('copyWalletBtn');
  const walletActionBtn = document.getElementById('walletActionBtn');
  const walletDot = shortEl?.previousElementSibling;
  const addr = walletData?.address || null;

  if (shortEl) shortEl.textContent = shortenAddress(addr);
  if (copyBtn) copyBtn.style.display = addr ? 'inline-flex' : 'none';
  if (walletDot) walletDot.style.backgroundColor = addr ? '#00D09C' : '#94A3B8';

  if (walletActionBtn) {
    walletActionBtn.textContent = addr ? 'Disconnect Wallet' : 'Connect Wallet';
    walletActionBtn.classList.toggle('is-disconnect', Boolean(addr));
  }
}

function paintTrustScore(repaid, defaulted, isConnected) {
  const score = isConnected ? Math.min(100, Math.max(0, 80 + repaid * 5 - defaulted * 15)) : 0;
  const valEl = document.querySelector('.trust-val');
  const trackEl = document.querySelector('.trust-bar-track');
  const fillEl = document.querySelector('.trust-bar-fill');
  const hintEl = document.querySelector('.trust-hint');

  if (valEl) valEl.textContent = isConnected ? `${score} / 100` : '— / 100';
  if (trackEl) trackEl.setAttribute('aria-valuenow', String(score));
  if (fillEl) fillEl.style.width = `${score}%`;
  if (hintEl) {
    hintEl.textContent = isConnected
      ? `On-chain record: ${repaid} repaid, ${defaulted} defaulted on Sepolia`
      : 'Connect your wallet to sync your on-chain Trust Score';
  }
}

function paintWalletAndDues(walletData, loans) {
  const cards = document.querySelectorAll('.summary-row .stat-card');
  const balanceCard = cards[0];
  const dueCard = cards[1];
  const myAddr = walletData?.address || null;

  const myBorrowerLoans = myAddr
    ? loans.filter((l) => sameAddr(l.borrower, myAddr))
    : [];
  const activeBorrowed = myBorrowerLoans.filter((l) => l.status === 'Funded');
  const lockedCollateral = myBorrowerLoans
    .filter((l) => l.status === 'Open' || l.status === 'Funded')
    .reduce((sum, l) => sum + Number(l.collateralEth), 0);

  // Card 1: Wallet Balance & Locked Collateral
  if (balanceCard) {
    const big = balanceCard.querySelector('.stat-big');
    const footSpan = balanceCard.querySelector('.stat-foot span');
    if (big) big.textContent = myAddr ? `${walletData.balanceEth} ETH` : '0.0000 ETH';
    if (footSpan) {
      footSpan.innerHTML = `Locked Collateral: <strong>${fmtEth(lockedCollateral)} ETH</strong>`;
    }
  }

  // Card 2: Next Repayment Due
  nextDueLoan = [...activeBorrowed].sort((a, b) => a.dueDate - b.dueDate)[0] || null;

  if (dueCard) {
    const pill = dueCard.querySelector('.stat-top .status-pill');
    const big = dueCard.querySelector('.stat-big');
    const footSpan = dueCard.querySelector('.stat-foot span');
    const repayBtn = document.getElementById('repayNowBtn');

    if (nextDueLoan) {
      const daysLeft = Math.ceil((nextDueLoan.dueDate * 1000 - Date.now()) / 86400000);
      if (pill) {
        pill.textContent = nextDueLoan.isDefaultable ? 'Overdue' : `Due in ${Math.max(0, daysLeft)}d`;
        pill.className = `status-pill ${nextDueLoan.isDefaultable ? 'amber' : 'mint'}`;
      }
      if (big) big.textContent = `${fmtEth(nextDueLoan.remainingEth)} ETH`;
      if (footSpan) {
        footSpan.innerHTML = `Loan <strong>#LK-${nextDueLoan.id}</strong> • ${formatDueDate(nextDueLoan.dueDate)}`;
      }
      if (repayBtn) {
        repayBtn.style.display = 'inline-flex';
        repayBtn.disabled = false;
        repayBtn.textContent = 'Repay Now';
      }
    } else {
      if (pill) {
        pill.textContent = myAddr ? 'All Clear' : 'Wallet disconnected';
        pill.className = 'status-pill gray';
      }
      if (big) big.textContent = '0.0000 ETH';
      if (footSpan) {
        footSpan.innerHTML = myAddr ? 'No active repayments due' : 'Connect wallet to check dues';
      }
      if (repayBtn) repayBtn.style.display = 'none';
    }
  }

  // Table: Offers Availed (User's Borrower Loans)
  const tbody = document.querySelector('.offers-table tbody');
  if (tbody) {
    if (!myAddr) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:#64748B;">Connect your wallet to view your on-chain loans.</td></tr>`;
    } else if (myBorrowerLoans.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:#64748B;">No loans availed yet. Browse the Marketplace to request one.</td></tr>`;
    } else {
      tbody.innerHTML = [...myBorrowerLoans]
        .reverse()
        .map((l) => {
          const pillCls =
            l.status === 'Funded' ? 'mint' : l.status === 'Open' ? 'amber' : 'gray';
          const lenderText =
            l.lender === '0x0000000000000000000000000000000000000000'
              ? 'Waiting...'
              : shortenAddress(l.lender);

          return `
            <tr>
              <td class="offer-id">#LK-${l.id}</td>
              <td>${lenderText}</td>
              <td class="offer-amt">${fmtEth(l.amtEth)} ETH</td>
              <td>${l.interestPercent}% / ${l.durationDays}D</td>
              <td><span class="status-pill ${pillCls}">${l.status}</span></td>
            </tr>
          `;
        })
        .join('');
    }
  }
}

async function syncProfileBlockchain(walletData) {
  activeWallet = walletData || null;
  paintProfileWalletBox(activeWallet);

  if (!activeWallet?.address) {
    paintTrustScore(0, 0, false);
    paintWalletAndDues(null, []);
    return;
  }

  try {
    const [loans, rep] = await Promise.all([
      fetchAllLoans(),
      getUserReputation(activeWallet.address)
    ]);

    paintTrustScore(rep.repaid, rep.defaulted, true);
    paintWalletAndDues(activeWallet, loans);
  } catch (err) {
    console.error('Profile Web3 sync failed:', err);
    window.LendKaro?.showToast(getReadableError(err), 'error');
  }
}

// Repay Now Button Handler
const repayNowBtn = document.getElementById('repayNowBtn');
repayNowBtn?.addEventListener('click', async () => {
  if (!nextDueLoan) return;

  const input = prompt(
    `Enter ETH amount to repay for Loan #LK-${nextDueLoan.id} (Remaining: ${nextDueLoan.remainingEth} ETH):`,
    nextDueLoan.remainingEth
  );
  if (input === null) return;

  const paymentEth = input.trim();
  if (!paymentEth || Number(paymentEth) <= 0 || Number.isNaN(Number(paymentEth))) {
    window.LendKaro?.showToast('Please enter a valid ETH amount', 'warn');
    return;
  }

  repayNowBtn.disabled = true;
  repayNowBtn.textContent = 'Processing...';

  try {
    await repayLoanOnChain(nextDueLoan.id, paymentEth);
    window.LendKaro?.showToast(`Repayment confirmed for Loan #LK-${nextDueLoan.id}!`);
    await syncProfileBlockchain(activeWallet);
  } catch (err) {
    console.error('Profile repay failed:', err);
    window.LendKaro?.showToast(getReadableError(err), 'error');
    repayNowBtn.disabled = false;
    repayNowBtn.textContent = 'Repay Now';
  }
});

window.addEventListener('lendkaro:walletChanged', (e) => {
  syncProfileBlockchain(e.detail);
});

if (window.LendKaro?.wallet) {
  syncProfileBlockchain(window.LendKaro.wallet);
} 