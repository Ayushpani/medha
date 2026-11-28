// The app's own words, in the language the user picks. What the user SPEAKS is detected separately.

import hi from './lang/hi.js';
import hinglish from './lang/hinglish.js';
import en from './lang/en.js';
import mr from './lang/mr.js';
import bn from './lang/bn.js';
import ta from './lang/ta.js';

export const LANGS = [
  { code: 'hi', name: 'हिन्दी', locale: 'hi-IN', speech: 'hi-IN', wispr: ['hi', 'en'], font: 'Mukta' },
  { code: 'hinglish', name: 'Hinglish', locale: 'en-IN', speech: 'en-IN', wispr: ['hi', 'en'], font: 'Mukta' },
  { code: 'en', name: 'English', locale: 'en-IN', speech: 'en-IN', wispr: ['en', 'hi'], font: 'Mukta' },
  { code: 'mr', name: 'मराठी', locale: 'mr-IN', speech: 'mr-IN', wispr: ['mr', 'hi', 'en'], font: 'Mukta' },
  { code: 'bn', name: 'বাংলা', locale: 'bn-IN', speech: 'bn-IN', wispr: ['bn', 'en', 'hi'], font: 'Noto Sans Bengali' },
  { code: 'ta', name: 'தமிழ்', locale: 'ta-IN', speech: 'ta-IN', wispr: ['ta', 'en'], font: 'Noto Sans Tamil' },
];

const DICTS = { hi, hinglish, en, mr, bn, ta };
let current = 'hi';

export function setLang(code) { current = DICTS[code] ? code : 'hi'; }
export function getLang() { return current; }
export function langInfo(code = current) { return LANGS.find((l) => l.code === code) || LANGS[0]; }

const render = (dict, key, params) => ((dict && dict[key]) ?? en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? ''));

// Hinglish is shown in Roman letters but spoken from the Hindi (Devanagari) version of the same sentence:
// Indian-language voices read Hindi script far better than Roman Hindi. Each rendered Hinglish sentence remembers
// its Hindi twin here, and the voice looks it up.
const spokenTwin = new Map();

export function t(key, params = {}) {
  const text = render(DICTS[current], key, params);
  if (current === 'hinglish' && hi[key]) {
    spokenTwin.set(text, render(hi, key, params));
    if (spokenTwin.size > 400) spokenTwin.delete(spokenTwin.keys().next().value);
  }
  return text;
}

// The Hindi-script version of a sentence made by t(), or null.
export function speechFor(text) {
  return spokenTwin.get(text) || null;
}

// Hinglish uses English-style dates with Hindi day names written in Roman letters.
const HINGLISH_DAYS = ['Ravivaar', 'Somvaar', 'Mangalvaar', 'Budhvaar', 'Guruvaar', 'Shukravaar', 'Shanivaar'];
const HINGLISH_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function locale() { return langInfo().locale + '-u-nu-latn'; }

export function formatDateLong(d) {
  if (current === 'hinglish') return HINGLISH_DAYS[d.getDay()] + ', ' + d.getDate() + ' ' + HINGLISH_MONTHS[d.getMonth()];
  return new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
}

export function formatDateShort(d) {
  if (current === 'hinglish') return d.getDate() + ' ' + HINGLISH_MONTHS[d.getMonth()];
  return new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'long' }).format(d);
}

// "8:00" style for lists; spoken forms use the period word ("subah 8 baje" style) via formatTimeSpoken.
export function formatClock(d) {
  return String(d.getHours()).padStart(2, '0').replace(/^0/, '') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function periodSlot(h) {
  return h < 12 ? 'slot_morning' : h < 16 ? 'slot_afternoon' : h < 20 ? 'slot_evening' : 'slot_night';
}

export function formatTimeSpoken(d) {
  const h = d.getHours();
  const m = d.getMinutes();
  if (current === 'en') {
    return new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: m ? '2-digit' : undefined, hour12: true }).format(d);
  }
  const h12 = ((h + 11) % 12) + 1;
  return t(periodSlot(h)) + ' ' + h12 + (m ? ':' + String(m).padStart(2, '0') : '');
}

function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }

// "aaj shaam 6", "kal subah 8", "Guruvaar, 3 December subah 9"
export function formatWhen(d, now = new Date()) {
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
  let day;
  if (sameDay(d, now)) day = t('today_word');
  else if (sameDay(d, tomorrow)) day = t('tomorrow_word');
  else day = formatDateLong(d);
  return day + ' ' + formatTimeSpoken(d);
}

export function formatToldOn(ms, now = new Date()) {
  const d = new Date(ms);
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return t('today_word');
  if (sameDay(d, yesterday)) return current === 'en' ? 'yesterday' : t('tomorrow_word'); // Hindi "kal" means both
  return formatDateShort(d);
}

// ---------- Medicines, in the chosen language ----------

export function describeDose(dose) {
  if (!dose) return t('dose', { n: 1, unit: t('unit_goli') });
  if (dose.amount === 0.5) return t('half_tab');
  return t('dose', { n: dose.amount, unit: t('unit_' + dose.unit) === 'unit_' + dose.unit ? dose.unit : t('unit_' + dose.unit) });
}

export function describeFood(food) {
  return food ? t('food_' + food) : '';
}

export function describeTimes(med) {
  // "subah 8 baje" already says morning: a slot covered by a clock time is not said twice.
  const slotOf = (c) => { const h = Number(c.split(':')[0]); return h < 12 ? 'morning' : h < 16 ? 'afternoon' : h < 20 ? 'evening' : 'night'; };
  const covered = new Set((med.clock || []).map(slotOf));
  const parts = (med.slots || []).filter((s) => !covered.has(s)).map((s) => t('slot_' + s));
  for (const c of med.clock || []) {
    const [h, m] = c.split(':').map(Number);
    const d = new Date(); d.setHours(h, m, 0, 0);
    parts.push(formatTimeSpoken(d));
  }
  if (!parts.length) return '';
  return parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' ' + t('and_word') + ' ' + parts[parts.length - 1];
}

export function describeDuration(duration) {
  if (!duration) return '';
  if (duration.ongoing || !duration.days) return t('dur_ongoing');
  if (duration.days % 30 === 0) return t('dur_months', { n: duration.days / 30 });
  if (duration.days % 7 === 0) return t('dur_weeks', { n: duration.days / 7 });
  return t('dur_days', { n: duration.days });
}

export function readBack(med, index) {
  const parts = [med.name, describeDose(med.dose), describeTimes(med), describeFood(med.food), describeDuration(med.duration)].filter(Boolean);
  return t('med_readback', { ord: t('med_ord', { n: index + 1 }), parts: parts.join(', ') });
}

export function questionFor(field, med) {
  if (field === 'name') return t('q_name', { src: med.source || '...' });
  if (field === 'time') return t('q_time', { name: med.name || '' });
  return t('q_duration', { name: med.name || '' });
}

// Join list items naturally: "a, b aur c"
export function joinList(items) {
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + ' ' + t('and_word') + ' ' + items[items.length - 1];
}
