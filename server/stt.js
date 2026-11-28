// Speech to text with a fallback chain, tried in order:
//   1. Sarvam saaras:v4 (SARVAM_API_KEY): built for Indian languages and accents, detects the language itself,
//      accepts the user's own names as keyterms. ₹0.49 per minute; ₹100 free credits on signup.
//   2. Groq Whisper (GROQ_API_KEY): free tier, very fast.
//   3. Wispr Flow (WISPR_API_KEY): only for teams with partner access; the public API is closed.
// With none set, the phone uses the browser's own speech recognition and never calls this.

import { sarvamConfigured, sarvamFetch } from './sarvam.js';

const env = (k, d = '') => (process.env[k] || d).trim();

const GROQ_KEY = env('GROQ_API_KEY');
const WISPR_KEY = env('WISPR_API_KEY');
const WISPR_URL = env('WISPR_API_URL', 'https://platform-api.wisprflow.ai/api/v1/dash/api');

const providers = [];
if (sarvamConfigured && env('SARVAM_STT', '1') !== '0') providers.push('sarvam');
if (GROQ_KEY && env('GROQ_STT', '1') !== '0') providers.push('groq');
if (WISPR_KEY) providers.push('wispr');

export const sttProviders = providers;
export const sttConfigured = providers.length > 0;

const cooldown = new Map();

function wavBlob(base64) {
  return new Blob([Buffer.from(base64, 'base64')], { type: 'audio/wav' });
}

// Roman-script answers suit Hinglish and English users; native script suits the others.
function sarvamMode(appLang) {
  if (env('SARVAM_STT_MODE')) return env('SARVAM_STT_MODE');
  return appLang === 'hinglish' || appLang === 'en' ? 'translit' : 'transcribe';
}

async function sarvam({ audio, dictionary, appLang }) {
  const form = new FormData();
  form.append('file', wavBlob(audio), 'speech.wav');
  form.append('model', env('SARVAM_STT_MODEL', 'saaras:v4'));
  form.append('mode', sarvamMode(appLang));
  form.append('language_code', 'unknown');   // detect the language from the speech
  const terms = (dictionary || []).filter((w) => typeof w === 'string' && w.trim()).map((w) => w.slice(0, 64)).slice(0, 50);
  if (terms.length) form.append('keyterms', JSON.stringify(terms));
  const res = await sarvamFetch(env('SARVAM_STT_URL', 'https://api.sarvam.ai/speech-to-text'), {
    method: 'POST', body: form, signal: AbortSignal.timeout(8000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error('sarvam ' + res.status + ' ' + JSON.stringify(data).slice(0, 160)); e.status = res.status; throw e; }
  return { text: data.transcript || '', language: data.language_code ? data.language_code.split('-')[0] : null };
}

async function groq({ audio, dictionary, appLang }) {
  const form = new FormData();
  form.append('file', wavBlob(audio), 'speech.wav');
  form.append('model', env('GROQ_STT_MODEL', 'whisper-large-v3-turbo'));
  form.append('response_format', 'json');
  form.append('temperature', '0');
  // A short prompt in the user's style steers Whisper's script and spelling (Hinglish stays in Roman letters).
  const style = appLang === 'hinglish' ? 'Haan, theek hai. Chaabi almirah mein rakhi hai. Subah aur raat, ek mahine tak.' : '';
  const prompt = [style, ...(dictionary || []).slice(0, 30)].filter(Boolean).join(' ').slice(0, 800);
  if (prompt) form.append('prompt', prompt);
  const res = await fetch(env('GROQ_STT_URL', 'https://api.groq.com/openai/v1/audio/transcriptions'), {
    method: 'POST', headers: { Authorization: 'Bearer ' + GROQ_KEY }, body: form, signal: AbortSignal.timeout(8000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error('groq ' + res.status + ' ' + JSON.stringify(data).slice(0, 160)); e.status = res.status; throw e; }
  return { text: data.text || '', language: data.language || null };
}

async function wispr({ audio, dictionary, language, question }) {
  const context = { app: { name: 'Yaad Saarthi', type: 'other' }, dictionary_context: (dictionary || []).slice(0, 100) };
  if (question) context.conversation = { id: 'yaad-saarthi', participants: [], messages: [{ role: 'assistant', content: String(question).slice(0, 300) }] };
  const langs = Array.isArray(language) && language.length ? language : ['hi', 'en'];
  const res = await fetch(WISPR_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + WISPR_KEY },
    body: JSON.stringify({ audio, language: langs, context, properties: { language: langs, app_type: 'other', dictionary: context.dictionary_context } }),
    signal: AbortSignal.timeout(8000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error('wispr ' + res.status); e.status = res.status; throw e; }
  return { text: data.text || '', language: data.detected_language || null };
}

const RUN = { sarvam, groq, wispr };

export async function transcribe(input) {
  const errors = [];
  for (const name of providers) {
    if ((cooldown.get(name) || 0) > Date.now()) continue;
    const started = Date.now();
    try {
      const r = await RUN[name](input);
      return { text: r.text.trim(), language: r.language, provider: name, ms: Date.now() - started };
    } catch (err) {
      errors.push(err.message);
      // Out of credits or bad key: skip for 30 minutes; rate limit: a minute; anything else: 20 seconds.
      const wait = err.status === 402 || err.status === 401 || err.status === 403 ? 30 * 60_000 : err.status === 429 ? 60_000 : 20_000;
      cooldown.set(name, Date.now() + wait);
    }
  }
  const e = new Error('stt_failed');
  e.errors = errors;
  throw e;
}
