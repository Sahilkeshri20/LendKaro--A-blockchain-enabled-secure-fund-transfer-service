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

    console.log('Selected Role:', selectedRole);
  });
});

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
  const fullName = document.getElementById('fullName').value.trim();
  const email = document.getElementById('regEmail').value.trim();
  const dob = document.getElementById('dob').value;
  const password = document.getElementById('regPassword').value;

  // empty field check
  if (!fullName || !email || !dob || !password) {
    showError('Please fill in all Personal Details first.');
    return;
  }

  // check for password
  if (password.length < 8) {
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
      const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
      connectedWallet = accounts[0];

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
  const fullName = document.getElementById('fullName').value.trim();
  const email = document.getElementById('regEmail').value.trim();
  const dob = document.getElementById('dob').value;
  const password = document.getElementById('regPassword').value;

  if (!fullName || !email || !dob || !password || !selectedFile) {
    showError('Please complete all previous steps before creating your account.');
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
    showError('Registration failed: ' + err.message);

    // If error button reactive
    createAccountBtn.disabled = false;
    createAccountBtn.textContent = originalBtnText;
  }
});