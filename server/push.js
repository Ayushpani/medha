// Reminders that arrive even when the app is closed, through standard Web Push.
// The server makes its own VAPID keys on first start (no account or key needed) and keeps them in data/.
// Each phone sends its next 48 hours of reminders; the server only knows a time and a short title.

import webpush from 'web-push';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

let ready = false;
let publicKey = '';
let dataDir = '';
const devices = new Map(); // deviceId -> { subscription, items: [{ id, at, title, body, sent }] }
let saveTimer = null;

export function pushReady() { return ready; }
export function pushPublicKey() { return publicKey; }

async function loadJSON(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; }
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await mkdir(dataDir, { recursive: true });
      await writeFile(path.join(dataDir, 'push.json'), JSON.stringify(Object.fromEntries(devices)));
    } catch (err) {
      console.warn('Could not save push data:', err.message);
    }
  }, 800);
}

export async function initPush(dir) {
  dataDir = dir;
  try {
    let keys = process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
      ? { publicKey: process.env.VAPID_PUBLIC_KEY.trim(), privateKey: process.env.VAPID_PRIVATE_KEY.trim() }
      : await loadJSON(path.join(dir, 'vapid.json'));
    if (!keys || !keys.publicKey) {
      keys = webpush.generateVAPIDKeys();
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, 'vapid.json'), JSON.stringify(keys));
    }
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:yaad-saarthi@example.com', keys.publicKey, keys.privateKey);
    publicKey = keys.publicKey;
    const saved = await loadJSON(path.join(dir, 'push.json'));
    if (saved) for (const [id, entry] of Object.entries(saved)) devices.set(id, entry);
    ready = true;
    setInterval(tick, 20_000).unref();
  } catch (err) {
    console.warn('Push reminders disabled:', err.message);
  }
}

const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export function subscribe(deviceId, subscription) {
  if (!ID_RE.test(deviceId || '') || !subscription || typeof subscription.endpoint !== 'string') return false;
  if (!/^https:\/\//.test(subscription.endpoint)) return false;
  const entry = devices.get(deviceId) || { items: [] };
  entry.subscription = { endpoint: subscription.endpoint, keys: subscription.keys || {} };
  devices.set(deviceId, entry);
  if (devices.size > 10_000) devices.delete(devices.keys().next().value);
  scheduleSave();
  return true;
}

export function setSchedule(deviceId, items) {
  if (!ID_RE.test(deviceId || '') || !Array.isArray(items)) return false;
  const entry = devices.get(deviceId) || { items: [] };
  const sentIds = new Set((entry.items || []).filter((i) => i.sent).map((i) => i.id + '@' + i.at));
  const horizon = Date.now() + 3 * 86_400_000;
  entry.items = items
    .filter((i) => i && typeof i.id === 'string' && Number.isFinite(i.at) && i.at < horizon && i.at > Date.now() - 3_600_000)
    .slice(0, 60)
    .map((i) => ({
      id: i.id.slice(0, 80), at: i.at, title: String(i.title || '').slice(0, 80), body: String(i.body || '').slice(0, 160),
      sent: sentIds.has(i.id.slice(0, 80) + '@' + i.at),
    }));
  devices.set(deviceId, entry);
  scheduleSave();
  return true;
}

async function tick() {
  const now = Date.now();
  let changed = false;
  for (const [id, entry] of devices) {
    if (!entry.subscription) continue;
    for (const item of entry.items || []) {
      if (item.sent || item.at > now) continue;
      item.sent = true;
      changed = true;
      if (now - item.at > 30 * 60_000) continue; // too late to be useful
      try {
        await webpush.sendNotification(entry.subscription, JSON.stringify({
          title: item.title, body: item.body, tag: item.id, url: '/?remind=' + encodeURIComponent(item.id),
        }), { TTL: 1800, urgency: 'high' });
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) { entry.subscription = null; }
        else console.warn('Push failed for', id, err.statusCode || err.message);
      }
    }
    entry.items = (entry.items || []).filter((i) => i.at > now - 86_400_000);
  }
  if (changed) scheduleSave();
}
