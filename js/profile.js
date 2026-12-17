let currentProfile = null;
const CACHE_KEY = 'lendkaro_user_cache';
//  Formatting Helpers
function getInitials(name) {
  if (!name) return 'LK';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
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

//  UI & Navbar data update
function updateRoleUI(role) {
  const isLender = role === 'lender';
  const roleLabel = isLender ? 'Lender' : 'Borrower';

  document.getElementById('profileRoleBadge').textContent = `Verified ${roleLabel}`;
  document.getElementById('detailRole').textContent = roleLabel;
  document.getElementById('switchRoleBtn').textContent = isLender
    ? 'Switch to Borrower'
    : 'Switch to Lender';

  if (window.LendKaro) {
    window.LendKaro.setRole(role);
  }
}

function renderProfile(profile) {
  const initials = getInitials(profile.full_name);
  const shortWallet = shortenAddress(profile.wallet_address);

  // Left Identity Card
  document.getElementById('profileAvatarInitials').textContent = initials;
  document.getElementById('profileDisplayName').textContent = profile.full_name;
  document.getElementById('profileWalletShort').textContent = shortWallet;
  const hasWallet = Boolean(profile.wallet_address);
  const copyBtn = document.getElementById('copyWalletBtn');
  const walletDot = document.getElementById('profileWalletShort').previousElementSibling;

  if (copyBtn) {
    copyBtn.style.display = hasWallet ? 'inline-flex' : 'none';
  }
  if (walletDot) {
    walletDot.style.backgroundColor = hasWallet ? '#00D09C' : '#94A3B8';
  }
  // Account Verification Card
  document.getElementById('verifyEmailText').textContent = profile.email;
  document.getElementById('verifyKycFile').textContent = extractFileName(profile.gov_id_path);

  // Personal Details Card
  document.getElementById('detailFullName').textContent = profile.full_name;
  document.getElementById('detailEmail').textContent = profile.email;
  document.getElementById('detailDob').textContent = formatDob(profile.dob);

  // Navbar Sync
  const navWallet = document.getElementById('navWalletAddress');
  if (navWallet) navWallet.textContent = shortWallet;

  const profileBtn = document.getElementById('profileBtn');
  if (profileBtn) {
    profileBtn.textContent = initials;
    profileBtn.title = profile.full_name;
  }

  const ddName = document.querySelector('.profile-dd-name');
  if (ddName) ddName.textContent = profile.full_name;

  const ddEmail = document.querySelector('.profile-dd-email');
  if (ddEmail) ddEmail.textContent = profile.email;

  // Role badges & switch button sync
  updateRoleUI(profile.role || 'borrower');
}
async function loadUserProfile() {
  //  Active session check (Auth Guard)
  const { data: { session } } = await supabaseClient.auth.getSession();

  if (!session || !session.user) {
    window.location.href = 'login.html';
    return;
  }

  //  fetch data from supabase
  const { data: profile, error } = await supabaseClient
    .from('profiles')
    .select('id, full_name, email, dob, role, wallet_address, gov_id_path')
    .eq('id', session.user.id)
    .single();

  if (error) {
    console.error('Profile fetch failed:', error);
    return;
  }

  currentProfile = profile;
  localStorage.setItem(CACHE_KEY, JSON.stringify(profile));
  renderProfile(profile);
  console.log('Loaded Profile:', currentProfile);
  renderProfile(profile);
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
// 0ms Instant Paint 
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

//  Copy Wallet Address
const copyWalletBtn = document.getElementById('copyWalletBtn');

if (copyWalletBtn) {
  copyWalletBtn.addEventListener('click', async function () {
    if (!currentProfile || !currentProfile.wallet_address) {
      window.LendKaro?.showToast('No wallet connected yet', 'warn');
      return;
    }

    try {
      await navigator.clipboard.writeText(currentProfile.wallet_address);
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

//  Live Role Switch (Supabase)
const switchRoleBtn = document.getElementById('switchRoleBtn');

if (switchRoleBtn) {
  switchRoleBtn.addEventListener('click', async function () {
    if (!currentProfile) return;

    const newRole = currentProfile.role === 'lender' ? 'borrower' : 'lender';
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
      window.LendKaro?.showToast('Could not switch role: ' + err.message, 'error');
    } finally {
      switchRoleBtn.disabled = false;
    }
  });
}

// =========================================
// Section 4A: Edit Profile Modal & Update
// =========================================
const editProfileBtn = document.getElementById('editProfileBtn');
const editProfileModal = document.getElementById('editProfileModal');
const closeEditModalBtn = document.getElementById('closeEditModalBtn');
const cancelEditModalBtn = document.getElementById('cancelEditModalBtn');
const editProfileForm = document.getElementById('editProfileForm');
const editFullNameInput = document.getElementById('editFullName');
const editDobInput = document.getElementById('editDob');
const editProfileError = document.getElementById('editProfileError');
const saveProfileBtn = document.getElementById('saveProfileBtn');

function openEditModal() {
  if (!currentProfile) return;
  editProfileError.textContent = '';
  editFullNameInput.value = currentProfile.full_name || '';
  editDobInput.value = currentProfile.dob || '';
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

    // 1. Validation
    if (updatedName.length < 2) {
      editProfileError.textContent = 'Please enter a valid full name (at least 2 characters).';
      return;
    }
    if (!updatedDob) {
      editProfileError.textContent = 'Please select your date of birth.';
      return;
    }

    // 2. Agar kuch change hi nahi hua toh extra DB call bachao
    if (updatedName === currentProfile.full_name && updatedDob === (currentProfile.dob || '')) {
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
          dob: updatedDob
        })
        .eq('id', currentProfile.id);

      if (error) throw error;

      // 3. Local state + cache + poora UI (cards + navbar) update karo
      currentProfile.full_name = updatedName;
      currentProfile.dob = updatedDob;
      localStorage.setItem(CACHE_KEY, JSON.stringify(currentProfile));

      renderProfile(currentProfile);
      closeEditModal();
      window.LendKaro?.showToast('Profile details updated');
    } catch (err) {
      console.error('Profile update failed:', err);
      editProfileError.textContent = err.message || 'Could not update profile.';
    } finally {
      saveProfileBtn.disabled = false;
      saveProfileBtn.textContent = 'Save Changes';
    }
  });
}

// =========================================
// Section 4B: Change Password Modal & Update
// =========================================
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

    // 1. Validation checks
    if (newPassword.length < 8) {
      changePasswordError.textContent = 'Password must be at least 6 characters long.';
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
      // 2. Supabase Auth mein logged-in user ka password update karo
      const { error } = await supabaseClient.auth.updateUser({
        password: newPassword
      });

      if (error) throw error;

      closePasswordModal();
      window.LendKaro?.showToast('Password updated successfully');
    } catch (err) {
      console.error('Password update failed:', err);
      changePasswordError.textContent = err.message || 'Could not update password.';
    } finally {
      savePasswordBtn.disabled = false;
      savePasswordBtn.textContent = 'Update Password';
    }
  });
}