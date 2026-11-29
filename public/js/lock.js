// The fingerprint / face lock for private memories, using the phone's own check (WebAuthn passkeys).
// The app never sees the fingerprint: the phone checks it and only says yes or no.
// Where the browser supports the PRF extension, the passkey also gives us an encryption key,
// so private memories are stored encrypted and can only be read after the check.
// Limitation: on the web the phone may offer its screen PIN as a fallback.
// Android WebViews have no WebAuthn, so inside the Android app the lock is native (MedhaDevicePlugin.lockSetup /
// lockOpen): a Keystore key usable only after a strong biometric wraps the memory key. Same AES-GCM either way.

import { isNativeApp, nativeCall } from './device.js';
import { t } from './i18n.js';

const enc = new TextEncoder();
const dec = new TextDecoder();

const b64u = {
  from(buf) { return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
  to(str) {
    const s = str.replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(s + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
  },
};

let cachedKey = null;
let cachedUntil = 0;

const raw = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const promptText = () => ({ title: 'Medha', subtitle: t('r_private_ask'), cancel: t('cancel') });

export async function lockSupported() {
  if (isNativeApp) {
    try { return Boolean((await nativeCall('lockAvailable')).available); } catch { return false; }
  }
  try {
    return Boolean(window.PublicKeyCredential && window.isSecureContext
      && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

async function keyFromPrf(bytes) {
  return crypto.subtle.importKey('raw', bytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

// Create the passkey. Returns { credId, prf, salt } to keep in state, or throws.
export async function setupLock(displayName) {
  if (isNativeApp) {
    const r = await nativeCall('lockSetup', promptText());
    cachedKey = await keyFromPrf(raw(r.key));
    cachedUntil = Date.now() + 120_000;
    return { native: true, prf: true, wrapped: r.wrapped, iv: r.iv };
  }
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'Medha' },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'medha', displayName: displayName || 'Medha' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60_000,
      extensions: { prf: { eval: { first: salt } } },
    },
  });
  const ext = cred.getClientExtensionResults ? cred.getClientExtensionResults() : {};
  const lock = { credId: b64u.from(cred.rawId), prf: Boolean(ext.prf && ext.prf.enabled), salt: b64u.from(salt) };
  // Some browsers return the PRF output at creation; keep the key briefly so the first save needs no second touch.
  if (ext.prf && ext.prf.results && ext.prf.results.first) {
    cachedKey = await keyFromPrf(ext.prf.results.first);
    cachedUntil = Date.now() + 120_000;
  }
  return lock;
}

// Ask for the fingerprint. Resolves to { ok: true, key } (key may be null without PRF) or { ok: false }.
// fresh: always ask (reading a secret); otherwise a check from the last two minutes is reused (saving one).
export async function unlock(lock, { fresh = false } = {}) {
  if (!lock) return { ok: false };
  if (!fresh && cachedKey && Date.now() < cachedUntil) return { ok: true, key: cachedKey };
  if (lock.native) {
    if (!isNativeApp) return { ok: false };
    try {
      const r = await nativeCall('lockOpen', { ...promptText(), wrapped: lock.wrapped, iv: lock.iv });
      cachedKey = await keyFromPrf(raw(r.key));
      cachedUntil = Date.now() + 120_000;
      return { ok: true, key: cachedKey };
    } catch {
      return { ok: false };
    }
  }
  try {
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ type: 'public-key', id: b64u.to(lock.credId), transports: ['internal'] }],
        userVerification: 'required',
        timeout: 60_000,
        extensions: lock.prf ? { prf: { eval: { first: b64u.to(lock.salt) } } } : undefined,
      },
    });
    const ext = assertion.getClientExtensionResults ? assertion.getClientExtensionResults() : {};
    let key = null;
    if (ext.prf && ext.prf.results && ext.prf.results.first) {
      key = await keyFromPrf(ext.prf.results.first);
      cachedKey = key;
      cachedUntil = Date.now() + 120_000;
    }
    return { ok: true, key };
  } catch {
    return { ok: false };
  }
}

export function forgetKey() { cachedKey = null; cachedUntil = 0; }

export async function encryptText(key, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
  return { iv: b64u.from(iv), ct: b64u.from(ct) };
}

export async function decryptText(key, box) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u.to(box.iv) }, key, b64u.to(box.ct));
  return dec.decode(pt);
}
