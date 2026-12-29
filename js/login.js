const loginForm = document.getElementById('loginForm');
const loginEmail = document.getElementById('loginEmail');
const loginPassword = document.getElementById('loginPassword');
const loginBtn = document.getElementById('loginBtn');
const loginError = document.getElementById('loginError');
const metamaskBtn = document.getElementById('metamaskBtn');

const CACHE_KEY = 'lendkaro_user_cache';
let preConnectedWallet = null;

function showError(msg) {
  if (loginError) {
    loginError.textContent = msg;
    loginError.classList.remove('hidden');
  } else {
    alert(msg);
  }
}

function clearError() {
  if (loginError) {
    loginError.textContent = '';
    loginError.classList.add('hidden');
  }
}

function getFriendlyLoginError(err) {
  const msg = String(err?.message || '').toLowerCase();
  if (msg.includes('invalid login credentials')) {
    return 'Incorrect email or password.';
  }
  if (msg.includes('email not confirmed')) {
    return 'Please verify your email address before logging in.';
  }
  if (msg.includes('network') || msg.includes('failed to fetch')) {
    return 'Network error. Please check your connection and try again.';
  }
  return 'Could not log in. Please check your details and try again.';
}

// Show session-expired notice inline (global.js is not loaded on login.html)
if (new URLSearchParams(window.location.search).get('expired') === '1') {
  showError('Session expired due to inactivity. Please log in again.');
  window.history.replaceState({}, document.title, window.location.pathname);
}

// Auto-Redirect if already logged in
async function checkExistingSession() {
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (session && session.user) {
    localStorage.setItem('lendkaro_last_active', String(Date.now()));
    window.location.href = 'dashboard.html';
  }
}

checkExistingSession();

// Pre-connect MetaMask Wallet
if (metamaskBtn) {
  metamaskBtn.addEventListener('click', async function () {
    clearError();

    if (!window.ethereum) {
      showError('MetaMask not detected. Install MetaMask or sign in with your email and password.');
      return;
    }

    const metamaskBtnText = document.getElementById('metamaskBtnText') || metamaskBtn; metamaskBtn.disabled = true;
    metamaskBtn.textContent = 'Connecting...';

    try {
      //  Force MetaMask account-selection popup
      await window.ethereum.request({
        method: 'wallet_requestPermissions',
        params: [{ eth_accounts: {} }]
      });

      const accounts = await window.ethereum.request({ method: 'eth_accounts' });
      if (!accounts || !accounts.length) {
        throw new Error('No account selected');
      }

      preConnectedWallet = accounts[0];

      // 2. Cryptographic signature consent
      const consentMsg = `LendKaro Wallet Consent\n\nI confirm linking this wallet (${preConnectedWallet}) to my LendKaro account.\nTimestamp: ${new Date().toISOString()}`;
      await window.ethereum.request({
        method: 'personal_sign',
        params: [consentMsg, preConnectedWallet]
      });

      const shortAddr = `${preConnectedWallet.slice(0, 6)}...${preConnectedWallet.slice(-4)}`;
      metamaskBtnText.textContent = `Wallet Connected: ${shortAddr} ✓`;
      metamaskBtn.classList.add('connected');

      // Show clear guidance to complete email/password sign-in
      if (loginError) {
        loginError.textContent = `MetaMask (${shortAddr}) connected! Sign in above to open your dashboard.`;
        loginError.style.color = '#047857';
        loginError.style.background = '#ECFDF5';
        loginError.style.borderColor = '#A7F3D0';
        loginError.classList.remove('hidden');
      }
      loginEmail?.focus();
    } catch (err) {
      console.error('MetaMask connect failed:', err);
      const msg =
        err?.code === 4001
          ? 'Wallet connection cancelled in MetaMask.'
          : 'Could not connect MetaMask. Please try again.';
      if (loginError) {
        loginError.style.color = '';
        loginError.style.background = '';
        loginError.style.borderColor = '';
      }
      showError(msg);
      metamaskBtn.textContent = originalText;
    } finally {
      metamaskBtn.disabled = false;
    }
  });
}

// Form Submit -> Supabase Auth -> Fetch Saved Profile Role -> Dashboard
loginForm.addEventListener('submit', async function (e) {
  e.preventDefault();
  if (loginError) {
    loginError.style.color = '';
    loginError.style.background = '';
    loginError.style.borderColor = '';
  }
  clearError();

  const email = loginEmail.value.trim();
  const password = loginPassword.value;

  if (!email || !password) {
    showError('Please enter both email and password.');
    return;
  }

  const originalBtnText = loginBtn.textContent;
  loginBtn.disabled = true;
  loginBtn.textContent = 'Logging in...';

  try {
    const { data: authData, error: authError } = await supabaseClient.auth.signInWithPassword({
      email: email,
      password: password
    });

    if (authError) throw authError;

    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem('lendkaro_role');
    localStorage.setItem('lendkaro_last_active', String(Date.now()));

    const { data: profile } = await supabaseClient
      .from('profiles')
      .select('id, full_name, email, role, wallet_address')
      .eq('id', authData.user.id)
      .single();

    if (profile) {
      // Agar user ne login par MetaMask connect kiya aur profile mein wallet empty tha, toh save kar do
      if (preConnectedWallet && !profile.wallet_address) {
        const { error: walletErr } = await supabaseClient
          .from('profiles')
          .update({ wallet_address: preConnectedWallet })
          .eq('id', authData.user.id);
        if (!walletErr) {
          profile.wallet_address = preConnectedWallet;
        }
      }

      const normalizedRole = String(profile.role || 'lender').toLowerCase() === 'borrower'
        ? 'borrower'
        : 'lender';
      profile.role = normalizedRole;
      localStorage.setItem(CACHE_KEY, JSON.stringify(profile));
      localStorage.setItem('lendkaro_role', normalizedRole);
    }

    window.location.href = 'dashboard.html';
  } catch (err) {
    console.error('Login failed:', err);
    showError(getFriendlyLoginError(err));

    loginBtn.disabled = false;
    loginBtn.textContent = originalBtnText;
  }
});