// The built-in understanding engine. It runs on the phone with no network and no key.
// It is used (1) when no LLM is configured or reachable, and (2) always for private things and secrets,
// so a locker's location or an OTP never leaves the phone.
// Pure functions only: the same file runs in the browser and in Node tests.

import { normalise, parseMedicines } from './parser.js';

// ---------- Normalising words that matter here ----------

const DEVA = {
  'कल': 'kal', 'परसों': 'parson', 'परसो': 'parson', 'सोमवार': 'somvar', 'मंगलवार': 'mangalvar', 'बुधवार': 'budhvar',
  'गुरुवार': 'guruvar', 'बृहस्पतिवार': 'guruvar', 'शुक्रवार': 'shukravar', 'शनिवार': 'shanivar', 'रविवार': 'ravivar', 'इतवार': 'ravivar',
  'साढ़े': 'saade', 'साढे': 'saade', 'सवा': 'sava', 'पौने': 'paune', 'डेढ़': 'dedh', 'डेढ': 'dedh', 'ढाई': 'dhai',
  'सौ': 'sau', 'हज़ार': 'hazaar', 'हजार': 'hazaar', 'लाख': 'lakh', 'रुपये': 'rupaye', 'रुपए': 'rupaye', 'रुपया': 'rupaye',
  'तारीख': 'tarikh', 'तारीख़': 'tarikh', 'कहाँ': 'kahan', 'कहां': 'kahan', 'किधर': 'kidhar', 'कब': 'kab', 'कितने': 'kitne', 'कितना': 'kitna',
  'रखी': 'rakhi', 'रखा': 'rakha', 'रखे': 'rakhe', 'रख': 'rakh', 'दिया': 'diya', 'दी': 'di',
  'फ़ोन': 'phone', 'फोन': 'phone', 'लगाओ': 'lagao', 'लगा': 'laga', 'लगाइए': 'lagaiye', 'करो': 'karo', 'कर': 'kar',
  'भेज': 'bhej', 'भेजो': 'bhejo', 'भेजना': 'bhejna', 'पैसे': 'paise', 'पैसा': 'paise', 'बताओ': 'batao', 'बता': 'bata', 'बोल': 'bol',
  'मिटा': 'mita', 'हटा': 'hata', 'भूल': 'bhool', 'याद': 'yaad', 'रखो': 'rakho', 'नंबर': 'number', 'नम्बर': 'number',
  'बेटी': 'beti', 'बेटा': 'beta', 'बेटे': 'bete', 'बहू': 'bahu', 'भाई': 'bhai', 'बहन': 'behen', 'पोता': 'pota', 'पोती': 'poti', 'डॉक्टर': 'doctor', 'डाक्टर': 'doctor',
  'चाबी': 'chaabi', 'चाभी': 'chaabi', 'लॉकर': 'locker', 'तिजोरी': 'tijori', 'गहने': 'gehne', 'ज़ेवर': 'zevar', 'जेवर': 'zevar', 'सोना': 'sona',
  'नकद': 'nakad', 'राज़': 'raaz', 'राज': 'raaz', 'वसीयत': 'vasiyat', 'रजिस्ट्री': 'registry',
  'आएगा': 'aayega', 'आएगी': 'aayegi', 'आएंगे': 'aayenge', 'आयेगा': 'aayega', 'जाना': 'jaana', 'उठाना': 'uthana', 'मिलना': 'milna',
  'देने': 'dene', 'लेने': 'lene', 'हैं': 'hain', 'था': 'tha', 'थी': 'thi', 'गया': 'gaya', 'गई': 'gayi', 'पास': 'paas', 'ऊपर': 'upar', 'नीचे': 'neeche', 'अंदर': 'andar',
  'मेरा': 'mera', 'मेरी': 'meri', 'मेरे': 'mere', 'अपना': 'apna', 'अपनी': 'apni', 'जी': 'ji', 'मिनट': 'minute', 'घंटे': 'ghante', 'बाद': 'baad',
  'अगले': 'agle', 'हफ़्ते': 'hafte', 'हफ्ते': 'hafte', 'पिन': 'pin', 'ओटीपी': 'otp', 'पासवर्ड': 'password',
};

// Devanagari to Roman Hinglish, letter by letter, for words not in the list above. Android's own recognizer writes
// Hindi in Devanagari, and every rule here is written in Roman letters, so "यूट्यूब पर भजन लगाओ" must still read as
// "youtube par bhajan lagao". Approximate on purpose: good enough to match words, never shown to the person.
const DV_CONS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l',
};
const DV_NUKTA = { 'क': 'q', 'ख': 'kh', 'ग': 'g', 'ज': 'z', 'ड': 'd', 'ढ': 'rh', 'फ': 'f' };
const DV_VOWEL = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऋ': 'ri', 'ऑ': 'o', 'ऍ': 'e' };
const DV_MATRA = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ॉ': 'o', 'ॅ': 'e' };
const DV_APPS = [
  [/^yutyub$|^yutub$/, 'youtube'], [/^maips?$|^mep$/, 'maps'], [/^v?h?atsa?e?p$|^vhatsaip$/, 'whatsapp'],
  [/^peti?e?m$/, 'paytm'], [/^fonpe$|^fonpai$/, 'phonepe'], [/^kemist$/, 'chemist'], [/^tivi$/, 'tv'],
];

export function romanize(word) {
  const chars = Array.from(String(word || ''));
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (DV_CONS[c]) {
      let base = DV_CONS[c];
      if (chars[i + 1] === '़') { base = DV_NUKTA[c] || base; i++; }
      const next = chars[i + 1];
      if (next && DV_MATRA[next]) { out += base + DV_MATRA[next]; i++; }
      else if (next === '्') { out += base; i++; }
      else {
        // The inherent "a" is dropped at the end of a word ("भजन" is "bhajan", not "bhajana").
        const atEnd = i + 1 >= chars.length || !/[ऀ-ॿ]/.test(next);
        out += base + (atEnd ? '' : 'a');
      }
    } else if (DV_VOWEL[c]) out += DV_VOWEL[c];
    else if (c === 'ं' || c === 'ँ') out += 'n';
    else if (c === 'ः') out += 'h';
    else if (c === '़' || c === '्') { /* handled with the consonant */ }
    else out += c;
  }
  // Long vowels are written short in everyday Roman Hindi ("vaalaa" is "vala"); then a few app names.
  const r = out.replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u');
  for (const [re, to] of DV_APPS) if (re.test(r)) return to;
  return r;
}

export function norm(text) {
  const pre = String(text || '').split(/\s+/).map((w) => DEVA[w.replace(/[।,.?!]/g, '')] || w).join(' ');
  // Known words first (here and in the medicine parser's list), then every other Devanagari word letter by letter.
  return normalise(pre)
    .split(' ').map((w) => (/[ऀ-ॿ]/.test(w) ? romanize(w) : w)).join(' ')
    .replace(/\bkal\b/g, 'kal')
    .replace(/[?!]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stem(w) {
  let s = w.toLowerCase();
  if (/^[a-z0-9]+$/.test(s)) {
    s = s.replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/w/g, 'v').replace(/ph/g, 'f').replace(/kh/g, 'k').replace(/h\b/, '');
    if (s.length > 3) s = s.replace(/[aeiouy]+$/, '');
  }
  return s;
}

const STOP = new Set(('hai hain tha thi the ka ki ke ko mein me main par pe se ne aur kahan kaha kidhar kab kya kitne kitna kaun kis kisne kisko ' +
  'rakhi rakha rakhe rakh diya di mera meri mere apna apni wo woh ye yeh is are was were where when what which who my a an of to in on at ' +
  'batao bataiye bolo bataye yaad hoga hogi raha rahi rahe ji tak ab abhi please zara jara the this that hua hui hue gaya gayi kar karo do de').split(' '));

// Different words for the same thing, so "key kahan hai" finds "chaabi almirah mein hai" said months ago.
const SYNONYM_GROUPS = [
  ['chaabi', 'chabi', 'chabhi', 'chaabhi', 'chaavi', 'chavi', 'key', 'keys', 'kunji', 'चाबी', 'चाभी'],
  ['chashma', 'chasma', 'chashmaa', 'specs', 'spectacles', 'glasses', 'ainak', 'ainaak', 'ऐनक', 'चश्मा'],
  ['almirah', 'almari', 'almaari', 'alamari', 'almira', 'cupboard', 'wardrobe', 'अलमारी'],
  ['daraaz', 'daraz', 'drawer', 'drawar', 'दराज', 'दराज़'],
  ['batua', 'purse', 'wallet', 'पर्स', 'बटुआ'],
  ['kagaz', 'kaagaz', 'kagaj', 'papers', 'paper', 'documents', 'document', 'dastavez', 'कागज', 'कागज़'],
  ['phone', 'mobile', 'fon', 'फोन', 'फ़ोन', 'मोबाइल'],
  ['ghadi', 'watch', 'घड़ी'],
  ['tv', 'television', 'टीवी'],
  ['paise', 'paisa', 'rupaye', 'rupay', 'rupees', 'money', 'पैसे', 'रुपये'],
  ['doctor', 'daktar', 'dr', 'डॉक्टर'],
  ['beti', 'daughter', 'बेटी'], ['beta', 'bete', 'son', 'बेटा'],
];
const SYNONYM = new Map();
for (const group of SYNONYM_GROUPS) for (const w of group) SYNONYM.set(w, group[0]);

export function keywords(text) {
  return norm(text).split(' ')
    .filter((w) => w && !STOP.has(w) && !/^[,.]$/.test(w))
    .map((w) => SYNONYM.get(w) || w)
    .map(stem)
    .filter((w) => w.length > 1);
}

// ---------- Secrets: never store, never send anywhere ----------

export function isSecret(text) {
  const n = norm(text);
  return /\b(pin|otp|password|passcode|cvv|mpin|upi pin|atm pin)\b/.test(n) && /\d{3,}|\b(hai|is|number)\b/.test(n);
}

// ---------- Private things: kept on the phone, behind the fingerprint ----------

// The first line of defence, on the phone. Categories rather than single words:
// anything that opens something (keys), holds value (cash, jewellery), or proves identity or ownership (documents, bank).
// The thinking agent can flag more, and the elder can always say "yeh raaz hai" or lock everything in Settings.
const PRIVATE_WORDS = [
  // keys and safes
  'chaabi', 'chabi', 'chabhi', 'chaabhi', 'chaavi', 'key', 'keys', 'kunji', 'locker', 'tijori', 'safe', 'taala',
  // money and valuables
  'cash', 'nakad', 'zevar', 'zewar', 'gehne', 'gahne', 'jewellery', 'jewelry', 'sona', 'gold', 'chandi', 'silver', 'anguthi', 'ring',
  'chain', 'kangan', 'haar', 'necklace', 'bangles',
  // documents, bank and identity
  'vasiyat', 'will', 'registry', 'property', 'fd', 'passbook', 'cheque', 'chequebook', 'atm', 'card', 'aadhaar', 'aadhar', 'passport',
  'pan', 'kagaz', 'kaagaz', 'papers', 'documents', 'dastavez', 'policy', 'bima',
  // said to be secret
  'raaz', 'secret', 'private', 'gupt',
];
const PRIVATE_RE = new RegExp('\\b(' + PRIVATE_WORDS.join('|') + ')\\b');
const PRIVATE_PHRASE = /(kisi ko (mat|na) bata|kisi ko nahi batana|yeh raaz|ye raaz|raaz hai|don.?t tell|chhupa|chupa|chhipa)/;

export function isPrivateText(text) {
  const n = norm(text);
  return PRIVATE_RE.test(n) || PRIVATE_PHRASE.test(n) || /\b(paise|rupaye)\b.*\b(rakhe|rakha|rakhi|chhupa|chhupaye)/.test(n);
}

// ---------- Numbers and money ----------

const UNITS = {
  ek: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4, paanch: 5, panch: 5, five: 5, chhah: 6, chhe: 6, six: 6,
  saat: 7, seven: 7, aath: 8, eight: 8, nau: 9, nine: 9, das: 10, ten: 10, gyarah: 11, barah: 12, baarah: 12, pandrah: 15, bees: 20,
  twenty: 20, pachees: 25, tees: 30, thirty: 30, chalees: 40, pachaas: 50, fifty: 50, saath: 60, sattar: 70, assi: 80,
};
const MULT = { sau: 100, so: 100, hundred: 100, hazaar: 1000, hazar: 1000, hajar: 1000, thousand: 1000, lakh: 100000 };
const FRACTION = { dedh: 1.5, dhai: 2.5, dhaai: 2.5 };
const MODIFIER = { saade: 0.5, sava: 0.25, paune: -0.25 };

export function parseAmount(text) {
  const raw = String(text || '').replace(/(\d),(\d)/g, '$1$2');
  const digits = [...raw.matchAll(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(k\b|hazaar|hazar|thousand|sau|hundred|lakh)?/gi)];
  // Ignore phone numbers and times like 9:30.
  const usable = digits.filter((m) => m[1].length < 8 && !/:\d/.test(raw.slice(m.index, m.index + m[0].length + 3)));
  if (usable.length) {
    const best = usable.map((m) => Number(m[1]) * ({ k: 1000, hazaar: 1000, hazar: 1000, thousand: 1000, sau: 100, hundred: 100, lakh: 100000 }[(m[2] || '').toLowerCase()] || 1));
    return Math.max(...best);
  }
  const words = norm(text).split(' ');
  let total = 0;
  let current = 0;
  let modifier = 0;
  let found = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = words[i + 1] || '';
    if (FRACTION[w] != null) { current = FRACTION[w]; found = true; continue; }
    if (MODIFIER[w] != null) { modifier = MODIFIER[w]; continue; }
    if (UNITS[w] != null) {
      // "do" is also "give" ("bhej do"): count it only before a multiplier or a money word.
      if (w === 'do' && !(MULT[next] || /^(rupaye|rupay|rs|rupees)$/.test(next))) continue;
      current += UNITS[w] + modifier; modifier = 0; found = true; continue;
    }
    if (MULT[w]) { total += (current || 1) * MULT[w]; current = 0; found = true; continue; }
  }
  const value = total + current;
  return found && value > 0 ? Math.round(value) : null;
}

// Speech services often write spoken numbers as words: "nau teen chhe double saat" -> "9 3 6 7 7".
const DIGIT_WORDS = {
  zero: 0, shunya: 0, sunya: 0, sifar: 0, oh: 0, 'शून्य': 0,
  one: 1, ek: 1, 'एक': 1, two: 2, do: 2, 'दो': 2, three: 3, teen: 3, tin: 3, 'तीन': 3, four: 4, char: 4, chaar: 4, 'चार': 4,
  five: 5, paanch: 5, panch: 5, 'पांच': 5, 'पाँच': 5, six: 6, chhe: 6, chhah: 6, che: 6, chah: 6, 'छह': 6, 'छः': 6, 'छे': 6,
  seven: 7, saat: 7, sat: 7, 'सात': 7, eight: 8, aath: 8, ath: 8, 'आठ': 8, nine: 9, nau: 9, 'नौ': 9,
};
export function spokenToDigits(text) {
  const words = String(text || '').toLowerCase().replace(/[,।]/g, ' ').split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const repeat = w === 'double' || w === 'dabal' ? 2 : w === 'triple' || w === 'tripal' ? 3 : 1;
    const next = repeat > 1 ? words[i + 1] : w;
    const d = DIGIT_WORDS[next] ?? (/^\d$/.test(next || '') ? Number(next) : null);
    if (d != null && repeat > 1) { out.push(String(d).repeat(repeat)); i += 1; continue; }
    out.push(DIGIT_WORDS[w] != null ? String(DIGIT_WORDS[w]) : w);
  }
  return out.join(' ');
}

export function parsePhone(text) {
  const digits = spokenToDigits(text).replace(/[^\d+]/g, ' ').replace(/(\d)\s+(?=\d)/g, '$1');
  const m = digits.match(/(?:\+?91)?([6-9]\d{9})\b/);
  return m ? m[1] : null;
}

// "nau teen chhe ... at the rate y b l", "ramesh dot kumar at okaxis" -> "936...@ybl", "ramesh.kumar@okaxis"
export function parseUpi(text) {
  let s = spokenToDigits(text)
    .replace(/\s+(at\s+the\s+rate(\s+of)?|at\s+rate|atherate|at the|एट द रेट|ऐट द रेट)\s+/g, ' @ ')
    .replace(/\s+at\s+(?=(ok|ybl|ibl|axl|paytm|upi|apl|sbi|icici|hdfc|axis|okaxis|okicici|oksbi|okhdfcbank)\b)/g, ' @ ')
    .replace(/\s+(dot|डॉट)\s+/g, '.')
    .replace(/\s*@\s*/g, '@');
  const at = s.indexOf('@');
  if (at === -1) return null;
  // Join the spoken pieces on each side: single letters and digits said one by one belong together.
  const left = s.slice(0, at).trim().split(/\s+/);
  const FILLER = new Set(['upi', 'id', 'meri', 'mera', 'unki', 'unka', 'ki', 'ka', 'ke', 'hai', 'is', 'my', 'the', 'number', 'no', 'aur', 'ji', 'wali', 'wala', 'vpa']);
  let user = '';
  let words = 0;
  for (let i = left.length - 1; i >= 0; i--) {
    const w = left[i];
    if (!/^[a-z0-9._-]+$/.test(w) || FILLER.has(w)) break;
    if (/^[a-z]{2,}$/.test(w) && ++words > 2) break;   // at most two spoken words, e.g. "ramesh kumar"
    user = w + user;
  }
  const right = s.slice(at + 1).trim().split(/\s+/);
  let handle = '';
  for (const w of right) {
    if (!/^[a-z0-9]+$/.test(w)) break;
    handle += w;
    if (handle.length >= 3 && w.length > 1) break;
  }
  const vpa = user + '@' + handle;
  return /^[a-z0-9][\w.-]{1,}@[a-z][a-z0-9]{1,}$/.test(vpa) ? vpa : null;
}

// ---------- Dates and times ----------

const WEEKDAYS = {
  ravivar: 0, ravivaar: 0, itvar: 0, itvaar: 0, sunday: 0, somvar: 1, somvaar: 1, monday: 1, mangalvar: 2, mangalvaar: 2, mangal: 2, tuesday: 2,
  budhvar: 3, budhvaar: 3, budh: 3, wednesday: 3, guruvar: 4, guruvaar: 4, brihaspativar: 4, thursday: 4, shukravar: 5, shukravaar: 5, shukra: 5, friday: 5,
  shanivar: 6, shanivaar: 6, shani: 6, saturday: 6,
};
const MONTHS = {
  january: 0, jan: 0, janvari: 0, february: 1, feb: 1, farvari: 1, march: 2, mar: 2, april: 3, apr: 3, may: 4, mai: 4, june: 5, jun: 5, joon: 5,
  july: 6, jul: 6, julai: 6, august: 7, aug: 7, agast: 7, september: 8, sep: 8, sept: 8, sitambar: 8, october: 9, oct: 9, aktubar: 9,
  november: 10, nov: 10, navambar: 10, december: 11, dec: 11, disambar: 11,
};
const NUMWORD = '(\\d{1,2}|ek|do|teen|char|chaar|paanch|panch|chhah|chhe|saat|aath|nau|das|gyarah|barah|baarah|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
const NUMVAL = { ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhah: 6, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11, barah: 12, baarah: 12,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const PERIOD_DEFAULT = { subah: 8, dopahar: 13, shaam: 18, raat: 21 };

const PAST_RE = /\b(rakhi|rakha|rakhe|rakh diya|diya|di thi|tha|thi|the|gaya|gayi|gaye|aaya tha|aayi thi|kiya|ki thi)\b/;
const FUTURE_RE = /\b(aayega|aayegi|aayenge|aaega|aaegi|aana hai|jaana hai|jana hai|milna hai|milne|hoga|hogi|honge|karna hai|uthana|utha dena|dilana|dila dena|lena hai|dena hai|bharna hai|will|is coming|coming)\b/;

export function parseWhen(text, now = new Date()) {
  const n = norm(text);
  let dayOffset = null;
  let target = null;

  if (/\b(aaj|today)\b/.test(n)) dayOffset = 0;
  if (/\b(kal|tomorrow)\b/.test(n)) dayOffset = 1;
  if (/\b(parson|parso|day after tomorrow)\b/.test(n)) dayOffset = 2;
  if (/\b(agle hafte|next week)\b/.test(n)) dayOffset = 7;
  const inDays = n.match(new RegExp(NUMWORD + '\\s*din\\s*(baad|mein|me)'));
  if (inDays) dayOffset = NUMVAL[inDays[1]] ?? Number(inDays[1]);
  const inMinutes = n.match(new RegExp(NUMWORD + '\\s*(minute|min|ghante|ghanta|hour|hours)\\s*(baad|mein|me|later)?'));

  for (const [word, wd] of Object.entries(WEEKDAYS)) {
    if (new RegExp('\\b' + word + '\\b').test(n)) {
      let diff = (wd - now.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      dayOffset = diff;
      break;
    }
  }

  const dateMonth = n.match(new RegExp('\\b(\\d{1,2})\\s*(' + Object.keys(MONTHS).join('|') + ')\\b'));
  const tarikh = n.match(/\b(\d{1,2})\s*(tarikh|tareekh|date|ko)\b/);
  if (dateMonth) {
    target = new Date(now.getFullYear(), MONTHS[dateMonth[2]], Number(dateMonth[1]));
    if (target < new Date(now.getFullYear(), now.getMonth(), now.getDate())) target.setFullYear(target.getFullYear() + 1);
  } else if (tarikh && /tarikh|tareekh|date/.test(tarikh[2])) {
    target = new Date(now.getFullYear(), now.getMonth(), Number(tarikh[1]));
    if (target < new Date(now.getFullYear(), now.getMonth(), now.getDate())) target.setMonth(target.getMonth() + 1);
  }

  // Time of day.
  let hour = null;
  let minute = 0;
  const clock = n.match(new RegExp('(?:\\b(subah|dopahar|shaam|raat)\\s+)?(?:\\b(saade|sava|paune)\\s+)?' + NUMWORD + '(?::(\\d{2}))?\\s*(baje|bje|am|pm|oclock|o\'clock)'));
  const ampm = n.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (clock) {
    hour = NUMVAL[clock[3]] ?? Number(clock[3]);
    minute = clock[4] ? Number(clock[4]) : 0;
    if (clock[2] === 'saade') minute = 30;
    if (clock[2] === 'sava') minute = 15;
    if (clock[2] === 'paune') { hour -= 1; minute = 45; }
    const period = clock[1] || (n.match(/\b(subah|dopahar|shaam|raat)\b/) || [])[1];
    const suffix = clock[5];
    if (suffix === 'pm' && hour < 12) hour += 12;
    else if (suffix === 'am' && hour === 12) hour = 0;
    else if ((period === 'shaam' || period === 'raat') && hour < 12) hour += 12;
    else if (period === 'dopahar' && hour < 6) hour += 12;
    else if (!period && suffix !== 'am' && hour >= 1 && hour <= 6 && !/\b(uth|utha|jaga|wake)/.test(n)) hour += 12;
  } else if (ampm) {
    hour = Number(ampm[1]) % 12 + (ampm[3] === 'pm' ? 12 : 0);
    minute = ampm[2] ? Number(ampm[2]) : 0;
  } else {
    const period = (n.match(/\b(subah|dopahar|shaam|raat)\b/) || [])[1];
    if (period) hour = PERIOD_DEFAULT[period];
  }

  const hasTime = hour != null;
  const hasDay = dayOffset != null || target != null;
  let date = null;

  if (inMinutes && !hasDay && !hasTime) {
    const amount = NUMVAL[inMinutes[1]] ?? Number(inMinutes[1]);
    const ms = /ghant|hour/.test(inMinutes[2]) ? amount * 3_600_000 : amount * 60_000;
    return { date: new Date(now.getTime() + ms), hasDay: true, hasTime: true, past: false };
  }

  if (hasDay || hasTime) {
    date = target ? new Date(target) : new Date(now.getFullYear(), now.getMonth(), now.getDate() + (dayOffset || 0));
    date.setHours(hasTime ? hour : 9, hasTime ? minute : 0, 0, 0);
    if (!hasDay && date <= now) date.setDate(date.getDate() + 1);
  }
  return { date, hasDay, hasTime, past: PAST_RE.test(n) && !FUTURE_RE.test(n) };
}

// ---------- Memories ----------

const LOCATIVE = new Set(['mein', 'me', 'par', 'pe', 'paas', 'upar', 'neeche', 'andar', 'peeche', 'bagal', 'in', 'on', 'under', 'near', 'inside', 'behind']);
const ADJECTIVES = new Set(['neeli', 'nili', 'laal', 'lal', 'hari', 'peeli', 'kaali', 'kali', 'safed', 'badi', 'chhoti', 'purani', 'nayi', 'upar', 'neeche', 'blue', 'red', 'green', 'big', 'small', 'old', 'new', 'wali', 'wale', 'wala', 'lohe', 'lakdi']);
const VERBS = new Set(['rakhi', 'rakha', 'rakhe', 'rakh', 'hai', 'hain', 'tha', 'thi', 'the', 'padi', 'pada', 'pade', 'diya', 'di', 'gaya', 'gayi', 'hua', 'hui', 'is', 'are', 'was', 'kept']);
const LEADING = new Set(['mera', 'meri', 'mere', 'apna', 'apni', 'apne', 'my', 'the', 'hamara', 'hamari', 'yaad', 'rakho', 'note', 'karo', 'ki', 'ke']);

// "Locker ki chaabi almirah mein rakhi hai" -> "Locker ki chaabi"
export function extractSubject(text) {
  const words = String(text || '').replace(/[।.!?]/g, ' ').split(/\s+/).filter(Boolean);
  const normed = words.map((w) => norm(w));
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  let end = normed.findIndex((w, i) => LOCATIVE.has(w) || (w === 'ke' && LOCATIVE.has(normed[i + 1])));
  // Place first, thing after: "almirah me chaabi rakhi hai", "TV ke paas chashma rakha hai".
  if (end >= 1 && end <= 3) {
    const verbAt = normed.findIndex((w, i) => i > end && VERBS.has(w));
    const stop = verbAt === -1 ? words.length : verbAt;
    let s = end;
    for (let i = end; i < stop; i++) if (LOCATIVE.has(normed[i]) || normed[i] === 'ke') s = i + 1;
    while (s < stop && (ADJECTIVES.has(normed[s]) || LEADING.has(normed[s]))) s++;
    if (stop > s) return cap(words.slice(s, Math.min(stop, s + 4)).join(' '));
  }
  // Thing first, place after: the place word sits just before "mein": "almirah mein" -> subject stops before "almirah".
  if (end > 1) end -= 1;
  while (end > 1 && ADJECTIVES.has(normed[end - 1])) end -= 1;
  if (end <= 0) end = Math.min(words.length, 3);
  let start = 0;
  while (start < end - 1 && LEADING.has(normed[start])) start++;
  const subject = words.slice(start, Math.min(end, start + 5)).join(' ');
  return subject.charAt(0).toUpperCase() + subject.slice(1);
}

export function parseMoney(text) {
  const n = norm(text);
  const owe = /\b(dene|dena|deni|chukane|chukana|lautane|lautana|owe)\b/.test(n);
  const owed = /\b(lene|lena|leni|milenge|milega|dega|degi|denge|wapas)\b/.test(n);
  if (!owe && !owed) return null;
  const amount = parseAmount(text);
  if (!amount) return null;
  const words = String(text).split(/\s+/);
  const idx = words.findIndex((w) => /^(ke|ko|se|ka|ki|के|को|से|का|की)$/i.test(w));
  const person = idx > 0 ? words.slice(0, idx).filter((w) => !LEADING.has(norm(w))).join(' ') : null;
  return { amount, direction: owe ? 'owe' : 'owed', person: person || null };
}

// Rank memories (and other things the user told us) against a question.
// An encrypted private memory keeps only hashes of its keywords ("tags"), so a question can still find it
// while its words stay unreadable in storage.
const fnv = (s) => { let h = 0x811c9dc5; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };
export const tagWords = (text) => [...new Set(keywords(text))].map(fnv);

export function rankMatches(query, items) {
  const q = new Set(keywords(query));
  if (!q.size) return [];
  const scored = [];
  for (const item of items) {
    const words = new Set(keywords((item.subject || '') + ' ' + (item.text || '') + ' ' + (item.extra || '')));
    const tags = item.tags ? new Set(item.tags) : null;
    let score = 0;
    for (const w of q) {
      if (words.has(w) || (tags && tags.has(fnv(w)))) score += 2;
      else if ([...words].some((x) => x.length > 3 && w.length > 3 && (x.startsWith(w) || w.startsWith(x)))) score += 1;
    }
    if (score > 0) scored.push({ item, score });
  }
  return scored.sort((a, b) => b.score - a.score || (b.item.updatedAt || b.item.createdAt || 0) - (a.item.updatedAt || a.item.createdAt || 0));
}

// ---------- People ----------

const RELATIONS = {
  beti: ['beti', 'bitiya', 'daughter', 'ladki'], beta: ['beta', 'bete', 'son', 'ladka'], bahu: ['bahu'], damad: ['damad', 'jamai'],
  pota: ['pota'], poti: ['poti'], nati: ['nati', 'nawasa'], bhai: ['bhai', 'brother', 'bhaiya'], behen: ['behen', 'didi', 'sister'],
  patni: ['patni', 'wife', 'biwi'], pati: ['pati', 'husband'], doctor: ['doctor', 'daktar', 'dr'],
};

export function relationOf(text) {
  const n = norm(text);
  for (const [rel, words] of Object.entries(RELATIONS)) if (words.some((w) => new RegExp('\\b' + w + '\\b').test(n))) return rel;
  return null;
}

function cleanName(s) {
  return String(s || '').replace(/\b(ko|ke|ka|ki|se|ne|mere|meri|mera|my)\b/gi, ' ').replace(/[,.?!]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Who is a command about? "Sharma ji ko phone lagao" -> "Sharma ji"; "call beti" -> "beti"
export function extractTarget(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const normed = words.map((w) => norm(w));
  const ko = normed.findIndex((w) => w === 'ko' || w === 'ke' || w === 'to');
  if (ko > 0) return cleanName(words.slice(Math.max(0, ko - 3), ko).join(' ')).replace(/^(abhi|zara|jara|please)\s+/i, '');
  const call = normed.findIndex((w) => /^(call|phone|message|whatsapp)$/.test(w));
  if (call !== -1 && words[call + 1]) return cleanName(words.slice(call + 1, call + 3).join(' '));
  return null;
}

// Names as people say them: "Sharma ji", "Sharmaji", "Sharma uncle", "sharma" are the same person.
const HONORIFICS = new Set(['ji', 'jee', 'uncle', 'aunty', 'auntie', 'bhaiya', 'bhai', 'didi', 'sahab', 'saheb', 'sir', 'madam', 'mr', 'mrs', 'shri', 'shrimati', 'babu', 'dada', 'dadi', 'mausi', 'chacha', 'chachi', 'mama', 'mami']);

// The same person said differently ("Sharma uncle" / "Sharma ji", "Shreya" / "Shreya Gupta"): one name's words all
// appear in the other's. Two different full names that share a first name ("Shreya Gupta" / "Shreya Sharma") are not.
export function samePerson(a, b) {
  const ka = nameKeys(a);
  const kb = nameKeys(b);
  if (!ka.length || !kb.length) return false;
  return ka.every((w) => kb.includes(w)) || kb.every((w) => ka.includes(w));
}

function nameKeys(s) {
  return keywords(String(s || '').replace(/ji\b/gi, ' ji')).filter((w) => !HONORIFICS.has(w));
}

function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}

// All people who could be meant, best first. A spelling slip of one letter (STT "Sharmaa", "Gupt") still matches.
export function findPeople(target, people) {
  if (!target) return [];
  const rel = relationOf(target);
  const t = nameKeys(target);
  const scored = [];
  for (const p of people) {
    let score = 0;
    if (rel && p.relation === rel) score += 3;
    const pk = nameKeys(p.name + ' ' + (p.relation || ''));
    for (const w of t) {
      if (pk.includes(w)) score += 2;
      else if (w.length > 3 && pk.some((x) => x.length > 3 && editDistance(x, w) <= 1)) score += 1.5;
    }
    if (score > 0) scored.push({ person: p, score });
  }
  return scored.sort((a, b) => b.score - a.score);
}

export function findPerson(target, people) {
  const ranked = findPeople(target, people);
  return ranked.length ? ranked[0].person : null;
}

// The message inside "beti ko bata do ki main pahunch gayi".
export function extractMessage(text) {
  const s = String(text || '');
  const after = s.match(/\b(?:bata do|bata dena|bol do|bol dena|bolo|batao|kaho|keh do|kah do|likh do|likho|message kar do|message karo|msg kar do|whatsapp kar do|tell|बता दो|बोल दो|बोलो|बताओ|कहो|कह दो)\b\s*(?:ki|that|कि)?\s*(.+)$/i);
  if (after && after[1].trim().split(/\s+/).length >= 1) return after[1].trim();
  const between = s.match(/\b(?:ko|को)\s+(.+?)\s+(?:bata do|bata dena|bol do|keh do|kah do|likh do|बता दो|बोल दो)\b/i);
  return between ? between[1].trim() : null;
}

// ---------- SOS list and emergency calls ----------
// "Shreya ko SOS mein daalo" / "Shreya ko SOS se hatao" / "SOS list batao" change or read the list.
// "Emergency hai, Shreya ko call karo" / "bachao" calls someone on the list at once (see app.js emergencyCall).
// Only strong words call by themselves; "madad chahiye" still opens the SOS screen with buttons.

const EMERGENCY_WORD = /\b(emergency|emergancy|emergensy|imergency|emergenci|bachao|bachaao|bachaiye|sos)\b|बचाओ|बचाइए|इमरजेंसी|इमर्जेंसी|इमर्जन्सी|आपातकाल|ইমার্জেন্সি|বাঁচাও|எமர்ஜென்சி|அவசரம்|காப்பாத்து/i;
const SOS_LIST_WORD = /\b(sos|emergency) ?(list|contact|contacts|number|numbers|wale|wali|walon|mein|me|main|se)\b|\bsos\b|इमरजेंसी (लिस्ट|सूची|कॉन्टैक्ट|में|से)|SOS/i;
const SOS_ADD = /\b(daalo|dalo|daal do|dal do|daliye|add|add karo|jodo|jod do|jodiye|rakho|rakh do|rakhiye|banao|bana do|include|taka|taak|ghala)\b|डालो|डाल दो|जोड़ो|जोड़ दो|जोडो|रखो|बनाओ|टाका|ঢোকাও|যোগ করো|சேர்/i;
const SOS_REMOVE = /\b(hatao|hata do|hataiye|remove|nikalo|nikal do|delete|kaadha|kadha|kaadh)\b|हटाओ|हटा दो|निकालो|काढा|সরাও|நீக்கு/i;
const SOS_SHOW = /\b(list|kaun|kon|who|batao|bataiye|dikhao|show|sunao)\b|कौन|बताओ|दिखाओ|सुनाओ/i;
const NOT_A_NAME = new Set(('its it is it\'s hai he h ho gaya gayi gai hua hui hai! please plz jaldi turant abhi abhi! emergency emergancy emergensy imergency emergenci '
  + 'bachao bachaao bachaiye sos call karo kar do kariye karna phone lagao laga do lagaiye lagaao fon mobile dial ring '
  + 'ko ka ki ke se mein me main list contact contacts number numbers wale wali walon mera meri mere mujhe hamein '
  + 'daalo dalo daal do dal daliye add jodo jod jodiye rakho rakh rakhiye banao bana include taka taak ghala '
  + 'hatao hata hataiye remove nikalo nikal delete kaadha kadha kaadh batao bataiye dikhao show sunao kaun kon who is are my the a to in from of and please help hello medha').split(/\s+/));

function nameAfter(raw) {
  const words = String(raw || '').replace(/[,.!?।]/g, ' ').split(/\s+/).filter(Boolean);
  const kept = words.filter((w) => !NOT_A_NAME.has(norm(w)) && !NOT_A_NAME.has(w.toLowerCase()) && !EMERGENCY_WORD.test(w) && !/^(sos|SOS)$/.test(w)
    && !/^(को|का|की|के|से|में|है|हैं|करो|लगाओ|फ़ोन|फोन|कॉल|डालो|जोड़ो|हटाओ|लिस्ट|सूची|बचाओ|इमरजेंसी|मेरी|मेरा|मेरे)$/.test(w));
  return kept.join(' ').trim() || null;
}

export function sosCommand(raw) {
  const r = String(raw || '');
  const n = norm(r);
  const listy = SOS_LIST_WORD.test(r) || SOS_LIST_WORD.test(n);
  if (listy && (SOS_REMOVE.test(r) || SOS_REMOVE.test(n))) return { op: 'remove', target: nameAfter(r) };
  if (listy && (SOS_ADD.test(r) || SOS_ADD.test(n))) return { op: 'add', target: nameAfter(r) };
  if (listy && (SOS_SHOW.test(r) || SOS_SHOW.test(n)) && !/\b(call|phone|lagao|karo)\b/.test(n)) return { op: 'list' };
  if (EMERGENCY_WORD.test(r) || EMERGENCY_WORD.test(n)) return { op: 'call', target: nameAfter(r) };
  return null;
}

// ---------- Controlling the phone ----------
// Torch, battery, SOS and location are answered on the phone at once (instant: true). Alarms, timers, apps and
// music go to the agent when it is reachable (it understands times and names better) and fall back to these.

const OFF_WORD = /\b(band|bujha|bujhao|bujha do|off|बंद|बुझा|बुझाओ)\b/;

const PLACE_WORDS = /\b(chemist|medical|dawai ki dukaan|pharmacy|hospital|hospitals|aspatal|clinic|clinics|dentist|dental|doctor|atm|bank|mandir|masjid|gurudwara|church|petrol pump|police|thana|market|bazaar|bazar|post office|dhaba|restaurant|bus stand|railway station|station|metro|park|kirana|dukaan|dukan|haspatal|davakhana|dawakhana)\b/;

export function deviceCommand(raw, n = norm(raw), now = new Date()) {
  const r = String(raw || '').toLowerCase();
  const torchWord = /\b(torch|tourch|tarch|flash ?light|flashlight)\b|टॉर्च|টর্চ|டார்ச்/.test(r) || /\b(torch|tarch)\b/.test(n);
  const otherScriptSwitch = /জ্বালাও|জ্বালো|চালু|বন্ধ|ஆன்|ஆஃப்|போடு|அணை|நிறுத்து/.test(r);
  // "Torch almirah mein hai" is a memory, not a command: a command has a switching word.
  if (torchWord && (otherScriptSwitch || /\b(jala|jalao|jala do|jalaiye|on|chalu|start|band|bujha|bujhao|off|karo|kar do|kijiye|kar|turn|switch)\b|जला|चालू|बंद|बुझा|ऑन/.test(n + ' ' + r)) && !/\b(kahan|kaha|rakh|rakha|rakhi|where)\b/.test(n)) {
    return { instant: true, action: { type: 'torch', on: !OFF_WORD.test(n) && !OFF_WORD.test(r) && !/বন্ধ|ஆஃப்|அணை|நிறுத்து/.test(r) } };
  }
  if (/\b(bachao|emergency|sos|madad chahiye|madad karo|madad kijiye)\b|बचाओ|मदद चाहिए|मदद करो/.test(n + ' ' + r)) return { instant: true, action: { type: 'sos' } };
  if (/\b(battery|betri|charge kitna|charging)\b|बैटरी/.test(n + ' ' + r)) return { instant: true, action: { type: 'battery' } };
  const lookingForPlace = PLACE_WORDS.test(n) || /\b(maps?|google ?maps?|naksha|nakasha)\b/.test(n);
  const shareAsked = /\b(bhej|bhejo|bhej do|bhejna|share|send|pathva|pathav|pathvun|bata do)\b|भेज|पाठव/.test(n + ' ' + r);
  if (!lookingForPlace && (/\b(main kahan hoon|mera pata bhej|meri jagah|where am i)\b/.test(n)
    || (/\b(location|lokeshan)\b|लोकेशन/.test(n + ' ' + r) && shareAsked))) {
    const to = raw.match(/^(.+?)\s+(?:ko|को)\s/);
    return { instant: true, action: { type: 'share_location', person: to ? to[1].trim() : null } };
  }
  if (/\btimer\b|टाइमर/.test(n + ' ' + r)) {
    const m = n.match(/(\d+)\s*(?:minute|minat|min|mint|ghante|ghanta|hour)/);
    const minutes = m ? Number(m[1]) * (/ghant|hour/.test(m[0]) ? 60 : 1) : null;
    return { instant: false, action: { type: 'timer', minutes, label: null } };
  }
  if (/\b(alarm|alaram)\b|अलार्म/.test(n + ' ' + r)) {
    const when = parseWhen(raw, now);
    const time = when && when.hasTime ? String(when.date.getHours()).padStart(2, '0') + ':' + String(when.date.getMinutes()).padStart(2, '0') : null;
    return { instant: false, action: { type: 'alarm', time, label: null } };
  }
  // "Sabse paas wala chemist batao", "nazdeek hospital kahan hai", "mandir ka rasta": places outside, so Maps.
  const PLACE = PLACE_WORDS;
  // Hindi, Marathi and English ways of saying "near me" (aaspas, aaspaascha, javal, jawal...).
  const NEAR = /\b(paas|pass|pas|nazdeek|nazdik|nazadik|najdik|nearby|near|nearest|closest|around|aas ?paas\w*|aaspas\w*|as ?pas\w*|javal\w*|jawal\w*|javal\w*|kareeb|karib|rasta|raasta|direction|kaise jaun|kaise jaye|kaise jau|le chalo|maps?)\b/;
  const ASK_PLACE = /\b(batao|bata do|bataiye|batayen|dhundho|dikhao|dikhaiye|kahan|kaha|kidhar|le chalo|dhundo|dhoondo|khojo|search|rasta|raasta|direction|kaise|open|kholo|kholiye|khol do|dya|dakhva|dakhav|sanga|show|find|kuthe)\b/;
  // "Chaabi chemist ke paas wali dukaan mein di hai" is a memory, not a search.
  if (PLACE.test(n) && NEAR.test(n) && ASK_PLACE.test(n) && !/\b(rakh|rakha|rakhi|rakhe|di hai|diya|diye)\b/.test(n)) {
    const said = (n.match(PLACE) || [])[0];
    const place = /\b(dental|dentist|daant|dant)\b/.test(n) ? 'dentist'
      : { aspatal: 'hospital', haspatal: 'hospital', davakhana: 'chemist', dawakhana: 'chemist', 'dawai ki dukaan': 'chemist', dukaan: 'shop', dukan: 'shop', thana: 'police station', clinics: 'clinic', doctor: 'clinic' }[said] || said;
    const directions = /\b(rasta|raasta|direction|kaise jaun|kaise jaye|le chalo)\b/.test(n);
    return { instant: true, action: { type: 'maps', query: place + (directions ? '' : ' near me'), directions } };
  }
  const play = n.match(/^(?:youtube (?:pe|par|mein) )?(.+?) (?:lagao|laga do|chalao|chala do|bajao|baja do|sunao|suna do|play karo|play)$/);
  if (play && /\b(bhajan|gaana|gana|gaane|gane|song|songs|music|kirtan|aarti|arti|katha|chalisa|path|paath|satsang|ghazal|news|khabar|samachar|youtube|video)\b/.test(n)) return { instant: true, action: { type: 'play', query: play[1].replace(/\b(youtube|pe|par)\b/g, '').trim() } };
  // Weather and news: the answer is on the web, not in memory.
  if (/\b(mausam|weather|barish|baarish|tapman|temperature)\b/.test(n) && !/\b(yaad|rakh|note)\b/.test(n)) return { instant: true, action: { type: 'open_app', app: 'weather' } };
  if (/\b(khabar|khabren|samachar|news)\b/.test(n) && /\b(sunao|batao|dikhao|kya hai|aaj ki|taza|tazaa)\b/.test(n)) return { instant: true, action: { type: 'play', query: 'aaj ki taaza khabar' } };
  const open = n.match(/^(.+?) (?:kholo|khol do|kholiye|open karo|open kar do|open|chalu karo|ughda|ughad|ughada|ughdun de)$/)
    || n.match(/^(?:please )?(?:open|launch|start) (?:the )?(.+?)(?: app)?$/);
  if (open) return { instant: false, action: { type: 'open_app', app: open[1].trim() } };
  return null;
}

// ---------- Understanding one sentence ----------

const MED_WORD = /\b(goli|dawai|capsule|syrup|injection|drops|inhaler|tablet)\b/;

export function classify(text, ctx = {}) {
  const raw = String(text || '').trim();
  const n = norm(raw);
  const now = ctx.now || new Date();
  if (!n) return { intent: 'empty' };

  if (isSecret(raw)) return { intent: 'secret' };
  const dev = deviceCommand(raw, n, now);
  if (dev) return { intent: 'device', ...dev };
  if (/\b(aaj)\b.*\b(kya|kaun|kaunsi|baaki|bachi|plan|program)\b|\bwhat.*today\b|\btoday.*(plan|schedule)\b/.test(n)) return { intent: 'today' };
  if (/\b(kya kar sakti|kya kar sakte|madad|help|kaise use)\b/.test(n)) return { intent: 'help' };

  if (/\b(mita|hata|bhool ja|bhul ja|delete|remove|forget)\b/.test(n) && !/\bsab mita\b/.test(n)) {
    return { intent: 'delete', query: raw };
  }

  const amount = parseAmount(raw);
  const sendVerb = /\b(bhej|bhejo|bhejna|bhejne|bhejni|bhejiye|bhejdo|bhejenge|pathva|pathav|pathwa|pathvun|pathvaa|transfer|send|pay|chuka|chukao|chukane|de do|dedo|de dijiye)\b/.test(n);
  const moneyWord = /\b(paise|paisa|rupaye|rupay|rupees|rs|payment|udhaar|udhar)\b|₹/.test(n) || /₹/.test(raw);
  if (sendVerb && (moneyWord || amount)) {
    return { intent: 'pay', target: extractTarget(raw), amount };
  }

  if (/\b(phone|call|fon|kol)\b/.test(n) && /\b(laga|lagao|lagaiye|lagado|karo|kar do|kijiye|milao|milaiye|kar|lav|lava|laav|kara)\b|^call\b/.test(n) && !parsePhone(raw)) {
    return { intent: 'call', target: extractTarget(raw) };
  }

  if (/\b(bata do|bata dena|bol do|bol dena|keh do|kah do|likh do|message|msg|whatsapp|tell)\b/.test(n) && /\b(ko|to)\b/.test(n)) {
    return { intent: 'whatsapp', target: extractTarget(raw), message: extractMessage(raw) };
  }

  const phone = parsePhone(raw);
  const upi = parseUpi(raw);
  if ((phone && /\b(number|nambar|no|mobile|phone|fon)\b/.test(n)) || (upi && /\b(upi|id)\b/.test(n))) {
    const idx = raw.search(/\s(ka|ki|ke|का|की|के)\s/);
    const name = idx > 0 ? cleanName(raw.slice(0, idx)) : null;
    return { intent: 'save_person', name, phone, upi, relation: relationOf(raw) };
  }

  // "kaha" is "where" in "chaabi kaha rakhi h", but "said" in "doctor ne kaha".
  const kahaWhere = /\b(kaha|kha|kahaan)\b/.test(n) && !/\bne kaha\b|\bkaha (tha|thi|hai) ki\b/.test(n);
  const question = kahaWhere || /\b(kahan|kidhar|kab|kitne|kitna|kitni|kaun|kaunsi|kya|kisne|kisko|kiska|kiski|where|when|how much|who|what|which)\b/.test(n)
    || /[?？]\s*$/.test(raw) || /\b(yaad hai|pata hai|bata sakti|bataogi|bataiye)\s*$/.test(n);
  if (question) return { intent: 'question', query: raw };

  const meds = parseMedicines(raw);
  const pointing = /(^|\s)(ye|yeh|is|this|ise|isko)\s+(do|ek|teen|char|aadhi|goli|wali|wala|\d)/.test(n) && meds.some((m) => m.slots.length || m.clock.length || m.dose);
  // A name alone is not a medicine ("gas ka cylinder"): it also needs a medicine word, a dose or a time of day.
  const dosed = meds.every((m) => m.name && (m.slots.length || m.clock.length || m.dose));
  if (meds.length && (MED_WORD.test(n) || dosed || pointing)) {
    return { intent: 'medicine', drafts: meds };
  }

  const when = parseWhen(raw, now);
  // "Aaj bahut garmi hai" mentions a day but is not a plan: a reminder needs a clock time or something to do.
  const plan = when.hasTime || /\b(aayega|aayegi|aayenge|aana|jaana|jana|jaenge|jayenge|karna|karni|karne|lena|leni|dena|deni|milna|milne|book|appointment|bill|uthna|uthana|uthaana|meeting|shaadi|janamdin|birthday|function|puja|pooja|yaad dila|remind|bharna|bharni|jama|nikalna|lana|lani|pahunchna|chalna)\b/.test(n);
  if ((when.hasDay || when.hasTime) && !when.past && plan) {
    return { intent: 'event', title: raw, when };
  }

  if (raw.split(/\s+/).length >= 2) {
    const money = parseMoney(raw);
    // Save only on a clear sign: "yaad rakhna" / "note karo", where something is kept, money, or what someone said.
    // Anything else is asked about first, so idle talk does not fill the memory.
    const told = /\b(yaad rakh|yaad rakhna|yaad rakho|yaad rahe|note kar|note karo|note kar lo|likh lo|likh lijiye|likh do|save kar|remember)\b/.test(n);
    const kept = /\b(rakha|rakhi|rakhe|rakh diya|rakh di|rakh dee|pada|padi|pade|hai|hain)\b/.test(n)
      && /\b(mein|me|par|pe|paas|upar|neeche|niche|andar|ke peeche|drawer|almirah|almari|alamari|box|dabba|bag|thaila|jeb)\b/.test(n);
    const keptEn = /\b(is|are|was|were|kept|put|left)\b/.test(n) && /\b(in|on|under|behind|next to|near|inside|beside|on top of)\b/.test(n) && !/^(where|what|when|is|are)\b/.test(n);
    const keptMr = /\b(thev\w*|ahe|aahe)\b/.test(n) && /\b(javal|javal|madhe|madhye|var|khali|aat)\b/.test(n);
    const keptOther = /(রাখা আছে|রেখেছি|রাখলাম|আছে)/.test(raw) && /(পাশে|মধ্যে|ভিতরে|উপরে|নিচে|তে\b)/.test(raw)
      || /(இருக்கு|இருக்கிறது|வைத்தேன்|வச்சிருக்கேன்|வெச்சிருக்கேன்)/.test(raw) && /(பக்கத்தில்|உள்ளே|மேலே|கீழே|இல்)/.test(raw);
    const lent = amount && /\b(udhaar|udhar|karz|karza|loan|lent|borrowed|liye|diye)\b/.test(n);
    const someoneSaid = /\b(ne kaha|ne bola|ne bataya|bol raha tha|bol rahi thi|keh raha tha|kah raha tha|said)\b/.test(n);
    const sure = told || kept || keptEn || keptMr || keptOther || lent || Boolean(money) || someoneSaid || isPrivateText(raw);
    return {
      intent: sure ? 'save' : 'maybe_save',
      text: raw,
      subject: money && money.person ? money.person : extractSubject(raw),
      kind: money ? 'money' : /\b(mein|me|par|pe|paas|upar|neeche|andar)\b/.test(n) ? 'place' : 'note',
      private: isPrivateText(raw),
      money,
    };
  }
  return { intent: 'unknown' };
}

// ---------- Memory at scale ----------

// Two subjects are the same thing when their keywords match ("chaabi" and "chabhi", "chashma" and "specs").
export function sameSubject(a, b) {
  const ka = [...new Set(keywords(a))].sort().join(' ');
  const kb = [...new Set(keywords(b))].sort().join(' ');
  return Boolean(ka) && ka === kb;
}

// What to show the thinking agent: the memories that match the question, plus the most recent ones.
// Keeps the request small however many years of memories there are.
export function relevantMemories(query, memories, { matches = 25, recent = 25 } = {}) {
  const ranked = rankMatches(query, memories.map((m) => ({ ...m, text: m.private ? '' : m.text }))).slice(0, matches).map((r) => r.item.id);
  const latest = [...memories].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, recent).map((m) => m.id);
  const keep = new Set([...ranked, ...latest]);
  return memories.filter((m) => keep.has(m.id));
}
