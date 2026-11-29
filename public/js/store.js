// Everything the elder tells the app lives on the phone (localStorage).
// Only medicine names, times, upcoming events and today's status are shared with the family view.
// Memories, people, photos and private things never leave the phone, except the non-private memories
// sent to the thinking agent to answer a question (and never stored there).

import { doseTimes } from './parser.js';

const KEY = 'medha-v1';
const LEGACY_KEYS = ['yaad-saarthi-v2']; // the app's name before Medha
const OLD_KEY = 'yaad-saarthi-v1';
const MISSED_AFTER_MIN = 30;

function randomId(len = 16) {
  const chars = 'abcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => chars[b % chars.length]).join('');
}

export const newId = (prefix) => prefix + Date.now().toString(36) + randomId(4);

function fresh() {
  return {
    v: 2,
    setup: false,
    name: '',
    appLang: null,
    deviceId: randomId(20),
    familyCode: makeCode(),
    settings: { rate: 0.95, large: false },
    memories: [],
    people: [],
    events: [],
    notes: [],           // dictated notes and hisaab tables, newest first
    meds: [],
    log: {},
    alerts: [],
    lock: null,          // { credId, prf, salt }
    lockLog: [],         // failed unlock attempts, shown to the elder later
    lastCheckin: null,
    history: [],
  };
}

function load() {
  try {
    let saved = JSON.parse(localStorage.getItem(KEY));
    for (const k of LEGACY_KEYS) if (!saved) saved = JSON.parse(localStorage.getItem(k));
    if (saved && saved.deviceId) return { ...fresh(), ...saved, settings: { ...fresh().settings, ...saved.settings } };
    // Carry medicines over from the first prototype.
    const old = JSON.parse(localStorage.getItem(OLD_KEY));
    if (old && Array.isArray(old.meds)) {
      return { ...fresh(), name: old.name || '', familyCode: old.familyCode || makeCode(), meds: old.meds, log: old.log || {}, alerts: old.alerts || [] };
    }
  } catch { /* storage unavailable or corrupted */ }
  return fresh();
}

export const state = load();

const listeners = new Set();
export function onChange(fn) { listeners.add(fn); }

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode or full: keep in memory */ }
  listeners.forEach((fn) => fn());
}

export function dateKey(d = new Date()) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function atTime(day, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(day);
  d.setHours(h, m, 0, 0);
  return d;
}

// ---------- Memories ----------

export function addMemory(m) {
  const now = Date.now();
  const memory = {
    id: newId('y'),
    text: m.text,
    subject: m.subject || m.text.split(' ').slice(0, 3).join(' '),
    kind: m.kind || 'note',
    private: Boolean(m.private),
    enc: m.enc || null,
    person: m.person || null,
    amount: m.amount || null,
    direction: m.direction || null,
    createdAt: now,
    updatedAt: now,
  };
  if (memory.enc) memory.text = '';
  state.memories.push(memory);
  save();
  return memory;
}

export function updateMemory(id, patch) {
  const m = state.memories.find((x) => x.id === id);
  if (!m) return null;
  Object.assign(m, patch, { updatedAt: Date.now() });
  save();
  return m;
}

export function removeMemory(id) {
  state.memories = state.memories.filter((m) => m.id !== id);
  save();
}

export function getMemory(id) { return state.memories.find((m) => m.id === id) || null; }

// ---------- People ----------

export function upsertPerson({ name, relation, phone, upi }) {
  const key = (s) => String(s || '').toLowerCase().replace(/\bji\b/g, '').replace(/\s+/g, ' ').trim();
  let p = state.people.find((x) => (name && key(x.name) === key(name)) || (relation && !name && x.relation === relation));
  if (!p && relation) p = state.people.find((x) => x.relation === relation && (!name || key(x.name) === key(relation)));
  if (!p) {
    p = { id: newId('p'), name: name || relation, relation: relation || null, phone: null, upi: null, createdAt: Date.now() };
    state.people.push(p);
  }
  if (name && key(p.name) === key(p.relation) && key(name) !== key(relation)) p.name = name;
  if (relation) p.relation = relation;
  if (phone) p.phone = phone;
  if (upi) p.upi = upi;
  save();
  return p;
}

export function removePerson(id) {
  state.people = state.people.filter((p) => p.id !== id);
  save();
}

// ---------- Events (one-off reminders) ----------

export function addEvent({ title, at, remindAt }) {
  const e = { id: newId('e'), title, at, remindAt: remindAt || at, done: false, notified: false, snoozeUntil: null, createdAt: Date.now() };
  state.events.push(e);
  state.events.sort((a, b) => a.at - b.at);
  save();
  return e;
}

export function addNote(n) {
  const note = { id: newId('n'), createdAt: Date.now(), kind: 'points', title: '', points: [], rows: [], lines: [], ...n };
  state.notes = [note, ...(state.notes || [])].slice(0, 200);
  save();
  return note;
}

export function removeNote(id) {
  state.notes = (state.notes || []).filter((n) => n.id !== id);
  save();
}

export function removeEvent(id) {
  state.events = state.events.filter((e) => e.id !== id);
  save();
}

export function upcomingEvents(now = Date.now()) {
  return state.events.filter((e) => !e.done && e.at > now - 2 * 3_600_000).sort((a, b) => a.at - b.at);
}

export function dueEvents(now = Date.now()) {
  return state.events.filter((e) => !e.done && !e.notified && (e.snoozeUntil || e.remindAt) <= now && now - e.remindAt < 12 * 3_600_000);
}

export function markEvent(id, patch) {
  const e = state.events.find((x) => x.id === id);
  if (e) { Object.assign(e, patch); save(); }
}

// Old finished events are dropped after a week.
export function pruneEvents() {
  const cutoff = Date.now() - 120 * 86_400_000;   // the calendar shows four months back
  const before = state.events.length;
  state.events = state.events.filter((e) => e.at > cutoff);
  if (state.events.length !== before) save();
}

// ---------- Medicines ----------

export function isActive(med, day = new Date()) {
  const start = new Date(med.startDate + 'T00:00:00');
  const today = new Date(dateKey(day) + 'T00:00:00');
  if (today < start) return false;
  if (!med.duration || med.duration.ongoing || !med.duration.days) return true;
  const end = new Date(start);
  end.setDate(end.getDate() + med.duration.days);
  return today < end;
}

export function daysLeft(med, day = new Date()) {
  if (!med.duration || med.duration.ongoing || !med.duration.days) return null;
  const start = new Date(med.startDate + 'T00:00:00');
  const today = new Date(dateKey(day) + 'T00:00:00');
  return Math.max(0, med.duration.days - Math.round((today - start) / 86_400_000));
}

// Every dose due on a day, in time order, with its current status.
export function dosesOn(now = new Date()) {
  const day = dateKey(now);
  const dayLog = state.log[day] || {};
  const doses = [];
  for (const med of state.meds) {
    if (!isActive(med, now)) continue;
    for (const time of doseTimes(med)) {
      const due = atTime(now, time);
      // A medicine added at 3 pm has no 8 am dose on its first day.
      if (med.startDate === day && due.getTime() < med.createdAt) continue;
      const key = med.id + '|' + time;
      const entry = dayLog[key];
      let status = entry ? entry.status : 'pending';
      if (status === 'snoozed' && Date.now() >= entry.snoozeUntil) status = 'due';
      if (status === 'pending' && Date.now() >= due.getTime() && dateKey() === day) status = 'due';
      doses.push({ med, time, key, due, status, entry });
    }
  }
  return doses.sort((a, b) => a.due - b.due);
}

export const todayDoses = () => dosesOn(new Date());

export function tomorrowDoses() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(0, 0, 0, 0);
  return dosesOn(d);
}

export function setStatus(key, status, extra = {}) {
  const day = dateKey();
  state.log[day] = state.log[day] || {};
  state.log[day][key] = { status, at: Date.now(), ...extra };
  const keys = Object.keys(state.log).sort();
  while (keys.length > 14) delete state.log[keys.shift()];
  save();
}

// Doses that passed their window without an answer become "missed" and raise a family alert.
export function sweepMissed(alertText) {
  const now = Date.now();
  let changed = false;
  for (const d of todayDoses()) {
    if (d.status !== 'due') continue;
    const base = d.entry && d.entry.snoozeUntil ? d.entry.snoozeUntil : d.due.getTime();
    if (now - base >= MISSED_AFTER_MIN * 60_000) {
      state.log[dateKey()] = state.log[dateKey()] || {};
      state.log[dateKey()][d.key] = { status: 'missed', at: now };
      state.alerts.push({ at: now, text: alertText(d) });
      state.alerts = state.alerts.slice(-20);
      changed = true;
    }
  }
  if (changed) save();
  return changed;
}

export function addMedicines(drafts) {
  const now = Date.now();
  for (const d of drafts) {
    state.meds.push({
      id: d.id || newId('m'),
      name: d.name,
      dose: d.dose || { amount: 1, unit: 'goli' },
      slots: d.slots || [],
      clock: d.clock || [],
      food: d.food || null,
      duration: d.duration || { days: null, ongoing: true },
      startDate: dateKey(),
      createdAt: now,
    });
  }
  save();
}

export function removeMedicine(id) {
  state.meds = state.meds.filter((m) => m.id !== id);
  try { localStorage.removeItem('yaad-photo-' + id); } catch { /* ignore */ }
  save();
}

export function resetAll() {
  const keep = { deviceId: state.deviceId, familyCode: state.familyCode, appLang: state.appLang, name: state.name, setup: state.setup, settings: state.settings };
  for (const m of state.meds) { try { localStorage.removeItem('yaad-photo-' + m.id); } catch { /* ignore */ } }
  Object.assign(state, fresh(), keep);
  save();
}

// ---------- Photos of medicine strips (kept on the phone only) ----------

export function getPhoto(id) {
  try { return localStorage.getItem('yaad-photo-' + id); } catch { return null; }
}

export function setPhoto(id, dataUrl) {
  try { localStorage.setItem('yaad-photo-' + id, dataUrl); } catch { /* storage full */ }
  listeners.forEach((fn) => fn());
}

export function shrinkImage(file, max = 420) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(img.src);
      resolve(canvas.toDataURL('image/jpeg', 0.75));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

// ---------- Conversation history (short, for follow-up questions) ----------

export function pushHistory(role, text) {
  state.history.push({ role, text: String(text).slice(0, 300), at: Date.now() });
  state.history = state.history.filter((h) => Date.now() - h.at < 30 * 60_000).slice(-8);
  save();
}
