/*    LendKaro — Shared Frontend Logic 
   Handles: Toast, Role Sync, Navbar Dropdowns, Notifications */

// 1. Shared App Helpers (baaki JS files bhi ise use karengi)
window.LendKaro = {
  getRole() {
    return localStorage.getItem('lendkaro_role') || 'lender';
  },

  setRole(role) {
    localStorage.setItem('lendkaro_role', role);
    const label = role === 'borrower' ? 'Borrower' : 'Lender';
    document.querySelectorAll('.profile-role-pill').forEach((pill) => {
      pill.textContent = label;
    });
  },

  showToast(message, type = 'success') {
    let stack = document.querySelector('.toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.className = 'toast-stack';
      document.body.appendChild(stack);
    }

    const toast = document.createElement('div');
    toast.className = `lk-toast ${type}`;
    toast.textContent = message;
    stack.appendChild(toast);

    // Next frame mein .show lagate hain taaki CSS transition trigger ho
    requestAnimationFrame(() => toast.classList.add('show'));

    setTimeout(() => {
      toast.classList.remove('show');
      setTimeout(() => toast.remove(), 220);
    }, 2600);
  }
};

// 2. Unified Dropdown Manager 
function initNavbarDropdowns() {
  const menus = [
    {
      btn: document.getElementById('notificationBtn'),
      panel: document.getElementById('notifPopover')
    },
    {
      btn: document.getElementById('profileBtn'),
      panel: document.getElementById('profileDropdown')
    }
  ].filter((item) => item.btn && item.panel);

  if (!menus.length) return;

  const closeAll = (exceptPanel = null) => {
    menus.forEach(({ btn, panel }) => {
      if (panel === exceptPanel) return;
      panel.classList.add('hidden');
      btn.classList.remove('is-open');
      btn.setAttribute('aria-expanded', 'false');
    });
  };

  menus.forEach(({ btn, panel }) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = panel.classList.contains('hidden');
      closeAll(panel); // Dusra khula hua menu band karo
      panel.classList.toggle('hidden', !willOpen);
      btn.classList.toggle('is-open', willOpen);
      btn.setAttribute('aria-expanded', String(willOpen));
    });
    panel.addEventListener('click', (e) => e.stopPropagation());
  });

  document.addEventListener('click', () => closeAll());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAll();
  });
}

// 3. Notification Panel Logic (Single Source of Truth + Event Delegation)
function initNotifications() {
  const popover = document.getElementById('notifPopover');
  if (!popover) return;

  const feed = document.getElementById('notifFeed');
  const emptyState = document.getElementById('notifEmptyState');
  const badge = document.getElementById('notifBadge');
  const badgeCount = document.getElementById('notifCount');
  const tabs = popover.querySelectorAll('.notif-tab');

  let activeTab = 'all';

  const syncNotifications = () => {
    const cards = [...feed.querySelectorAll('.notif-card')];
    const counts = {
      all: cards.length,
      important: cards.filter((c) => c.dataset.category === 'important').length,
      offers: cards.filter((c) => c.dataset.category === 'offers').length
    };

    // Tab counters update
    tabs.forEach((tab) => {
      const countEl = tab.querySelector('.notif-tab-count');
      if (countEl) countEl.textContent = counts[tab.dataset.tab] ?? 0;
    });

    const unreadCount = cards.filter((c) => c.classList.contains('unread')).length;
    if (unreadCount === 0) {
  badge.classList.add('hidden');
} else {
  badge.classList.remove('hidden');

  if (unreadCount > 9) {
    badgeCount.textContent = '9+';
  } else {
    badgeCount.textContent = unreadCount;
  }
}

    // Active tab ke hisaab se cards show/hide
    let visibleCount = 0;
    cards.forEach((card) => {
      const match = activeTab === 'all' || card.dataset.category === activeTab;
      card.classList.toggle('hidden', !match);
      if (match) visibleCount++;
    });

    if (emptyState) {
      emptyState.classList.toggle('hidden', visibleCount > 0);
    }
  };

  // Tab switch
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      activeTab = tab.dataset.tab;
      tabs.forEach((t) => {
        t.classList.toggle('active', t === tab);
        t.setAttribute('aria-selected', String(t === tab));
      });
      syncNotifications();
    });
  });

  // Event Delegation: Card buttons (Decline / Confirm Lock) aur Read state
  feed.addEventListener('click', (e) => {
    const card = e.target.closest('.notif-card');
    if (!card) return;

    const btn = e.target.closest('button');
    if (btn) {
      const action = btn.textContent.trim();
      card.classList.remove('unread');
      card.querySelector('.notif-actions')?.remove();
      window.LendKaro.showToast(
        action === 'Confirm Lock'
          ? 'Escrow lock confirmed for #MK-108'
          : 'Request declined',
        action === 'Confirm Lock' ? 'success' : 'warn'
      );
      syncNotifications();
      return;
    }

    // Normal card click -> mark single card as read
    if (card.classList.contains('unread')) {
      card.classList.remove('unread');
      syncNotifications();
    }
  });

  // Footer: Mark all as read
  document.getElementById('markAllReadBtn')?.addEventListener('click', () => {
    feed.querySelectorAll('.notif-card.unread').forEach((c) => c.classList.remove('unread'));
    syncNotifications();
    window.LendKaro.showToast('All notifications marked as read');
  });

  // Footer: Clear all
  document.getElementById('clearAllNotifBtn')?.addEventListener('click', () => {
    feed.querySelectorAll('.notif-card').forEach((c) => c.remove());
    syncNotifications();
    window.LendKaro.showToast('Notifications cleared', 'warn');
  });

  syncNotifications();
}

// 4. Shared Logout Handler (Navbar & Profile dono buttons ke liye)
function initLogout() {
  ['navLogoutBtn', 'pageLogoutBtn'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', () => {
      localStorage.removeItem('lendkaro_role');
      window.LendKaro.showToast('Logged out successfully', 'warn');
      // Baad mein Supabase auth aane par yahan signOut() + redirect lagayenge
    });
  });
}

// 5. Boot on DOM Ready
document.addEventListener('DOMContentLoaded', () => {
  window.LendKaro.setRole(window.LendKaro.getRole());
  initNavbarDropdowns();
  initNotifications();
  initLogout();
});