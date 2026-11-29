// Alerts for the family. A family member opens the family page and turns on alerts; their phone then gets a
// notification when a dose is skipped, or is still not marked as taken 30 minutes after its time.
// The server checks every minute from the schedule the elder's phone last shared, so the alert goes out even
// when the elder's phone is switched off or lying in a drawer. Only the medicine name and time are sent.

import webpush from 'web-push';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

export const GRACE_MINUTES = 30;
const LATEST_MINUTES = 180;   // after three hours an alert is no longer useful
const pad = (n) => String(n).padStart(2, '0');

// The elder's own date and minute of the day, from the time-zone offset their phone reports (getTimezoneOffset).
export function localClock(ms, tzOffset) {
  const d = new Date(ms - tzOffset * 60_000);
  return { key: d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

// Which doses need an alert right now. entry: what the elder's phone shared; sent: ids already alerted.
export function dueAlerts(entry, nowMs, sent = new Set()) {
  const tz = Number.isFinite(entry.tz) ? entry.tz : -330;   // India, when an older phone did not say
  const { key, minutes } = localClock(nowMs, tz);
  const log = (entry.log && entry.log[key]) || {};
  const out = [];
  for (const m of entry.meds || []) {
    if (!m || !m.active || !Array.isArray(m.times)) continue;
    const added = m.createdAt ? localClock(m.createdAt, tz) : null;
    for (const time of m.times) {
      if (!/^\d{2}:\d{2}$/.test(time)) continue;
      const due = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
      const id = key + '|' + m.id + '|' + time;
      if (sent.has(id)) continue;
      if (added && added.key === key && added.minutes > due) continue;   // added after this dose today
      const status = (log[m.id + '|' + time] || {}).status;
      if (status === 'taken') continue;
      if (status === 'skipped') out.push({ id, kind: 'skipped', name: m.name, time });
      else if (minutes >= due + GRACE_MINUTES && minutes <= due + LATEST_MINUTES) out.push({ id, kind: 'missed', name: m.name, time });
    }
  }
  return out;
}

const TEXT = {
  en: { missed: '{who} has not marked {med} ({time}) as taken.', skipped: '{who} skipped {med} ({time}).', on: 'Alerts are on. You will hear if {who} misses a medicine.', someone: 'Your family member' },
  hinglish: { missed: '{who} ne {time} ki {med} abhi tak li nahi hai.', skipped: '{who} ne {time} ki {med} chhod di.', on: 'Alert chalu hain. {who} ki dawai chhoot gayi to aapko pata chalega.', someone: 'Aapke ghar wale' },
  hi: { missed: '{who} ने {time} की {med} अभी तक नहीं ली है।', skipped: '{who} ने {time} की {med} छोड़ दी।', on: 'अलर्ट चालू हैं। {who} की दवाई छूटी तो आपको पता चलेगा।', someone: 'आपके घर वाले' },
  mr: { missed: '{who} यांनी {time} चं {med} अजून घेतलं नाही.', skipped: '{who} यांनी {time} चं {med} वगळलं.', on: 'अलर्ट चालू आहेत. {who} यांचं औषध चुकलं तर तुम्हाला कळेल.', someone: 'तुमच्या घरचे' },
};
function words(lang) { return TEXT[lang] || TEXT.en; }
function fill(s, v) { return s.replace(/\{(\w+)\}/g, (_, k) => (v[k] == null ? '' : v[k])); }
function clock12(time) {
  const h = Number(time.slice(0, 2));
  return ((h + 11) % 12) + 1 + (time.slice(3) === '00' ? '' : ':' + time.slice(3)) + (h < 12 ? ' am' : ' pm');
}

// ---------- Subscriptions and the check every minute ----------

const subs = new Map();   // code -> { list: [subscription], sent: [ids] }
let file = '';
let saveTimer = null;
let getEntry = () => null;
let ready = () => false;

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, JSON.stringify(Object.fromEntries(subs))); } catch (err) { console.warn('Could not save family alerts:', err.message); }
  }, 600);
}

export async function initFamilyAlerts(dataDir, { entry, pushReady }) {
  file = path.join(dataDir, 'family-alerts.json');
  getEntry = entry;
  ready = pushReady;
  try { for (const [code, v] of Object.entries(JSON.parse(await readFile(file, 'utf8')))) subs.set(code, v); } catch { /* first run */ }
  setInterval(() => { checkAll(Date.now()).catch((err) => console.warn('Family alert check failed:', err.message)); }, 60_000).unref();
}

async function send(sub, payload) {
  try {
    await webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 3 * 3600, urgency: 'high' });
    return true;
  } catch (err) {
    if (err.statusCode === 404 || err.statusCode === 410) return 'gone';
    console.warn('Family alert failed:', err.statusCode || err.message);
    return false;
  }
}

// A family phone asks for alerts. It gets one notification straight away, so they know it works.
export async function addFamilySubscriber(code, subscription) {
  if (!ready() || !subscription || typeof subscription.endpoint !== 'string' || !/^https:\/\//.test(subscription.endpoint)) return false;
  const v = subs.get(code) || { list: [], sent: [] };
  const sub = { endpoint: subscription.endpoint, keys: subscription.keys || {} };
  v.list = [...v.list.filter((s) => s.endpoint !== sub.endpoint), sub].slice(-10);
  subs.set(code, v);
  if (subs.size > 5000) subs.delete(subs.keys().next().value);
  scheduleSave();
  const entry = getEntry(code) || {};
  const w = words(entry.appLang);
  await send(sub, { title: 'Medha', body: fill(w.on, { who: entry.name || w.someone }), tag: 'family-on-' + code, url: '/family.html?code=' + code });
  return true;
}

export async function checkAll(nowMs) {
  if (!ready()) return;
  let changed = false;
  for (const [code, v] of subs) {
    const entry = getEntry(code);
    if (!entry || !v.list.length) continue;
    const sent = new Set(v.sent);
    for (const a of dueAlerts(entry, nowMs, sent)) {
      v.sent.push(a.id);
      changed = true;
      const w = words(entry.appLang);
      const body = fill(w[a.kind], { who: entry.name || w.someone, med: a.name, time: clock12(a.time) });
      const results = await Promise.all(v.list.map((s) => send(s, { title: 'Medha', body, tag: a.id, url: '/family.html?code=' + code })));
      v.list = v.list.filter((_, i) => results[i] !== 'gone');
    }
    v.sent = v.sent.slice(-200);
  }
  if (changed) scheduleSave();
}
