// Medha server.
// The app starts and its full flow works with no keys. Each key switches on one upgrade:
//   SARVAM_API_KEY / GROQ_API_KEY          speech to text (Sarvam first, Groq Whisper as backup; else the browser's recognition)
//   GROQ_API_KEY / OPENROUTER_API_KEY / LLM_API_KEY   the thinking agent, with fallback between models (else the built-in engine)
//   SARVAM_API_KEY                        natural Indian-language voices too (else the phone's own voice)
//   WISPR_API_KEY                         Wispr Flow, for teams with partner API access only
// Push reminders need no key: the server makes its own VAPID keys.

import './server/env.js'; // first: loads .env before the other modules read their keys
import express from 'express';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { llmConfigured, llmProviders } from './server/llm.js';
import { runAgent } from './server/agent.js';
import { structureNote } from './server/notes.js';
import { ttsConfigured, synthesize } from './server/tts.js';
import { sttConfigured, sttProviders, transcribe } from './server/stt.js';
import { initPush, pushReady, pushPublicKey, subscribe, setSchedule } from './server/push.js';
import { initFamilyAlerts, addFamilySubscriber } from './server/family-alerts.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const WISPR_API_KEY = (process.env.WISPR_API_KEY || '').trim();
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const FAMILY_FILE = path.join(DATA_DIR, 'family.json');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(self), publickey-credentials-get=(self), publickey-credentials-create=(self)');
  next();
});

// The Android app's pages come from https://localhost inside the APK, so the API answers that origin too.
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && /^(https|capacitor):\/\/localhost$/.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});

app.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html'],
  setHeaders(res, file) {
    // The service worker and the page must always be fresh so updates reach phones.
    if (/(sw\.js|index\.html|family\.html|manifest\.webmanifest)$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
  },
}));

// ---------- Simple per-IP rate limit, so a public link cannot drain free API quotas ----------

const hits = new Map();
// group: count several paths together (every family code shares one budget, so codes cannot be guessed quickly).
function limit(perMinute, group) {
  return (req, res, next) => {
    const key = req.ip + '|' + (group || req.path);
    const now = Date.now();
    const entry = hits.get(key) || { count: 0, reset: now + 60_000 };
    if (now > entry.reset) { entry.count = 0; entry.reset = now + 60_000; }
    entry.count += 1;
    hits.set(key, entry);
    if (hits.size > 20_000) hits.clear();
    if (entry.count > perMinute) return res.status(429).json({ error: 'rate_limited' });
    next();
  };
}

// ---------- Status ----------

const startedAt = Date.now();
app.get('/api/health', (_req, res) => res.json({ ok: true, upMinutes: Math.round((Date.now() - startedAt) / 60_000) }));

app.get('/api/config', (_req, res) => {
  res.json({
    stt: sttConfigured,
    sttProviders,
    wisprStream: Boolean(WISPR_STREAMING),
    llm: llmConfigured,
    llmProviders,
    tts: ttsConfigured,
    push: pushReady(),
    messages: {
      stt: sttConfigured ? 'Speech to text: ' + sttProviders.join(' -> ') + (WISPR_STREAMING ? ' (Wispr streaming)' : '') : 'Speech-to-text key not set. Using the browser speech recognition.',
      llm: llmConfigured
        ? 'Thinking agent connected: ' + llmProviders.map((p) => p.name + ' (' + p.models + ')').join(', ')
        : 'LLM key not set. Using the built-in engine.',
      tts: ttsConfigured ? 'Sarvam voice connected' : 'Sarvam key not set. Using the phone voice.',
      push: pushReady() ? 'Push reminders ready' : 'Push reminders unavailable on this server.',
    },
  });
});

// ---------- Speech to text ----------
// Recorded turns go to /api/transcribe (below), which tries Sarvam, then Groq Whisper.
// Wispr Flow streaming is kept for teams with partner API access only: audio is sent over a WebSocket while the
// person speaks, with a short-lived client token from /api/wispr/token so the org key never leaves the server.

const WISPR_BASE = (process.env.WISPR_BASE_URL || 'https://platform-api.wisprflow.ai/api/v1/dash').replace(/\/$/, '');
const WISPR_STREAMING = WISPR_API_KEY && process.env.WISPR_STREAMING !== '0';

const tokenHits = new Map();
app.post('/api/wispr/token', express.json({ limit: '4kb' }), async (req, res) => {
  if (!WISPR_STREAMING) return res.status(501).json({ error: 'key_not_set' });
  const deviceId = String((req.body && req.body.deviceId) || '');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(deviceId)) return res.status(400).json({ error: 'bad_device' });
  const count = (tokenHits.get(req.ip) || 0) + 1;
  tokenHits.set(req.ip, count);
  if (count > 30) return res.status(429).json({ error: 'rate_limited' });
  try {
    const r = await fetch(WISPR_BASE + '/generate_access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + WISPR_API_KEY },
      body: JSON.stringify({ client_id: deviceId, duration_secs: 3600 }),
      signal: AbortSignal.timeout(6000),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.access_token) {
      console.warn('Wispr token error', r.status, JSON.stringify(data).slice(0, 200));
      return res.status(502).json({ error: 'wispr_token_failed' });
    }
    res.json({ token: data.access_token, expiresIn: data.expires_in || 3600, url: WISPR_BASE.replace(/^http/, 'ws') + '/client_ws' });
  } catch {
    res.status(502).json({ error: 'wispr_unreachable' });
  }
});
setInterval(() => tokenHits.clear(), 60 * 60_000).unref();

// Warm the connection to Flow when the app opens or the mic is tapped (at most once a minute).
let lastWarm = 0;
app.post('/api/wispr/warmup', async (_req, res) => {
  if (!WISPR_API_KEY) return res.status(501).json({ error: 'key_not_set' });
  if (Date.now() - lastWarm < 60_000) return res.json({ ok: true, cached: true });
  lastWarm = Date.now();
  try {
    await fetch(WISPR_BASE + '/warmup_dash', { headers: { Authorization: 'Bearer ' + WISPR_API_KEY }, signal: AbortSignal.timeout(4000) });
    res.json({ ok: true });
  } catch {
    res.json({ ok: false });
  }
});


// One recorded turn -> text, through the provider chain in server/stt.js (Sarvam, then Groq Whisper, then Wispr).
app.post('/api/transcribe', limit(40), express.json({ limit: '20mb' }), async (req, res) => {
  if (!sttConfigured) return res.status(501).json({ error: 'key_not_set', message: 'No speech-to-text key set' });
  const { audio, language, dictionary, question, appLang } = req.body || {};
  if (typeof audio !== 'string' || audio.length < 1000) return res.status(400).json({ error: 'no_audio' });
  const words = Array.isArray(dictionary) ? dictionary.filter((w) => typeof w === 'string').map((w) => w.slice(0, 64)).slice(0, 100) : [];
  try {
    const r = await transcribe({ audio, language, dictionary: words, question, appLang: typeof appLang === 'string' ? appLang : 'hi' });
    res.json(r);
  } catch (err) {
    if (err.errors) console.warn('Speech to text failed:', err.errors.join(' | '));
    res.status(502).json({ error: 'stt_failed' });
  }
});

// ---------- The thinking agent ----------

app.post('/api/agent', limit(30), express.json({ limit: '300kb' }), async (req, res) => {
  if (!llmConfigured) return res.status(501).json({ error: 'key_not_set', message: 'LLM key not set' });
  const { text, context, history } = req.body || {};
  if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'no_text' });
  try {
    const plan = await runAgent({ text, context, history });
    res.json(plan);
  } catch (err) {
    if (err.errors) console.warn('Agent failed:', err.errors.join(' | '));
    res.status(502).json({ error: err.code || 'llm_failed' });
  }
});

// ---------- Notes: dictated lines -> points or a hisaab table ----------

app.post('/api/note', limit(20), express.json({ limit: '60kb' }), async (req, res) => {
  if (!llmConfigured) return res.status(501).json({ error: 'key_not_set' });
  const { lines, kind, lang } = req.body || {};
  if (!Array.isArray(lines) || !lines.length) return res.status(400).json({ error: 'no_lines' });
  try {
    res.json(await structureNote({ lines, kind, lang }));
  } catch (err) {
    res.status(502).json({ error: err.code || 'llm_failed' });
  }
});

// ---------- Spoken replies ----------

app.post('/api/tts', limit(60), express.json({ limit: '20kb' }), async (req, res) => {
  if (!ttsConfigured) return res.status(501).json({ error: 'key_not_set' });
  const { text, lang, pace } = req.body || {};
  if (typeof text !== 'string' || !text.trim()) return res.status(400).json({ error: 'no_text' });
  try {
    const audio = await synthesize(text, lang, pace);
    res.json({ audio: audio.data, format: audio.format, spoken: audio.spoken });
  } catch (err) {
    res.status(err.status || 502).json({ error: err.message });
  }
});

// ---------- Push reminders ----------

app.get('/api/push/key', (_req, res) => {
  if (!pushReady()) return res.status(503).json({ error: 'push_unavailable' });
  res.json({ key: pushPublicKey() });
});

app.post('/api/push/subscribe', limit(20), express.json({ limit: '10kb' }), (req, res) => {
  const { deviceId, subscription } = req.body || {};
  if (!pushReady()) return res.status(503).json({ error: 'push_unavailable' });
  if (!subscribe(deviceId, subscription)) return res.status(400).json({ error: 'bad_subscription' });
  res.json({ ok: true });
});

app.put('/api/push/schedule', limit(60), express.json({ limit: '50kb' }), (req, res) => {
  const { deviceId, items } = req.body || {};
  if (!setSchedule(deviceId, items)) return res.status(400).json({ error: 'bad_schedule' });
  res.json({ ok: true });
});

// ---------- Family view: the elder's phone shares doses, events and alerts under a 6-character code ----------
// Memories, people and photos are never sent here.

const family = new Map();
let saveTimer = null;

async function loadFamily() {
  try {
    const raw = JSON.parse(await readFile(FAMILY_FILE, 'utf8'));
    for (const [code, entry] of Object.entries(raw)) family.set(code, entry);
  } catch {
    // First run: nothing saved yet.
  }
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await mkdir(DATA_DIR, { recursive: true });
      await writeFile(FAMILY_FILE, JSON.stringify(Object.fromEntries(family)));
    } catch (err) {
      console.warn('Could not save family data:', err.message);
    }
  }, 500);
}

const CODE_RE = /^[A-Z0-9]{6}$/;

app.get('/api/family/:code', limit(60, 'family-read'), (req, res) => {
  const code = String(req.params.code || '').toUpperCase();
  if (!CODE_RE.test(code)) return res.status(400).json({ error: 'bad_code' });
  const entry = family.get(code);
  if (!entry) return res.status(404).json({ error: 'not_found' });
  res.json(entry);
});

app.put('/api/family/:code', limit(60, 'family-write'), express.json({ limit: '200kb' }), (req, res) => {
  const code = String(req.params.code || '').toUpperCase();
  if (!CODE_RE.test(code)) return res.status(400).json({ error: 'bad_code' });
  const { name, appLang, meds, log, alerts, events, tz } = req.body || {};
  if (!Array.isArray(meds)) return res.status(400).json({ error: 'bad_body' });
  family.set(code, {
    name: typeof name === 'string' ? name.slice(0, 40) : '',
    appLang: typeof appLang === 'string' ? appLang.slice(0, 12) : 'hi',
    meds: meds.slice(0, 30),
    log: log && typeof log === 'object' ? log : {},
    alerts: Array.isArray(alerts) ? alerts.slice(-20) : [],
    events: Array.isArray(events) ? events.slice(0, 20) : [],
    tz: Number.isFinite(tz) && Math.abs(tz) <= 840 ? tz : -330,
    updatedAt: Date.now(),
  });
  if (family.size > 5000) family.delete(family.keys().next().value);
  scheduleSave();
  res.json({ ok: true });
});

// A family phone turns on alerts for missed medicines (see server/family-alerts.js).
app.post('/api/family/:code/alerts', limit(20, 'family-alerts'), express.json({ limit: '10kb' }), async (req, res) => {
  const code = String(req.params.code || '').toUpperCase();
  if (!CODE_RE.test(code)) return res.status(400).json({ error: 'bad_code' });
  if (!pushReady()) return res.status(503).json({ error: 'push_unavailable' });
  if (!(await addFamilySubscriber(code, (req.body || {}).subscription))) return res.status(400).json({ error: 'bad_subscription' });
  res.json({ ok: true });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));

// Any other path shows the app.
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

await loadFamily();
await initPush(DATA_DIR);
await initFamilyAlerts(DATA_DIR, { entry: (code) => family.get(code), pushReady });
app.listen(PORT, () => {
  console.log(`Medha running on http://localhost:${PORT}`);
  console.log(sttConfigured ? 'Speech: ' + sttProviders.join(' -> ') : 'Speech: browser recognition (no speech-to-text key set)');
  console.log(llmConfigured ? 'Thinking: ' + llmProviders.map((p) => p.name).join(' -> ') : 'Thinking: built-in engine (no LLM key set)');
  console.log(ttsConfigured ? 'Voice: Sarvam' : 'Voice: phone voice (SARVAM_API_KEY not set)');
  console.log(pushReady() ? 'Push reminders: ready' : 'Push reminders: unavailable');
});

// Render's free plan stops the server after 15 minutes without incoming requests; the next visitor then waits
// about a minute. On Render (which sets RENDER_EXTERNAL_URL) the server calls its own public address every
// 10 minutes. That request comes in through Render like any visitor's, so the server never goes to sleep.
// GitHub's scheduled workflow stays as a backup, but GitHub often delays or skips scheduled runs.
const SELF_URL = (process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
if (SELF_URL && process.env.KEEP_AWAKE !== '0') {
  setInterval(() => {
    fetch(SELF_URL + '/api/health', { signal: AbortSignal.timeout(20_000) }).catch(() => {});
  }, 10 * 60_000).unref();
  console.log('Keep-awake: pinging ' + SELF_URL + ' every 10 minutes');
}
