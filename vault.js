'use strict';

/*
 * Everything is saved encrypted on the device (AES-256-GCM).
 * The key is made from the passcode (PBKDF2, SHA-256) and is never stored,
 * so without the passcode the saved data cannot be read, by anyone.
 */

const VAULT_KEY = 'money.vault.v2';
const PBKDF2_ROUNDS = 310000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const B64_CHUNK = 0x8000;
const MIN_PASSCODE = 6;

function toB64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += B64_CHUNK) text += String.fromCharCode.apply(null, bytes.subarray(i, i + B64_CHUNK));
  return btoa(text);
}

function fromB64(text) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function deriveKey(passcode, salt, rounds) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passcode), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: rounds, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

const Vault = (() => {
  let key = null;
  let salt = null;
  let queue = Promise.resolve();

  async function seal(state) {
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(state)));
    return JSON.stringify({ v: 2, rounds: PBKDF2_ROUNDS, salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(data)) });
  }

  /* Returns the saved state, or null when the passcode is wrong or the data is damaged. */
  async function open(envelopeText, passcode) {
    try {
      const envelope = JSON.parse(envelopeText);
      const envelopeSalt = fromB64(envelope.salt);
      const candidate = await deriveKey(passcode, envelopeSalt, Number(envelope.rounds) || PBKDF2_ROUNDS);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(envelope.iv) }, candidate, fromB64(envelope.data));
      const state = JSON.parse(new TextDecoder().decode(plain));
      if (!isValidState(normalizeState(state))) throw new Error('Saved data has an unexpected shape');
      return { state: normalizeState(state), key: candidate, salt: envelopeSalt };
    } catch (err) {
      if (!(err instanceof DOMException)) console.error('Could not open saved data:', err);
      return null;
    }
  }

  function save(state) {
    if (!key) return Promise.resolve(false);
    queue = queue.then(async () => {
      localStorage.setItem(VAULT_KEY, await seal(state));
      return true;
    }).catch((err) => {
      console.error('Could not save:', err);
      return false;
    });
    return queue;
  }

  return {
    isSupported: () => Boolean(window.crypto && crypto.subtle),
    exists: () => localStorage.getItem(VAULT_KEY) !== null,
    isOpen: () => key !== null,
    async create(passcode, state) {
      salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
      key = await deriveKey(passcode, salt, PBKDF2_ROUNDS);
      return save(state);
    },
    async unlock(passcode) {
      const opened = await open(localStorage.getItem(VAULT_KEY), passcode);
      if (!opened) return null;
      ({ key, salt } = opened);
      return opened.state;
    },
    /* Restores a backup file. It opens with the passcode that was in use when it was saved. */
    async restore(envelopeText, passcode) {
      const opened = await open(envelopeText, passcode);
      if (!opened) return null;
      ({ key, salt } = opened);
      await save(opened.state);
      return opened.state;
    },
    save,
    exportText: () => localStorage.getItem(VAULT_KEY),
    erase() {
      localStorage.removeItem(VAULT_KEY);
      key = null;
      salt = null;
    },
  };
})();
