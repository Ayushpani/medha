// Talks to the server's thinking agent. Builds the context from what is on the phone.
// Private memories go out as subject + id only, never their content.

import { state, todayDoses, upcomingEvents } from './store.js';
import { doseTimes } from './parser.js';
import { getLang } from './i18n.js';
import { relevantMemories, findPeople } from './brain.js';

function localISO(d) {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes())
    + sign + pad(off / 60) + ':' + pad(off % 60);
}

const ymd = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

// The server reads at most 40 people. With the phone's whole contact list imported that would cut off most names,
// so the people named in the sentence go first, then family, then the rest.
export function relevantPeople(query, people = state.people, max = 40) {
  const named = findPeople(query, people).map((r) => r.person);
  const family = people.filter((p) => p.relation);
  return [...new Set([...named, ...family, ...people])].slice(0, max);
}

// Only the memories that matter for this sentence (plus the latest ones) are sent, so the request stays small
// and fast even after years of use, and a six-month-old memory is still found.
export function buildContext(pendingSummary, query = '') {
  const now = new Date();
  return {
    now: localISO(now),
    weekday: now.toLocaleDateString('en-IN', { weekday: 'long' }),
    appLanguage: getLang(),
    userName: state.name,
    memories: relevantMemories(query, state.memories).map((m) => ({
      id: m.id, subject: m.subject, text: m.private ? undefined : m.text, private: m.private || undefined, told: ymd(m.updatedAt || m.createdAt),
    })),
    people: relevantPeople(query).map((p) => ({ name: p.name, relation: p.relation, hasPhone: Boolean(p.phone), hasUpi: Boolean(p.upi) })),
    medicines: state.meds.map((m) => ({ name: m.name, times: doseTimes(m) })),
    today: todayDoses().map((d) => ({ time: d.time, what: d.med.name, status: d.status })),
    upcoming: upcomingEvents().slice(0, 15).map((e) => ({ at: localISO(new Date(e.at)).slice(0, 16), title: e.title })),
    pending: pendingSummary || null,
  };
}

export async function askAgent(text, pendingSummary) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000); // the server gives up after 8 s and the phone answers
  try {
    const res = await fetch('/api/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // The current sentence is already the last history entry; send it once, as the user message.
      body: JSON.stringify({ text, context: buildContext(pendingSummary, text), history: state.history.slice(0, -1) }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
