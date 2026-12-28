const registerError = document.getElementById('registerError');

function showError(msg) {
  registerError.textContent = msg;
  registerError.classList.remove('hidden');
  registerError.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function clearError() {
  registerError.textContent = '';
  registerError.classList.add('hidden');
}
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

  });
});
function validateStep1(fullName, email) {
  const name = String(fullName || '').trim();
  const mail = String(email || '').trim();

  if (!name || name.length < 2) {
    return 'Please enter your full name.';
  }
  if (name.includes('@')) {
    return 'Name looks like an email address. Please enter your full name here.';
  }
  if (!/^[a-zA-Z\s.'-]{2,60}$/.test(name)) {
    return 'Full name should only contain letters and spaces.';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) {
    return 'Please enter a valid email address.';
  }
  return null; // Valid
}
function applyDobLimits(dobInput) {
  if (!dobInput) return;
  const today = new Date();
  const maxDate = new Date(today.getFullYear() - 18, today.getMonth(), today.getDate());
  const yyyy = maxDate.getFullYear();
  const mm = String(maxDate.getMonth() + 1).padStart(2, '0');
  const dd = String(maxDate.getDate()).padStart(2, '0');

  dobInput.min = '1900-01-01';
  dobInput.max = `${yyyy}-${mm}-${dd}`;
}
function validateDob(dobStr) {
  if (!dobStr) {
    return 'Please enter your Date of Birth.';
  }

  // Strictly 4-digit year format (YYYY-MM-DD)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dobStr)) {
    return 'Please enter a valid 4-digit year for Date of Birth.';
  }

  const [year, month, day] = dobStr.split('-').map(Number);
  const dob = new Date(year, month - 1, day);

  // Check real calendar date (e.g., blocks 2005-02-31)
  if (
    dob.getFullYear() !== year ||
    dob.getMonth() !== month - 1 ||
    dob.getDate() !== day
  ) {
    return 'Please enter a valid calendar date.';
  }

  const today = new Date();
  if (dob > today) {
    return 'Date of Birth cannot be in the future.';
  }

  let age = today.getFullYear() - year;
  const monthDiff = today.getMonth() - (month - 1);
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < day)) {
    age--;
  }

  if (year < 1900 || age > 120) {
    return 'Please enter a realistic Date of Birth.';
  }
  if (age < 18) {
    return 'You must be at least 18 years old to register on LendKaro.';
  }

  return null; // Valid
}
const dobInput = document.getElementById('dob');
applyDobLimits(dobInput);
//  Step Switcher (goToStep function)

const stepPanels = document.querySelectorAll('.step-panel');
const stepItems = document.querySelectorAll('.step-item');

function goToStep(stepNum) {
  clearError();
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
  clearError();
  const fullName = document.getElementById('fullName').value.trim();
  const email = document.getElementById('regEmail').value.trim();
  const dob = document.getElementById('dob').value;
  const password = document.getElementById('regPassword').value;

  const step1Err = validateStep1(fullName, email);
  if (step1Err) {
    showError(step1Err);
    return;
  }

  const dobErr = validateDob(dob);
  if (dobErr) {
    showError(dobErr);
    return;
  }

  if (!password || password.length < 8) {
    showError('Password must be at least 8 characters long.');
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

// ---  Government ID File Picker + Drag & Drop ---
const govIdInput = document.getElementById('govIdInput');
const dropzone = document.getElementById('dropzone');
const uploadedFileName = document.getElementById('uploadedFileName');
const uploadStatusNote = document.getElementById('uploadStatusNote');

function resetFileSelection() {
  govIdInput.value = '';
  selectedFile = null;
  dropzone.classList.remove('has-file');
  uploadedFileName.textContent = '';
  if (uploadStatusNote) uploadStatusNote.textContent = '';
}

function handleSelectedFile(file) {
  clearError();

  if (!file) {
    resetFileSelection();
    return;
  }

  const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png'];
  if (!allowedTypes.includes(file.type)) {
    resetFileSelection();
    showError('Only PDF, JPG, or PNG files are allowed.');
    return;
  }

  const maxSize = 5 * 1024 * 1024;
  if (file.size > maxSize) {
    resetFileSelection();
    showError('File size must be less than 5 MB.');
    return;
  }

  selectedFile = file;
  dropzone.classList.add('has-file');
  uploadedFileName.textContent = 'Selected: ' + file.name;
  if (uploadStatusNote) {
    uploadStatusNote.textContent = 'Ready — will upload securely when you click Create Account';
  }
}

govIdInput.addEventListener('change', (e) => handleSelectedFile(e.target.files[0]));

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});

dropzone.addEventListener('dragleave', () => {
  dropzone.classList.remove('dragover');
});

dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  handleSelectedFile(e.dataTransfer.files[0]);
});

// --- PART B: MetaMask Wallet Connect (Optional) ---
const connectWalletBtn = document.getElementById('connectWalletBtn');

if (connectWalletBtn) {
  connectWalletBtn.addEventListener('click', async function () {
    clearError();

    if (!window.ethereum) {
      showError('MetaMask not found. You can skip this and connect later from Dashboard.');
      return;
    }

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

      const selectedWallet = accounts[0];

      //  Cryptographic signature consent
      const consentMsg = `LendKaro Wallet Consent\n\nI confirm linking this wallet (${selectedWallet}) to my LendKaro account.\nTimestamp: ${new Date().toISOString()}`;
      await window.ethereum.request({
        method: 'personal_sign',
        params: [consentMsg, selectedWallet]
      });

      connectedWallet = selectedWallet;
      const shortAddr = connectedWallet.slice(0, 6) + '...' + connectedWallet.slice(-4);
      connectWalletBtn.textContent = 'Connected: ' + shortAddr;
      connectWalletBtn.classList.add('connected');
    } catch (err) {
      console.error('MetaMask connection rejected:', err);
      showError('Wallet connection cancelled. You can retry or continue without it.');
    }
  });
}

// --- PART C: Step 2 -> Step 3 & Preview Fill ---
const toStep3Btn = document.getElementById('toStep3Btn');
const backToStep2Btn = document.getElementById('backToStep2Btn');

toStep3Btn.addEventListener('click', function () {
  // chech empty field
  if (!selectedFile) {
    showError('Please upload your Government ID first.');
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
    connectedWallet
      ? connectedWallet.slice(0, 6) + '...' + connectedWallet.slice(-4)
      : 'Not Connected';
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
  clearError();

  const fullName = document.getElementById('fullName').value.trim();
  const email = document.getElementById('regEmail').value.trim();
  const dob = document.getElementById('dob').value;
  const password = document.getElementById('regPassword').value;

  const step1Err = validateStep1(fullName, email);
  if (step1Err) {
    goToStep(1);
    showError(step1Err);
    return;
  }

  const dobErr = validateDob(dob);
  if (dobErr) {
    goToStep(1);
    showError(dobErr);
    return;
  }

  if (!password || password.length < 8) {
    goToStep(1);
    showError('Password must be at least 8 characters long.');
    return;
  }

  if (!selectedFile) {
    goToStep(2);
    showError('Please upload your Government ID first.');
    return;
  }
  const confirmDetails = document.getElementById('confirmDetails');
  if (confirmDetails && !confirmDetails.checked) {
    showError('Please confirm that all provided details are accurate.');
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
    localStorage.setItem('lendkaro_role', selectedRole);
    window.location.href = 'dashboard.html';

  } catch (err) {
    console.error('Registration failed:', err);
    const safeMsg = window.LendKaro?.friendlyError
      ? window.LendKaro.friendlyError(err, 'Registration failed. Please try again.')
      : 'Registration failed. Please try again.';
    showError(safeMsg);

    createAccountBtn.disabled = false;
    createAccountBtn.textContent = originalBtnText;
  }
});