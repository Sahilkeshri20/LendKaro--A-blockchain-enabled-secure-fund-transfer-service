// Task 1: DOM Elements & Inline Error Helper
const loginForm = document.getElementById('loginForm');
const loginEmail = document.getElementById('loginEmail');
const loginPassword = document.getElementById('loginPassword');
const loginBtn = document.getElementById('loginBtn');
const loginError = document.getElementById('loginError');

// Role Switcher (Borrower / Lender)
let selectedRole = 'borrower';
const roleButtons = document.querySelectorAll('.role-btn');

roleButtons.forEach(function (btn) {
  btn.addEventListener('click', function () {
    roleButtons.forEach((b) => {
      b.classList.remove('active');
      b.setAttribute('aria-selected', 'false');
    });

    btn.classList.add('active');
    btn.setAttribute('aria-selected', 'true');
    selectedRole = btn.dataset.role;
  });
});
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

// Auto-Redirect 
async function checkExistingSession() {
  const { data: { session } } = await supabaseClient.auth.getSession();

  if (session && session.user) {
    window.location.href = 'dashboard.html';
  }
}

checkExistingSession();

//  Form Submit -> Supabase Auth -> Dashboard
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
    localStorage.setItem('lendkaro_role', selectedRole);
    window.location.href = 'dashboard.html';

  } catch (err) {
    console.error('Login failed:', err);
    showError(err.message || 'Invalid email or password.');

    loginBtn.disabled = false;
    loginBtn.textContent = originalBtnText;
  }
});