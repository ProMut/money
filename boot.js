'use strict';

/* Start-up: unlock with the passcode, or run sign-up the first time. */

const AUTO_LOCK_MS = 5 * 60 * 1000;
let hiddenAt = null;

const forgetEverything = () => {
  if (!window.confirm('Without the passcode the saved numbers cannot be opened. Erase everything and start again?')) return;
  Vault.erase();
  window.location.reload();
};

/* The passcode form. `onOpen` gets the saved state once the passcode is right. */
function lockForm(onOpen) {
  const input = h('input', { type: 'password', autocomplete: 'current-password', 'aria-label': 'Passcode', placeholder: 'Passcode', autofocus: true });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const button = h('button', { type: 'submit', class: 'btn primary wide' }, 'Unlock');
  return h('form', {
    class: 'ob lock',
    onsubmit: async (event) => {
      event.preventDefault();
      button.disabled = true;
      const opened = await Vault.unlock(input.value);
      button.disabled = false;
      if (!opened) {
        error.textContent = 'Wrong passcode.';
        input.value = '';
        input.focus();
        return;
      }
      onOpen(opened);
    },
  },
  h('span', { class: 'glyph ink lock-glyph' }, icon('lock', 26)),
  h('h1', { class: 'ob-title' }, 'bilyo'),
  h('p', { class: 'ob-sub' }, 'Enter your passcode to open your numbers.'),
  h('div', { class: 'field' }, input),
  error,
  button,
  h('button', { type: 'button', class: 'link-quiet', onclick: forgetEverything }, 'Forgot it? Erase and start again'));
}

/* Opening the app: nothing is on screen until the passcode is right. */
function showLock() {
  appEl.className = 'shell onboarding';
  appEl.replaceChildren(lockForm((opened) => {
    App.state = opened;
    appEl.className = 'shell';
    if (opened.profile) {
      render();
      if (opened.review) { resumeStatementReview(); toast('Your statement is where you left it.'); }
    } else {
      startOnboarding();
      if (opened.draft) toast('Welcome back. Carrying on where you stopped.');
    }
  }));
}

/*
 * Coming back after a while: the lock goes over the app instead of restarting it, so whatever
 * was open (a form, a statement being checked, a half-typed message) is still there after unlocking.
 */
function lockOver() {
  if (document.getElementById('relock')) return;
  const cover = h('dialog', { id: 'relock', class: 'relock' });
  cover.append(lockForm(() => { cover.close(); cover.remove(); }));
  cover.addEventListener('cancel', (event) => event.preventDefault());
  document.body.append(cover);
  cover.showModal();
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
  if (hiddenAt && Vault.isOpen() && Date.now() - hiddenAt > AUTO_LOCK_MS) lockOver();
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
