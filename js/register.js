//  Role Switcher (Borrower / Lender)

let selectedRole = 'borrower';

const roleButtons = document.querySelectorAll('#step1 .role-btn');

roleButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
        roleButtons.forEach(function (b) {
            b.classList.remove('active');
        });

        btn.classList.add('active');

        selectedRole = btn.dataset.role;

        console.log('Selected Role:', selectedRole);
    });
});

//  Step Switcher (goToStep function)

const stepPanels = document.querySelectorAll('.step-panel');
const stepItems = document.querySelectorAll('.step-item');

function goToStep(stepNum) {
  // PART 1: Form Panels switch 
  stepPanels.forEach(function (panel) {
    panel.classList.add('hidden');
  });

  const targetPanel = document.getElementById('step' + stepNum);
  targetPanel.classList.remove('hidden');

  // PART 2: Progress Bar update 
  stepItems.forEach(function (item) {
    const itemStep = Number(item.dataset.step);

    item.classList.remove('active', 'completed');

    if (itemStep === stepNum) {
      item.classList.add('active');
    } else if (itemStep < stepNum) {
      item.classList.add('completed');
    }
  });
}

//  Validation & Next/Back Buttons

const toStep2Btn = document.getElementById('toStep2Btn');
const backToStep1Btn = document.getElementById('backToStep1Btn');

toStep2Btn.addEventListener('click', function () {
  const fullName = document.getElementById('fullName').value.trim();
  const email = document.getElementById('regEmail').value.trim();
  const dob = document.getElementById('dob').value;
  const password = document.getElementById('regPassword').value;

  // empty field check
  if (!fullName || !email || !dob || !password) {
    alert('Please fill in all Personal Details first.');
    return;
  }

  // check for password
  if (password.length < 8) {
    alert('Password must be at least 8 characters long.');
    return;
  }

  
  goToStep(2);
});

backToStep1Btn.addEventListener('click', function () {
  goToStep(1);
});

//  Gov ID Upload, MetaMask & Step 3 Preview

let selectedFile = null;
let connectedWallet = null;

// --- PART A: Government ID File Picker ---
const govIdInput = document.getElementById('govIdInput');
const fileNameDisplay = document.getElementById('fileNameDisplay');

govIdInput.addEventListener('change', function (e) {
  const file = e.target.files[0];

  if (!file) {
    selectedFile = null;
    return;
  }

  // 5 MB size limit check (5 * 1024 * 1024 bytes)
  const maxSize = 5 * 1024 * 1024;
  if (file.size > maxSize) {
    alert('File size must be less than 5 MB.');
    govIdInput.value = '';
    selectedFile = null;
    if (fileNameDisplay) fileNameDisplay.textContent = 'No file chosen';
    return;
  }

  selectedFile = file;
  if (fileNameDisplay) {
    fileNameDisplay.textContent = file.name;
  }
});

// --- PART B: MetaMask Wallet Connect ---
const connectWalletBtn = document.getElementById('connectWalletBtn');
const walletStatus = document.getElementById('walletStatus');

if (connectWalletBtn) {
  connectWalletBtn.addEventListener('click', async function () {
    if (!window.ethereum) {
      alert('MetaMask extension not found. Please install MetaMask first.');
      return;
    }

    try {
      const accounts = await window.ethereum.request({
        method: 'eth_requestAccounts'
      });

      connectedWallet = accounts[0];

      // shorthand address on UI
      const shortAddr = connectedWallet.slice(0, 6) + '...' + connectedWallet.slice(-4);
      connectWalletBtn.textContent = 'Wallet Connected';
      if (walletStatus) {
        walletStatus.textContent = shortAddr;
      }
    } catch (err) {
      console.error('MetaMask connection rejected:', err);
      alert('Wallet connection cancelled or failed.');
    }
  });
}

// --- PART C: Step 2 -> Step 3 & Preview Fill ---
const toStep3Btn = document.getElementById('toStep3Btn');
const backToStep2Btn = document.getElementById('backToStep2Btn');

toStep3Btn.addEventListener('click', function () {
  // chech empty field
  if (!selectedFile) {
    alert('Please upload your Government ID first.');
    return;
  }

  // Step 1 ke latest values uthao (agar user Back jaakar edit kare toh bhi updated rahenge)
  const fullName = document.getElementById('fullName').value.trim();
  const email = document.getElementById('regEmail').value.trim();
  const dob = document.getElementById('dob').value;

  // Step 3 ke Preview box mein data bharo
  document.getElementById('previewRole').textContent =
    selectedRole.charAt(0).toUpperCase() + selectedRole.slice(1);
  document.getElementById('previewName').textContent = fullName;
  document.getElementById('previewEmail').textContent = email;
  document.getElementById('previewDob').textContent = dob;
  document.getElementById('previewDoc').textContent = selectedFile.name;
  document.getElementById('previewWallet').textContent =
    connectedWallet ? connectedWallet : 'Not Connected';

  goToStep(3);
});

backToStep2Btn.addEventListener('click', function () {
  goToStep(2);
});

// Task 5: Final Submit (Auth + KYC Upload + Profile Save)

const registerForm = document.getElementById('registerForm');
const createAccountBtn = document.getElementById('createAccountBtn');

registerForm.addEventListener('submit', async function (e) {
  // stop page reload
  e.preventDefault();

  // Safety check
  const fullName = document.getElementById('fullName').value.trim();
  const email = document.getElementById('regEmail').value.trim();
  const dob = document.getElementById('dob').value;
  const password = document.getElementById('regPassword').value;

  if (!fullName || !email || !dob || !password || !selectedFile) {
    alert('Please complete all previous steps before creating your account.');
    return;
  }

  // stop multiple creating account request
  const originalBtnText = createAccountBtn.textContent;
  createAccountBtn.disabled = true;
  createAccountBtn.textContent = 'Creating Account...';

  try {
    //check email
    const { data: authData, error: authError } = await supabaseClient.auth.signUp({
      email: email,
      password: password
    });

    if (authError) throw authError;

    const userId = authData.user.id;
//check kyc file
    const cleanFileName = selectedFile.name.replace(/\s+/g, '_');
    const filePath = `${userId}/${Date.now()}_${cleanFileName}`;

    const { error: uploadError } = await supabaseClient.storage
      .from('kyc-docs')
      .upload(filePath, selectedFile);

    if (uploadError) throw uploadError;

    // update profile
    const { error: profileError } = await supabaseClient
      .from('profiles')
      .insert([
        {
          id: userId,
          full_name: fullName,
          email: email,
          dob: dob,
          role: selectedRole,
          wallet_address: connectedWallet,
          gov_id_path: filePath
        }
      ]);

    if (profileError) throw profileError;

    // Succes redirect
    alert('Account created successfully! Please log in.');
    window.location.href = 'login.html';

  } catch (err) {
    console.error('Registration failed:', err);
    alert('Registration failed: ' + err.message);

    // If error button reactive
    createAccountBtn.disabled = false;
    createAccountBtn.textContent = originalBtnText;
  }
});