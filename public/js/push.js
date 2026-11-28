// Service worker registration, install prompt and push reminders.

let registration = null;
let installEvent = null;
const installListeners = new Set();

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    registration = await navigator.serviceWorker.register('/sw.js');
    return registration;
  } catch {
    return null;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e;
    installListeners.forEach((fn) => fn());
  });
  window.addEventListener('appinstalled', () => { installEvent = null; installListeners.forEach((fn) => fn()); });
}

export function onInstallChange(fn) { installListeners.add(fn); }
export const canInstall = () => Boolean(installEvent);
export const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

export async function promptInstall() {
  if (!installEvent) return false;
  installEvent.prompt();
  const choice = await installEvent.userChoice.catch(() => null);
  installEvent = null;
  installListeners.forEach((fn) => fn());
  return choice && choice.outcome === 'accepted';
}

export const notificationsSupported = () => 'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator;
export const notificationPermission = () => ('Notification' in window ? Notification.permission : 'unsupported');

function urlBase64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

// Ask permission (must follow a tap) and subscribe this phone for push reminders.
export async function enablePush(deviceId) {
  if (!notificationsSupported()) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission;
  try {
    const reg = registration || await navigator.serviceWorker.ready;
    const res = await fetch('/api/push/key');
    if (!res.ok) return 'granted-local'; // server cannot push; reminders still show while the app is open
    const { key } = await res.json();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) });
    await fetch('/api/push/subscribe', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, subscription: sub.toJSON() }),
    });
    return 'granted';
  } catch {
    return 'granted-local';
  }
}

// Re-send the subscription on each start: free hosts may wipe server data on restart.
export async function refreshPush(deviceId) {
  if (!notificationsSupported() || Notification.permission !== 'granted') return;
  try {
    const reg = registration || await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await fetch('/api/push/subscribe', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId, subscription: sub.toJSON() }),
      });
    } else {
      await enablePush(deviceId);
    }
  } catch { /* offline */ }
}

let lastSchedule = '';
export async function syncSchedule(deviceId, items) {
  const body = JSON.stringify({ deviceId, items });
  if (body === lastSchedule) return;
  try {
    const res = await fetch('/api/push/schedule', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
    if (res.ok) lastSchedule = body;
  } catch { /* offline: next change retries */ }
}

// A local notification while the app is open in the background.
export async function notifyLocal(title, body, tag) {
  if (notificationPermission() !== 'granted') return;
  try {
    const reg = registration || await navigator.serviceWorker.ready;
    await reg.showNotification(title, { body, tag, icon: '/icon.svg', badge: '/icon.svg', requireInteraction: true, data: { url: '/?remind=' + encodeURIComponent(tag) } });
  } catch {
    try { new Notification(title, { body, tag }); } catch { /* ignore */ }
  }
}
