// Listening and speaking.
// listen() starts one turn and returns { stop, cancel, done }. done resolves with { text, confidence, lang, engine }
// when the person stops talking, taps stop, or the time limit is reached.
//   Browser engine: the browser's own speech recognition (no key; Chrome on Android works best).
//   Wispr engine: records audio, finds the end of speech itself, sends it to our server -> Wispr Flow.
// Long mode (the doctor dictating): never interrupts. Wispr transcribes each pause-separated piece in the
// background while the doctor keeps talking, so the full text is ready moments after they stop.

import { isNativeApp, nativeListen, nativeStopListening, nativeCancelListening, nativeSpeak, nativeStopSpeaking } from './device.js';

export class VoiceError extends Error {
  constructor(code) { super(code); this.code = code; }
}

const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
// In the Android app, Android's own recognizer stands in for the browser's (a WebView has none).
export const browserSpeechSupported = Boolean(SR) || isNativeApp;
export const micSupported = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

// ---------- Browser recognition ----------

function listenBrowser({ lang, long, maxMs, endSilenceMs, onInterim }) {
  if (!SR) throw new VoiceError('unsupported');
  const finals = [];
  const confidences = [];
  let error = null;
  let active = true;
  let rec = null;
  let lastHeard = Date.now();
  let resolveDone;
  const done = new Promise((r) => { resolveDone = r; });

  const finish = () => {
    if (!resolveDone) return;
    const resolve = resolveDone;
    resolveDone = null;
    clearTimeout(limit);
    clearInterval(watch);
    if (error === 'not-allowed' || error === 'service-not-allowed') return resolve({ error: 'mic_denied' });
    if (error === 'network') return resolve({ error: 'network' });
    if (error === 'audio-capture') return resolve({ error: 'no_mic' });
    const text = finals.join(long ? ', ' : ' ').replace(/\s+/g, ' ').trim();
    const confidence = confidences.length ? confidences.reduce((a, b) => a + b, 0) / confidences.length : null;
    resolve({ text, confidence, lang: null, engine: 'browser' });
  };

  const begin = () => {
    rec = new SR();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = long;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      lastHeard = Date.now();
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        if (r.isFinal) {
          finals.push(r[0].transcript.trim());
          if (r[0].confidence > 0) confidences.push(r[0].confidence);
        } else interim += r[0].transcript;
      }
      onInterim((finals.join(long ? ', ' : ' ') + ' ' + interim).trim());
    };
    rec.onerror = (e) => { if (e.error !== 'no-speech' && e.error !== 'aborted') error = e.error; };
    rec.onend = () => {
      // Chrome stops after a pause. In long mode we start again, so the doctor is never cut off.
      if (active && long && !error) { try { begin(); return; } catch { /* fall through */ } }
      finish();
    };
    rec.start();
  };

  const stopNow = () => { active = false; try { rec.stop(); } catch { finish(); } setTimeout(finish, 2500); };
  const limit = setTimeout(stopNow, maxMs);
  // Long mode ends by itself after a long silence once something was said.
  const watch = setInterval(() => { if (long && finals.length && Date.now() - lastHeard > endSilenceMs) stopNow(); }, 500);
  begin();

  return {
    done,
    stop: stopNow,
    cancel() { active = false; resolveDone = null; clearTimeout(limit); clearInterval(watch); try { rec.abort(); } catch { /* stopped */ } },
  };
}

// ---------- Android's own recognizer (the APK without a speech service) ----------

function listenNative({ lang, onInterim, onLevel }) {
  let cancelled = false;
  const done = nativeListen({ lang, onPartial: onInterim, onLevel })
    .then((r) => (cancelled || r.cancelled ? null : { text: r.text, confidence: null, lang: null, engine: 'native', endedAt: Date.now() }))
    .catch((e) => (cancelled ? null : { error: String(e && (e.code || e.message) || 'unknown').replace(/^.*?(mic_denied|network|unsupported).*$/, '$1') }));
  return {
    done,
    stop() { nativeStopListening(); },
    cancel() { cancelled = true; nativeCancelListening(); },
  };
}

// ---------- Wispr ----------

// The app language decides the script the speech service writes back (Roman for Hinglish and English).
let speechAppLang = 'hi';
export function setSpeechAppLang(code) { speechAppLang = code; }

async function transcribe(samples, rate, languages, dictionary, question) {
  const wav = encodeWav(downsample(samples, rate, 16000), 16000);
  const res = await fetch('/api/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audio: toBase64(wav), language: languages, dictionary, question, appLang: speechAppLang }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new VoiceError(data.error || 'stt_failed');
  return { text: (data.text || '').trim(), lang: data.language || null, provider: data.provider || 'cloud' };
}

// ---------- Wispr streaming: audio goes up while the person is still speaking ----------
// Protocol (api-docs.wisprflow.ai/websocket_api): connect with a client token, send an "auth" start message,
// then "append" messages carrying base64 int16 PCM at 16 kHz in equal 1-second packets, then "commit" with the
// packet count. The server answers { status: "text", final: true, body: { text, detected_language } }.
// Anything unexpected returns null, and the caller uploads the same audio over REST instead.

const PACKET = 16000; // 1 second at 16 kHz, as the docs recommend; every packet must be the same length

async function openStream(getToken, start) {
  let tok;
  try { tok = await getToken(); } catch { return null; }
  if (!tok || !tok.token) return null;
  return new Promise((resolve) => {
    let ws;
    try { ws = new WebSocket(tok.url + '?client_key=' + encodeURIComponent('Bearer ' + tok.token)); } catch { return resolve(null); }
    const s = { ws, position: 0, text: null, lang: null, final: false, failed: false, notify: () => {} };
    const timer = setTimeout(() => { s.failed = true; try { ws.close(); } catch { /* ignore */ } resolve(null); }, 3000);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', access_token: tok.token, ...start }));
    ws.onmessage = (event) => {
      let m;
      try { m = JSON.parse(event.data); } catch { return; }
      if (m.status === 'auth') { clearTimeout(timer); resolve(s); return; }
      if (m.status === 'text' && m.body) {
        s.text = (m.body.text || '').trim();
        s.lang = m.body.detected_language || null;
        if (m.final) { s.final = true; s.notify(); }
        return;
      }
      if (m.status === 'error' || m.error) { s.failed = true; s.notify(); }
    };
    ws.onerror = () => { s.failed = true; clearTimeout(timer); resolve(null); s.notify(); };
    ws.onclose = () => { s.closed = true; s.notify(); };
  });
}

function sendPacket(s, floats) {
  const pcm = new Int16Array(floats.length);
  let sum = 0;
  for (let i = 0; i < floats.length; i++) {
    const v = Math.max(-1, Math.min(1, floats[i]));
    pcm[i] = v < 0 ? Math.floor(v * 32768) : Math.floor(v * 32767);
    sum += v * v;
  }
  s.ws.send(JSON.stringify({
    type: 'append',
    position: s.position,
    audio_packets: {
      packets: [toBase64(new Uint8Array(pcm.buffer))],
      volumes: [Math.sqrt(sum / floats.length)],
      packet_duration: PACKET / 16000,
      audio_encoding: 'wav',
      byte_encoding: 'base64',
    },
  }));
  s.position += 1;
}

// Send what is left (padded to a full packet), commit, and wait for the final text.
function closeStream(s, rest) {
  return new Promise((resolve) => {
    if (!s || s.failed || s.closed) return resolve(null);
    const finish = () => resolve(s.final || (s.closed && s.text != null) ? { text: s.text || '', lang: s.lang } : (s.failed ? null : undefined));
    s.notify = () => { const r = s.final || s.closed || s.failed; if (r) { clearTimeout(timer); finish(); } };
    const timer = setTimeout(() => { s.failed = true; resolve(null); }, 6000);
    try {
      if (rest.length) {
        const padded = new Float32Array(PACKET);
        padded.set(rest.subarray(0, PACKET));
        sendPacket(s, padded);
      }
      s.ws.send(JSON.stringify({ type: 'commit', total_packets: s.position }));
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

async function listenWispr({ long, maxMs, endSilenceMs, waitMs, onLevel, onInterim, languages, dictionary, question, getToken }) {
  if (!micSupported) throw new VoiceError('unsupported');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (err) {
    throw new VoiceError(err && err.name === 'NotAllowedError' ? 'mic_denied' : 'no_mic');
  }
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const rate = ctx.sampleRate;
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const chunks = [];
  const started = Date.now();
  let peak = 0;
  let speechAt = 0;
  let lastLoud = 0;
  let stopped = false;
  // Long mode: pieces already sent for transcription while the doctor keeps talking.
  const pieces = [];
  let pieceStart = 0;
  let pieceSpeechAt = 0;
  let resolveDone;
  const done = new Promise((r) => { resolveDone = r; });
  // Short turns stream to Wispr while recording; 16 kHz samples wait here until a full packet is ready.
  let streamer = null;
  let streamFailed = !getToken || long;
  let pending16 = new Float32Array(0);
  let queued = [];
  if (!streamFailed) {
    const start = { language: languages, context: { app: { name: 'Medha', type: 'other' }, dictionary_context: dictionary } };
    if (question) start.context.conversation = { id: 'medha', participants: [], messages: [{ role: 'assistant', content: question.slice(0, 300) }] };
    openStream(getToken, start).then((s) => {
      if (!s) { streamFailed = true; return; }
      // The person already finished and the REST upload was used: this socket is not needed.
      if (stopped) { try { s.ws.close(); } catch { /* ignore */ } return; }
      streamer = s;
      for (const p of queued) sendPacket(s, p);
      queued = [];
    });
  }
  const feed = (floats48) => {
    if (streamFailed) return;
    const add = downsample(floats48, rate, 16000);
    const merged = new Float32Array(pending16.length + add.length);
    merged.set(pending16);
    merged.set(add, pending16.length);
    let offset = 0;
    while (merged.length - offset >= PACKET) {
      const packet = merged.slice(offset, offset + PACKET);
      if (streamer) { try { sendPacket(streamer, packet); } catch { streamFailed = true; } } else queued.push(packet);
      offset += PACKET;
    }
    pending16 = merged.slice(offset);
  };

  const release = () => {
    try { processor.disconnect(); source.disconnect(); } catch { /* ignore */ }
    stream.getTracks().forEach((t) => t.stop());
    if (ctx.state !== 'closed') ctx.close();
    onLevel(0);
  };

  const sendPiece = (from, to) => {
    const part = merge(chunks.slice(from, to));
    if (part.length < rate * 0.5) return;
    const piece = { text: '', lang: null, error: null };
    piece.promise = transcribe(part, rate, languages, dictionary)
      .then((r) => { piece.text = r.text; piece.lang = r.lang; onInterim(pieces.map((p) => p.text).filter(Boolean).join(', ')); })
      .catch((e) => { piece.error = e.code || 'stt_failed'; });
    pieces.push(piece);
  };

  const finish = async (cancelled = false) => {
    if (stopped) return;
    stopped = true;
    clearTimeout(limit);
    release();
    if (cancelled) {
      resolveDone = null;
      if (streamer) try { streamer.ws.close(); } catch { /* ignore */ }
      return;
    }
    if (long) {
      sendPiece(pieceStart, chunks.length);
      await Promise.all(pieces.map((p) => p.promise));
      const ok = pieces.filter((p) => !p.error);
      if (pieces.length && !ok.length) return resolveDone({ error: pieces[0].error });
      return resolveDone({ text: ok.map((p) => p.text).filter(Boolean).join(', '), confidence: null, lang: (ok.find((p) => p.lang) || {}).lang || null, engine: 'cloud' });
    }
    const endedAt = Date.now();
    const samples = merge(chunks);
    if (samples.length < rate * 0.4 || peak < 0.012) {
      if (streamer) try { streamer.ws.close(); } catch { /* ignore */ }
      return resolveDone({ text: '', confidence: null, lang: null, engine: 'cloud', endedAt });
    }
    // Streaming: most of the audio is already with Wispr; only the last second and the commit remain.
    if (streamer && !streamFailed) {
      for (const p of queued) sendPacket(streamer, p);
      queued = [];
      const r = await closeStream(streamer, pending16);
      if (r) return resolveDone({ text: r.text, confidence: null, lang: r.lang, engine: 'wispr-stream', endedAt });
    }
    try {
      const r = await transcribe(samples, rate, languages, dictionary, question);
      resolveDone({ text: r.text, confidence: null, lang: r.lang, engine: r.provider, endedAt });
    } catch (e) {
      resolveDone({ error: e.code || 'stt_unreachable' });
    }
  };

  processor.onaudioprocess = (e) => {
    if (stopped) return;
    const data = e.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(data));
    if (!long) feed(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const rms = Math.sqrt(sum / data.length);
    peak = Math.max(peak, rms);
    onLevel(Math.min(1, rms * 8));
    const now = Date.now();
    if (rms > 0.02) { lastLoud = now; if (!speechAt) speechAt = now; if (!pieceSpeechAt) pieceSpeechAt = now; }
    if (long) {
      // A natural pause after a few seconds of talking: send that piece now, keep listening.
      if (pieceSpeechAt && now - lastLoud > 1200 && now - pieceSpeechAt > 2500) {
        sendPiece(pieceStart, chunks.length);
        pieceStart = chunks.length;
        pieceSpeechAt = 0;
      }
      if (speechAt && now - lastLoud > endSilenceMs) finish();
      return;
    }
    // A short turn ends after 1.5 s of quiet (older speakers pause mid-sentence; shorter cuts them off).
    // Nothing said within the wait time: give up quietly.
    if (speechAt && now - speechAt > 400 && now - lastLoud > 1500) finish();
    else if (!speechAt && now - started > waitMs) finish();
  };
  source.connect(processor);
  processor.connect(ctx.destination);
  const limit = setTimeout(() => finish(), maxMs);

  return { done, stop: () => finish(), cancel: () => finish(true) };
}

// long: the doctor dictating (up to 4 minutes, ends after 10 s of silence).
// waitMs: how long to wait for the first word (shorter when the app is listening for an answer by itself).
// getToken: returns a Wispr client token for streaming (null to upload over REST only).
// question: what the app just asked, given to Wispr as context so short answers are heard correctly.
export async function listen({ engine, lang, long = false, waitMs = 7000, onInterim = () => {}, onLevel = () => {}, languages = ['hi', 'en'], dictionary = [], question = '', getToken = null }) {
  const maxMs = long ? 4 * 60_000 : 30_000;
  const endSilenceMs = 10_000;
  if (engine === 'cloud') return listenWispr({ long, maxMs, endSilenceMs, waitMs, onLevel, onInterim, languages, dictionary, question, getToken });
  if (isNativeApp && !SR) return listenNative({ lang, onInterim, onLevel });
  return listenBrowser({ lang, long, maxMs, endSilenceMs, onInterim });
}

// ---------- Audio helpers (Wispr expects base64 16 kHz mono WAV) ----------

function merge(chunks) {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.length; }
  return out;
}

export function downsample(samples, fromRate, toRate) {
  if (fromRate === toRate) return samples;
  const ratio = fromRate / toRate;
  const out = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += samples[j];
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

export function encodeWav(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  str(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// ---------- Speaking ----------

export const speechOutputSupported = typeof window !== 'undefined' && Boolean(window.speechSynthesis);
let voices = [];
if (speechOutputSupported) {
  const load = () => { voices = window.speechSynthesis.getVoices(); };
  load();
  window.speechSynthesis.onvoiceschanged = load;
}

// The voice follows the script of the reply, so a Tamil answer is read by a Tamil voice.
export function scriptLang(text) {
  if (/[ঀ-৿]/.test(text)) return 'bn-IN';
  if (/[஀-௿]/.test(text)) return 'ta-IN';
  if (/[ఀ-౿]/.test(text)) return 'te-IN';
  if (/[઀-૿]/.test(text)) return 'gu-IN';
  if (/[ಀ-೿]/.test(text)) return 'kn-IN';
  if (/[ഀ-ൿ]/.test(text)) return 'ml-IN';
  if (/[਀-੿]/.test(text)) return 'pa-IN';
  if (/[ऀ-ॿ]/.test(text)) return 'hi-IN';
  return 'en-IN';
}

function pickVoice(lang) {
  const base = lang.split('-')[0];
  return voices.find((v) => v.lang && v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase())
    || voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(base))
    || (base === 'mr' ? voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('hi')) : null)
    || null;
}

let currentAudio = null;
let cloudVoice = false;
let cloudFailures = 0;
const audioCache = new Map();

export function setCloudVoice(on) { cloudVoice = on; }

function speakDevice(text, lang, rate) {
  // The Android app speaks with Android's own text-to-speech; a WebView's speechSynthesis is often silent.
  if (isNativeApp) return nativeSpeak(text, { lang, rate }).catch(() => {});
  return new Promise((resolve) => {
    if (!speechOutputSupported) return resolve();
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const voice = pickVoice(lang);
    if (voice) { u.voice = voice; u.lang = voice.lang; } else u.lang = lang;
    u.rate = rate;
    u.onend = resolve;
    u.onerror = resolve;
    // Some browsers never fire "end"; never leave the app stuck in the speaking state.
    setTimeout(resolve, Math.min(25000, 1500 + text.length * 95));
    window.speechSynthesis.speak(u);
  });
}

async function fetchCloud(text, lang, rate) {
  const key = lang + '|' + rate + '|' + text;
  if (audioCache.has(key)) return audioCache.get(key);
  const res = await fetch('/api/tts', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, lang, pace: rate }), signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error('tts ' + res.status);
  const data = await res.json();
  const audio = 'data:audio/' + (data.format === 'mp3' ? 'mpeg' : 'wav') + ';base64,' + data.audio;
  audioCache.set(key, audio);
  if (audioCache.size > 80) audioCache.delete(audioCache.keys().next().value);
  return audio;
}

// One audio element for every reply. Phones only let a page play sound after a tap, so the first tap anywhere
// "unlocks" this element with a moment of silence; replies that arrive later (after the AI thinks) can then play.
let player = null;
function getPlayer() {
  if (!player && typeof Audio !== 'undefined') player = new Audio();
  return player;
}
export function unlockAudio() {
  const el = getPlayer();
  if (!el || el.dataset.unlocked) return;
  el.dataset.unlocked = '1';
  el.src = 'data:audio/wav;base64,' + toBase64(encodeWav(new Float32Array(1600), 16000));
  el.play().catch(() => { delete el.dataset.unlocked; });
  if (speechOutputSupported) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; window.speechSynthesis.speak(u); }
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
  window.addEventListener('keydown', unlockAudio, { capture: true, passive: true });
}

function playAudio(audio, onStart) {
  return new Promise((resolve, reject) => {
    const el = getPlayer();
    currentAudio = el;
    let started = false;
    el.onplaying = () => { if (!started) { started = true; onStart(); } };
    el.onended = () => { currentAudio = null; resolve(); };
    el.onpause = () => { currentAudio = null; resolve(); }; // stopped by "ruko" or a new turn
    el.onerror = () => { currentAudio = null; reject(new Error('play')); };
    el.src = audio;
    el.play().catch(reject);
  });
}

// Which voice language to use. Hindi and Hinglish users get the Hindi voice even for text in Roman letters
// (the server turns Roman Hindi into Devanagari first); English users get the English voice.
function voiceLang(text) {
  const byScript = scriptLang(text);
  if (byScript !== 'en-IN') return byScript;
  if (speechAppLang === 'hi' || speechAppLang === 'hinglish') return 'hi-IN';
  if (speechAppLang === 'mr') return 'mr-IN';
  return 'en-IN';
}

// Fetch phrases ahead of time (greetings, "Theek hai", reminder lines) so they play with no wait.
export function prefetchVoice(texts, rate = 0.95) {
  if (!cloudVoice) return;
  for (const text of texts) fetchCloud(text, voiceLang(text), rate).catch(() => {});
}

// Sarvam's natural voice. The phone's own voice is used only if Sarvam fails or takes over 4.5 s, so the elder
// hears one consistent, clear voice. speech: the text to say when it differs from what is shown (Hindi script for Hinglish).
export async function speak(text, { rate = 0.95, onStart = () => {}, speech = null } = {}) {
  if (!text) return;
  stopSpeaking();
  const said = speech || text;
  const lang = voiceLang(said);
  if (cloudVoice && cloudFailures < 3) {
    const fetching = fetchCloud(said, lang, rate);
    const audio = await Promise.race([fetching, new Promise((r) => setTimeout(() => r(null), 4500))]).catch(() => null);
    if (audio) {
      try { await playAudio(audio, onStart); cloudFailures = 0; return; } catch { cloudFailures += 1; }
    } else {
      fetching.catch(() => { cloudFailures += 1; });   // keep it in the cache for next time
    }
  }
  onStart();
  await speakDevice(said, scriptLang(said), rate);
}

export function stopSpeaking() {
  if (currentAudio) { currentAudio.pause(); currentAudio = null; }
  if (speechOutputSupported) window.speechSynthesis.cancel();
  if (isNativeApp) nativeStopSpeaking();
}
