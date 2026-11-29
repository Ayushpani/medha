// Notes: turn lines the person dictated into a clean note, as points or as a hisaab (money) table.
// One AI call per note, at the end. The phone keeps the raw lines and has its own fallback, so nothing is lost
// if this fails. The model only tidies; it must not add facts.

import { chatJSON } from './llm.js';

const SYSTEM = `You tidy a note that a person in India dictated to their phone, line by line. The lines come from speech-to-text and may contain small recognition errors, in any Indian language or a mix.

Return ONLY one JSON object:
{"kind":"points" | "hisaab","title":"<2 to 5 words>","points":["..."],"rows":[{"person":"...","item":"...","gave":0,"got":0}]}

Rules:
- Keep the person's own language and script. Hinglish stays Hinglish in Roman letters, Hindi stays Devanagari, Marathi stays Marathi.
- Never add, guess or drop a fact. Keep every name, number, date and amount exactly. Fix a word only when the recognition error is obvious.
- "kind": use the requested kind. If it is "auto", choose "hisaab" when most lines are about money given or received, else "points".
- "points" (kind points): one short point per fact, in the order spoken. Remove filler words ("umm", "aur haan", "likho"). Leave "rows" empty.
- "rows" (kind hisaab): one row per money entry, in the order spoken. Leave "points" empty, except for lines that are not money entries.
  "person": who the money was with. "item": what it was for, short ("" if not said).
  "gave": rupees the user gave, paid or lent to that person. "got": rupees the user received or borrowed from that person.
  "Maine Ramesh ko 500 diye" -> gave 500. "Ramesh ne mujhe 200 diye" / "Ramesh se 200 liye" -> got 200. "Ramesh ne 300 liye" -> gave 300.
  Returning money counts the same way: "Ramesh ne 100 lautaye" / "Ramesh ne 100 wapas kiye" -> got 100; "Maine Ramesh ko 100 lautaye" -> gave 100.
  Numbers only (no ₹, no commas). Put 0 in the column that does not apply.
- "title": a short name for the note in the same language, for example "Sabzi ki list", "Ramesh ka hisaab", "Doctor ki baatein".`;

const num = (v) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[₹,\s]|rs\.?/gi, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};
const str = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// Only the shape the phone expects gets through.
export function cleanNote(json, requested = 'auto') {
  const j = json && typeof json === 'object' ? json : {};
  let kind = j.kind === 'hisaab' || j.kind === 'points' ? j.kind : 'points';
  if (requested === 'points' || requested === 'hisaab') kind = requested;
  const points = (Array.isArray(j.points) ? j.points : []).map((p) => str(p, 300)).filter(Boolean).slice(0, 80);
  const rows = (Array.isArray(j.rows) ? j.rows : []).map((r) => ({
    person: str(r && r.person, 60), item: str(r && r.item, 120), gave: num(r && r.gave), got: num(r && r.got),
  })).filter((r) => r.person || r.item || r.gave || r.got).slice(0, 80);
  if (kind === 'hisaab' && !rows.length) kind = 'points';
  return { kind, title: str(j.title, 60), points, rows };
}

export async function structureNote({ lines, kind = 'auto', lang }) {
  const list = (Array.isArray(lines) ? lines : []).map((l) => str(l, 400)).filter(Boolean).slice(0, 60);
  if (!list.length) throw Object.assign(new Error('no lines'), { code: 'no_lines' });
  const user = JSON.stringify({ requestedKind: kind, appLanguage: lang || null, lines: list });
  const { json } = await chatJSON([{ role: 'system', content: SYSTEM }, { role: 'user', content: user }], { timeoutMs: 6000, budgetMs: 9000 });
  return cleanNote(json, kind);
}
