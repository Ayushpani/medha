// The phone itself: torch, alarms, timers, opening apps, music, maps, SMS, battery, location and SOS.
// Inside the Android app (Capacitor) the native MedhaDevice plugin does the real thing: a Clock-app alarm,
// a direct call, launching any installed app by its name. In a browser the same requests fall back to what
// the web allows: links that open the right app, the camera's torch, and Medha's own reminders for alarms.

const cap = typeof window !== 'undefined' ? window.Capacitor : null;
// The APK serves the page from https://localhost with Capacitor's bridge injected.
export const isNativeApp = Boolean(cap && typeof cap.nativePromise === 'function' && (!cap.isNativePlatform || cap.isNativePlatform()));

// Capacitor 7 no longer fills Capacitor.Plugins for app plugins, so native methods are called through the bridge.
export function nativeCall(method, options = {}, plugin = 'MedhaDevice') {
  if (!isNativeApp) return Promise.reject(new Error('not_native'));
  return cap.nativePromise(plugin, method, options);
}
export const hasNative = () => isNativeApp;

// Native events (speech level and partial words while listening). Returns a function that removes the listener.
export function onNative(eventName, fn, plugin = 'MedhaDevice') {
  if (!isNativeApp || typeof cap.nativeCallback !== 'function') return () => {};
  let id = null;
  const r = cap.nativeCallback(plugin, 'addListener', { eventName }, (data) => fn(data));
  Promise.resolve(r).then((v) => { id = v; });
  return () => { if (id != null) cap.nativePromise(plugin, 'removeListener', { eventName, callbackId: id }).catch(() => {}); };
}

// ---------- Torch ----------

let torchStream = null;

export async function torch(on) {
  if (isNativeApp) { try { await nativeCall('torch', { on }); return true; } catch { return false; } }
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
  if (!isNativeApp) return false;
  try { await nativeCall('setAlarm', { hour, minute, label: label || 'Medha' }); return true; } catch { return false; }
}

export async function setTimer({ seconds, label }) {
  if (!isNativeApp) return false;
  try { await nativeCall('setTimer', { seconds, label: label || 'Medha' }); return true; } catch { return false; }
}

// ---------- Calls ----------

// Native: dials straight away (after the elder's "haan"). Web: false, and the caller shows the dialer link.
export async function directCall(phone) {
  if (!isNativeApp) return false;
  try { await nativeCall('call', { number: '+91' + String(phone).replace(/\D/g, '').slice(-10) }); return true; } catch { return false; }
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
  if (isNativeApp) {
    try { const r = await nativeCall('openApp', { name }); if (r && r.opened) return { opened: true, label: r.label || name }; } catch { /* not installed */ }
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
  if (isNativeApp) { try { await nativeCall('openUrl', { url }); return true; } catch { return false; } }
  return false;
}

// ---------- Battery and location ----------

export async function battery() {
  if (isNativeApp) { try { return await nativeCall('battery'); } catch { /* fall through */ } }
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

const LN = 'LocalNotifications';
export const nativeReminders = isNativeApp;
let lastNative = '';

function numericId(id) {
  let h = 0;
  for (const ch of String(id)) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return Math.abs(h) % 2147483647;
}

export async function scheduleNative(items) {
  if (!isNativeApp) return false;
  const key = JSON.stringify(items);
  if (key === lastNative) return true;
  try {
    const perm = await nativeCall('checkPermissions', {}, LN);
    if (perm.display !== 'granted' && (await nativeCall('requestPermissions', {}, LN)).display !== 'granted') return false;
    const pending = await nativeCall('getPending', {}, LN);
    if (pending.notifications.length) await nativeCall('cancel', { notifications: pending.notifications.map((n) => ({ id: n.id })) }, LN);
    const future = items.filter((it) => it.at > Date.now() + 5000);
    if (future.length) {
      await nativeCall('schedule', {
        notifications: future.map((it) => ({
          id: numericId(it.id), title: it.title, body: it.body,
          schedule: { at: new Date(it.at).toISOString(), allowWhileIdle: true },
          extra: { remind: it.id },
        })),
      }, LN);
    }
    lastNative = key;
    return true;
  } catch {
    return false;
  }
}

// ---------- The phone's own speech and voice (Android app) ----------
// Used when the server is unreachable or has no speech keys: Android's recognizer and text-to-speech.

export async function nativeListen({ lang, onPartial, onLevel }) {
  const offPartial = onPartial ? onNative('listenPartial', (d) => onPartial(d.text || '')) : () => {};
  const offLevel = onLevel ? onNative('listenLevel', (d) => onLevel(d.level || 0)) : () => {};
  try {
    const r = await nativeCall('listen', { lang });
    return { text: (r && r.text) || '', cancelled: Boolean(r && r.cancelled) };
  } finally {
    offPartial(); offLevel();
  }
}
export const nativeStopListening = () => nativeCall('stopListening').catch(() => {});
export const nativeCancelListening = () => nativeCall('cancelListening').catch(() => {});

export async function nativeSpeak(text, { lang, rate } = {}) {
  await nativeCall('speak', { text, lang, rate });
}
export const nativeStopSpeaking = () => nativeCall('stopSpeaking').catch(() => {});

// ---------- Contacts and calendar (Android app) ----------

export async function findContacts(name) {
  if (!isNativeApp || !name) return [];
  try { return (await nativeCall('findContacts', { name })).contacts || []; } catch { return []; }
}

// Adds the event to the phone's calendar (a Google account's calendar when there is one).
export async function addToPhoneCalendar({ title, start, end, notes }) {
  if (!isNativeApp) return null;
  try { return await nativeCall('addCalendarEvent', { title, start, end, notes, remindBefore: 15 }); } catch { return null; }
}

// Web: a Google Calendar link with the event filled in (one tap to save).
export function googleCalendarLink({ title, start, end, notes }) {
  const fmt = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const params = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: fmt(start) + '/' + fmt(end || start + 30 * 60000), details: notes || 'Medha' });
  return 'https://calendar.google.com/calendar/render?' + params.toString();
}
