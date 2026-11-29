// Measures how long each step takes against a running server (the live one by default), as a person on a phone
// would wait for it. Uses only the public API, with paced requests that stay under the rate limits.
//   on-phone engine  classify() in this process (what the phone does with no internet)
//   thinking         POST /api/agent with real sentences (Groq first, then the fallbacks)
//   voice            POST /api/tts (Sarvam bulbul)
//   speech to text   POST /api/transcribe with test/e2e/speech.wav, if that file is present
// Writes docs/benchmarks.json. Usage: node scripts/bench.mjs [base-url] [rounds]

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify } from '../public/js/brain.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BASE = (process.argv[2] || 'https://medha-o2lh.onrender.com').replace(/\/$/, '');
const ROUNDS = Number(process.argv[3] || 3);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SENTENCES = [
  { lang: 'hinglish', text: 'chashma kahan rakha tha?' },
  { lang: 'hinglish', text: 'kal subah 10 baje doctor ke paas jaana hai' },
  { lang: 'en', text: 'how much do I owe the milkman?' },
  { lang: 'hi', text: 'बेटी को बता दो कि मैं पहुँच गई' },
  { lang: 'mr', text: 'javalcha dental clinic Google Maps var dakhva' },
];
const CONTEXT = {
  now: '2026-11-29T10:00', weekday: 'Sunday', appLanguage: 'hinglish', userName: 'Kamla ji',
  memories: [
    { id: 'y1', subject: 'Chashma', text: 'Chashma TV ke paas rakha hai', told: '2026-11-28' },
    { id: 'y2', subject: 'Doodhwala', text: 'Doodhwale ko 600 rupaye dene hain', told: '2026-11-27' },
  ],
  people: [{ name: 'Beti', relation: 'beti', hasPhone: true }],
};

function stats(ms) {
  const s = [...ms].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, median: Math.round(q(0.5)), p90: Math.round(q(0.9)), min: Math.round(s[0]), max: Math.round(s[s.length - 1]) };
}

async function timed(fn) {
  const t = performance.now();
  const r = await fn();
  return { ms: performance.now() - t, r };
}

const post = (url, body) => fetch(BASE + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const out = { base: BASE, at: new Date().toISOString(), rounds: ROUNDS };

// Wake the server first, so a cold start is not counted as thinking time.
const wake = await timed(() => fetch(BASE + '/api/health'));
out.firstHealthMs = Math.round(wake.ms);
const health = [];
for (let i = 0; i < 5; i++) health.push((await timed(() => fetch(BASE + '/api/health'))).ms);
out.network = stats(health);

const local = [];
for (let i = 0; i < 2000; i++) local.push((await timed(async () => classify(SENTENCES[i % SENTENCES.length].text))).ms);
out.onPhone = { ...stats(local), unit: 'ms' };

const think = [];
const failures = [];
for (let round = 0; round < ROUNDS; round++) {
  for (const s of SENTENCES) {
    const { ms, r } = await timed(() => post('/api/agent', { text: s.text, context: CONTEXT, history: [] }));
    if (r.ok) think.push(ms); else failures.push('agent ' + r.status);
    await sleep(2200);   // the agent allows 30 requests a minute
  }
}
out.thinking = stats(think);

const voice = [];
for (let round = 0; round < ROUNDS; round++) {
  for (const text of ['Aapka chashma TV ke paas hai.', 'Kal subah 10 baje doctor ke paas jaana hai, main yaad dila dungi.']) {
    const { ms, r } = await timed(() => post('/api/tts', { text, lang: 'hi', pace: 0.95 }));
    if (r.ok) voice.push(ms); else failures.push('tts ' + r.status);
    await sleep(500);
  }
}
out.voice = stats(voice);

const wav = path.join(root, 'test/e2e/speech.wav');
if (existsSync(wav)) {
  const audio = readFileSync(wav).toString('base64');
  const stt = [];
  for (let i = 0; i < ROUNDS; i++) {
    const { ms, r } = await timed(() => post('/api/transcribe', { audio, language: ['hi', 'en'], appLang: 'hinglish' }));
    if (r.ok) stt.push(ms); else failures.push('stt ' + r.status);
    await sleep(1600);
  }
  out.speechToText = { ...stats(stt), audioSeconds: +((readFileSync(wav).length - 44) / 32000).toFixed(1) };
}
out.failures = failures;

const row = (name, s) => (s && s.n ? `  ${name.padEnd(28)} median ${String(s.median).padStart(5)} ms   p90 ${String(s.p90).padStart(5)} ms   (n=${s.n})` : `  ${name}: no data`);
console.log(`Against ${BASE} (${new Date().toISOString()})`);
console.log(`  first request (may include waking): ${out.firstHealthMs} ms`);
console.log(row('network round trip', out.network));
console.log(`  on-phone engine              median ${out.onPhone.median.toFixed ? out.onPhone.median : out.onPhone.median} ms   (n=${out.onPhone.n})`);
console.log(row('thinking (AI, /api/agent)', out.thinking));
console.log(row('voice (/api/tts)', out.voice));
if (out.speechToText) console.log(row(`speech to text (${out.speechToText.audioSeconds} s audio)`, out.speechToText));
if (failures.length) console.log('  failures:', failures.join(', '));

if (!existsSync(path.join(root, 'docs'))) mkdirSync(path.join(root, 'docs'));
writeFileSync(path.join(root, 'docs/benchmarks.json'), JSON.stringify(out, null, 2) + '\n');
