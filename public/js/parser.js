// Yaad Saarthi: understanding spoken medicine instructions.
// Works on Hinglish in Roman script and on Hindi in Devanagari, with no network and no API key.
// The same module runs in the browser and in Node (for tests).

// ---------- Normalisation ----------

// Devanagari words that matter for medicines, mapped to the Roman form the rules use.
const DEVANAGARI_WORDS = {
  'सुबह': 'subah', 'सुबे': 'subah', 'प्रातः': 'subah', 'दोपहर': 'dopahar', 'शाम': 'shaam', 'रात': 'raat',
  'खाने': 'khane', 'खाना': 'khana', 'भोजन': 'khane', 'नाश्ते': 'nashte', 'नाश्ता': 'nashta',
  'से': 'se', 'पहले': 'pehle', 'बाद': 'baad', 'के': 'ke', 'की': 'ki', 'का': 'ka', 'को': 'ko', 'में': 'mein',
  'गोली': 'goli', 'गोलियां': 'goli', 'दवाई': 'dawai', 'दवा': 'dawai', 'टेबलेट': 'tablet', 'टैबलेट': 'tablet',
  'कैप्सूल': 'capsule', 'सिरप': 'syrup', 'चम्मच': 'chammach', 'इंजेक्शन': 'injection',
  'वाली': 'wali', 'वाला': 'wala', 'वाले': 'wale',
  'एक': 'ek', 'दो': 'do', 'तीन': 'teen', 'चार': 'chaar', 'पांच': 'paanch', 'पाँच': 'paanch', 'छह': 'chhah',
  'सात': 'saat', 'आठ': 'aath', 'नौ': 'nau', 'दस': 'das', 'पंद्रह': 'pandrah', 'बीस': 'bees', 'तीस': 'tees',
  'आधी': 'aadhi', 'आधा': 'aadha',
  'दिन': 'din', 'दिनों': 'din', 'हफ्ते': 'hafte', 'हफ़्ते': 'hafte', 'हफ्ता': 'hafta', 'महीने': 'mahine', 'महीना': 'mahina',
  'रोज': 'roz', 'रोज़': 'roz', 'हमेशा': 'hamesha', 'बार': 'baar', 'बजे': 'baje',
  'और': 'aur', 'फिर': 'phir', 'तक': 'tak', 'लेनी': 'leni', 'लेना': 'lena', 'है': 'hai',
  'हाँ': 'haan', 'हां': 'haan', 'हा': 'haan', 'जी': 'ji', 'सही': 'sahi', 'ठीक': 'theek', 'नहीं': 'nahi', 'नही': 'nahi', 'ना': 'na', 'गलत': 'galat',
  'ले': 'le', 'ली': 'li', 'लिया': 'liya', 'खा': 'kha', 'ली।': 'li',
  'रुको': 'ruko', 'बस': 'bas', 'दोबारा': 'dobara', 'रहने': 'rehne', 'दीजिए': 'dijiye',
  'बीपी': 'bp', 'शुगर': 'sugar', 'थायराइड': 'thyroid', 'कोलेस्ट्रॉल': 'cholesterol', 'विटामिन': 'vitamin',
  'कैल्शियम': 'calcium', 'दर्द': 'dard', 'नींद': 'neend', 'गैस': 'gas', 'ये': 'ye', 'यह': 'yeh',
  'आज': 'aaj', 'क्या': 'kya', 'कौनसी': 'kaunsi', 'कौन': 'kaun', 'सी': 'si', 'बाकी': 'baaki', 'बाक़ी': 'baaki',
  'खाली': 'khali', 'पेट': 'pet', 'सोने': 'sone', 'साथ': 'saath', 'मिटा': 'mita', 'सब': 'sab',
};

// Spelling variants people (and speech engines) produce for the same word.
const VARIANTS = [
  [/\b(subha|subeh|subhah|subah|morning|savere|savera|sawere)\b/g, 'subah'],
  [/\b(dopahar|dophar|dupahar|dopehar|dopaher|afternoon|lunch)\b/g, 'dopahar'],
  [/\b(shaam|sham|shyam|evening)\b/g, 'shaam'],
  [/\b(raat|rat|night|raatko)\b/g, 'raat'],
  [/\b(khana|khane|khaana|khaane|khaney|bhojan|food|meal|meals)\b/g, 'khane'],
  [/\b(nashta|nashte|nashtey|naashta|naashte|breakfast)\b/g, 'nashte'],
  [/\b(pehle|pahle|pehele|pehla|before)\b/g, 'pehle'],
  [/\b(baad|bad|after)\b/g, 'baad'],
  [/\b(goli|golee|goliyan|tablet|tablets|pill|pills)\b/g, 'goli'],
  [/\b(dawai|dawa|dava|davai|dawaai|medicine|medicines|dawaiyan)\b/g, 'dawai'],
  [/\b(wali|vali|waali|vaali|wala|vala|waala|wale|vale)\b/g, 'wali'],
  [/\b(haan|haa|han|haanji|yes|yeah|ha)\b/g, 'haan'],
  [/\b(nahi|nahin|nai|nahee|no)\b/g, 'nahi'],
  [/\b(theek|thik|teek|ok|okay|okk)\b/g, 'theek'],
  [/\b(roz|roj|rozana|daily|everyday)\b/g, 'roz'],
  [/\b(hafte|hafta|hafton|week|weeks)\b/g, 'hafte'],
  [/\b(mahine|mahina|mahino|month|months)\b/g, 'mahine'],
  [/\b(din|dino|days|day)\b/g, 'din'],
  [/\b(baje|bje|o'clock|oclock)\b/g, 'baje'],
  [/\b(times)\b/g, 'baar'],
];

export function normalise(input) {
  let text = String(input || '').toLowerCase();
  // Devanagari digits to ASCII digits.
  text = text.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
  // Punctuation becomes separate tokens first, so "बाद," is still recognised as "बाद".
  text = text.replace(/[।॥]/g, ' . ').replace(/[“”"!?]/g, ' ').replace(/,/g, ' , ').replace(/(\D)\.|\.(\D|$)/g, '$1 . $2');
  // Map known Devanagari words; keep unknown ones (they may be medicine names).
  text = text.split(/\s+/).map((w) => DEVANAGARI_WORDS[w] || w).join(' ');
  for (const [pattern, replacement] of VARIANTS) text = text.replace(pattern, replacement);
  return text.replace(/\s+/g, ' ').trim();
}

// ---------- Numbers ----------

const NUMBER_WORDS = {
  ek: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, chaar: 4, char: 4, four: 4, paanch: 5, panch: 5, five: 5,
  chhah: 6, chhe: 6, che: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8, nau: 9, nine: 9, das: 10, ten: 10,
  gyarah: 11, eleven: 11, barah: 12, baarah: 12, twelve: 12, terah: 13, thirteen: 13, chaudah: 14, fourteen: 14,
  pandrah: 15, fifteen: 15, solah: 16, sixteen: 16, satrah: 17, atharah: 18, unnees: 19, bees: 20, twenty: 20,
  ikkees: 21, bais: 22, pachees: 25, chhabbis: 26, tees: 30, thirty: 30, chalees: 40, forty: 40, paintalees: 45,
  pachaas: 50, fifty: 50, nabbe: 90, ninety: 90,
};

function toNumber(word) {
  if (word == null) return null;
  if (/^\d+(\.\d+)?$/.test(word)) return Number(word);
  return NUMBER_WORDS[word] ?? null;
}

const NUM = '(\\d+|' + Object.keys(NUMBER_WORDS).join('|') + ')';

// ---------- Vocabulary ----------

export const SLOTS = {
  morning: { label: 'Subah', time: '08:00' },
  afternoon: { label: 'Dopahar', time: '13:00' },
  evening: { label: 'Shaam', time: '18:00' },
  night: { label: 'Raat', time: '21:00' },
  bedtime: { label: 'Sone se pehle', time: '22:00' },
};

// Conditions and common medicine names people say instead of a brand.
const KNOWN_MEDICINES = [
  'bp', 'sugar', 'diabetes', 'thyroid', 'cholesterol', 'heart', 'dil', 'gas', 'acidity', 'dard', 'neend',
  'calcium', 'vitamin d', 'vitamin b12', 'b12', 'vitamin', 'iron', 'paracetamol', 'crocin', 'dolo', 'metformin',
  'telmisartan', 'amlodipine', 'atorvastatin', 'rosuvastatin', 'ecosprin', 'aspirin', 'thyronorm', 'thyroxine',
  'eltroxin', 'pantoprazole', 'pantocid', 'pan d', 'omeprazole', 'glimepiride', 'insulin', 'losartan',
  'shelcal', 'clopidogrel', 'antibiotic', 'khansi', 'cough', 'allergy', 'cetirizine', 'montair',
];

const CONDITIONS = new Set([
  'bp', 'sugar', 'diabetes', 'thyroid', 'cholesterol', 'heart', 'dil', 'gas', 'acidity', 'dard', 'neend',
  'khansi', 'cough', 'allergy', 'vitamin', 'iron', 'antibiotic',
]);

const FORM_WORDS = ['goli', 'dawai', 'capsule', 'syrup', 'injection', 'drops', 'inhaler'];

const STOP_WORDS = new Set([
  'aur', 'phir', 'ye', 'yeh', 'is', 'this', 'that', 'wo', 'woh', 'ek', 'do', 'teen', 'roz', 'subah', 'dopahar',
  'shaam', 'raat', 'khane', 'nashte', 'se', 'ke', 'ki', 'ka', 'ko', 'mein', 'pehle', 'baad', 'leni', 'lena',
  'hai', 'tak', 'din', 'mahine', 'hafte', 'baar', 'baje', 'doctor', 'ne', 'bola', 'kaha', 'aapko', 'mujhe',
  'apni', 'meri', 'the', 'a', 'an', 'and', 'take', 'lo', 'le', 'lijiye', 'khani', 'khana', 'aadhi', 'aadha',
  'half', 'sahab', 'saheb', 'ji', 'haan', 'nahi', 'theek', 'sahi', 'galat', 'goli', 'dawai', 'wali', ',', '.',
]);

// ---------- Field extractors (each works on one clause) ----------

export function extractTimes(clause) {
  const times = [];
  const add = (slot) => { if (!times.includes(slot)) times.push(slot); };

  // Explicit clock times: "raat 9 baje", "subah saat baje", "8 baje".
  const clockRe = new RegExp('(?:(subah|dopahar|shaam|raat)\\s+)?' + NUM + '\\s*(?:baje)', 'g');
  const clock = [];
  let m;
  while ((m = clockRe.exec(clause))) {
    let hour = toNumber(m[2]);
    if (hour == null || hour > 24) continue;
    const period = m[1];
    if ((period === 'shaam' || period === 'raat') && hour < 12) hour += 12;
    if (period === 'dopahar' && hour < 6) hour += 12;
    if (!period && hour >= 1 && hour <= 5) hour += 12;
    clock.push(String(hour).padStart(2, '0') + ':00');
  }

  // Period words that were part of a clock time ("raat 10 baje") must not add a second dose.
  const rest = clause.replace(clockRe, ' ');
  if (/\bsone se pehle\b|\bbedtime\b/.test(rest)) add('bedtime');
  if (/\bsubah\b|\bnashte\b/.test(rest)) add('morning');
  if (/\bdopahar\b/.test(rest)) add('afternoon');
  if (/\bshaam\b/.test(rest)) add('evening');
  if (/\braat\b|\bdinner\b/.test(rest) && !times.includes('bedtime')) add('night');

  // Frequencies: "din mein do baar", "teen baar", "twice".
  const freq = clause.match(new RegExp(NUM + '\\s*baar')) || [];
  const count = freq[1] ? toNumber(freq[1]) : /\btwice\b/.test(clause) ? 2 : /\bthrice\b/.test(clause) ? 3 : null;
  if (times.length === 0 && clock.length === 0 && count) {
    if (count === 2) { add('morning'); add('night'); }
    if (count === 3) { add('morning'); add('afternoon'); add('night'); }
    if (count === 4) { add('morning'); add('afternoon'); add('evening'); add('night'); }
  }

  return { slots: times, clock };
}

export function extractFood(clause) {
  if (/\b(khali pet|empty stomach)\b/.test(clause)) return 'before';
  if (/\b(khane|nashte)\s+(se|ke)\s+pehle\b|\bpehle\s+khane\b|\bbefore\s+khane\b/.test(clause)) return 'before';
  if (/\b(khane|nashte)\s+(ke|se)\s+baad\b|\bbaad\s+khane\b|\bafter\s+khane\b/.test(clause)) return 'after';
  if (/\b(khane|nashte)\s+ke\s+saath\b|\bwith\s+khane\b/.test(clause)) return 'with';
  // English word order: "after lunch", "before dinner".
  if (/\bbaad\s+(dopahar|nashte|dinner|raat)\b/.test(clause)) return 'after';
  if (/\bpehle\s+(dopahar|nashte|dinner|raat)\b/.test(clause)) return 'before';
  return null;
}

export function extractDose(clause) {
  if (/\b(aadhi|aadha|half)\b/.test(clause)) return { amount: 0.5, unit: 'goli' };
  const unitRe = new RegExp(NUM + '\\s*(goli|capsule|chammach|spoon|boond|drops|unit|units|puff)\\b');
  const m = clause.match(unitRe);
  if (m) {
    const unit = m[2] === 'spoon' ? 'chammach' : m[2] === 'drops' ? 'boond' : m[2] === 'units' ? 'unit' : m[2];
    return { amount: toNumber(m[1]), unit };
  }
  return null;
}

export function extractDuration(clause) {
  if (/\b(hamesha|lagatar|always|lifelong|jab tak doctor)\b/.test(clause)) return { days: null, ongoing: true };
  const m = clause.match(new RegExp(NUM + '\\s*(din|hafte|mahine)'));
  if (m) {
    const n = toNumber(m[1]);
    const factor = m[2] === 'hafte' ? 7 : m[2] === 'mahine' ? 30 : 1;
    if (n) return { days: n * factor, ongoing: false };
  }
  if (/\bdedh\s+mahin/.test(clause)) return { days: 45, ongoing: false };
  if (/\bdedh\s+haft/.test(clause)) return { days: 10, ongoing: false };
  if (/\bek\s+mahine\b|\bmahine\s+bhar\b/.test(clause)) return { days: 30, ongoing: false };
  if (/\bhafte\s+bhar\b/.test(clause)) return { days: 7, ongoing: false };
  return null;
}

export function extractName(clause) {
  // 1. "<x> wali goli", "<x> ki dawai", "<x> ka syrup"
  const formAlt = FORM_WORDS.join('|');
  const wali = clause.match(new RegExp('((?:[^\\s,.]+\\s+)?[^\\s,.]+)\\s+(?:wali|ki|ka)\\s+(' + formAlt + ')\\b'));
  if (wali) {
    const words = wali[1].split(' ').filter((w) => !STOP_WORDS.has(w));
    if (words.length) return tidyName(words.join(' ') + ' wali ' + wali[2]);
  }
  // 2. A known medicine or condition word.
  for (const known of KNOWN_MEDICINES) {
    if (new RegExp('\\b' + known.replace(' ', '\\s+') + '\\b').test(clause)) {
      const form = clause.match(new RegExp('\\b' + known.replace(' ', '\\s+') + '\\s+(' + formAlt + ')\\b'));
      if (form) return tidyName(known + ' ' + form[1]);
      // A condition ("sugar") becomes "Sugar wali dawai"; a drug name stays as it is.
      return tidyName(CONDITIONS.has(known) ? known + ' wali dawai' : known);
    }
  }
  // 3. "<brand> goli" or "goli <brand>"
  const brand = clause.match(new RegExp('\\b([a-z][a-z0-9-]{2,})\\s+(' + formAlt + ')\\b'));
  if (brand && !STOP_WORDS.has(brand[1])) return tidyName(brand[1] + ' ' + brand[2]);
  // 4. Unknown Devanagari word followed by a form word (a brand said in Hindi).
  const deva = clause.match(new RegExp('([\\u0900-\\u097F]{2,})\\s+(' + formAlt + ')\\b'));
  if (deva) return deva[1] + ' ' + deva[2];
  return null;
}

function tidyName(name) {
  return name
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(bp|b12)\b/, (s) => s.toUpperCase())
    .replace(/\b([a-z])\b/g, (s) => s.toUpperCase())
    .replace(/^./, (c) => c.toUpperCase());
}

// "ye do subah" / "yeh wali" means the speaker pointed at something. We must not guess what.
function isDemonstrative(clause) {
  return /^(ye|yeh|is|this|ise|isko|wo|woh)\b/.test(clause) || /\b(ye|yeh)\s+wali\b/.test(clause);
}

// ---------- Splitting a long instruction into medicines ----------

function splitClauses(text) {
  return text
    .split(/\s(?:,|\.|aur|and|phir|uske baad|or)\s/)
    // ", aur ye do raat ko" leaves "aur" at the start of the next clause; drop it so "ye" is seen.
    .map((c) => c.trim().replace(/^((aur|and|phir|or|,|\.)\s+)+/, ''))
    .filter((c) => c && c !== ',' && c !== '.');
}

let idCounter = 0;
function newId() {
  idCounter += 1;
  return 'm' + Date.now().toString(36) + idCounter;
}

function clauseHasFields(c) {
  const t = extractTimes(c);
  return t.slots.length || t.clock.length || extractFood(c) || extractDose(c) || extractDuration(c);
}

// Returns a list of medicine drafts. Missing fields stay null so the app can ask for them.
export function parseMedicines(input) {
  const text = normalise(input);
  const clauses = splitClauses(text);
  const meds = [];

  for (const clause of clauses) {
    const name = extractName(clause);
    const demonstrative = !name && isDemonstrative(clause);
    const hasFields = clauseHasFields(clause);
    const prev = meds[meds.length - 1];

    // "BP wali goli subah aur raat": the clause after "aur" only adds detail to the same medicine.
    if (!name && !demonstrative && prev) {
      if (hasFields) mergeInto(prev, clause);
      continue;
    }
    if (!name && !demonstrative && !hasFields) continue;

    const med = {
      id: newId(),
      name: name,
      needsName: !name,
      dose: null,
      slots: [],
      clock: [],
      food: null,
      duration: null,
      source: clause,
    };
    mergeInto(med, clause);
    // "ye 2 subah": the number is how many of the pointed-at tablet to take.
    if (demonstrative && !med.dose) {
      const n = clause.match(new RegExp('^(?:ye|yeh|is|this)\\s+' + NUM + '\\b'));
      if (n && toNumber(n[1])) med.dose = { amount: toNumber(n[1]), unit: 'goli' };
    }
    meds.push(med);
  }

  // Duration said once at the end ("... ek mahine tak") applies to every medicine without one.
  const sharedDuration = extractDuration(text);
  if (sharedDuration) for (const m of meds) if (!m.duration) m.duration = sharedDuration;
  // "roz" with no duration means ongoing daily use until changed.
  if (/\broz\b/.test(text)) for (const m of meds) if (!m.duration) m.duration = { days: null, ongoing: true, assumed: true };
  return meds;
}

function mergeInto(med, clause) {
  const t = extractTimes(clause);
  for (const s of t.slots) if (!med.slots.includes(s)) med.slots.push(s);
  for (const c of t.clock) if (!med.clock.includes(c)) med.clock.push(c);
  med.food = extractFood(clause) || med.food;
  med.dose = extractDose(clause) || med.dose;
  med.duration = extractDuration(clause) || med.duration;
}

// ---------- What is still missing ----------

export function missingField(med) {
  if (med.needsName && !med.name) return 'name';
  if (!med.slots.length && !med.clock.length) return 'time';
  if (!med.duration) return 'duration';
  return null;
}

// Apply a spoken answer or correction to one medicine. Only fields that were spoken change.
export function applyCorrection(med, input) {
  const text = normalise(input);
  const updated = { ...med, slots: [...med.slots], clock: [...med.clock] };
  const t = extractTimes(text);
  if (t.slots.length || t.clock.length) { updated.slots = t.slots; updated.clock = t.clock; }
  const food = extractFood(text); if (food) updated.food = food;
  const dose = extractDose(text); if (dose) updated.dose = dose;
  const duration = extractDuration(text) || (/\b(pata nahi|maloom nahi|hamesha)\b/.test(text) ? { days: null, ongoing: true } : null);
  if (duration) updated.duration = duration;
  const name = extractName(text);
  if (name) { updated.name = name; updated.needsName = false; }
  const changed = JSON.stringify(updated) !== JSON.stringify(med);
  return { med: updated, changed };
}

// A bare name answer such as "calcium" or "laal wali" when we asked "kaunsi dawai?"
export function nameFromAnswer(input) {
  const text = normalise(input);
  const name = extractName(text);
  if (name) return name;
  const words = text.split(' ').filter((w) => !STOP_WORDS.has(w) && w.length > 1);
  return words.length ? tidyName(words.slice(0, 3).join(' ')) : null;
}

// ---------- Intents ----------

export function detectIntent(input) {
  const text = normalise(input);
  if (!text) return 'empty';
  if (/^(ruko|bas|stop|chup)\b/.test(text)) return 'stop';
  if (/\b(phir se|dobara|repeat|fir se)\b/.test(text)) return 'repeat';
  if (/\b(rehne do|cancel|chhodo|chodo|mat karo)\b/.test(text)) return 'cancel';
  if (/\bsab mita\b|\breset\b/.test(text)) return 'reset';
  if (/\b(kya kar sakti|kya kar sakte|madad|help)\b/.test(text)) return 'help';
  if (/\b(le li|le liya|kha li|kha liya|le li hai|kha li hai|took it|taken|li hai)\b/.test(text)) return 'taken';
  if (/\b(baad mein|thodi der|later|snooze)\b/.test(text) && !/\b(khane|nashte)\b/.test(text)) return 'snooze';
  if (/\b(nahi leni|nahi lunga|nahi lungi|skip)\b/.test(text)) return 'skip';
  if (/\baaj\b.*\b(kya|kaunsi|kaun|baaki|bachi)\b|\b(today|schedule)\b/.test(text)) return 'today';
  if (/^(haan|ji|sahi|theek|bilkul|correct)\b/.test(text) && !/\bnahi\b/.test(text)) return 'yes';
  if (/^(nahi|galat|na)\b/.test(text)) return 'no';
  return 'other';
}

// ---------- Speaking a medicine back ----------

const ORDINALS = ['Pehli', 'Doosri', 'Teesri', 'Chauthi', 'Paanchvi', 'Chhathi'];

export function describeDose(dose) {
  if (!dose) return 'ek goli';
  if (dose.amount === 0.5) return 'aadhi goli';
  const words = { 1: 'ek', 2: 'do', 3: 'teen', 4: 'chaar' };
  return (words[dose.amount] || dose.amount) + ' ' + dose.unit;
}

export function describeTimes(med) {
  const parts = med.slots.map((s) => SLOTS[s].label.toLowerCase());
  for (const c of med.clock) parts.push(formatClock(c));
  if (!parts.length) return '';
  return parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' aur ' + parts[parts.length - 1];
}

export function formatClock(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const period = h < 12 ? 'subah' : h < 16 ? 'dopahar' : h < 20 ? 'shaam' : 'raat';
  const h12 = ((h + 11) % 12) + 1;
  return period + ' ' + h12 + (m ? ':' + String(m).padStart(2, '0') : '') + ' baje';
}

export function describeFood(food) {
  return food === 'before' ? 'khane se pehle' : food === 'after' ? 'khane ke baad' : food === 'with' ? 'khane ke saath' : '';
}

export function describeDuration(duration) {
  if (!duration) return '';
  if (duration.ongoing) return 'roz, jab tak doctor na badlein';
  if (duration.days % 30 === 0) return duration.days / 30 === 1 ? 'ek mahine tak' : duration.days / 30 + ' mahine tak';
  if (duration.days % 7 === 0) return duration.days / 7 === 1 ? 'ek hafte tak' : duration.days / 7 + ' hafte tak';
  return duration.days + ' din tak';
}

export function readBack(med, index) {
  const parts = [
    (ORDINALS[index] || index + 1 + 'vi') + ' dawai: ' + (med.name || 'naam nahi pata'),
    describeDose(med.dose),
    describeTimes(med),
    describeFood(med.food),
    describeDuration(med.duration),
  ].filter(Boolean);
  return parts.join(', ') + '. Sahi hai?';
}

export function questionFor(field, med) {
  if (field === 'name') return 'Doctor ne "' + (med.source || 'yeh') + '" kaha, par dawai ka naam nahi aaya. Kaunsi dawai? Naam ya rang boliye.';
  if (field === 'time') return (med.name || 'Yeh dawai') + ' kab leni hai? Subah, dopahar, shaam ya raat?';
  if (field === 'duration') return (med.name || 'Yeh dawai') + ' kitne din tak leni hai? Jaise 10 din, ek mahina, ya hamesha.';
  return '';
}

// Times a medicine is due today, as "HH:MM" strings in order.
export function doseTimes(med) {
  const set = new Set([...med.slots.map((s) => SLOTS[s].time), ...med.clock]);
  return [...set].sort();
}
