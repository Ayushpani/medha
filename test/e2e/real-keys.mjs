// Real-key smoke test against a running server (npm start with keys in .env).
// 1. Voice: Sarvam speaks a sentence. 2. Listening: that audio goes back through /api/transcribe.
// 3. Thinking: real sentences through /api/agent, with timings.
import { readFileSync } from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:3000';
const post = async (path, body) => {
  const t = Date.now();
  const res = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ms: Date.now() - t, data };
};

// --- 1 + 2: speak with Sarvam (16 kHz wav, straight from Sarvam), then transcribe it back ---
const env = Object.fromEntries(readFileSync(new URL('../../.env', import.meta.url), 'utf8').split(/\r?\n/).map((l) => l.match(/^(\w+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const ONLY_AGENT = process.env.ONLY === 'agent';
for (const [sentence, appLang] of ONLY_AGENT ? [] : [['लॉकर की चाबी अलमारी में रखी है', 'hinglish'], ['शर्मा जी के पाँच सौ रुपये देने हैं', 'hi'], ['BP की दो गोलियाँ लेनी हैं, सुबह और रात', 'hinglish']]) {
  const t = Date.now();
  const tts = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'api-subscription-key': env.SARVAM_API_KEY },
    body: JSON.stringify({ text: sentence, language_code: 'hi-IN', model: 'bulbul:v3', speaker: 'priya', speech_sample_rate: 16000, output_audio_codec: 'wav' }),
  }).then((r) => r.json());
  const ttsMs = Date.now() - t;
  if (!tts.audios) { console.log('TTS failed', JSON.stringify(tts).slice(0, 200)); continue; }
  const stt = await post('/api/transcribe', { audio: tts.audios[0], language: ['hi', 'en'], dictionary: ['Sharma ji', 'BP wali goli'], appLang });
  console.log(`voice ${ttsMs}ms | heard back (${appLang}) ${stt.status} ${stt.ms}ms via ${stt.data.provider}: "${stt.data.text}"`);
}

// --- 2b: the app's own /api/tts route (mp3 for the phone) ---
for (const [text, lang] of ONLY_AGENT ? [] : [['Yaad rakh liya: chaabi almirah mein rakhi hai', 'hi-IN'], ['याद रख लिया: चाबी अलमारी में रखी है', 'hi-IN']]) {
  const r = await post('/api/tts', { text, lang, pace: 1 });
  console.log(`app voice ${r.status} ${r.ms}ms ${r.data.format} ${Math.round((r.data.audio || '').length * 0.75 / 1024)}KB  "${text}"`);
}

// --- 3: the thinking agent with real models ---
const now = new Date();
const context = {
  now: now.toISOString().slice(0, 16), weekday: now.toLocaleDateString('en-IN', { weekday: 'long' }), appLanguage: 'hinglish', userName: 'Kamla ji',
  memories: [
    { id: 'm1', subject: 'Chashma', text: 'Chashma TV ke paas hai', told: '2026-11-20' },
    { id: 'm2', subject: 'Locker ki chaabi', private: true, told: '2026-11-21' },
    { id: 'm3', subject: 'Sharma ji', text: 'Sharma ji ke 500 dene hain', told: '2026-11-03' },
  ],
  people: [{ name: 'Beti', relation: 'beti', hasPhone: true, hasUpi: false }, { name: 'Sharma ji', relation: null, hasPhone: false, hasUpi: true }],
  medicines: [{ name: 'BP wali goli', times: ['08:00'] }], today: [], upcoming: [], pending: null,
};
for (const text of [
  'Mera chashma kahan rakha tha?',
  'Gupta ji ki beti ki shaadi mein humne gyarah sau diye the',
  'Agle mangalvaar ko bijli ka bill bharna hai',
  'Beti ko bol do ki main mandir pahunch gayi',
  'Sharma ji ka hisaab chukta kar do',
  'Locker ki chaabi kahan hai?',
  'Doctor ne kaha ek goli subah khali pet thyroid ki, teen mahine tak',
  'Aaj mera mann nahi lag raha',
]) {
  const r = await post('/api/agent', { text, context, history: [] });
  console.log(`\n> ${text}\n  ${r.status} ${r.ms}ms ${r.data.model || r.data.error}\n  reply: ${r.data.reply}\n  actions: ${JSON.stringify(r.data.actions)}`);
}
