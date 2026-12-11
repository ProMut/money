'use strict';

/* Start-up: unlock with the passcode, or run sign-up the first time. */

const AUTO_LOCK_MS = 5 * 60 * 1000;
let hiddenAt = null;

function showLock() {
  const input = h('input', { type: 'password', autocomplete: 'current-password', 'aria-label': 'Passcode', placeholder: 'Passcode', autofocus: true });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const button = h('button', { type: 'submit', class: 'btn primary wide' }, 'Unlock');
  const forgot = () => {
    if (!window.confirm('Without the passcode the saved numbers cannot be opened. Erase everything and start again?')) return;
    Vault.erase();
    window.location.reload();
  };
  appEl.className = 'shell onboarding';
  appEl.replaceChildren(h('form', {
    class: 'ob lock',
    onsubmit: async (event) => {
      event.preventDefault();
      button.disabled = true;
      const opened = await Vault.unlock(input.value);
      if (!opened) {
        error.textContent = 'Wrong passcode.';
        button.disabled = false;
        input.value = '';
        input.focus();
        return;
      }
      App.state = opened;
      appEl.className = 'shell';
      if (opened.profile) render();
      else { startOnboarding(); if (opened.draft) toast('Welcome back. Carrying on where you stopped.'); }
    },
  },
  h('span', { class: 'glyph ink lock-glyph' }, icon('lock', 26)),
  h('h1', { class: 'ob-title' }, 'bilyo'),
  h('p', { class: 'ob-sub' }, 'Enter your passcode to open your numbers.'),
  h('div', { class: 'field' }, input),
  error,
  button,
  h('button', { type: 'button', class: 'link-quiet', onclick: forgot }, 'Forgot it? Erase and start again')));
}

function boot() {
  try {
    localStorage.removeItem(LEGACY_KEY);
  } catch (err) {
    console.error('Storage is blocked:', err);
  }
  if (!Vault.isSupported()) {
    appEl.replaceChildren(h('p', { class: 'ob-warning' }, 'This browser cannot protect your data. Open the app in Safari or Chrome over a secure (https) link.'));
    return;
  }
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch((err) => console.error('Could not ask to keep storage:', err));
  }
  if (Vault.exists()) showLock(); else startOnboarding();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (hiddenAt && Vault.isOpen() && Date.now() - hiddenAt > AUTO_LOCK_MS) window.location.reload();
  hiddenAt = null;
});
document.addEventListener('keydown', (event) => {
  const isTyping = /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName);
  if (!App.state || !App.state.profile || !Vault.isOpen()) return;
  if (event.key.toLowerCase() !== 'n' || isTyping || event.metaKey || event.ctrlKey || event.altKey) return;
  if (document.getElementById('sheet').open) return;
  event.preventDefault();
  openTx();
});
document.getElementById('sheet').addEventListener('click', (event) => {
  if (event.target === event.currentTarget) event.currentTarget.close();
});

boot();
