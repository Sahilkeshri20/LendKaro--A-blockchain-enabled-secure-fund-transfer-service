const loginForm = document.getElementById('loginForm');
const loginEmail = document.getElementById('loginEmail');
const loginPassword = document.getElementById('loginPassword');
const loginBtn = document.getElementById('loginBtn');
const loginError = document.getElementById('loginError');

const CACHE_KEY = 'lendkaro_user_cache';
if (new URLSearchParams(window.location.search).get('expired') === '1') {
  window.LendKaro?.showToast('Session expired due to inactivity. Please log in again.', 'warn');
  window.history.replaceState({}, document.title, window.location.pathname);
}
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

// Auto-Redirect if already logged in
async function checkExistingSession() {
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (session && session.user) {
    localStorage.setItem('lendkaro_last_active', String(Date.now()));
    window.location.href = 'dashboard.html';
  }
}

checkExistingSession();

// Form Submit -> Supabase Auth -> Fetch Saved Profile Role -> Dashboard
loginForm.addEventListener('submit', async function (e) {
  e.preventDefault();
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

    const { data: profile } = await supabaseClient
      .from('profiles')
      .select('id, full_name, email, dob, role, wallet_address, gov_id_path')
      .eq('id', authData.user.id)
      .single();

    if (profile) {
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
    showError(err.message || 'Invalid email or password.');

    loginBtn.disabled = false;
    loginBtn.textContent = originalBtnText;
  }
});