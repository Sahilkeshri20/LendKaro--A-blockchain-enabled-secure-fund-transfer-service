import { connectWallet, checkWalletConnection, listenWalletEvents } from './web3.js';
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
window.LendKaro = window.LendKaro || {};
window.LendKaro.friendlyError = function (err, fallback = 'Something went wrong. Please try again.') {
  const msg = String(err?.shortMessage || err?.message || '').toLowerCase();
  if (err?.code === 4001 || err?.code === 'ACTION_REJECTED' || msg.includes('user rejected')) {
    return 'Transaction cancelled in MetaMask.';
  }
  if (err?.code === 'INSUFFICIENT_FUNDS' || msg.includes('insufficient funds')) {
    return 'Insufficient Sepolia ETH for collateral and gas.';
  }
  if (msg.includes('invalid login credentials')) {
    return 'Incorrect email or password.';
  }
  if (msg.includes('already registered') || msg.includes('duplicate')) {
    return 'This account or record already exists.';
  }
  if (msg.includes('network') || msg.includes('failed to fetch')) {
    return 'Network error. Please check your connection and try again.';
  }
  return fallback;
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

// 3. Notification Panel Logic (Live Supabase Sync)
function initNotifications() {
  const popover = document.getElementById('notifPopover');
  if (!popover) return;

  const feed = document.getElementById('notifFeed');
  const badge = document.getElementById('notifBadge');
  const badgeCount = document.getElementById('notifCount');
  const tabs = popover.querySelectorAll('.notif-tab');
  const markAllReadBtn = document.getElementById('markAllReadBtn');
  const clearAllNotifBtn = document.getElementById('clearAllNotifBtn');

  let notifUserId = null;
  let allNotifications = [];
  let activeTab = 'all';

  // Helpers
  const escapeHtml = (str) =>
    String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const formatTimeAgo = (isoStr) => {
    if (!isoStr) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoStr).getTime()) / 1000));
    if (diffSec < 60) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    return `${Math.floor(diffHr / 24)}d ago`;
  };

  const getIconMeta = (item) => {
    if (item.icon_type === 'amber') return { cls: 'amber', sym: '!' };
    if (item.category === 'offers') return { cls: 'mint', sym: '%' };
    return { cls: 'mint', sym: '✓' };
  };

  // UI Sync (Badge + Tab Counters + Cards)
  const renderNotifications = () => {
    const counts = {
      all: allNotifications.length,
      important: allNotifications.filter((n) => n.category === 'important').length,
      offers: allNotifications.filter((n) => n.category === 'offers').length
    };

    tabs.forEach((tab) => {
      const countEl = tab.querySelector('.notif-tab-count');
      if (countEl) countEl.textContent = counts[tab.dataset.tab] ?? 0;
    });

    const unreadCount = allNotifications.filter((n) => !n.is_read).length;
    if (badge && badgeCount) {
      if (unreadCount === 0) {
        badge.setAttribute('data-open', 'false');
      } else {
        badge.setAttribute('data-open', 'true');
        badgeCount.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
      }
    }

    const visible =
      activeTab === 'all'
        ? allNotifications
        : allNotifications.filter((n) => n.category === activeTab);

    if (visible.length === 0) {
      feed.innerHTML = `
        <div class="notif-empty" id="notifEmptyState">
          All caught up! No new notifications.
        </div>
      `;
      return;
    }

    feed.innerHTML = visible
      .map((item) => {
        const icon = getIconMeta(item);
        let subBoxHtml = '';

        if (item.sub_text && item.link_url) {
          subBoxHtml = `
            <a href="${escapeHtml(item.link_url)}" class="notif-subbox">
              <span>${escapeHtml(item.sub_text)}</span>
              <span class="notif-arrow">›</span>
            </a>
          `;
        } else if (item.sub_text) {
          subBoxHtml = `
            <div class="notif-subbox">
              <span class="notif-subbox-strong">${escapeHtml(item.sub_text)}</span>
            </div>
          `;
        }

        return `
          <article class="notif-card ${item.is_read ? '' : 'unread'}" data-id="${item.id}" data-category="${escapeHtml(item.category)}">
            <div class="notif-card-top">
              <div class="notif-icon ${icon.cls}" aria-hidden="true">${icon.sym}</div>
              <p class="notif-text">${escapeHtml(item.message)}</p>
              <div class="notif-meta">
                <span class="notif-source">${escapeHtml(item.source || 'System')}</span>
                <span class="notif-time">${formatTimeAgo(item.created_at)}</span>
              </div>
            </div>
            ${subBoxHtml}
          </article>
        `;
      })
      .join('');
  };

  // Load from Supabase
  const loadNotifications = async () => {
    if (typeof supabaseClient === 'undefined') return;

    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session || !session.user) return;

    notifUserId = session.user.id;

    const { data, error } = await supabaseClient
      .from('notifications')
      .select('id, category, source, icon_type, message, sub_text, link_url, is_read, created_at')
      .eq('user_id', notifUserId)
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      console.error('Failed to load notifications:', error);
      return;
    }

    allNotifications = data || [];
    renderNotifications();
  };

  // Tab switch
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      activeTab = tab.dataset.tab;
      tabs.forEach((t) => {
        t.classList.toggle('active', t === tab);
        t.setAttribute('aria-selected', String(t === tab));
      });
      renderNotifications();
    });
  });

  // Single card click -> mark as read in UI + DB
  feed.addEventListener('click', async (e) => {
    const card = e.target.closest('.notif-card.unread');
    if (!card || !notifUserId) return;

    const notifId = card.dataset.id;
    const item = allNotifications.find((n) => n.id === notifId);
    if (!item) return;

    item.is_read = true;
    renderNotifications();

    const { error } = await supabaseClient
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notifId)
      .eq('user_id', notifUserId);

    if (error) console.error('Failed to mark notification read:', error);
  });

  // Footer: Mark all as read
  markAllReadBtn?.addEventListener('click', async () => {
    if (!notifUserId || !allNotifications.some((n) => !n.is_read)) return;

    allNotifications.forEach((n) => { n.is_read = true; });
    renderNotifications();

    const { error } = await supabaseClient
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', notifUserId)
      .eq('is_read', false);

    if (error) {
      console.error('Failed to mark all read:', error);
      await loadNotifications();
      return;
    }

    window.LendKaro.showToast('All notifications marked as read');
  });

  // Footer: Clear all
  clearAllNotifBtn?.addEventListener('click', async () => {
    if (!notifUserId || allNotifications.length === 0) return;

    const { error } = await supabaseClient
      .from('notifications')
      .delete()
      .eq('user_id', notifUserId);

    if (error) {
      console.error('Failed to clear notifications:', error);
      window.LendKaro.showToast('Could not clear notifications', 'error');
      return;
    }

    allNotifications = [];
    renderNotifications();
    window.LendKaro.showToast('Notifications cleared', 'warn');
  });

  // Shared helper: kisi bhi page se nayi live notification insert karne ke liye
  window.LendKaro.refreshNotifications = loadNotifications;
  window.LendKaro.createNotification = async ({
    category = 'important',
    source = 'System',
    icon_type = 'mint',
    message,
    sub_text = null,
    link_url = null
  }) => {
    if (!message || typeof supabaseClient === 'undefined') return;

    let uid = notifUserId;
    if (!uid) {
      const { data: { session } } = await supabaseClient.auth.getSession();
      uid = session?.user?.id || null;
    }
    if (!uid) return;

    const { error } = await supabaseClient.from('notifications').insert({
      user_id: uid,
      category,
      source,
      icon_type,
      message,
      sub_text,
      link_url
    });

    if (error) {
      console.error('Failed to create notification:', error);
      return;
    }

    await loadNotifications();
  };


  renderNotifications();
  loadNotifications();
}

//  Shared Logout Handler (Navbar & Profile dono buttons ke liye)
function initLogout() {
  ['navLogoutBtn', 'pageLogoutBtn'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', async () => {
      localStorage.removeItem('lendkaro_user_cache');
      localStorage.removeItem('lendkaro_wallet_cache');
      localStorage.removeItem('lendkaro_role');
      localStorage.removeItem('lendkaro_last_active');
      localStorage.removeItem('lendkaro_wallet_disconnected');
      if (window.supabaseClient) {
        await window.supabaseClient.auth.signOut();
      }

      window.location.href = 'login.html';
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

// Global Auth Guard + Zero-Flash Navbar Sync
(function initGlobalUserSync() {
  const CACHE_KEY = 'lendkaro_user_cache';
  const WALLET_CACHE_KEY = 'lendkaro_wallet_cache';
  const WALLET_DISCONNECTED_KEY = 'lendkaro_wallet_disconnected';
  const LAST_ACTIVE_KEY = 'lendkaro_last_active';
  const SESSION_TIMEOUT_MS = 30 * 60 * 1000;

  const currentPage = window.location.pathname.split('/').pop();
  const publicPages = ['', 'index.html', 'login.html', 'register.html'];
  if (publicPages.includes(currentPage)) return;
  let isLoggingOut = false;

  function isSessionExpired() {
    const lastActive = Number(localStorage.getItem(LAST_ACTIVE_KEY));
    if (!lastActive) return false;
    return Date.now() - lastActive > SESSION_TIMEOUT_MS;
  }

  async function forceSessionTimeout() {
    if (isLoggingOut) return;
    isLoggingOut = true;

    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(WALLET_CACHE_KEY);
    localStorage.removeItem(WALLET_DISCONNECTED_KEY);
    localStorage.removeItem(LAST_ACTIVE_KEY);
    localStorage.removeItem('lendkaro_role');

    if (window.supabaseClient) {
      try {
        await window.supabaseClient.auth.signOut();
      } catch (e) {
        console.error('Auto-logout signOut error:', e);
      }
    }
    window.location.href = 'login.html?expired=1';
  }


  if (isSessionExpired()) {
    forceSessionTimeout();
    return;
  }
  function makeInitials(name) {
    if (!name) return 'LK';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function shortAddr(addr) {
    if (!addr) return 'Not Connected';
    return addr.slice(0, 6) + '...' + addr.slice(-4);
  }
  function paintWalletPillUI(walletData) {
    const navWallet = document.getElementById('navWalletAddress');
    const navPill = document.getElementById('navWalletPill');
    if (!navWallet || !navPill) return;

    const address = walletData?.address || null;
    navWallet.textContent = address ? shortAddr(address) : 'Connect Wallet';
    navPill.title = address
      ? `${address} (${walletData.balanceEth} ETH)`
      : 'Click to connect MetaMask';

    const navDot = navWallet.previousElementSibling;
    if (navDot) {
      navDot.style.backgroundColor = address ? '#00D09C' : '#94A3B8';
    }
    navPill.style.backgroundColor = address ? '' : '#F1F5F9';
    navPill.style.borderColor = address ? '' : '#E2E8F0';
    navPill.style.color = address ? '' : '#64748B';
  }

  function paintWalletPill(walletData) {
    window.LendKaro.wallet = walletData || null;
    paintWalletPillUI(walletData);

    if (walletData?.address) {
      localStorage.setItem(
        WALLET_CACHE_KEY,
        JSON.stringify({ address: walletData.address, balanceEth: walletData.balanceEth })
      );
    } else {
      localStorage.removeItem(WALLET_CACHE_KEY);
    }

    window.dispatchEvent(new CustomEvent('lendkaro:walletChanged', { detail: walletData || null }));
  }
  function paintNavbar(profile) {
    if (!profile) return;
    const initials = makeInitials(profile.full_name);



    const profileBtn = document.getElementById('profileBtn');
    if (profileBtn) {
      profileBtn.textContent = initials;
      profileBtn.title = profile.full_name || '';
    }

    const ddName = document.querySelector('.profile-dd-name');
    if (ddName) ddName.textContent = profile.full_name || 'User';

    const ddEmail = document.querySelector('.profile-dd-email');
    if (ddEmail) ddEmail.textContent = profile.email || '';

    if (profile.role && window.LendKaro?.setRole) {
      window.LendKaro.setRole(profile.role);
    }
  }

  let currentUserProfile = null;

  // 0ms Instant Paint (localStorage cache se — wallet sirf tab jab profile se match kare)
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY));
    if (cached) {
      currentUserProfile = cached;
      paintNavbar(cached);
    }
    const isDisconnected = localStorage.getItem(WALLET_DISCONNECTED_KEY) === '1';
    const cachedWallet = JSON.parse(localStorage.getItem(WALLET_CACHE_KEY));
    const matchesProfile =
      !isDisconnected &&
      cached?.wallet_address &&
      cachedWallet?.address &&
      cached.wallet_address.toLowerCase() === cachedWallet.address.toLowerCase();
    paintWalletPillUI(matchesProfile ? cachedWallet : null);
  } catch (e) {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(WALLET_CACHE_KEY);
    paintWalletPillUI(null);
  }

  // Background mein Supabase se session + fresh data verify karo
  async function verifyAndRefreshUser() {
    if (typeof supabaseClient === 'undefined') return null;

    const { data: { session } } = await supabaseClient.auth.getSession();

    if (!session || !session.user) {
      localStorage.removeItem(CACHE_KEY);
      localStorage.removeItem(WALLET_CACHE_KEY);
      window.location.href = 'login.html';
      return null;
    }

    const { data: profile, error } = await supabaseClient
      .from('profiles')
      .select('id, full_name, email, role, wallet_address,loan_purpose')
      .eq('id', session.user.id)
      .single();

    if (error || !profile) {
      console.error('Global profile sync failed:', error);
      return null;
    }

    currentUserProfile = profile;
    localStorage.setItem(CACHE_KEY, JSON.stringify(profile));
    paintNavbar(profile);
    return profile;
  }

  async function revokeMetaMaskPermission() {
    if (!window.ethereum?.request) return;
    try {
      await window.ethereum.request({
        method: 'wallet_revokePermissions',
        params: [{ eth_accounts: {} }]
      });
    } catch (err) {
      console.warn('wallet_revokePermissions skipped:', err);
    }
  }

  async function linkAndPaintWallet(walletData) {
    if (!walletData?.address) {
      paintWalletPill(null);
      return false;
    }

    const incomingAddr = walletData.address.toLowerCase();
    const savedAddr = currentUserProfile?.wallet_address?.toLowerCase() || null;

    // Safety Rule: Once linked, user cannot swap this account to a different wallet
    if (savedAddr && savedAddr !== incomingAddr) {
      window.LendKaro?.showToast(
        `This account is linked to ${shortAddr(savedAddr)}. Switch to your linked wallet in MetaMask.`,
        'error'
      );
      await revokeMetaMaskPermission();
      paintWalletPill(null);
      return false;
    }

    if (!savedAddr && typeof supabaseClient !== 'undefined') {
      const { error } = await supabaseClient.rpc('link_my_wallet', {
        p_wallet: walletData.address
      });

      if (error) {
        const msg = String(error.message || '').toLowerCase();
        if (msg.includes('already linked') || error.code === '23505') {
          window.LendKaro?.showToast(
            'This wallet is linked to another account. Switch MetaMask account.',
            'error'
          );
        } else {
          window.LendKaro?.showToast('Could not link wallet. Please try again.', 'error');
        }
        await revokeMetaMaskPermission();
        paintWalletPill(null);
        return false;
      }

      if (currentUserProfile) {
        currentUserProfile.wallet_address = incomingAddr;
        localStorage.setItem(CACHE_KEY, JSON.stringify(currentUserProfile));
      }
    }

    localStorage.removeItem(WALLET_DISCONNECTED_KEY);
    paintWalletPill(walletData);
    return true;
  }

  async function initWallet(profile) {
    const navPill = document.getElementById('navWalletPill');

    window.LendKaro.connectMyWallet = async () => {
      if (window.LendKaro.wallet) return true;
      const data = await connectWallet();
      if (!data) return false;
      return await linkAndPaintWallet(data);
    };

    window.LendKaro.disconnectWallet = async () => {
      localStorage.setItem(WALLET_DISCONNECTED_KEY, '1');
      await revokeMetaMaskPermission();
      paintWalletPill(null);
      window.LendKaro?.showToast('Wallet disconnected from MetaMask', 'warn');
    };

    navPill?.addEventListener('click', () => {
      window.LendKaro.connectMyWallet();
    });

    // Auto-connect SIRF tab jab manually disconnect na kiya ho aur address saved wallet se match kare
    const isDisconnected = localStorage.getItem(WALLET_DISCONNECTED_KEY) === '1';
    const existingWallet = isDisconnected ? null : await checkWalletConnection();
    const savedAddr = profile?.wallet_address?.toLowerCase();
    if (existingWallet?.address && savedAddr && existingWallet.address.toLowerCase() === savedAddr) {
      paintWalletPill(existingWallet);
    } else {
      paintWalletPill(null);
    }

    // MetaMask mein account switch karne par mismatch handle karo
    listenWalletEvents((updatedWallet) => {
      const manuallyDisconnected = localStorage.getItem(WALLET_DISCONNECTED_KEY) === '1';
      const activeSaved = currentUserProfile?.wallet_address?.toLowerCase();

      if (
        !manuallyDisconnected &&
        updatedWallet?.address &&
        activeSaved &&
        updatedWallet.address.toLowerCase() === activeSaved
      ) {
        paintWalletPill(updatedWallet);
      } else {
        paintWalletPill(null);
        if (updatedWallet?.address) {
          const warnMsg = activeSaved
            ? `MetaMask account changed. Switch back to ${shortAddr(activeSaved)} and reconnect.`
            : 'MetaMask account changed. Click Connect Wallet to link.';
          window.LendKaro?.showToast(warnMsg, 'warn');
        }
      }
    });
  }

  function initSessionTimeout() {
    let lastWrite = 0;

    if (!localStorage.getItem(LAST_ACTIVE_KEY)) {
      localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
    }

    const recordActivity = () => {
      if (isSessionExpired()) {
        forceSessionTimeout();
        return;
      }
      const now = Date.now();
      if (now - lastWrite > 15000) {
        lastWrite = now;
        localStorage.setItem(LAST_ACTIVE_KEY, String(now));
      }
    };

    ['click', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach((evt) => {
      window.addEventListener(evt, recordActivity, { passive: true });
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && isSessionExpired()) {
        forceSessionTimeout();
      }
    });

    setInterval(() => {
      if (isSessionExpired()) {
        forceSessionTimeout();
      }
    }, 30000);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    initSessionTimeout();
    const profile = await verifyAndRefreshUser();
    if (profile) {
      await initWallet(profile);
    }
  });
})();