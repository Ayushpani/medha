// Notes by voice: "note le lo" starts one, each sentence becomes a line, "bas" ends it.
// A note is points, or a hisaab table (who, what, gave, got). It is kept on the phone, shown, read aloud,
// turned into a PDF and shared on WhatsApp. The AI only tidies the lines; the phone has its own fallback.

import { norm, parseAmount } from './brain.js';
import * as device from './device.js';

// ---------- Understanding the commands ----------

const NOUN = /\b(note|notes|noat|nots|notebook|list|lisht|hisaab|hisab|hissab|hishob|hisob|kitaab|khata|khaata|kharcha|kharche|kharch|expenses?|nond|nondh|yaadi)\b|नोट|हिसाब|हिशोब|लिस्ट|सूची|खाता|खर्च|नोंद|यादी/;
const START = /\b(le lo|lelo|lijiye|le lijiye|lo|likh lo|likhlo|likho|likhiye|likhna|likh do|likhdo|kar lo|karlo|karo|kariye|karna|kar do|bana lo|banao|bana do|banaiye|rakho|rakh lo|rakhna|rakhiye|shuru|chalu|start|take|make|begin|new|naya|nayi|ghya|ghe|lihun|lihi|lihaa|kar|kara)\b|लिख|लिखो|ले लो|बनाओ|रखो|शुरू|घ्या|लिहा|करा/;
const SHARE = /\b(bhej|bhejo|bhejna|bhejdo|bhej do|bhejiye|share|send|forward|pathav|pathva|pathwa|pathvaa|de do)\b|भेज|शेयर|पाठव/;
const SHOW = /\b(dikhao|dikha do|dikhaiye|dikhana|padho|padh ke|padhkar|sunao|suna do|sunaiye|batao|bata do|kya likha|show|read|open|kholo|khol do|dakhva|dakhav|vachun|vacha|sanga)\b|दिखा|पढ़|सुना|बता|दाखव|वाच|सांगा/;
const MONEY_KIND = /\b(hisaab|hisab|hissab|hishob|hisob|kitaab|khata|khaata|kharcha|kharche|kharch|expenses?|udhaar|udhar|lena dena|len den)\b|हिसाब|हिशोब|खाता|खर्च|उधार|लेन देन/;
const LIST_KIND = /\b(list|lisht|yaadi|saman|samaan|sabzi|sabji|grocery)\b|लिस्ट|सूची|यादी|सामान/;

const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean);

// "Note le lo", "hisaab likho", "take a note", "नोट करो कि कल दूध लाना है". Returns the kind and any first line.
export function noteStart(raw) {
  const n = norm(raw);
  const r = String(raw || '');
  if (!(NOUN.test(n) || NOUN.test(r)) || !(START.test(n) || START.test(r))) return null;
  if (SHARE.test(n) || SHARE.test(r) || SHOW.test(n) || SHOW.test(r)) return null;
  const head = r.split(/\s(?:ki|ke|कि|की|that|ke liye)\s|[:：]\s*/i);
  const first = head.length > 1 && words(head.slice(1).join(' ')).length >= 2 ? head.slice(1).join(' ').trim() : null;
  if (!first && words(r).length > 8) return null;      // a long sentence that only mentions a note is something else
  const kind = MONEY_KIND.test(n) || MONEY_KIND.test(r) ? 'hisaab' : LIST_KIND.test(n) || LIST_KIND.test(r) ? 'points' : 'auto';
  return { kind, first };
}

// "Ankita ko hisaab bhej do", "note share karo", "last note WhatsApp kar do".
// With a note just on screen ("isko Ankita ko bhej do"), the word "note" is not needed.
export function noteShare(raw, { noteOnScreen = false } = {}) {
  const n = norm(raw);
  const r = String(raw || '');
  if (!noteOnScreen && !(NOUN.test(n) || NOUN.test(r))) return null;
  if (!(SHARE.test(n) || SHARE.test(r) || /\bwhatsapp\b/.test(n))) return null;
  if (parseAmount(r) && /\b(paise|paisa|rupaye|rupees|rs)\b|₹|रुपये|पैसे/.test(n + ' ' + r)) return null;   // money to send, not a note
  const m = r.match(/\bto\s+([A-Za-zऀ-ॿ]+(?:\s[A-Za-zऀ-ॿ]+)?)\s*(?:on whatsapp)?\s*$/i) || r.match(/^(.+?)\s+(?:ko|को|la|ला)\s/i);
  let target = m ? m[1] : null;
  if (target) target = target.replace(/\b(yeh|ye|ise|isko|iska|is|woh|wo|use|usko|mera|meri|mere|my|the|this|that|wala|wali|note|notes|hisaab|hisab|list|aaj|kal|ka|ki|send|share|bhejo|whatsapp|pdf)\b|यह|ये|इसे|इसको|मेरा|मेरी|नोट|हिसाब/gi, ' ').replace(/\s+/g, ' ').trim() || null;
  return { target, pdf: /\bpdf\b|पीडीएफ/i.test(r) };
}

// "Mera note dikhao", "hisaab padh ke sunao", "notes kholo".
export function noteShow(raw) {
  const n = norm(raw);
  const r = String(raw || '');
  return (NOUN.test(n) || NOUN.test(r)) && (SHOW.test(n) || SHOW.test(r)) && !(SHARE.test(n) || SHARE.test(r));
}

const END = /^(bas|bus|basa|bas bas|ho gaya|ho gya|hogaya|hogya|ho gayi|ho gai|done|finish|finished|khatam|khatm|khtam|pura|poora|save|save karo|save kar do|save kar lo|band karo|band kar do|itna hi|itna hi hai|itnaa hi|zala|jhala|jhale|zale|bas zala|bas itkach|jhalan|jhalam|sampla|samplan|that s it|thats it|that is all|end|stop|ruk jao)\b/;
const END_DEVA = /^(बस|हो गया|हो गई|खत्म|ख़त्म|पूरा|सेव|बंद करो|इतना ही|झालं|झाले|झाला|संपलं|হয়ে গেছে|শেষ|போதும்|முடிந்தது)(\s|[।.!]|$)/;
export function noteEnd(raw) {
  const n = norm(raw);
  const r = String(raw || '').trim().toLowerCase();
  if (/\b(note|notes|hisaab|hisab|list)\b.*\b(band|save|khatam|pura|poora|ho gaya|done|finish)\b|(नोट|हिसाब).*(बंद|सेव|खत्म|हो गया)/.test(n + ' ' + r)) return true;
  return words(r).length <= 5 && (END.test(n) || END.test(r) || END_DEVA.test(r));
}

export function noteUndo(raw) {
  const n = norm(raw);
  if (words(n).length > 7) return false;
  return /\b(pichla|pichhla|pichli|pichhli|last|aakhri|akhri|previous|upar wala|abhi wala)\b.*\b(hata|hatao|hata do|mita|mitao|mita do|delete|remove|cancel|galat|kaat|kaat do|kato)\b|^(galat|wrong|undo|hata do|mita do|cut)\b|पिछला.*(हटा|मिटा)|मागचं.*(काढ|खोड)/.test(n);
}

export function noteDiscard(raw) {
  const n = norm(raw);
  return words(n).length <= 7 && /\b(note|notes|sab|sabkuch|hisaab|list)\b.*\b(cancel|rehne do|rahne do|mat likho|discard|chhodo|chodo|hata do|mita do|delete)\b|^(cancel|rehne do|rahne do)$/.test(n);
}

// ---------- Making the note without the AI ----------

// Returning money is giving it back: "Ramesh ne 100 lautaye" flips with "ne" like "diye", so the user got 100.
const GAVE = /\b(diye|diya|di|de diye|de diya|dediye|dediya|paid|gave|lent|returned|repaid|bhare|bhara|chukaye|chukaya|udhaar diya|udhar diya|lautaye|lautaya|lautai|lautae|lauta diye|lauta diya|wapas kiye|wapas kiya|vapas kiye|vapas kiya|dile|dila|dili|parat kele|parat dile)\b|दिए|दिया|दी|चुकाए|लौटाए|लौटाया|लौटाई|वापस किए|वापस किया|दिले|दिला|परत/;
const GOT = /\b(liye|liya|li|le liye|le liya|mile|mila|mili|got|received|borrowed|aaye|aaya|ghetle|ghetla|ghetli|milale)\b|लिए|लिया|ली|मिले|मिला|आए|घेतले|घेतला|मिळाले/;

function personOf(raw) {
  const ws = words(raw);
  const i = ws.findIndex((w) => /^(ko|se|ne|ka|ki|ke|को|से|ने|का|की|के|la|ला|kadun|कडून|kade|कडे|to|from)$/i.test(w));
  if (i <= 0) return { person: '', marker: '' };
  const who = ws.slice(0, i).filter((w) => !/^(maine|mene|main|mai|mujhe|humne|aaj|kal|i|मैंने|मैं|आज|कल|मी|आज)$/i.test(w));
  return { person: who.slice(-3).join(' '), marker: ws[i].toLowerCase() };
}

export function hisaabRow(raw) {
  const amount = parseAmount(raw);
  if (!amount) return null;
  const n = norm(raw);
  const r = String(raw);
  const { person, marker } = personOf(r);
  let gave = GAVE.test(n) || GAVE.test(r);
  let got = GOT.test(n) || GOT.test(r);
  if (gave && got) got = false;
  // "Ramesh ne diye": Ramesh gave, so the user got it. "Ramesh ne liye": the user gave.
  if (/^(ne|ने)$/.test(marker)) [gave, got] = [got, gave];
  const item = (r.match(/\b(?:ke liye|ka|ki|for|साठी|के लिए)\s+(.+)$/i) || [])[1] || '';
  return { person, item: item.slice(0, 80), gave: gave || !got ? amount : 0, got: got ? amount : 0 };
}

export function localNote(lines, kind = 'auto') {
  const clean = lines.map((l) => String(l).trim()).filter(Boolean);
  const rows = clean.map(hisaabRow);
  const moneyShare = rows.filter(Boolean).length / Math.max(1, clean.length);
  const asTable = kind === 'hisaab' || (kind === 'auto' && moneyShare >= 0.6);
  if (asTable && rows.some(Boolean)) {
    return { kind: 'hisaab', title: '', points: clean.filter((_, i) => !rows[i]), rows: rows.filter(Boolean) };
  }
  return { kind: 'points', title: '', points: clean.map((l) => l.charAt(0).toUpperCase() + l.slice(1)), rows: [] };
}

// The AI tidies the lines; if it is slow, off or offline the phone's own version is used.
export async function structure(lines, kind, lang, useAI) {
  const local = localNote(lines, kind);
  if (!useAI) return local;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 11000);
  try {
    const res = await fetch('/api/note', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lines, kind, lang }), signal: controller.signal,
    });
    if (!res.ok) return local;
    const n = await res.json();
    if (n.kind === 'hisaab' ? !n.rows.length : !n.points.length) return local;
    // Money must add up. When the phone read every line as a clear entry and the AI's totals differ,
    // the phone's rows are used (the AI keeps the title): a wrong direction would turn a debt around.
    const said = lines.map((l) => String(l).trim()).filter(Boolean);
    const clear = (l) => parseAmount(l) && [GAVE, GOT].some((re) => re.test(l) || re.test(norm(l)));
    if (n.kind === 'hisaab' && local.kind === 'hisaab' && said.every(clear)) {
      const a = totals(n);
      const b = totals(local);
      if (a.gave !== b.gave || a.got !== b.got) return { ...local, title: n.title || local.title };
    }
    return n;
  } catch {
    return local;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Totals and text ----------

export function totals(note) {
  const people = new Map();
  let gave = 0, got = 0;
  for (const r of note.rows || []) {
    gave += r.gave; got += r.got;
    const k = (r.person || '').trim() || '-';
    people.set(k, (people.get(k) || 0) + r.gave - r.got);
  }
  return { gave, got, net: gave - got, people: [...people].map(([person, net]) => ({ person, net })) };
}

const rupees = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export { rupees };

// Labels come from the app's language, passed in, so this file has no language tables of its own.
export function noteText(note, L) {
  const out = ['*' + (note.title || L.title) + '*', L.date(note.createdAt), ''];
  if (note.kind === 'hisaab') {
    for (const r of note.rows) {
      const what = [r.person, r.item].filter(Boolean).join(' · ') || '-';
      out.push('• ' + what + ': ' + (r.gave ? L.gave + ' ' + rupees(r.gave) : L.got + ' ' + rupees(r.got)));
    }
    const s = totals(note);
    out.push('', L.gave + ': ' + rupees(s.gave) + ' · ' + L.got + ': ' + rupees(s.got));
    for (const p of s.people) if (p.person !== '-' && p.net) out.push(p.net > 0 ? L.theyOwe(p.person, rupees(p.net)) : L.youOwe(p.person, rupees(-p.net)));
    if (note.points.length) out.push('');
  }
  for (const p of note.points) out.push('• ' + p);
  out.push('', '- ' + L.footer);
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

// ---------- PDF ----------
// Pages are drawn on a canvas (so Devanagari and every Indian script shape correctly with the phone's own fonts)
// and written into a small PDF as JPEG images. No library, nothing leaves the phone.

const W = 1240, H = 1754, M = 100;          // A4 at 150 dpi

function wrap(ctx, text, max) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/)) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > max && line) { lines.push(line); line = w; } else line = test;
    }
    lines.push(line);
  }
  return lines;
}

export function drawPages(note, L) {
  const pages = [];
  let ctx, y;
  const font = (size, weight = 400) => `${weight} ${size}px "Mukta","Noto Sans Devanagari","Noto Sans",system-ui,sans-serif`;
  const page = () => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    ctx = c.getContext('2d');
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#C2410C'; ctx.fillRect(0, 0, W, 14);
    ctx.textBaseline = 'top';
    pages.push(c);
    y = M;
    ctx.font = font(22); ctx.fillStyle = '#8A857C';
    ctx.fillText(L.footer + ' · ' + pages.length, M, H - 70);
  };
  const need = (h) => { if (y + h > H - 120) page(); };
  page();
  ctx.fillStyle = '#1F1D1A'; ctx.font = font(54, 700);
  for (const l of wrap(ctx, note.title || L.title, W - 2 * M)) { ctx.fillText(l, M, y); y += 66; }
  ctx.font = font(26); ctx.fillStyle = '#6B665E';
  ctx.fillText(L.date(note.createdAt), M, y + 6); y += 70;

  const bullet = (text) => {
    ctx.font = font(32);
    const ls = wrap(ctx, text, W - 2 * M - 44);
    need(ls.length * 46 + 14);
    ctx.fillStyle = '#C2410C'; ctx.beginPath(); ctx.arc(M + 10, y + 22, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1F1D1A'; ctx.font = font(32);
    for (const l of ls) { ctx.fillText(l, M + 44, y + 2); y += 46; }
    y += 14;
  };

  if (note.kind === 'hisaab') {
    const cols = [M, M + 360, W - M - 380, W - M - 190];       // who, what, gave, got
    const right = [null, null, W - M - 200, W - M - 10];
    const rowLine = (cells, { bold = false, fill = null } = {}) => {
      ctx.font = font(29, bold ? 700 : 400);
      const who = wrap(ctx, cells[0], 330), what = wrap(ctx, cells[1], cols[2] - cols[1] - 30);
      const h = Math.max(who.length, what.length) * 40 + 26;
      need(h);
      if (fill) { ctx.fillStyle = fill; ctx.fillRect(M - 16, y, W - 2 * M + 32, h); }
      ctx.fillStyle = '#1F1D1A';
      who.forEach((l, i) => ctx.fillText(l, cols[0], y + 13 + i * 40));
      what.forEach((l, i) => ctx.fillText(l, cols[1], y + 13 + i * 40));
      ctx.textAlign = 'right';
      if (cells[2]) { ctx.fillStyle = bold ? '#1F1D1A' : '#9A3412'; ctx.fillText(cells[2], right[2], y + 13); }
      if (cells[3]) { ctx.fillStyle = bold ? '#1F1D1A' : '#166534'; ctx.fillText(cells[3], right[3], y + 13); }
      ctx.textAlign = 'left';
      y += h;
      ctx.fillStyle = '#E7E3DC'; ctx.fillRect(M - 16, y - 1, W - 2 * M + 32, 2);
    };
    rowLine([L.who, L.what, L.gave, L.got], { bold: true, fill: '#F4F2EE' });
    for (const r of note.rows) rowLine([r.person || '-', r.item || '', r.gave ? rupees(r.gave) : '', r.got ? rupees(r.got) : '']);
    const s = totals(note);
    rowLine([L.total, '', rupees(s.gave), rupees(s.got)], { bold: true, fill: '#F4F2EE' });
    y += 30;
    const lines = s.people.filter((p) => p.person !== '-' && p.net).map((p) => (p.net > 0 ? L.theyOwe(p.person, rupees(p.net)) : L.youOwe(p.person, rupees(-p.net))));
    if (lines.length) {
      need(60); ctx.font = font(30, 700); ctx.fillStyle = '#1F1D1A'; ctx.fillText(L.balance, M, y); y += 56;
      for (const l of lines) bullet(l);
    }
    if (note.points.length) y += 20;
  }
  for (const p of note.points) bullet(p);
  return pages;
}

const enc = new TextEncoder();
function b64Bytes(b64) { const s = atob(b64); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }

// A minimal PDF: one JPEG image per A4 page.
export function pdfFromPages(canvases) {
  const parts = [];
  let size = 0;
  const offsets = [];
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const obj = (id, body) => { offsets[id] = size; push(id + ' 0 obj\n'); for (const b of [].concat(body)) push(b); push('\nendobj\n'); };
  const n = canvases.length;
  const pageIds = canvases.map((_, i) => 3 + i * 3);
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${pageIds.map((id) => id + ' 0 R').join(' ')}] >>`);
  canvases.forEach((c, i) => {
    const id = pageIds[i];
    const jpg = b64Bytes(c.toDataURL('image/jpeg', 0.86).split(',')[1]);
    const draw = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
    obj(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`);
    obj(id + 1, [`<< /Length ${draw.length} >>\nstream\n`, draw, '\nendstream']);
    obj(id + 2, [`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, '\nendstream']);
  });
  const count = 3 + n * 3;
  const xref = size;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) push(String(offsets[i]).padStart(10, '0') + ' 00000 n \n');
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

export function fileName(note) {
  const base = String(note.title || 'Medha note').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 40) || 'Medha-note';
  const d = new Date(note.createdAt);
  return base + '-' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '.pdf';
}

const blobB64 = (blob) => new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = fail; r.readAsDataURL(blob); });

// Share the PDF. In the Android app it opens WhatsApp straight in that person's chat with the file attached
// (the person still taps send). In a browser the share sheet opens; without one, the file downloads.
export async function sharePdf(note, L, { phone = null, text = '' } = {}) {
  if (document.fonts && document.fonts.ready) await document.fonts.ready.catch(() => {});
  const blob = pdfFromPages(drawPages(note, L));
  const name = fileName(note);
  if (device.isNativeApp) {
    const r = await device.nativeCall('shareFile', { data: await blobB64(blob), name, mime: 'application/pdf', phone, text, app: 'whatsapp' });
    return r && r.direct ? 'direct' : 'sheet';
  }
  const file = new File([blob], name, { type: 'application/pdf' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: note.title || L.title, text }); return 'sheet'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'download';
}

export function findNote(query, notes) {
  if (!notes.length) return null;
  const q = new Set(words(norm(query)).filter((w) => w.length > 2));
  let best = null, score = 0;
  for (const note of notes) {
    const hay = new Set(words(norm([note.title, ...note.points, ...(note.rows || []).map((r) => r.person + ' ' + r.item)].join(' '))));
    let s = 0;
    for (const w of q) if (hay.has(w)) s++;
    if (s > score) { score = s; best = note; }
  }
  return best || notes[0];
}
