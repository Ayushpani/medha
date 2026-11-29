// The wake word. When it is turned on in Settings and Medha is open on screen, saying "Medha" starts listening,
// and "Medha, torch jalao" runs the command at once.
// It never listens with the screen off or the app closed: phones keep always-on listening for their own assistant
// on a special low-power chip that apps cannot use, and Android stops apps from using the mic in the background.
//   Web: the browser's speech recognition, continuous.
//   Android app: the phone's recognizer in a loop, with its start/stop beep muted while waiting (MedhaDevicePlugin).

import { isNativeApp, nativeCall } from './device.js';

const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
export const wakeSupported = Boolean(SR) || isNativeApp;

// "Medha" as recognisers write it in Roman, Devanagari, Bengali and Tamil. Near misses ("media", "meda") count only
// as the first word, so an ordinary sentence about the media does not wake it.
const WAKE = /(^|[\s,.!?।])(medha|medhaa|medhā|maidha|mehdha|मेधा|मेधे|मेधाजी|মেধা|மேதா)(?=$|[\s,.!?।])/i;
const WAKE_START = /^\s*(media|meda|medah|metha|maida|मीडिया|मेडा)(?=$|[\s,.!?।])/i;

// The words after the wake word, or null when it was not said.
export function splitWake(text) {
  const s = String(text || '');
  const m = s.match(WAKE) || s.match(WAKE_START);
  if (!m) return null;
  const rest = s.slice(m.index + m[0].length).replace(/^[\s,.!?।]+/, '').replace(/^(ji|जी)\b[\s,]*/i, '').trim();
  return { rest };
}

let running = null;
export const wakeRunning = () => Boolean(running);

export function stopWake() {
  if (!running) return;
  const r = running;
  running = null;
  r.stop();
}

// onWake(rest) is called once, with whatever was said after "Medha"; the caller starts it again later.
export function startWake({ lang, onWake, onError }) {
  if (running || !wakeSupported) return;
  running = isNativeApp ? nativeLoop({ lang, onWake, onError }) : webLoop({ lang, onWake, onError });
}

function webLoop({ lang, onWake, onError }) {
  const rec = new SR();
  rec.lang = lang;
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  const handle = { stop: () => { try { rec.abort(); } catch { /* already ended */ } } };
  let fired = false;
  rec.onresult = (e) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (!r.isFinal) continue;            // a command said in the same breath arrives with the final result
      const hit = splitWake(r[0].transcript);
      if (!hit || fired) continue;
      fired = true;
      if (running === handle) running = null;
      try { rec.abort(); } catch { /* ended */ }
      onWake(hit.rest);
      return;
    }
  };
  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { if (running === handle) running = null; onError('mic_denied'); }
  };
  // Browsers end continuous recognition after a while; the app's check starts it again.
  rec.onend = () => { if (running === handle) running = null; };
  try { rec.start(); } catch { setTimeout(() => { if (running === handle) running = null; }, 0); }
  return handle;
}

function nativeLoop({ lang, onWake, onError }) {
  const handle = { stopped: false, stop() { this.stopped = true; nativeCall('cancelListening').catch(() => {}); } };
  (async () => {
    let fails = 0;
    while (!handle.stopped) {
      let r;
      try {
        r = await nativeCall('listen', { lang, quiet: true });
        fails = 0;
      } catch (err) {
        const msg = String((err && err.message) || err);
        if (handle.stopped || /cancelled/.test(msg)) break;
        if (/mic_denied/.test(msg)) { onError('mic_denied'); break; }
        fails += 1;
        await new Promise((res) => setTimeout(res, Math.min(8000, 700 * fails)));
        continue;
      }
      if (handle.stopped || !r || r.cancelled) break;
      const hit = splitWake(r.text);
      if (hit) {
        handle.stopped = true;
        if (running === handle) running = null;
        onWake(hit.rest);
        return;
      }
    }
    if (running === handle) running = null;
  })();
  return handle;
}
