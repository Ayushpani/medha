// Spoken replies through Sarvam's Bulbul voices (11 Indian languages) when SARVAM_API_KEY is set.
// Without it the phone's own voice is used, which works offline.
// API: POST https://api.sarvam.ai/text-to-speech, body { text, language_code, model, speaker, pace, ... } -> { audios: [base64] }.

import { sarvamConfigured, sarvamFetch, toNativeScript } from './sarvam.js';

const MODEL = process.env.SARVAM_TTS_MODEL || 'bulbul:v3';
// Saarthi speaks as a woman ("sun rahi hoon"), so the default is a female bulbul:v3 voice.
const SPEAKER = process.env.SARVAM_SPEAKER || 'priya';
const URL = process.env.SARVAM_TTS_URL || 'https://api.sarvam.ai/text-to-speech';

export const ttsConfigured = sarvamConfigured;

const LANGS = new Set(['hi-IN', 'en-IN', 'bn-IN', 'ta-IN', 'te-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'gu-IN', 'pa-IN', 'od-IN']);
const NATIVE = new Set(['hi-IN', 'mr-IN', 'bn-IN', 'ta-IN', 'te-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'pa-IN', 'od-IN']);

// Same short phrases ("Theek hai", "Le li, likh liya") come up all the time.
const cache = new Map();
const CACHE_MAX = 300;

export async function synthesize(text, lang, pace = 1) {
  if (!sarvamConfigured) { const e = new Error('key_not_set'); e.status = 501; throw e; }
  const language = LANGS.has(lang) ? lang : 'hi-IN';
  let clean = String(text).replace(/\s+/g, ' ').trim().slice(0, 2400);
  const speed = Math.min(2, Math.max(0.5, Number(pace) || 1));
  const key = language + '|' + speed + '|' + clean;
  if (cache.has(key)) return cache.get(key);

  // Several Latin-script words in a reply meant for an Indian-language voice: convert them first.
  if (NATIVE.has(language) && /[A-Za-z]{2,}[^A-Za-z]+[A-Za-z]{2,}/.test(clean)) {
    clean = await toNativeScript(clean, language).catch(() => clean);
  }

  const res = await sarvamFetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: clean,
      language_code: language,
      model: MODEL,
      speaker: SPEAKER,
      pace: speed,
      speech_sample_rate: 22050,
      output_audio_codec: 'mp3',     // about 10x smaller than wav, so it reaches the phone faster
      enable_preprocessing: true,    // reads numbers and English words naturally
    }),
    signal: AbortSignal.timeout(7000),
  }).catch((err) => { const e = new Error(err.name === 'TimeoutError' ? 'tts_timeout' : 'tts_unreachable'); e.status = 504; throw e; });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(data.audios) || !data.audios[0]) {
    console.warn('Sarvam TTS error', res.status, JSON.stringify(data).slice(0, 300));
    const e = new Error('tts_failed'); e.status = 502; throw e;
  }
  const audio = { data: data.audios[0], format: 'mp3', spoken: clean };
  cache.set(key, audio);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return audio;
}
