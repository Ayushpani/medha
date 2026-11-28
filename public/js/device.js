// The phone itself: torch, alarms, timers, opening apps, music, maps, SMS, battery, location and SOS.
// Inside the Android app (Capacitor) the native MedhaDevice plugin does the real thing: a Clock-app alarm,
// a direct call, launching any installed app by its name. In a browser the same requests fall back to what
// the web allows: links that open the right app, the camera's torch, and Medha's own reminders for alarms.

const cap = typeof window !== 'undefined' ? window.Capacitor : null;
export const isNativeApp = Boolean(cap && cap.isNativePlatform && cap.isNativePlatform());
const plugin = isNativeApp && cap.Plugins ? cap.Plugins.MedhaDevice : null;
export const hasNative = (method) => Boolean(plugin && typeof plugin[method] === 'function');

// ---------- Torch ----------

let torchStream = null;

export async function torch(on) {
  if (hasNative('torch')) { await plugin.torch({ on }); return true; }
  if (!on) {
    if (torchStream) torchStream.getTracks().forEach((tr) => tr.stop());
    torchStream = null;
    return true;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
  try {
    torchStream = torchStream || await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
    const track = torchStream.getVideoTracks()[0];
    const caps = track.getCapabilities ? track.getCapabilities() : {};
    if (!caps.torch) { torchStream.getTracks().forEach((tr) => tr.stop()); torchStream = null; return false; }
    await track.applyConstraints({ advanced: [{ torch: true }] });
    return true;
  } catch {
    if (torchStream) torchStream.getTracks().forEach((tr) => tr.stop());
    torchStream = null;
    return false;
  }
}

export const torchIsOn = () => Boolean(torchStream);

// ---------- Alarms and timers ----------
// Native: a real alarm in the phone's Clock app. Web: returns false, and the caller sets a Medha reminder instead.

export async function setAlarm({ hour, minute, label }) {
  if (!hasNative('setAlarm')) return false;
  try { await plugin.setAlarm({ hour, minute, label: label || 'Medha' }); return true; } catch { return false; }
}

export async function setTimer({ seconds, label }) {
  if (!hasNative('setTimer')) return false;
  try { await plugin.setTimer({ seconds, label: label || 'Medha' }); return true; } catch { return false; }
}

// ---------- Calls ----------

// Native: dials straight away (after the elder's "haan"). Web: false, and the caller shows the dialer link.
export async function directCall(phone) {
  if (!hasNative('call')) return false;
  try { await plugin.call({ number: '+91' + String(phone).replace(/\D/g, '').slice(-10) }); return true; } catch { return false; }
}

// ---------- Opening apps ----------

// Names people say, mapped to links that Android opens in the app itself when it is installed.
const WEB_APPS = [
  { keys: ['youtube', 'यूट्यूब', 'you tube'], url: 'https://www.youtube.com/', label: 'YouTube' },
  { keys: ['whatsapp', 'व्हाट्सएप', 'watsapp', 'whats app'], url: 'https://wa.me/', label: 'WhatsApp' },
  { keys: ['maps', 'map', 'naksha', 'नक्शा', 'google map'], url: 'https://maps.google.com/', label: 'Google Maps' },
  { keys: ['gmail', 'email', 'mail'], url: 'https://mail.google.com/', label: 'Gmail' },
  { keys: ['facebook', 'fb'], url: 'https://www.facebook.com/', label: 'Facebook' },
  { keys: ['instagram', 'insta'], url: 'https://www.instagram.com/', label: 'Instagram' },
  { keys: ['paytm'], url: 'paytmmp://', label: 'Paytm' },
  { keys: ['phonepe', 'phone pe'], url: 'phonepe://', label: 'PhonePe' },
  { keys: ['gpay', 'google pay', 'g pay', 'tez'], url: 'tez://upi/', label: 'Google Pay' },
  { keys: ['camera', 'कैमरा'], url: null, label: 'Camera' },
  { keys: ['news', 'khabar', 'samachar', 'समाचार'], url: 'https://news.google.com/?hl=hi&gl=IN&ceid=IN:hi', label: 'Google News' },
  { keys: ['cricket', 'score'], url: 'https://www.google.com/search?q=cricket+score', label: 'Cricket score' },
  { keys: ['weather', 'mausam', 'मौसम'], url: 'https://www.google.com/search?q=weather', label: 'Weather' },
];

function findWebApp(name) {
  const n = String(name || '').toLowerCase();
  return WEB_APPS.find((a) => a.keys.some((k) => n.includes(k))) || null;
}

// Returns { opened } when the native app launched it, or { href, label } for the caller to show as a button.
export async function openApp(name) {
  if (hasNative('openApp')) {
    try { const r = await plugin.openApp({ name }); if (r && r.opened) return { opened: true, label: r.label || name }; } catch { /* not installed */ }
  }
  const app = findWebApp(name);
  if (!app || !app.url) return { href: null, label: app ? app.label : name };
  return { href: app.url, label: app.label };
}

export const youtubeLink = (query) => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query || 'bhajan');
export const mapsLink = (query, directions) => (directions
  ? 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(query)
  : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query));
export const smsLink = (phone, body) => 'sms:' + (phone ? '+91' + String(phone).replace(/\D/g, '').slice(-10) : '') + '?body=' + encodeURIComponent(body || '');

// Native: open a link outside the app (YouTube, Maps). Web: the caller shows it as a button.
export async function openUrl(url) {
  if (hasNative('openUrl')) { try { await plugin.openUrl({ url }); return true; } catch { return false; } }
  return false;
}

// ---------- Battery and location ----------

export async function battery() {
  if (hasNative('battery')) { try { return await plugin.battery(); } catch { /* fall through */ } }
  if (!navigator.getBattery) return null;
  const b = await navigator.getBattery();
  return { level: Math.round(b.level * 100), charging: b.charging };
}

export function location(timeoutMs = 8000) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 },
    );
  });
}

export const placeLink = (loc) => 'https://maps.google.com/?q=' + loc.lat.toFixed(5) + ',' + loc.lon.toFixed(5);

// ---------- Reminders inside the Android app ----------
// Web Push does not reach an app's WebView, so the APK schedules the same reminders as phone notifications,
// which ring even when Medha is closed. items: [{ id, at, title, body }] from the app's schedule.

const notifier = isNativeApp && cap.Plugins ? cap.Plugins.LocalNotifications : null;
export const nativeReminders = Boolean(notifier);
let lastNative = '';

function numericId(id) {
  let h = 0;
  for (const ch of String(id)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return Math.abs(h) % 2147483647;
}

export async function scheduleNative(items) {
  if (!notifier) return false;
  const key = JSON.stringify(items);
  if (key === lastNative) return true;
  try {
    const perm = await notifier.checkPermissions();
    if (perm.display !== 'granted' && (await notifier.requestPermissions()).display !== 'granted') return false;
    const pending = await notifier.getPending();
    if (pending.notifications.length) await notifier.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
    const future = items.filter((it) => it.at > Date.now() + 5000);
    if (future.length) {
      await notifier.schedule({
        notifications: future.map((it) => ({
          id: numericId(it.id), title: it.title, body: it.body,
          schedule: { at: new Date(it.at), allowWhileIdle: true },
          extra: { remind: it.id },
        })),
      });
    }
    lastNative = key;
    return true;
  } catch {
    return false;
  }
}
