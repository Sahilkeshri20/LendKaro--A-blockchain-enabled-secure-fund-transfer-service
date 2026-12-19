let currentUserId = null;

// =========================================
// Formatting Helpers
// =========================================
function formatTicketId(num) {
  return '#LK-' + (1000 + Number(num));
}

function formatTicketDate(isoStr) {
  if (!isoStr) return '—';
  const date = new Date(isoStr);
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getStatusClass(status) {
  const s = (status || 'Open').toLowerCase();
  if (s === 'resolved') return 'status-resolved';
  if (s === 'in progress') return 'status-progress';
  return 'status-open';
}

// =========================================
// Render Tickets into Table
// =========================================
function renderTickets(tickets) {
  const tbody = document.getElementById('supportTicketsBody');
  const countPill = document.getElementById('ticketCountPill');
  if (!tbody) return;

  const list = tickets || [];

  if (countPill) {
    countPill.textContent = list.length === 1 ? '1 Ticket' : `${list.length} Tickets`;
  }

  if (list.length === 0) {
    tbody.innerHTML = `
      <tr class="empty-row">
        <td colspan="5">No support queries raised yet. Click "+ Raise New Query" if you need help.</td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = list.map(function (ticket) {
    const statusText = ticket.status || 'Open';
    const statusClass = getStatusClass(statusText);

    return `
      <tr>
        <td class="ticket-id-cell">${formatTicketId(ticket.ticket_number)}</td>
        <td class="ticket-subject-cell">${escapeHtml(ticket.subject)}</td>
        <td><span class="ticket-cat-pill">${escapeHtml(ticket.category)}</span></td>
        <td class="ticket-date-cell">${formatTicketDate(ticket.created_at)}</td>
        <td class="align-right">
          <span class="ticket-status-pill ${statusClass}">${escapeHtml(statusText)}</span>
        </td>
      </tr>
    `;
  }).join('');
}

// =========================================
// Fetch User's Tickets from Supabase
// =========================================
async function loadSupportTickets() {
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (!session || !session.user) return;

  currentUserId = session.user.id;

  const { data, error } = await supabaseClient
    .from('support_tickets')
    .select('id, ticket_number, subject, category, message, status, created_at')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Failed to load support tickets:', error);
    window.LendKaro?.showToast('Could not load support tickets', 'error');
    return;
  }

  renderTickets(data);
}

document.addEventListener('DOMContentLoaded', loadSupportTickets);

// =========================================
// Section 3: Raise New Query Modal & Submit
// =========================================
const raiseQueryBtn = document.getElementById('raiseQueryBtn');
const raiseQueryModal = document.getElementById('raiseQueryModal');
const closeQueryModalBtn = document.getElementById('closeQueryModalBtn');
const cancelQueryModalBtn = document.getElementById('cancelQueryModalBtn');
const raiseQueryForm = document.getElementById('raiseQueryForm');
const querySubjectInput = document.getElementById('querySubject');
const queryCategoryInput = document.getElementById('queryCategory');
const queryMessageInput = document.getElementById('queryMessage');
const raiseQueryError = document.getElementById('raiseQueryError');
const submitQueryBtn = document.getElementById('submitQueryBtn');

function openQueryModal() {
  raiseQueryForm.reset();
  raiseQueryError.textContent = '';
  raiseQueryModal.hidden = false;
  querySubjectInput.focus();
}

function closeQueryModal() {
  raiseQueryModal.hidden = true;
  raiseQueryForm.reset();
  raiseQueryError.textContent = '';
}

if (raiseQueryBtn) raiseQueryBtn.addEventListener('click', openQueryModal);
if (closeQueryModalBtn) closeQueryModalBtn.addEventListener('click', closeQueryModal);
if (cancelQueryModalBtn) cancelQueryModalBtn.addEventListener('click', closeQueryModal);

if (raiseQueryModal) {
  raiseQueryModal.addEventListener('click', function (e) {
    if (e.target === raiseQueryModal) closeQueryModal();
  });
}

if (raiseQueryForm) {
  raiseQueryForm.addEventListener('submit', async function (e) {
    e.preventDefault();

    const subject = querySubjectInput.value.trim();
    const category = queryCategoryInput.value;
    const message = queryMessageInput.value.trim();

    // 1. Basic validation
    if (subject.length < 3) {
      raiseQueryError.textContent = 'Please enter a short subject (at least 3 characters).';
      return;
    }

    if (message.length < 10) {
      raiseQueryError.textContent = 'Please describe your issue in at least 10 characters.';
      return;
    }

    // 2. Ensure user_id is available
    let userId = currentUserId;
    if (!userId) {
      const { data: { session } } = await supabaseClient.auth.getSession();
      userId = session?.user?.id || null;
    }
    if (!userId) {
      raiseQueryError.textContent = 'Session expired. Please log in again.';
      return;
    }

    submitQueryBtn.disabled = true;
    submitQueryBtn.textContent = 'Submitting...';
    raiseQueryError.textContent = '';

    try {
      const { error } = await supabaseClient
        .from('support_tickets')
        .insert({
          user_id: userId,
          subject: subject,
          category: category,
          message: message
        });

      if (error) throw error;

      closeQueryModal();
      await loadSupportTickets();
      await window.LendKaro?.createNotification({
        category: 'important',
        source: 'Support',
        icon_type: 'mint',
        message: `Support ticket raised: "${subject}"`,
        sub_text: `${category} • Status: Open`,
        link_url: 'support.html'
      });
      window.LendKaro?.showToast('Support ticket raised successfully');
    } catch (err) {
      console.error('Failed to submit ticket:', err);
      raiseQueryError.textContent = err.message || 'Could not submit query. Please try again.';
    } finally {
      submitQueryBtn.disabled = false;
      submitQueryBtn.textContent = 'Submit Query';
    }
  });
}