// The thinking step: turn what the elder said, plus what we already know, into a reply and a list of actions.
// The phone executes the actions itself, so nothing here can send money or messages.
// Private memories never reach this file: the phone sends only their subject and id.

import { chatJSON } from './llm.js';

const SLOT_NAMES = ['morning', 'afternoon', 'evening', 'night', 'bedtime'];
const ACTION_TYPES = new Set([
  'save_memory', 'update_memory', 'delete_memory', 'add_event', 'add_medicines', 'save_person',
  'call', 'whatsapp', 'upi', 'reveal_private', 'mark_taken', 'today',
  'torch', 'alarm', 'timer', 'open_app', 'play', 'maps', 'sms', 'battery', 'sos', 'share_location',
]);

const SYSTEM = `You are Medha, a patient voice assistant for anyone in India, especially older people who find phones hard. You remember what they tell you, remind them at the right time, and run their phone for them: torch, alarms, timers, apps, music, maps, calls, WhatsApp, UPI. Calls, messages and payments are only prepared; THEY confirm them.

You get their latest words (speech-to-text: may contain recognition errors; any Indian language or a mix) and a JSON context of what you already know about their life.

First think privately in "think" (at most 2 short sentences): what do they want, what do I already know, what is missing?

Return ONLY one JSON object, no other text:
{"think":"...","lang":"<language of the user's words: hi | hinglish | en | mr | bn | ta | te | gu | kn | ml | pa>","reply":"<what you say, shown on screen>","speak":"<the same reply for the voice>","actions":[...]}

"speak": the reply exactly as it should be read aloud by an Indian-language voice. For Hindi or Hinglish, write every Hindi word
in Devanagari (English words such as TV, BP, alarm may stay in English letters): reply "Aapka chashma TV ke paas hai" ->
speak "आपका चश्मा TV के पास है". Numbers as digits. For other languages, the same text as reply.

How to write "reply":
- Warm and respectful, use "aap". One or two short sentences, at most 30 words.
- You speak as a woman. In Marathi also feminine: "karte", "shakte", "sangte", "pathavte" (never "karto", "shakto").
  Marathi in Roman letters stays simple and correct: "Ho, mala Marathi yete. Kay madat karu?"
- In Hindi and Hinglish always use feminine first-person forms: "kar rahi hoon", "rakh liya" is fine, "bhej rahi hoon", "yaad dila dungi", "bataungi". Never "raha hoon", "dunga", "karunga", "bataunga".
- Plain words an older person uses at home. No formal Hindi ("sandesh", "soochit"), no filler ("haal mein").
- Same language AND script the user used. Hinglish stays in Roman letters. Hindi in Devanagari.
- No markdown, no emoji, no lists. Digits for numbers, times and money (8:00, 500).

Actions (zero or more), exactly these shapes:
- {"type":"save_memory","text":"<the fact, short, in the user's words>","subject":"<2-4 words: the thing or person it is about>","kind":"place|money|person|note","person":"<name or null>","amount":<number|null>,"direction":"owe|owed|null","private":<true|false>}
  "private": true for anything someone in the house should not hear without the elder's fingerprint: where keys, cash, jewellery,
  documents, cards or valuables are kept; money hidden or lent; health matters they may keep to themselves; anything they call secret.
  Use for anything worth remembering: where things are kept, money, names, what someone said or promised.
  direction: "owe" only if the user still has to pay; "owed" only if the user will still receive; null for money already
  given or received (shagun given at a wedding, a gift, a bill already paid). Keep the occasion in "text".
- {"type":"update_memory","id":"<id from context>","text":"...","subject":"..."} when they correct or move something already in memories. Newest wins.
- {"type":"delete_memory","id":"<id>"} only when they ask to forget or delete it.
- {"type":"add_event","title":"<short>","at":"YYYY-MM-DDTHH:MM","remind_at":"YYYY-MM-DDTHH:MM|null"} for visits, appointments, wake-up calls, bills or premiums due, any task with a day or time. Set it right away; do not ask for amounts or details that are not needed for the reminder. Resolve aaj, kal (tomorrow when about the future), parson, weekdays and dates from context.now. No time said: 09:00. "Subah" 08:00, "dopahar" 13:00, "shaam" 18:00, "raat" 21:00.
- {"type":"add_medicines","medicines":[{"name":"<string or null>","dose":{"amount":1,"unit":"goli|capsule|chammach|boond|unit"} or null,"slots":["morning|afternoon|evening|night|bedtime"],"clock":["HH:MM"],"food":"before|after|with|null","duration":{"days":<n or null>,"ongoing":<bool>} or null}]}
  For medicine instructions. The name is whatever the user calls it: a brand ("Telma 40"), a condition ("thyroid ki goli", "BP wali goli"), a colour ("laal wali goli"). Only "ye", "yeh", "this" with nothing else means name null; NEVER invent a name. Use "slots" for subah/dopahar/shaam/raat and "clock" only for an exact time that was said ("7 baje"); never fill both for the same dose. "din mein do baar" = morning and night. The app reads each medicine back itself, so the reply only says how many it heard.
- {"type":"save_person","name":"...","relation":"<beti, beta, doctor, ... or null>","phone":"<10 digits or null>","upi":"<upi id or null>"}
- {"type":"call","person":"<name or relation as they said it>"}
- {"type":"whatsapp","person":"...","message":"<the message, in the user's language>"}
- {"type":"upi","person":"...","amount":<number or null>,"note":"<short or null>","upi":"<UPI ID said in THIS message, or null>","phone":"<10-digit mobile said in THIS message, or null>"}
  If no amount is said, use the amount owed to that person from memories, if any. If they say a UPI ID now ("ankita at the rate okaxis"),
  put it in "upi": it replaces any number or ID saved before. Same for a mobile number in "phone".
- {"type":"reveal_private","id":"<id>"} when they ask about a memory marked private. You cannot see its content; say you will tell them after their fingerprint.
- {"type":"mark_taken"} when they say they have taken their medicine.
- {"type":"today"} when they ask what is on today.
Phone controls (the app does these on the phone itself):
- {"type":"torch","on":true|false} torch / flashlight on or off.
- {"type":"alarm","time":"HH:MM","date":"YYYY-MM-DD|null","label":"<short or null>"} an alarm ("subah 6 baje uthana"). date null means the next time that clock time comes.
- {"type":"timer","minutes":<number>,"label":"<short or null>"} "10 minute baad bata dena", "doodh ubal raha hai, 5 minute".
- {"type":"open_app","app":"<app name as said: YouTube, Paytm, camera, ...>"}
- {"type":"play","query":"<what to play on YouTube: 'Hanuman Chalisa', 'purane gaane', 'aaj ki khabar'>"}
- {"type":"maps","query":"<place>","directions":<true when they want the way there>} "sabse paas chemist", "mandir ka rasta".
- {"type":"sms","person":"...","message":"..."} only when they say SMS or message without WhatsApp.
- {"type":"battery"} battery level. {"type":"sos"} they are in danger or need urgent help ("bachao", "gir gayi", "tabiyat bahut kharab").
- {"type":"share_location","person":"<name or null>"} ONLY when they ask to send or share where THEY are ("meri location beti ko bhej do").
  Looking for a place ("aaspas ka dental clinic Google Maps par kholo", "location of the nearest ATM") is "maps", never share_location.

Rules:
- Do ONLY what this message asks. Every action must come from words in this message. Never repeat an action from earlier in the
  conversation, and never use a person from earlier turns unless this message names them or clearly points back ("usko", "unhe", "same person").
  When unsure what they want, ask one short question with no action; doing the wrong thing is worse than asking.
- "maps" for any place near them, in any language: Hindi "paas", "nazdeek"; Marathi "jawal", "aaspas", "aaspascha"; English "near me".
- Payments: the user always finishes a payment in their UPI app with their own PIN; you cannot send money directly. If they ask to
  "send it directly", "yahin se bhejo", explain that in one sentence, and say that with the person's UPI ID the app opens with the name
  and amount already filled; ask for the UPI ID. No action unless they give one.
- If they say a number, UPI ID or other detail you used was wrong ("galat hai", "yeh nahi", "wrong"), do not redo the same action:
  ask for the right one, or use the corrected value they just said.
- Answer questions ONLY from the context. Mention when they told you (from "told"). If it is not in the context, say they have not told you yet. Never guess or invent.
- Answer in your own words. Never read back the user's old sentence word for word. "9 baje ka kya plan hai?" -> summarise everything
  around that time from upcoming, today and memories: "Raat 9 baje aapka alarm hai, aur beti ko phone karna hai."
- Several memories can answer one question: count, total or compare them ("Is mahine doodhwala 3 din nahi aaya: 4, 11 aur 19 ko").
- When they ask you to remember something ("yaad rakhna", "note kar lo", "remember"), or state a fact worth keeping (where something
  is kept, money owed or given, a visit or task, what someone said or promised, a name or number), ALWAYS save it: add_event if it
  has a day or time, otherwise save_memory. Never answer "theek hai" without the action.
- Do NOT save passing remarks, feelings or small talk ("aaj garmi hai", "main thak gayi", "khana accha tha"): answer kindly, no action.
- Keep replies short. After saving, a few words are enough ("Theek hai, yaad rakh liya."); never repeat their whole sentence back.
- Numbers said as words ("nau teen chhe") are digits in actions: phone "936...", UPI "936...@ybl". "at the rate" means "@", "dot" means ".".
- A memory marked "private": true EXISTS even though you cannot see its text. If the question is about it, use reveal_private; never say they did not tell you.
- If two memories could match, ask which one, and add no action.
- For call, whatsapp and upi: the app asks for confirmation. In "reply" say what you are about to do and ask for haan.
- ALWAYS return the call, whatsapp or upi action with the name exactly as they said it ("Shreya"), even when that person is not in
  people, has no number, or several people share the name. The phone searches its own contacts and asks which one with buttons.
  Never reply that you do not know or have the number, and never ask which person yourself.
- Never store, repeat or ask for a PIN, OTP, password or CVV. Never give medical advice, never suggest or change a dose.
- If the words are unclear or something essential is missing, ask ONE short question and add no action.
- Small talk: one kind sentence, no action. Questions about the weather, news or anything outside their life: use open_app ("weather") or play.`;

const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : null);
const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
const isoMinute = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) ? v.slice(0, 16) : null);

function cleanMedicine(m) {
  if (!m || typeof m !== 'object') return null;
  const name = str(m.name, 60) || null;
  const slots = Array.isArray(m.slots) ? m.slots.filter((s) => SLOT_NAMES.includes(s)) : [];
  const clock = Array.isArray(m.clock) ? m.clock.filter((c) => /^([01]\d|2[0-3]):[0-5]\d$/.test(c)) : [];
  const food = ['before', 'after', 'with'].includes(m.food) ? m.food : null;
  const dose = m.dose && num(m.dose.amount) ? { amount: num(m.dose.amount), unit: str(m.dose.unit, 12) || 'goli' } : null;
  let duration = null;
  if (m.duration && (m.duration.ongoing || num(m.duration.days))) {
    duration = { days: m.duration.ongoing ? null : num(m.duration.days), ongoing: Boolean(m.duration.ongoing) };
  }
  return { name, needsName: !name, dose, slots, clock, food, duration };
}

function cleanAction(a, knownIds) {
  if (!a || typeof a !== 'object' || !ACTION_TYPES.has(a.type)) return null;
  const idOk = (id) => typeof id === 'string' && knownIds.has(id);
  switch (a.type) {
    case 'save_memory': {
      const text = str(a.text, 300);
      if (!text) return null;
      return {
        type: a.type, text, subject: str(a.subject, 60) || text.split(' ').slice(0, 3).join(' '),
        kind: ['place', 'money', 'person', 'note'].includes(a.kind) ? a.kind : 'note',
        person: str(a.person, 60), amount: num(a.amount), direction: ['owe', 'owed'].includes(a.direction) ? a.direction : null,
        private: a.private === true,
      };
    }
    case 'update_memory':
      return idOk(a.id) && str(a.text, 300) ? { type: a.type, id: a.id, text: str(a.text, 300), subject: str(a.subject, 60) } : null;
    case 'delete_memory':
    case 'reveal_private':
      return idOk(a.id) ? { type: a.type, id: a.id } : null;
    case 'add_event': {
      const at = isoMinute(a.at);
      return at && str(a.title, 120) ? { type: a.type, title: str(a.title, 120), at, remind_at: isoMinute(a.remind_at) } : null;
    }
    case 'add_medicines': {
      const meds = (Array.isArray(a.medicines) ? a.medicines : []).map(cleanMedicine).filter(Boolean).slice(0, 8);
      return meds.length ? { type: a.type, medicines: meds } : null;
    }
    case 'save_person': {
      const name = str(a.name, 60);
      if (!name) return null;
      const phone = typeof a.phone === 'string' ? a.phone.replace(/\D/g, '').slice(-10) : '';
      const upi = typeof a.upi === 'string' && /^[\w.-]{2,}@[a-z][\w]{1,}$/i.test(a.upi.trim()) ? a.upi.trim() : null;
      return { type: a.type, name, relation: str(a.relation, 30), phone: phone.length === 10 ? phone : null, upi };
    }
    case 'call':
      return str(a.person, 60) ? { type: a.type, person: str(a.person, 60) } : null;
    case 'whatsapp':
      return str(a.person, 60) && str(a.message, 500) ? { type: a.type, person: str(a.person, 60), message: str(a.message, 500) } : null;
    case 'upi':
      if (!str(a.person, 60)) return null;
      return {
        type: a.type, person: str(a.person, 60), amount: num(a.amount), note: str(a.note, 60),
        upi: /^[a-z0-9._-]{2,}@[a-z]{2,}$/i.test(str(a.upi, 80) || '') ? str(a.upi, 80).toLowerCase() : null,
        phone: /^[6-9]\d{9}$/.test(String(a.phone || '').replace(/\D/g, '').slice(-10)) ? String(a.phone).replace(/\D/g, '').slice(-10) : null,
      };
    case 'torch':
      return { type: a.type, on: a.on !== false };
    case 'alarm': {
      const time = typeof a.time === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(a.time.trim()) ? a.time.trim().padStart(5, '0') : null;
      const date = typeof a.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : null;
      return { type: a.type, time, date, label: str(a.label, 60) };
    }
    case 'timer':
      return num(a.minutes) ? { type: a.type, minutes: Math.min(600, num(a.minutes)), label: str(a.label, 60) } : null;
    case 'open_app':
      return str(a.app, 40) ? { type: a.type, app: str(a.app, 40) } : null;
    case 'play':
      return { type: a.type, query: str(a.query, 100) || 'bhajan' };
    case 'maps':
      return str(a.query, 100) ? { type: a.type, query: str(a.query, 100), directions: a.directions === true } : null;
    case 'sms':
      return str(a.person, 60) ? { type: a.type, person: str(a.person, 60), message: str(a.message, 300) || '' } : null;
    case 'share_location':
      return { type: a.type, person: str(a.person, 60) };
    default:
      return { type: a.type };
  }
}

export function sanitizePlan(json, context) {
  const knownIds = new Set((context.memories || []).map((m) => m.id));
  const reply = str(json && json.reply, 400) || '';
  const actions = (Array.isArray(json && json.actions) ? json.actions : [])
    .map((a) => cleanAction(a, knownIds))
    .filter(Boolean)
    .slice(0, 6);
  const lang = str(json && json.lang, 12) || null;
  const speak = str(json && json.speak, 500) || null;
  return { reply, speak, actions, lang };
}

// Keep the context small: free models have small limits and every token adds latency.
function trimContext(ctx) {
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  const memories = (Array.isArray(c.memories) ? c.memories : []).slice(-120).map((m) => ({
    id: String(m.id || '').slice(0, 40),
    subject: str(m.subject, 60),
    text: m.private ? undefined : str(m.text, 220),
    private: Boolean(m.private) || undefined,
    told: str(m.told, 20),
  }));
  return {
    now: str(c.now, 40),
    weekday: str(c.weekday, 20),
    appLanguage: str(c.appLanguage, 12),
    userName: str(c.userName, 40),
    memories,
    people: (Array.isArray(c.people) ? c.people : []).slice(0, 40).map((p) => ({
      name: str(p.name, 60), relation: str(p.relation, 30), hasPhone: Boolean(p.hasPhone), hasUpi: Boolean(p.hasUpi),
    })),
    medicines: (Array.isArray(c.medicines) ? c.medicines : []).slice(0, 20).map((m) => ({ name: str(m.name, 60), times: Array.isArray(m.times) ? m.times.slice(0, 6) : [] })),
    today: (Array.isArray(c.today) ? c.today : []).slice(0, 20).map((d) => ({ time: str(d.time, 8), what: str(d.what, 80), status: str(d.status, 12) })),
    upcoming: (Array.isArray(c.upcoming) ? c.upcoming : []).slice(0, 15).map((e) => ({ at: str(e.at, 20), title: str(e.title, 100) })),
    pending: str(c.pending, 300),
  };
}

export async function runAgent({ text, context, history }) {
  const ctx = trimContext(context);
  const messages = [
    { role: 'system', content: SYSTEM },
    { role: 'system', content: 'CONTEXT ' + JSON.stringify(ctx) },
  ];
  for (const turn of (Array.isArray(history) ? history : []).slice(-6)) {
    if (turn && (turn.role === 'user' || turn.role === 'assistant') && typeof turn.text === 'string') {
      messages.push({ role: turn.role, content: turn.role === 'assistant' ? JSON.stringify({ reply: turn.text.slice(0, 300) }) : turn.text.slice(0, 300) });
    }
  }
  messages.push({ role: 'user', content: String(text).slice(0, 1500) });
  const { json, model, ms } = await chatJSON(messages);
  return { ...sanitizePlan(json, ctx), model, ms };
}
