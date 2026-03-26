/* ══════════════════════════════════════════════════════════════
   know.imbila.ai — Client-side JS
   Handles: auth modal, gated content reveal, search, nav toggle
   ══════════════════════════════════════════════════════════════ */

(function () {
  'use strict';

  const API_BASE = document.querySelector('meta[name="api-base"]')?.content
    || window.__KNOW_API_BASE
    || '';  // Falls back to same-origin (Worker on same domain)

  // ── Nav toggle (mobile) ──
  const navToggle = document.querySelector('.nav-toggle');
  const navMenu = document.getElementById('nav-menu');
  if (navToggle && navMenu) {
    navToggle.addEventListener('click', () => {
      const open = navToggle.getAttribute('aria-expanded') === 'true';
      navToggle.setAttribute('aria-expanded', !open);
      navMenu.classList.toggle('is-open');
    });
  }

  // ── Auth modal ──
  const modal = document.getElementById('auth-modal');
  const stepEmail = document.getElementById('auth-step-email');
  const stepCode = document.getElementById('auth-step-code');
  const stepSuccess = document.getElementById('auth-step-success');
  const errorEl = document.getElementById('auth-error');
  const emailDisplay = document.getElementById('auth-email-display');

  let currentEmail = '';

  function showModal() {
    if (!modal) return;
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    stepEmail.hidden = false;
    stepCode.hidden = true;
    stepSuccess.hidden = true;
    errorEl.hidden = true;
    modal.querySelector('input')?.focus();
  }

  function hideModal() {
    if (!modal) return;
    modal.hidden = true;
    document.body.style.overflow = '';
  }

  function showError(msg) {
    if (!errorEl) return;
    errorEl.textContent = msg;
    errorEl.hidden = false;
  }

  // Open modal from any [data-auth-trigger]
  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-auth-trigger]');
    if (trigger) {
      e.preventDefault();
      showModal();
    }
    const close = e.target.closest('[data-modal-close]');
    if (close) {
      hideModal();
    }
  });

  // Close on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideModal();
  });

  // Step 1: Request code
  const emailForm = document.getElementById('auth-email-form');
  if (emailForm) {
    emailForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorEl.hidden = true;
      const email = emailForm.querySelector('input[type="email"]').value.trim();
      if (!email) return;

      try {
        const res = await fetch(`${API_BASE}/api/auth/request-code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        });
        const data = await res.json();

        if (!res.ok) {
          showError(data.error || 'Something went wrong. Please try again.');
          return;
        }

        currentEmail = email;
        emailDisplay.textContent = email;
        stepEmail.hidden = true;
        stepCode.hidden = false;
        stepCode.querySelector('input')?.focus();
      } catch (err) {
        showError('Network error. Please check your connection and try again.');
      }
    });
  }

  // Step 2: Verify code
  const codeForm = document.getElementById('auth-code-form');
  if (codeForm) {
    codeForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorEl.hidden = true;
      const code = codeForm.querySelector('input').value.trim();
      if (!code || code.length !== 6) return;

      try {
        const res = await fetch(`${API_BASE}/api/auth/verify-code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: currentEmail, code }),
          credentials: 'same-origin',
        });
        const data = await res.json();

        if (!res.ok) {
          showError(data.error || 'Invalid code. Please try again.');
          return;
        }

        // Success — show confirmation and reload to reveal gated content
        stepCode.hidden = true;
        stepSuccess.hidden = false;
        setTimeout(() => {
          window.location.reload();
        }, 1500);
      } catch (err) {
        showError('Network error. Please check your connection and try again.');
      }
    });
  }

  // Resend code
  const resendBtn = document.getElementById('auth-resend');
  if (resendBtn) {
    resendBtn.addEventListener('click', async () => {
      if (!currentEmail) return;
      errorEl.hidden = true;
      try {
        await fetch(`${API_BASE}/api/auth/request-code`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: currentEmail }),
        });
        resendBtn.textContent = 'Code sent!';
        setTimeout(() => { resendBtn.textContent = 'Resend code'; }, 3000);
      } catch (err) {
        showError('Failed to resend. Please try again.');
      }
    });
  }

  // Change email
  const changeEmailBtn = document.getElementById('auth-change-email');
  if (changeEmailBtn) {
    changeEmailBtn.addEventListener('click', () => {
      stepCode.hidden = true;
      stepEmail.hidden = false;
      errorEl.hidden = true;
    });
  }

  // ── Session check: reveal gated content if already authenticated ──
  async function checkSession() {
    try {
      const res = await fetch(`${API_BASE}/api/auth/session`, { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = await res.json();
      if (data.authenticated) {
        revealGatedContent(data.tier);
        updateAuthButton(data.email);
      }
    } catch (e) {
      // Not authenticated, that's fine
    }
  }

  function revealGatedContent(tier) {
    const tiers = { free: 0, email: 1, paid: 2 };
    const userLevel = tiers[tier] || 0;

    document.querySelectorAll('.gated-block').forEach((block) => {
      const requiredTier = block.dataset.tier || 'email';
      const requiredLevel = tiers[requiredTier] || 1;
      if (userLevel >= requiredLevel) {
        const placeholder = block.querySelector('[data-gated-placeholder]');
        const content = block.querySelector('[data-gated-content]');
        if (placeholder) placeholder.hidden = true;
        if (content) content.hidden = false;
      }
    });
  }

  function updateAuthButton(email) {
    const btn = document.querySelector('[data-auth-status]');
    if (btn && email) {
      btn.textContent = email.split('@')[0];
      btn.removeAttribute('data-auth-trigger');
    }
  }

  checkSession();

  // ── Client-side search (uses pre-built search index) ──
  const searchInput = document.querySelector('.search-input');
  const searchResults = document.querySelector('.search-results');
  let searchIndex = null;

  if (searchInput) {
    // Load search index
    fetch('/search-index.json')
      .then(r => r.json())
      .then(data => { searchIndex = data; })
      .catch(() => {});

    // Get initial query from URL
    const params = new URLSearchParams(window.location.search);
    const initialQuery = params.get('q');
    if (initialQuery) {
      searchInput.value = initialQuery;
      // Wait for index to load then search
      setTimeout(() => performSearch(initialQuery), 500);
    }

    searchInput.addEventListener('input', debounce((e) => {
      performSearch(e.target.value);
    }, 300));
  }

  function performSearch(query) {
    if (!searchIndex || !searchResults || !query || query.length < 2) {
      if (searchResults) searchResults.innerHTML = '';
      return;
    }

    const q = query.toLowerCase();
    const results = searchIndex.filter(item =>
      item.title.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      (item.topics || []).some(t => t.toLowerCase().includes(q))
    ).slice(0, 20);

    if (results.length === 0) {
      searchResults.innerHTML = '<li class="search-result"><p>No results found.</p></li>';
      return;
    }

    searchResults.innerHTML = results.map(r => `
      <li class="search-result">
        <h3><a href="${r.url}">${escapeHtml(r.title)}</a></h3>
        <p>${escapeHtml(r.description)}</p>
      </li>
    `).join('');
  }

  function debounce(fn, ms) {
    let timer;
    return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // ── Filter bar (section listing pages) ──
  const filterContainer = document.querySelector('[data-filter-container]');
  if (filterContainer) {
    filterContainer.querySelectorAll('select[data-filter]').forEach(select => {
      select.addEventListener('change', applyFilters);
    });
  }

  function applyFilters() {
    const filters = {};
    filterContainer.querySelectorAll('select[data-filter]').forEach(select => {
      const val = select.value;
      if (val) filters[select.dataset.filter] = val;
    });

    document.querySelectorAll('.content-card').forEach(card => {
      let visible = true;
      if (filters.topic && !(card.dataset.topic || '').includes(filters.topic)) visible = false;
      if (filters.difficulty && card.dataset.difficulty !== filters.difficulty) visible = false;
      if (filters.access && card.dataset.access !== filters.access) visible = false;
      card.style.display = visible ? '' : 'none';
    });
  }
})();
