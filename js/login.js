// Task 1: DOM Elements & Inline Error Helper
const loginForm = document.getElementById('loginForm');
const loginEmail = document.getElementById('loginEmail');
const loginPassword = document.getElementById('loginPassword');
const loginBtn = document.getElementById('loginBtn');
const loginError = document.getElementById('loginError');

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

// Task 2: Auto-Redirect 
async function checkExistingSession() {
  const { data: { session } } = await supabaseClient.auth.getSession();

  if (session && session.user) {
    window.location.href = 'dashboard.html';
  }
}

checkExistingSession();

// Task 3: Form Submit -> Supabase Auth -> Dashboard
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
    const { error: authError } = await supabaseClient.auth.signInWithPassword({
      email: email,
      password: password
    });

    if (authError) throw authError;

    // dashboard redirect
    window.location.href = 'dashboard.html';

  } catch (err) {
    console.error('Login failed:', err);
    showError(err.message || 'Invalid email or password.');

    loginBtn.disabled = false;
    loginBtn.textContent = originalBtnText;
  }
});