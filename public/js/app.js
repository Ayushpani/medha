// Medha: the conversation and the screens.
// One loop: speak -> understood (agent or built-in engine) -> read back -> remembered / reminded / done.

import {
  t, speechFor, setLang, getLang, LANGS, langInfo, formatDateLong, formatWhen, formatToldOn, formatTimeSpoken,
  describeDose, describeFood, describeTimes, describeDuration, readBack, questionFor, joinList,
} from './i18n.js';
import * as brain from './brain.js';
import { missingField, applyCorrection, nameFromAnswer, detectIntent, doseTimes, parseMedicines, normalise } from './parser.js';
import {
  state, save, onChange, newId, addMemory, updateMemory, removeMemory, getMemory, upsertPerson, removePerson,
  addEvent, removeEvent, upcomingEvents, dueEvents, markEvent, pruneEvents, todayDoses, tomorrowDoses, dosesOn, setStatus,
  sweepMissed, addMedicines, removeMedicine, resetAll, getPhoto, setPhoto, shrinkImage, daysLeft, isActive, pushHistory, dateKey, addNote, removeNote,
} from './store.js';
import * as notes from './notes.js';
import { listen, speak, stopSpeaking, setCloudVoice, prefetchVoice, setSpeechAppLang, browserSpeechSupported, micSupported, speechOutputSupported } from './voice.js';
import { lockSupported, setupLock, unlock, encryptText, decryptText } from './lock.js';
import { telLink, whatsappLink, upiLink, openLink, isPhone, isIOS, contactPickerSupported, pickContacts } from './actions.js';
import {
  registerServiceWorker, enablePush, refreshPush, syncSchedule, notifyLocal, canInstall, promptInstall, isInstalled,
  onInstallChange, notificationPermission, notificationsSupported,
} from './push.js';
import { askAgent } from './agent.js';
import * as device from './device.js';
import { readUpiQr } from './qr.js';
import { wakeSupported, startWake, stopWake, wakeRunning } from './wake.js';
import { $, el, applyI18n, showScreen, screenNow, ICONS, confirmButton } from './ui.js';

let config = { stt: false, llm: false, tts: false, push: false, messages: {} };
let wisprFailed = false; // the cloud speech service failed this session; use the browser's recognition

const convo = {
  pending: null,      // what the next sentence answers (see handlePending)
  reminder: null,     // the reminder on screen, if any
  turn: null,         // the active listening turn
  failures: 0,
  lastReply: '',
  returnTimer: null,
  busy: false,
  autoMisses: 0,      // silent answers in a row (hands-free pauses after two)
  fpBusy: false,      // the fingerprint sheet is open
};

// Browsers refuse vibration before the first tap; asking anyway only fills the console with warnings.
const canVibrate = () => Boolean(navigator.vibrate) && (!navigator.userActivation || navigator.userActivation.hasBeenActive);

// ---------- Words that mean yes / no / taken in every supported language ----------

function intentOf(text) {
  const base = detectIntent(text);
  const s = String(text).trim().toLowerCase().replace(/[।.!?,]/g, '');
  if (/^(हो|होय|হ্যাঁ|হ্যা|হাঁ|ஆம்|ஆமா|சரி|yes|yeah|ok|okay|sure)(\s|$)/.test(s)) return 'yes';
  if (/^(नाही|না|இல்லை|வேண்டாம்)(\s|$)/.test(s)) return 'no';
  if (/(घेतली|घेतले|খেয়েছি|খেয়ে নিয়েছি|சாப்பிட்டேன்|taken|took it)/.test(s)) return 'taken';
  if (/^(नंतर|পরে|பிறகு|later)/.test(s)) return 'snooze';
  if (/^(थांबा|থামো|நிறுத்து|stop)$/.test(s)) return 'stop';
  return base;
}

// ---------- Speaking and the talk screen ----------

// States: listening (a new request), answering (listening for the answer to a question, which stays on screen),
// thinking, reply.
function setTalk(stateName) {
  $('screen-talk').dataset.state = stateName;
  const label = { listening: t('listening'), answering: t('answering'), thinking: t('thinking') }[stateName] || t('speak');
  $('talkLabel').textContent = label;
  $('talkHint').textContent = stateName === 'listening' ? t('listening_hint') : '';
}

// Choices are only a backup for speaking. Kinds: a button, a link button (opens another app),
// a row of toggles (several times of day), or a number box (any number of days).
function setChoices(items = []) {
  convo.lastChoices = items;
  const box = $('choices');
  box.innerHTML = '';
  for (const item of items) {
    if (item.node) { box.appendChild(item.node); continue; }
    if (item.toggles) {
      const row = el('div', { class: 'toggle-row' });
      for (const tg of item.toggles) {
        const b = el('button', { class: 'toggle', type: 'button', 'aria-pressed': String(Boolean(tg.pressed)), text: tg.label });
        b.addEventListener('click', () => { tg.pressed = !tg.pressed; b.setAttribute('aria-pressed', String(tg.pressed)); });
        row.appendChild(b);
      }
      box.appendChild(row);
      continue;
    }
    if (item.number || item.input) {
      // A number box (days) or a text box (UPI ID, phone number): typing as a backup when speech gets it wrong.
      const input = item.number
        ? el('input', { type: 'number', inputmode: 'numeric', min: '1', max: '999', placeholder: item.placeholder || '' })
        : el('input', { type: item.input === 'tel' ? 'tel' : 'text', inputmode: item.input === 'tel' ? 'tel' : 'email', autocapitalize: 'off', autocomplete: 'off', placeholder: item.placeholder || '' });
      const go = el('button', { class: 'btn primary slim', type: 'button', text: t('ok') });
      const submit = () => {
        stopAutoListen();
        if (item.number) { const n = parseInt(input.value, 10); if (n > 0) item.onSubmit(n); return; }
        if (input.value.trim()) item.onSubmit(input.value.trim());
      };
      go.addEventListener('click', submit);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      box.appendChild(el('div', { class: 'number-row' }, [input, go]));
      continue;
    }
    const cls = 'btn ' + (item.style || (item.primary ? 'primary' : 'outline'));
    const node = item.href
      ? el('a', { class: cls, href: item.href, target: /^https?:/.test(item.href) ? '_blank' : null, rel: 'noopener', onclick: item.onClick, text: item.label })
      : el('button', { class: cls, type: 'button', onclick: () => { stopAutoListen(); item.onClick(); }, text: item.label });
    box.appendChild(node);
  }
}

function goHome() {
  clearTimeout(convo.returnTimer);
  if (convo.turn) { convo.turn.cancel(); convo.turn = null; }
  stopSpeaking();
  clearThread();
  renderHome();
  showScreen('home');
}

// ---------- The conversation thread ----------
// One conversation stays on screen until its task is done: a correction ("nahi, galat hai") or an answer to a
// question is added below what came before instead of starting a fresh screen. Going home ends it.
// The current turn is Medha's last reply (large) with the person's words under it; both move up into the thread
// when Medha replies again. So a question stays large while its answer is being said.
function archiveTurn() {
  const heard = $('heardText').textContent.trim();
  const reply = $('replyText').textContent.trim();
  const note = $('replyNote').textContent.trim();
  const log = $('threadLog');
  if (reply) log.appendChild(el('div', { class: 'bubble bot' }, [el('p', { class: 'reply', text: reply }), note ? el('p', { class: 'note', text: note }) : null]));
  if (heard) log.appendChild(el('p', { class: 'bubble user', text: heard }));
  while (log.children.length > 16) log.firstChild.remove();
  $('heardText').textContent = '';
  $('replyText').textContent = '';
  $('replyNote').textContent = '';
}

function clearThread() {
  $('threadLog').innerHTML = '';
  $('heardText').textContent = '';
  $('replyText').textContent = '';
  $('replyNote').textContent = '';
  setChoices([]);
}

function scrollThread() {
  const th = $('thread');
  requestAnimationFrame(() => th.scrollTo({ top: th.scrollHeight, behavior: 'smooth' }));
}

// Opening the talk screen from elsewhere starts a new conversation, unless one is waiting to be picked up again.
function enterTalk() {
  const info = LANGS.find((l) => l.code === getLang());
  $('langChip').textContent = info ? info.name : '';
  if (screenNow() === 'talk') return;
  if (!convo.resume) clearThread();
  showScreen('talk');
}

// Show and speak a reply. choices: backup buttons; note: small text under the reply.
// listen: this reply is a question, so after speaking the app listens for the answer by itself (hands-free).
let sayId = 0;
async function say(text, { choices = [], note = '', heard, listen: expectAnswer = false, speech = null, secret = false } = {}) {
  clearTimeout(convo.returnTimer);
  const id = ++sayId;
  // What the voice says: given by the caller, the AI's own "speak" version of its reply, or the Hindi twin of a
  // Hinglish sentence. Otherwise the shown text (the server converts Roman Hindi before speaking).
  const spoken = speech || (convo.aiSpeech && convo.aiSpeech.text === text ? convo.aiSpeech.speech : null) || speechFor(text);
  text = String(text).replace(/^\p{Ll}/u, (c) => c.toUpperCase());
  convo.lastReply = text;
  convo.lastActive = Date.now();
  if (!convo.reminder) enterTalk();
  if ($('replyText').textContent || $('heardText').textContent) archiveTurn();
  if (heard != null) $('heardText').textContent = heard;
  $('replyText').textContent = text;
  $('replyText').classList.toggle('long', text.length > 110);
  $('replyNote').textContent = note;
  setChoices(choices);
  setTalk('reply');
  scrollThread();
  // A private memory read out after the fingerprint is never kept in the history the AI sees.
  pushHistory('assistant', secret ? '(told a private memory after the fingerprint)' : text);
  const timing = convo.timing;
  convo.timing = null;
  if (timing && timing.think == null) timing.think = Date.now() - timing.heardAt;
  const sayAt = Date.now();
  convo.speaking = true;
  try {
    await speak(text, { rate: state.settings.rate, speech: spoken, onStart: () => recordTiming(timing, sayAt) });
  } finally {
    if (id === sayId) convo.speaking = false;
  }
  if (id !== sayId) return;                        // a newer reply took over while this one was speaking
  if (expectAnswer && handsFree() && !convo.turn && (screenNow() === 'talk' || convo.reminder)) {
    return startListening({ answer: true });
  }
  if (expectAnswer && !handsFree()) $('talkHint').textContent = t('tap_to_answer');
  // Nothing left to answer: go back home after a while, so the next person sees today's list.
  if (!convo.pending && !choices.length && !convo.turn) {
    convo.returnTimer = setTimeout(() => { if (screenNow() === 'talk' && !convo.turn) goHome(); }, 20000);
  }
}

// Hands-free stops after two silent answers in a row, so the phone does not keep listening to an empty room.
const handsFree = () => state.settings.handsFree !== false && convo.autoMisses < 2;

function stopAutoListen() {
  if (convo.turn && convo.turn.auto) { convo.turn.cancel(); convo.turn = null; setTalk('reply'); }
}

const yesNo = (onYes, onNo, yesLabel) => [
  { label: yesLabel || t('yes'), primary: true, onClick: onYes },
  { label: t('no'), onClick: onNo },
];

// ---------- Listening ----------

// Cloud speech to text (Sarvam, then Groq Whisper) when a key is set; the browser's own recognition otherwise.
const useCloud = () => config.stt && !wisprFailed;

// A short-lived Wispr client token for streaming, cached until a minute before it expires.
let tokenCache = null;
async function wisprToken() {
  if (tokenCache && tokenCache.until > Date.now()) return tokenCache;
  const res = await fetch('/api/wispr/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: state.deviceId }), signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) return null;
  const data = await res.json();
  tokenCache = { ...data, until: Date.now() + (data.expiresIn - 60) * 1000 };
  return tokenCache;
}

// Open the connection to Wispr before the first word, so the first request is not the slow one.
let lastWarm = 0;
function warmUp() {
  if (!config.wisprStream || Date.now() - lastWarm < 60_000) return;
  lastWarm = Date.now();
  fetch('/api/wispr/warmup', { method: 'POST' }).catch(() => {});
  if (config.wisprStream) wisprToken().catch(() => {});
}

// A soft two-note chime the moment speech is captured, so a wait never feels like nobody heard.
let chimeCtx = null;
function chime() {
  try {
    chimeCtx = chimeCtx || new (window.AudioContext || window.webkitAudioContext)();
    const now = chimeCtx.currentTime;
    for (const [freq, at] of [[660, 0], [880, 0.09]]) {
      const osc = chimeCtx.createOscillator();
      const gain = chimeCtx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(0.18, now + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.16);
      osc.connect(gain).connect(chimeCtx.destination);
      osc.start(now + at);
      osc.stop(now + at + 0.18);
    }
  } catch { /* no audio: the ring animation still shows */ }
}

// Where the time went for the last few replies, shown under Settings -> Technical details.
const timings = [];
const secs = (ms) => (ms == null ? '-' : (ms / 1000).toFixed(1) + ' s');
function recordTiming(timing, sayAt) {
  if (!timing) return;
  const now = Date.now();
  timings.push({ ...timing, voice: now - sayAt, total: now - timing.start });
  if (timings.length > 20) timings.shift();
}

// The AI handles every request when it is reachable: it saves with clean titles, answers in its own words and
// summarises across memories. The phone answers only what must stay on the phone (secrets, private memories,
// quick haan/nahi/le li, handled earlier) and saving a number or UPI ID, where exact digits matter.
// Without an AI key, offline, or when the AI fails, the built-in engine does everything.
function confidentLocally(local) {
  // Phone controls answer instantly on the phone: a torch should not wait for the cloud.
  if (local.intent === 'device' && local.instant) return true;
  return local.intent === 'save_person' && Boolean(local.phone || local.upi);
}

function dictionary() {
  // The elder's own names first, then everyday words that speech services often mishear ("locker" heard as "naukar").
  const words = [
    ...state.people.map((p) => p.name), ...state.meds.map((m) => m.name),
    ...state.memories.filter((m) => !m.private).map((m) => m.subject),
    'Locker', 'Almirah', 'Chaabi', 'Chashma', 'Pension', 'Doodhwala', 'Kaamwali', 'Shagun', 'BP', 'Sugar', 'Thyroid', 'Haan', 'Le li',
  ];
  return [...new Set(words.filter(Boolean))].slice(0, 100);
}

// One listening turn.
//   answer: started by the app after a question (the question stays on screen; silence ends it quietly)
//   capture: hand the words to a callback instead of the conversation (voice search)
async function startListening({ answer = false, capture = null } = {}) {
  if (convo.turn) {
    if (convo.turn.auto && !answer) { convo.turn.cancel(); convo.turn = null; }   // a tap during auto-listen starts fresh
    else { convo.turn.stop(); return; }                                           // a second tap ends the turn
  }
  if (convo.busy) return;
  stopWake();
  clearTimeout(convo.returnTimer);
  stopSpeaking();
  warmUp();
  if (!answer) convo.autoMisses = 0;
  // Listening for an answer by itself must never turn into an error message; it just stops and leaves the buttons.
  const quietStop = () => { convo.autoMisses = 2; setTalk('reply'); $('talkHint').textContent = t('tap_to_answer'); };
  if (!useCloud() && !browserSpeechSupported) return answer ? quietStop() : voiceError('unsupported');
  const onTalk = !capture && !convo.reminder;
  if (onTalk) {
    enterTalk();
    // The last reply moves up into the thread; the words being said appear under it.
    if ($('heardText').textContent) archiveTurn();
    if (!answer) setChoices([]);
    setTalk(answer ? 'answering' : 'listening');
    scrollThread();
  }
  let turn;
  try {
    turn = await listen({
      engine: useCloud() ? 'cloud' : 'browser',
      lang: langInfo().speech,
      waitMs: answer ? 6000 : 8000,
      onInterim: (txt) => {
        if (capture) { $('searchInput').value = txt; renderYaadein(); return; }
        if (!convo.reminder) { $('heardText').textContent = txt; scrollThread(); }
      },
      onLevel: (level) => $('ring').style.setProperty('--level', level.toFixed(2)),
      languages: langInfo().wispr,
      dictionary: dictionary(),
      question: answer ? convo.lastReply : '',
      getToken: config.wisprStream ? wisprToken : null,
    });
  } catch (err) {
    return answer ? quietStop() : voiceError(err.code || 'unknown');
  }
  turn.auto = answer;
  convo.turn = turn;
  if (canVibrate()) navigator.vibrate(20);
  if (convo.reminder) $('remSay').textContent = t('listening');
  if (capture) $('searchMic').classList.add('listening');
  const result = await turn.done;
  if (convo.turn === turn) convo.turn = null;
  if (convo.reminder) $('remSay').textContent = t('or_say', { x: convo.reminder.kind === 'dose' ? t('taken') : t('ok') });
  if (capture) { $('searchMic').classList.remove('listening'); if (result && result.text) capture(result.text); return; }
  if (!result) return;                       // cancelled
  if (canVibrate()) navigator.vibrate(10);
  if (result.error) return answer && !/^(wispr|stt)/.test(String(result.error)) ? quietStop() : voiceError(result.error);
  // Silence after the app's own question: stop quietly and leave the buttons; never nag.
  if (answer && !result.text) {
    convo.autoMisses += 1;
    setTalk('reply');
    $('talkHint').textContent = t('tap_to_answer');
    return;
  }
  convo.autoMisses = 0;
  if (result.text) {
    chime();
    const now = Date.now();
    convo.timing = { start: result.endedAt || now, heardAt: now, stt: result.endedAt ? now - result.endedAt : null, engine: result.engine };
  }
  return handleHeard(result);
}

async function voiceError(code) {
  if (/^(wispr|stt)/.test(String(code)) || code === 'key_not_set') {
    wisprFailed = true;
    renderEngines();
    return say(t('r_engine_fallback'));
  }
  const key = { mic_denied: 'r_mic_denied', no_mic: 'r_no_mic', unsupported: 'r_unsupported', network: 'r_network' }[code] || 'r_not_understood';
  if (code === 'mic_denied' || code === 'unsupported') openTyping();
  return say(t(key));
}

async function handleHeard({ text, confidence, lang }) {
  if (!convo.reminder) $('heardText').textContent = text;
  if (!text) {
    convo.failures += 1;
    if (convo.failures >= 2) openTyping();
    return say(t(convo.failures >= 2 ? 'r_heard_nothing_again' : 'r_heard_nothing'));
  }
  if (confidence != null && confidence < 0.4) {
    convo.failures += 1;
    if (convo.failures >= 2) {
      return say(t('r_noisy'), { choices: [{ label: '“' + text + '”', primary: true, onClick: () => { convo.failures = 0; handleText(text, { lang }); } }] });
    }
    return say(t('r_noisy'));
  }
  convo.failures = 0;
  return handleText(text, { lang });
}

// ---------- Understanding one sentence ----------

function pendingSummary() {
  const p = convo.pending;
  if (!p) return null;
  if (p.kind === 'undo') { const m = getMemory(p.id); return m ? 'Just saved memory id ' + m.id + ': "' + (m.private ? m.subject : m.text) + '". If the user corrects it, use update_memory.' : null; }
  if (p.kind === 'need') return 'Waiting for: ' + p.field + ' for ' + JSON.stringify(p.action || {});
  return null;
}

async function handleText(text, meta = {}) {
  text = String(text || '').trim();
  if (!text) return;
  if (convo.turn && convo.turn.auto && !meta.fromVoice) stopAutoListen();   // typed while the app was listening
  clearTimeout(convo.returnTimer);
  convo.lastActive = Date.now();
  // An emergency comes before everything else: a note being dictated, a question still open, a reminder on screen.
  const sos = brain.sosCommand(text);
  if (sos && sos.op === 'call') {
    stopSpeaking();
    if (convo.reminder) closeReminder();
    convo.note = null;
    convo.pending = null;
    enterTalk();
    $('heardText').textContent = text;
    followLanguage(text, meta.lang);
    return emergencyCall(sos.target);
  }
  // Dictating a note: every sentence is a line of the note until "bas".
  if (convo.note && !convo.reminder) { followLanguage(text, meta.lang); return noteLine(text); }
  if (!convo.reminder) {
    enterTalk();
    const shown = $('heardText').textContent.trim();
    if (shown && shown !== text) archiveTurn();
    $('heardText').textContent = text;
    scrollThread();
  }
  if (!convo.reminder) followLanguage(text, meta.lang);
  const intent = intentOf(text);

  if (intent === 'stop') { stopSpeaking(); setTalk('reply'); return; }
  if (intent === 'repeat') return say(convo.lastReply || t('r_no_question'));
  if (convo.reminder) return handleReminderReply(intent);
  if (convo.pending && convo.pending.kind === 'note_share' && await noteShareAnswer(text, intent)) return;
  if (intent === 'cancel' && convo.pending) { convo.pending = null; return say(t('r_cancelled')); }
  // "Hisaab likho" / "note lo" while a question is open starts the note: a new command wins over the old question.
  if (convo.pending && notes.noteStart(text)) convo.pending = null;
  if (convo.pending && await handlePending(text, intent)) return;

  // "Shreya ko SOS mein daalo" / "SOS se hatao" / "SOS list batao": the phone does it, the AI is not needed.
  if (sos) { pushHistory('user', text); return sosEdit(sos); }

  // Secrets are refused on the phone and never sent anywhere.
  if (brain.isSecret(text)) return say(t('r_secret_refuse'));
  if (!meta.unlocked) pushHistory('user', text);
  if (await noteCommand(text)) return;

  if (intent === 'reset') {
    convo.pending = { kind: 'confirm', action: { type: 'reset' } };
    return say(t('r_reset_confirm'), { choices: yesNo(() => confirmPending(), () => cancelPending()), listen: true });
  }
  // "Isko raaz bana do" / "chaabi wali baat taale mein rakho": lock something already saved.
  if (/\b(raaz bana|raaz rakh|raaz hai|taale mein rakh|lock kar|private kar|chhupa do|chupa do|chhupa ke rakh)/.test(brain.norm(text)) && state.memories.length) {
    const target = brain.rankMatches(text, state.memories.filter((m) => !m.private))[0];
    if (target) return makePrivate(target.item.id);
  }
  if (intent === 'taken' && !convo.pending) return markNearestTaken();
  // A stray "haan" or "nahi" with nothing asked (often the mic catching the end of a reminder): ignore it quietly
  // instead of answering it, and leave the screen as it was.
  if ((intent === 'yes' || intent === 'no' || intent === 'taken') && text.split(/\s+/).length <= 2) {
    if ($('heardText').textContent.trim() === text) $('heardText').textContent = '';
    setTalk('reply');
    return;
  }

  const local = brain.classify(text, { now: new Date() });
  // A private memory asks for the fingerprint every time, even inside an open session.
  if (local.intent === 'question') {
    const priv = matchPrivate(text);
    if (priv) return revealPrivate(priv);
    // Secrets locked by an earlier version have no tags yet: one fingerprint adds them, then the question is answered.
    if (state.lock && state.memories.some((m) => m.private && m.enc && !m.tags)) return tagPrivateThen(text, meta);
  }
  if (['question', 'today'].includes(local.intent) && guardQuestions()) {
    if (!sessionOpen()) return askSessionThen(text, meta);
    session.until = Date.now() + SESSION_MS;
  }

  // Private things stay on the phone: saving and asking about them never reaches the agent.
  if (local.intent === 'save' && (local.private || state.settings.lockAll)) { hideLastSaid(); return savePrivate(cleanMemoryText(text), local.subject); }
  if (local.intent === 'today' && !(config.llm && navigator.onLine)) return sayToday();

  if (!convo.timing) convo.timing = { start: Date.now(), heardAt: Date.now(), stt: null, engine: 'typed' };
  if (config.llm && navigator.onLine && !confidentLocally(local, text)) {
    convo.timing.think = undefined;
    setTalk('thinking');
    convo.busy = true;
    const slow = setTimeout(() => { $('replyNote').textContent = t('r_slow'); }, 3500);
    const plan = await askAgent(text, pendingSummary());
    clearTimeout(slow);
    convo.busy = false;
    $('replyNote').textContent = '';
    if (plan && (plan.reply || (plan.actions && plan.actions.length))) {
      if (convo.timing) { convo.timing.model = plan.model; convo.timing.think = Date.now() - convo.timing.heardAt; }
      // The phone clearly understood a command (call, WhatsApp, payment, medicine, alarm, timer) but the AI answered
      // with words only ("number nahi pata", "kaun si Shreya?", "set kar diya") or with a different action: the
      // phone does it itself. Only the phone can search its contacts, show people to pick from, and set a real alarm.
      const acts = (plan.actions || []).map((a) => a.type);
      if (aiMissed(local, acts)) return executeLocal(local, text);
      return executePlan(plan, text, local);
    }
  }
  if (convo.timing) convo.timing.model = 'on the phone';
  return executeLocal(local, text);
}

const EXPECTED = { call: ['call', 'save_person'], whatsapp: ['whatsapp', 'sms', 'save_person'], pay: ['upi', 'save_person'], medicine: ['add_medicines'],
  save: ['save_memory', 'add_event', 'add_medicines', 'save_person', 'update_memory'] };
function aiMissed(local, acts) {
  if (local.intent === 'device' && local.action && ['alarm', 'timer'].includes(local.action.type)) return !acts.includes(local.action.type);
  const want = EXPECTED[local.intent];
  if (!want) return false;
  if (['call', 'whatsapp', 'pay'].includes(local.intent) && !local.target) return false;
  if (local.intent === 'medicine' && !(local.drafts && local.drafts.length && local.drafts.every((d) => d.name))) return false;
  return !acts.some((x) => want.includes(x));
}

// ---------- The built-in engine's decisions ----------

function executeLocal(r, text) {
  switch (r.intent) {
    case 'save': return saveMemory({ text: cleanMemoryText(text), subject: r.subject, kind: r.kind, money: r.money });
    case 'maybe_save': {
      // Not clearly something to keep: ask once instead of saving every sentence.
      const keep = () => saveMemory({ text: cleanMemoryText(text), subject: r.subject, kind: r.kind, money: r.money });
      convo.pending = { kind: 'confirm', action: { type: 'run', run: keep } };
      return say(t('r_maybe_save'), { note: text, choices: [{ label: t('keep_btn'), primary: true, onClick: () => { convo.pending = null; keep(); } }, { label: t('no_btn'), onClick: () => { convo.pending = null; goHome(); } }], listen: true });
    }
    case 'question': return answerQuestion(text);
    case 'medicine': return startMeds(r.drafts);
    case 'event': return createEvent(text, r.when.date);
    case 'call': return doCall(r.target);
    case 'pay': {
      // "Ankita la 5 rupaye pathva, tichi UPI ID ankita at the rate ybl ahe": the ID said now is read back and used.
      const given = /@|at the rate|at rate/.test(text) ? parsePayee(text) : null;
      if (given && r.target) return checkPayee({ name: (brain.findPerson(r.target, state.people) || {}).name || displayName(r.target), amount: r.amount }, given);
      return doPay(r.target, r.amount);
    }
    case 'whatsapp': return doWhatsApp(r.target, r.message);
    case 'save_person': return savePerson(r);
    case 'delete': return askDelete(r.query);
    case 'help': return say(t('r_help'));
    case 'device': return doDevice(r.action);
    default:
      return say(t('r_not_understood'), {
        choices: ['ex_1', 'ex_4'].map((k) => ({ label: t(k), onClick: () => handleText(t(k)) })),
      });
  }
}

// ---------- The agent's decisions ----------

async function executePlan(plan, text, local) {
  let actions = plan.actions || [];
  // "Shreya ko bolo main 5 baje aaungi" is a message, not a reminder: an event without a time never takes over
  // (and asks "kab?") when the same answer also calls, messages or pays someone.
  if (actions.some((a) => ['call', 'whatsapp', 'sms', 'upi'].includes(a.type))) actions = actions.filter((a) => !(a.type === 'add_event' && !a.at));
  convo.aiSpeech = plan.reply && plan.speak ? { text: plan.reply, speech: plan.speak } : null;
  let savedMemory = null;
  let replaced = null;
  let savedEvent = null;
  // Who to call, message or pay is the name they actually said: the AI may fill in "Shreya Sharma" from earlier
  // in the conversation when they said only "Shreya", and then the phone must ask which Shreya, not guess.
  const said = (name) => (local && local.target && name && brain.samePerson(local.target, name) ? local.target : name);
  for (const a of actions) {
    switch (a.type) {
      case 'save_memory': {
        // Locked if the agent judged it sensitive, the phone's own rules say so, or the elder locks everything.
        if (a.private || brain.isPrivateText(a.text) || local.private || state.settings.lockAll) return savePrivate(a.text, a.subject);
        const r = rememberFact({ text: a.text, subject: a.subject, kind: a.kind, person: a.person, amount: a.amount, direction: a.direction });
        savedMemory = r.memory;
        replaced = r.old;
        break;
      }
      case 'update_memory': {
        const old = getMemory(a.id);
        if (old && old.private && a.text) return savePrivate(a.text, old.subject);   // re-encrypted after the fingerprint
        const m = updateMemory(a.id, { text: a.text, subject: a.subject || undefined });
        if (m) savedMemory = m;
        break;
      }
      case 'delete_memory': {
        const m = getMemory(a.id);
        if (!m) break;
        convo.pending = { kind: 'confirm', action: { type: 'delete', what: 'memory', id: m.id } };
        return say(plan.reply || t('r_delete_confirm', { text: m.private ? m.subject : m.text }), { choices: yesNo(confirmPending, cancelPending), listen: true });
      }
      case 'add_event': {
        const at = new Date(a.at);
        if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() - 60_000) return createEvent(text, null);
        const remind = a.remind_at ? new Date(a.remind_at) : at;
        savedEvent = addEventSynced({ title: a.title, at: at.getTime(), remindAt: Number.isNaN(remind.getTime()) ? at.getTime() : remind.getTime() });
        break;
      }
      case 'add_medicines':
        return startMeds(a.medicines.map((m) => ({ ...m, id: newId('m'), source: text })));
      case 'save_person': savePersonFacts(a); break;
      case 'call': { const p = said(a.person); return doCall(p, p === a.person ? plan.reply : null); }
      case 'whatsapp': { const p = said(a.person); return doWhatsApp(p, a.message, p === a.person ? plan.reply : null); }
      case 'upi': {
        const p = said(a.person);
        // A UPI ID or number said in this very sentence wins over anything saved earlier: read it back first.
        if (a.upi || a.phone) return checkPayee({ name: (brain.findPerson(p, state.people) || {}).name || displayName(p), amount: a.amount }, a.upi ? { upi: a.upi } : { phone: a.phone });
        return doPay(p, a.amount, p === a.person ? plan.reply : null);
      }
      case 'reveal_private': { const m = getMemory(a.id); if (m) return revealPrivate(m); break; }
      case 'mark_taken': return markNearestTaken();
      case 'today': return sayToday();
      case 'torch': case 'alarm': case 'timer': case 'open_app': case 'play': case 'maps':
      case 'sms': case 'battery': case 'sos': case 'share_location':
        return doDevice(a, plan.reply);
      default: break;
    }
  }
  renderHome();
  if (savedMemory) {
    convo.pending = { kind: 'undo', id: savedMemory.id, subject: savedMemory.subject };
    const line = replaced ? t('r_moved_short', { subject: savedMemory.subject }) : (plan.reply || t('r_saved_short'));
    return say(line, { note: savedMemory.text, choices: undoChoices() });
  }
  if (savedEvent) {
    convo.pending = { kind: 'undo_event', id: savedEvent.id };
    return say(plan.reply || t('r_event_saved', { when: formatWhen(new Date(savedEvent.at)), title: savedEvent.title }), { note: t('undo_hint'), choices: undoChoices(), listen: true });
  }
  return say(plan.reply || t('r_not_understood'));
}

const undoChoices = () => [
  { label: t('ok'), primary: true, onClick: () => { convo.pending = null; goHome(); } },
  { label: t('change'), onClick: () => handlePending('nahi', 'no') },
];

// ---------- Memories ----------

function cleanMemoryText(text) {
  return String(text)
    .replace(/^\s*(yaad rakho|yaad rakhna|yaad rakh lo|note karo|note kar lo|remember( that)?|याद रखो|याद रखना)[\s,:]*/i, '')
    .replace(/[\s,]*(yaad rakhna|yaad rakho|याद रखना|याद रखो)\s*$/i, '')
    .replace(/\s*(yeh|ye) raaz hai\s*$/i, '')
    .trim() || text;
}

// Newest wins: "chaabi ab drawer mein hai" replaces "chaabi almirah mein hai" instead of adding a second answer.
// The old text is kept as history, so "pehle kahan thi?" still has an answer.
function rememberFact({ text, subject, kind, person, amount, direction }) {
  const same = state.memories.find((m) => !m.private && m.kind === (kind || 'note') && kind !== 'note' && brain.sameSubject(m.subject, subject)
    && (kind !== 'money' || m.direction === direction));
  if (same) {
    const old = same.text;
    const history = [...(same.history || []), { text: old, at: same.updatedAt }].slice(-5);
    const memory = updateMemory(same.id, { text, subject, person: person || same.person, amount: amount || same.amount, direction: direction || same.direction, history });
    return { memory, old };
  }
  return { memory: addMemory({ text, subject, kind, person, amount, direction }), old: null };
}

function saveMemory({ text, subject, kind, money }) {
  const { memory: m, old } = rememberFact({ text, subject, kind, person: money && money.person, amount: money && money.amount, direction: money && money.direction });
  convo.pending = { kind: 'undo', id: m.id, subject: m.subject };
  renderHome();
  // Short when spoken; the full sentence is on screen. It is not a question, so the app does not listen again.
  const line = old ? t('r_moved_short', { subject: m.subject }) : t('r_saved_short');
  return say(line, { note: m.text, choices: undoChoices() });
}

// Opens the phone's own fingerprint / face sheet right after speaking, so nothing needs a tap.
// Some browsers only allow it after a tap; they refuse within a moment, and then the big button does the same thing.
// One fingerprint opens Medha for a while: everyday questions are then answered without asking again. Private
// memories are never covered by it: each one asks for the fingerprint every time.
// The session ends after 15 minutes without use, or when the phone was away from the app for 5 minutes.
const SESSION_MS = 15 * 60_000;
const session = { until: 0, key: null, hiddenAt: 0 };
const sessionOpen = () => Date.now() < session.until;
function openSessionWith(res) { session.until = Date.now() + SESSION_MS; session.key = res.key || null; }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') session.hiddenAt = Date.now();
  else if (session.hiddenAt && Date.now() - session.hiddenAt > 5 * 60_000) { session.until = 0; session.key = null; }
});
// Questions about their life wait for the fingerprint when a lock is set (Settings can turn this off).
const guardQuestions = () => Boolean(state.lock) && state.settings.guardAsk !== false;

async function askSessionThen(text, meta) {
  const attempt = async (auto) => {
    const started = Date.now();
    const res = await fingerprint(() => unlock(state.lock));
    if (res.busy) return;
    if (!res.ok && auto && (res.quick || Date.now() - started < 800)) return;   // needs a tap: the button is on screen
    convo.pending = null;
    if (!res.ok) {
      state.lockLog.push({ at: Date.now(), subject: text.slice(0, 40) });
      state.lockLog = state.lockLog.slice(-10);
      save();
      return say(t('r_private_fail'));
    }
    openSessionWith(res);
    return handleText(text, { ...meta, unlocked: true });
  };
  convo.pending = { kind: 'private_reveal' };
  await say(t('r_session_ask'), {
    choices: [{ label: t('unlock_btn'), style: 'go', onClick: () => attempt(false) }, { label: t('cancel'), onClick: cancelPending }],
  });
  if (convo.pending && convo.pending.kind === 'private_reveal') attempt(true);
}

async function fingerprint(task) {
  if (convo.fpBusy) return { busy: true };
  convo.fpBusy = true;
  const started = Date.now();
  try {
    const result = await task();
    return result;
  } catch {
    return { ok: false, quick: Date.now() - started < 800 };
  } finally {
    convo.fpBusy = false;
  }
}

async function savePrivate(text, subject) {
  const old = state.memories.find((m) => m.private && brain.sameSubject(m.subject, subject));
  const finish = async (key) => {
    const enc = key ? await encryptText(key, text) : null;
    if (old) removeMemory(old.id);
    const m = addMemory({ text: enc ? '' : text, subject: subject || text.split(' ').slice(0, 3).join(' '), kind: 'place', private: true, enc });
    m.tags = brain.tagWords(text);
    save();
    if (key) await protectPrivate(key);
    convo.pending = { kind: 'undo', id: m.id, subject };
    renderHome();
    return say(t('r_saved_private', { subject }), { choices: undoChoices() });
  };
  if (!(await lockSupported())) {
    if (old) removeMemory(old.id);
    const m = addMemory({ text, subject, kind: 'place', private: true });
    convo.pending = { kind: 'undo', id: m.id, subject };
    return say(t('r_saved_private', { subject }) + ' ' + t('r_lock_unsupported_save'), { choices: undoChoices() });
  }
  const attempt = async (auto) => {
    const started = Date.now();
    const res = await fingerprint(async () => {
      if (!state.lock) { state.lock = await setupLock(state.name); save(); }
      return state.lock.prf ? unlock(state.lock) : { ok: true, key: null };
    });
    if (res.busy) return;
    if (!res.ok) {
      if (auto && (res.quick || Date.now() - started < 800)) return;   // needs a tap: the button is on screen
      convo.pending = null;
      return say(t('r_cancelled'));
    }
    convo.pending = null;
    return finish(res.key);
  };
  convo.pending = { kind: 'private_save' };
  await say(!state.lock ? t('r_lock_needed') : t('r_private_ask'), {
    choices: [{ label: t('unlock_btn'), style: 'go', onClick: () => attempt(false) }, { label: t('cancel'), onClick: cancelPending }],
  });
  if (convo.pending && convo.pending.kind === 'private_save') attempt(true);
}

// The sentence that held a secret is replaced in the short history the AI sees with a note that one was said.
function hideLastSaid() {
  const h = [...state.history].reverse().find((x) => x.role === 'user');
  if (h) { h.text = '(said a private memory)'; save(); }
}

// Private memories saved before the lock existed (or on a phone without one) are encrypted as soon as a key is
// available, and their plain text is dropped, so nothing private stays readable in the phone's storage.
async function protectPrivate(key) {
  let changed = false;
  for (const m of state.memories) {
    if (!m.private) continue;
    if (!m.enc && m.text) { m.enc = await encryptText(key, m.text); changed = true; }
    if (!m.tags) {
      let plain = m.text;
      if (!plain && m.enc) { try { plain = await decryptText(key, m.enc); } catch { plain = ''; } }
      m.tags = plain ? brain.tagWords(plain) : [];
      changed = true;
    }
    if (m.enc && m.text) { m.text = ''; changed = true; }
  }
  if (changed) save();
}

async function tagPrivateThen(text, meta) {
  const attempt = async (auto) => {
    const started = Date.now();
    const res = await fingerprint(() => unlock(state.lock, { fresh: true }));
    if (res.busy) return;
    if (!res.ok && auto && (res.quick || Date.now() - started < 800)) return;   // needs a tap: the button is on screen
    convo.pending = null;
    if (!res.ok || !res.key) return say(t('r_private_fail'));
    await protectPrivate(res.key);
    const m = matchPrivate(text);
    if (m) {
      let plain = null;
      try { plain = await decryptText(res.key, m.enc); } catch { /* unreadable */ }
      if (plain) return say(recallLine(m.updatedAt, plain), { secret: true });
    }
    return handleText(text, { ...meta, unlocked: true });
  };
  convo.pending = { kind: 'private_reveal' };
  await say(t('r_private_ask'), {
    choices: [{ label: t('unlock_btn'), style: 'go', onClick: () => attempt(false) }, { label: t('cancel'), onClick: cancelPending }],
  });
  if (convo.pending && convo.pending.kind === 'private_reveal') attempt(true);
}

// Lock something that was saved openly ("isko raaz bana do").
async function makePrivate(id) {
  const m = getMemory(id);
  if (!m || m.private) return say(t('r_made_private'));
  removeMemory(m.id);
  return savePrivate(m.text, m.subject);
}

function matchPrivate(query) {
  const items = state.memories.filter((m) => m.private).map((m) => ({ ...m, text: m.enc ? '' : m.text }));
  const ranked = brain.rankMatches(query, items);
  return ranked.length && ranked[0].score >= 2 ? getMemory(ranked[0].item.id) : null;
}

// "Chaabi kahan rakhi hai?" for a locked memory: ask for the fingerprint, then answer.
// A failed check answers "Mujhe yaad nahi" and is recorded, so the elder hears later that someone asked.
async function revealPrivate(memory) {
  if (!state.lock && !(await lockSupported())) return answerMemory(memory);   // this phone has no fingerprint check
  const attempt = async (auto) => {
    const started = Date.now();
    const res = await fingerprint(async () => {
      if (!state.lock) { state.lock = await setupLock(state.name); save(); return unlock(state.lock); }
      return unlock(state.lock, { fresh: true });
    });
    if (res.busy) return;
    if (!res.ok && auto && (res.quick || Date.now() - started < 800)) return;   // needs a tap: the button is on screen
    convo.pending = null;
    let text = memory.text;
    if (res.ok && memory.enc) {
      try { text = res.key ? await decryptText(res.key, memory.enc) : null; } catch { text = null; }
    }
    if (!res.ok || !text) {
      state.lockLog.push({ at: Date.now(), subject: memory.subject });
      state.lockLog = state.lockLog.slice(-10);
      save();
      return say(t('r_private_fail'));
    }
    openSessionWith(res);
    if (res.key) await protectPrivate(res.key);
    return say(recallLine(memory.updatedAt, text), { secret: true });
  };
  convo.pending = { kind: 'private_reveal' };
  await say(t('r_private_ask'), {
    choices: [{ label: t('unlock_btn'), style: 'go', onClick: () => attempt(false) }, { label: t('cancel'), onClick: cancelPending }],
  });
  if (convo.pending && convo.pending.kind === 'private_reveal') attempt(true);
}

function answerMemory(m) {
  const old = m.kind === 'place' && Date.now() - m.updatedAt > 180 * 86_400_000;
  const choices = [];
  if (m.kind === 'money' && m.direction === 'owe' && m.person) {
    choices.push({ label: t('open_upi_btn'), primary: true, onClick: () => doPay(m.person, m.amount) });
  }
  const line = recallLine(m.updatedAt, m.text);
  return say(old ? line.replace(/[.।]?\s*$/, '. ') + t('r_recall_old') : line, { choices });
}

// "Aapne aaj bataya tha: ..." for today and yesterday, "24 October ko aapne bataya tha: ..." for older ones.
function recallLine(ms, text) {
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86_400_000);
  return days <= 1 ? t('r_recall_rel', { when: formatToldOn(ms), text }) : t('r_recall', { date: formatToldOn(ms), text });
}

function answerItem(item) {
  if (item.type === 'pick') return item.run();
  if (item.type === 'contact') { savePersonFacts({ name: item.ref.name, phone: item.ref.phone }); return item.then(item.ref); }
  if (item.type === 'memory') return answerMemory(item.ref);
  if (item.type === 'event') return say(t('r_event_saved', { when: formatWhen(new Date(item.ref.at)), title: item.ref.title }));
  if (item.type === 'med') {
    const m = item.ref;
    return say([m.name, describeDose(m.dose), describeTimes(m), describeFood(m.food), describeDuration(m.duration)].filter(Boolean).join(', ') + '.');
  }
  if (item.type === 'person') {
    const p = item.ref;
    return say(p.name + (p.phone ? ': ' + p.phone.replace(/(\d{5})(\d{5})/, '$1 $2') : ''), {
      choices: p.phone ? [{ label: t('call_now_btn'), href: telLink(p.phone), style: 'go' }] : [],
    });
  }
  return say(t('r_recall_none'));
}

function searchable() {
  return [
    ...state.memories.filter((m) => !m.private).map((m) => ({ type: 'memory', ref: m, subject: m.subject, text: m.text, createdAt: m.createdAt, updatedAt: m.updatedAt })),
    ...upcomingEvents().map((e) => ({ type: 'event', ref: e, text: e.title, createdAt: e.createdAt })),
    ...state.meds.map((m) => ({ type: 'med', ref: m, text: m.name + ' dawai goli medicine', createdAt: m.createdAt })),
    ...state.people.map((p) => ({ type: 'person', ref: p, text: p.name + ' ' + (p.relation || '') + ' number phone', createdAt: p.createdAt })),
  ];
}

function answerQuestion(query) {
  const ranked = brain.rankMatches(query, searchable());
  if (!ranked.length) return say(t('r_recall_none'));
  const [top, second] = ranked;
  const differ = second && second.score === top.score && top.item.type === 'memory' && second.item.type === 'memory'
    && brain.keywords(top.item.subject).join() !== brain.keywords(second.item.subject).join();
  if (differ) {
    convo.pending = { kind: 'which', options: [top.item, second.item] };
    return say(t('r_which', { options: top.item.subject + ' / ' + second.item.subject }), {
      choices: [top.item, second.item].map((it) => ({ label: it.subject, onClick: () => { convo.pending = null; answerItem(it); } })),
      listen: true,
    });
  }
  return answerItem(top.item);
}

function askDelete(query) {
  const ranked = brain.rankMatches(query, [
    ...state.memories.map((m) => ({ type: 'memory', id: m.id, subject: m.subject, text: m.private ? '' : m.text, label: m.private ? m.subject : m.text })),
    ...upcomingEvents().map((e) => ({ type: 'event', id: e.id, text: e.title, label: e.title })),
  ]);
  if (!ranked.length) return say(t('r_recall_none'));
  const target = ranked[0].item;
  convo.pending = { kind: 'confirm', action: { type: 'delete', what: target.type, id: target.id } };
  return say(t('r_delete_confirm', { text: target.label }), { choices: yesNo(confirmPending, cancelPending), listen: true });
}

// ---------- Events ----------

function cleanEventTitle(text) {
  const timeWords = /\b(aaj|kal|parson|parso|agle hafte|today|tomorrow|subah|dopahar|shaam|raat|saade|sava|paune|baje|bje|am|pm|ko|somvar|somvaar|mangalvar|mangalvaar|budhvar|budhvaar|guruvar|guruvaar|shukravar|shukravaar|shanivar|shanivaar|ravivar|ravivaar|itvaar|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}(:\d{2})?)\b/gi;
  const stripped = String(text)
    .replace(/^.*?\b(bol raha tha|bol rahi thi|keh raha tha|keh rahi thi|ne kaha|ne bola|said)\b\s*/i, '')
    .replace(timeWords, ' ').replace(/\s+/g, ' ').trim();
  text = stripped.length > 2 ? stripped.charAt(0).toUpperCase() + stripped.slice(1) : text;
  return String(text).replace(/\s*(yaad dila(na|ana|o|iye| dena)?|remind me( to)?|याद दिलाना|याद दिला देना)\s*/gi, ' ').replace(/\s+/g, ' ').trim() || text;
}

function createEvent(text, date) {
  const title = cleanEventTitle(text);
  if (!date) { convo.pending = { kind: 'need', field: 'when', action: { type: 'event', title } }; return say(t('r_need_when'), { listen: true }); }
  if (date.getTime() <= Date.now()) { convo.pending = { kind: 'need', field: 'when', action: { type: 'event', title } }; return say(t('r_event_past'), { listen: true }); }
  // A visit at 11 gets a reminder 30 minutes before; a wake-up call rings on time.
  const early = /\b(aayega|aayegi|aayenge|milna|appointment|doctor|jaana)\b/i.test(brain.norm(text)) && date.getHours() >= 9;
  const e = addEventSynced({ title, at: date.getTime(), remindAt: early ? date.getTime() - 30 * 60_000 : date.getTime() });
  convo.pending = { kind: 'undo_event', id: e.id };
  renderHome();
  return say(t('r_event_saved', { when: formatWhen(date), title }), { note: t('undo_hint'), choices: undoChoices(), listen: true });
}

// ---------- Notes: "note le lo", "hisaab likho" ----------
// Dictation: every sentence becomes a line until "bas". Then the AI (or the phone) tidies the lines into points
// or a hisaab table, it is saved under Yaadein > Notes, and it can be read aloud, sent as a PDF or sent as text.

function noteLabels() {
  return {
    title: t('note_default_title'),
    date: (ms) => formatDateLong(new Date(ms)) + ' · ' + new Date(ms).toLocaleTimeString(getLang() === 'en' ? 'en-IN' : 'hi-IN', { hour: 'numeric', minute: '2-digit' }),
    gave: t('note_gave'), got: t('note_got'), who: t('note_who'), what: t('note_what'), total: t('note_total'), balance: t('note_balance'),
    theyOwe: (name, amount) => t('note_they_owe', { name, amount }),
    youOwe: (name, amount) => t('note_you_owe', { name, amount }),
    footer: t('note_footer'),
  };
}

// The note as it looks on screen: points, or a small table with totals.
function noteCard(note, live = false) {
  const card = el('div', { class: 'note-card' + (live ? ' live' : '') });
  if (!live) card.appendChild(el('div', { class: 'note-title', text: note.title || t('note_default_title') }));
  if (note.kind === 'hisaab' && note.rows.length) {
    const table = el('table', { class: 'note-table' });
    table.appendChild(el('tr', {}, [el('th', { text: t('note_who') }), el('th', { text: t('note_what') }), el('th', { class: 'num', text: t('note_gave') }), el('th', { class: 'num', text: t('note_got') })]));
    for (const r of note.rows) {
      table.appendChild(el('tr', {}, [el('td', { text: r.person || '-' }), el('td', { text: r.item || '' }),
        el('td', { class: 'num gave', text: r.gave ? notes.rupees(r.gave) : '' }), el('td', { class: 'num got', text: r.got ? notes.rupees(r.got) : '' })]));
    }
    const s = notes.totals(note);
    table.appendChild(el('tr', { class: 'total' }, [el('td', { text: t('note_total') }), el('td', { text: '' }), el('td', { class: 'num', text: notes.rupees(s.gave) }), el('td', { class: 'num', text: notes.rupees(s.got) })]));
    card.appendChild(table);
    const owed = s.people.filter((p) => p.person !== '-' && p.net);
    if (owed.length) {
      card.appendChild(el('ul', { class: 'note-points balance' }, owed.map((p) => el('li', {
        text: p.net > 0 ? t('note_they_owe', { name: p.person, amount: notes.rupees(p.net) }) : t('note_you_owe', { name: p.person, amount: notes.rupees(-p.net) }),
      }))));
    }
  }
  const points = live ? note.lines : note.points;
  if (points.length) card.appendChild(el('ul', { class: 'note-points' }, points.map((p) => el('li', { text: p }))));
  if (live && !points.length) card.appendChild(el('p', { class: 'note-empty', text: t('note_live_empty') }));
  return card;
}

async function noteCommand(text) {
  const start = notes.noteStart(text);
  if (start) { await startNote(start); return true; }
  if (!state.notes.length) return false;
  const onScreen = Boolean(convo.shownNote && Date.now() - convo.shownNote.at < 5 * 60_000 && screenNow() === 'talk');
  const share = notes.noteShare(text, { noteOnScreen: onScreen });
  if (share) {
    const note = (onScreen && getNote(convo.shownNote.id)) || notes.findNote(text, state.notes);
    await shareNoteTo(note, share.target, share);
    return true;
  }
  if (notes.noteShow(text)) { await showNote(notes.findNote(text, state.notes), { read: true }); return true; }
  return false;
}

const getNote = (id) => state.notes.find((n) => n.id === id) || null;

function startNote({ kind, first }) {
  convo.pending = null;
  convo.note = { kind, lines: first ? [first.trim()] : [], at: Date.now() };
  return say(t(kind === 'hisaab' ? 'r_hisaab_start' : 'r_note_start'), { choices: liveNoteChoices(), listen: true });
}

function liveNoteChoices() {
  const n = convo.note;
  return [
    { node: noteCard({ kind: n.kind, lines: n.lines, points: [], rows: [] }, true) },
    { label: t('note_done_btn'), primary: true, onClick: () => finishNote() },
    n.lines.length ? { label: t('note_undo_btn'), onClick: () => noteLine('__undo__') } : null,
    { label: t('note_discard_btn'), onClick: () => noteLine('__discard__') },
  ].filter(Boolean);
}

// One dictated sentence. Nothing is spoken back, so the person can keep talking; the line appears on screen.
function noteLine(text) {
  const n = convo.note;
  if (!n) return;
  convo.autoMisses = 0;
  $('heardText').textContent = '';
  if (text === '__discard__' || notes.noteDiscard(text)) { convo.note = null; return say(t('r_note_discarded')); }
  if (notes.noteEnd(text)) return finishNote();
  if (text === '__undo__' || notes.noteUndo(text)) n.lines.pop();
  else n.lines.push(text.replace(/^(aur|and|phir|fir|next|आणि|और|फिर)\s+/i, '').trim());
  $('replyText').textContent = t('r_note_live', { n: n.lines.length });
  $('replyNote').textContent = t('note_end_hint');
  setChoices(liveNoteChoices());
  setTalk('reply');
  scrollThread();
  if (handsFree() && !convo.turn) startListening({ answer: true });
}

async function finishNote() {
  const n = convo.note;
  if (!n) return;
  stopAutoListen();
  if (!n.lines.length) { convo.note = null; return say(t('r_note_empty')); }
  setChoices([]);
  setTalk('thinking');
  convo.busy = true;
  let made;
  try { made = await notes.structure(n.lines, n.kind, getLang(), config.llm && navigator.onLine); }
  finally { convo.busy = false; }
  convo.note = null;
  const note = addNote({ ...made, lines: n.lines, title: made.title || defaultNoteTitle(made) });
  renderAll();
  return showNote(note, { saved: true });
}

function defaultNoteTitle(n) {
  if (n.kind === 'hisaab') {
    const people = [...new Set(n.rows.map((r) => r.person).filter(Boolean))];
    if (people.length === 1) return t('note_hisaab_of', { name: people[0] });
    return t('note_hisaab_title');
  }
  return t('note_default_title');
}

// What Medha says when reading a note aloud.
function noteSpeech(note) {
  const parts = [note.title || t('note_default_title')];
  if (note.kind === 'hisaab') {
    for (const r of note.rows) parts.push([r.person, r.item].filter(Boolean).join(', ') + ': ' + (r.gave ? t('note_gave') + ' ' + r.gave : t('note_got') + ' ' + r.got) + ' ' + t('rupees_word'));
    const s = notes.totals(note);
    for (const p of s.people) if (p.person !== '-' && p.net) parts.push(p.net > 0 ? t('note_they_owe', { name: p.person, amount: p.net + ' ' + t('rupees_word') }) : t('note_you_owe', { name: p.person, amount: -p.net + ' ' + t('rupees_word') }));
  }
  parts.push(...note.points);
  return parts.join('. ').replace(/₹/g, '');
}

function showNote(note, { saved = false, read = false } = {}) {
  if (!note) return say(t('r_no_notes'));
  convo.shownNote = { id: note.id, at: Date.now() };
  convo.pending = { kind: 'note_share', id: note.id };
  const s = notes.totals(note);
  const line = saved
    ? (note.kind === 'hisaab' ? t('r_hisaab_saved', { n: note.rows.length, gave: notes.rupees(s.gave), got: notes.rupees(s.got) }) : t('r_note_saved', { n: note.points.length }))
    : t('r_note_here', { title: note.title || t('note_default_title') });
  const text = line + ' ' + t('r_note_share_q');
  return say(text, {
    speech: read ? noteSpeech(note) + '. ' + t('r_note_share_q') : null,
    choices: [
      { node: noteCard(note) },
      { label: t('note_wa_btn'), style: 'go', onClick: () => askNoteWho(note) },
      { label: t('note_pdf_btn'), onClick: () => sendNotePdf(note, null) },
      { label: t('note_read_btn'), onClick: () => { stopAutoListen(); speak(noteSpeech(note), { rate: state.settings.rate }); } },
      { label: t('ok'), onClick: () => { convo.pending = null; goHome(); } },
    ],
    listen: true,
  });
}

function askNoteWho(note) {
  convo.pending = { kind: 'note_share', id: note.id, asked: true };
  const known = state.people.filter((p) => p.phone).slice(0, 4);
  return say(t('r_note_who'), {
    choices: [
      ...known.map((p) => ({ label: displayName(p.name), onClick: () => shareNoteTo(note, p.name) })),
      { label: t('pick_in_whatsapp_btn'), onClick: () => shareNoteTo(note, null) },
    ],
    listen: true,
  });
}

// The answer to "kisi ko bhejna hai?": a name, yes, no, or something else entirely (handled as a new request).
async function noteShareAnswer(text, intent) {
  const note = getNote(convo.pending.id);
  if (!note) { convo.pending = null; return false; }
  if (intent === 'no') { convo.pending = null; await say(t('r_note_kept')); return true; }
  const share = notes.noteShare(text, { noteOnScreen: true });
  if (share) { await shareNoteTo(note, share.target, share); return true; }
  if (intent === 'yes' && text.split(/\s+/).length <= 3) { await askNoteWho(note); return true; }
  // Just a name: "Ankita", "Ankita ko", "beti ko".
  const name = text.replace(/[।.!?,]/g, '').replace(/\s+(ko|को|la|ला|to)$/i, '').trim();
  if (name.split(/\s+/).length <= 3 && !brain.classify(text).intent.match(/^(question|pay|call|device|today)$/)
      && (brain.findPerson(name, state.people) || convo.pending.asked || /\s(ko|को|la|ला)$/i.test(text.trim()))) {
    await shareNoteTo(note, name);
    return true;
  }
  convo.pending = null;
  return false;
}

async function shareNoteTo(note, target, { pdf = false, chosen = null } = {}) {
  convo.pending = null;
  const person = chosen || (target ? await choosePerson(target, (p) => p.phone, (p) => shareNoteTo(note, p.name, { pdf, chosen: p })) : null);
  if (person === 'asked') return;
  const name = displayName(person ? person.name : target || '');
  const phone = (person && person.phone) || null;
  const text = notes.noteText(note, noteLabels());
  const asPdf = device.isNativeApp || pdf;
  const choices = asPdf
    ? [{ label: phone ? t('note_send_pdf_to', { name }) : t('note_pdf_btn'), style: 'go', onClick: () => sendNotePdf(note, phone) },
      { label: t('note_send_text_btn'), href: whatsappLink(phone, text), onClick: () => { convo.pending = null; } }]
    : [{ label: phone ? t('note_send_text_to', { name }) : t('note_send_text_btn'), href: whatsappLink(phone, text), style: 'go', onClick: () => { convo.pending = null; } },
      { label: t('note_pdf_btn'), onClick: () => sendNotePdf(note, phone) }];
  choices.push({ label: t('cancel'), onClick: cancelPending });
  convo.pending = { kind: 'confirm', action: { type: 'run', run: () => (asPdf ? sendNotePdf(note, phone) : openLink(whatsappLink(phone, text))) } };
  const line = phone ? t('r_note_send_confirm', { name }) : target ? t('r_note_no_number', { name }) : t('r_note_pick_chat');
  return say(line, { choices, listen: true });
}

async function sendNotePdf(note, phone) {
  convo.pending = null;
  stopAutoListen();
  try {
    const how = await notes.sharePdf(note, noteLabels(), { phone, text: note.title || '' });
    if (how === 'download') return say(t('r_note_downloaded'));
  } catch {
    return say(t('r_note_pdf_failed'));
  }
}

// ---------- Kar do: calls, WhatsApp, UPI ----------

function displayName(target) {
  return String(target || '').replace(/^./, (c) => c.toUpperCase());
}

// When a number is missing: say it, type it, or pick the person from the phone's contacts (Android Chrome).
function numberChoices(name, relation, then) {
  const choices = [{ input: 'tel', placeholder: '98XXXXXXXX', onSubmit: (v) => handleText(v) }];
  if (contactPickerSupported) {
    choices.push({
      label: t('import_contacts'), onClick: async () => {
        try {
          const [c] = await pickContacts();
          if (!c) return;
          convo.pending = null;
          upsertPerson({ name: relation ? name : c.name, relation, phone: c.phone });
          renderYaadein();
          if (then === 'call') return doCall(relation ? name : c.name);
        } catch { /* cancelled */ }
      },
    });
  }
  return choices;
}

// Who "Shreya" is. Among saved people who have what is needed (a number, a UPI ID): one clear match is used;
// several equally good ones ask which, by voice or tap; none looks in the phone's contacts. Returns the person,
// 'asked' (the choice continues with then(person)), or the best saved match without a number (null if none).
async function choosePerson(target, has, then) {
  const ranked = brain.findPeople(target, state.people.filter(has));
  if (ranked.length > 1 && ranked[1].score === ranked[0].score) {
    const options = ranked.filter((r) => r.score === ranked[0].score).slice(0, 4).map((r) => r.person);
    convo.pending = { kind: 'which', options: options.map((p) => ({ type: 'pick', ref: p, subject: p.name, text: p.name, run: () => then(p) })) };
    await say(t('r_which', { options: options.map((p) => p.name).join(' / ') }), {
      choices: options.map((p) => ({ label: p.name + (p.phone ? ' · ' + p.phone.replace(/(\d{5})(\d{5})/, '$1 $2') : ''), onClick: () => { convo.pending = null; then(p); } })),
      listen: true,
    });
    return 'asked';
  }
  if (ranked.length) return ranked[0].person;
  const found = await contactFor(target, (c) => then(savePersonFacts({ name: c.name, phone: c.phone })));
  if (found) return found;
  return brain.findPerson(target, state.people);
}

// The phone's contacts, searched by the name said. One match is saved to Medha's people and returned;
// several matches ask which one ('asked'); none returns null.
async function contactFor(target, then) {
  if (!device.isNativeApp) return null;
  const query = String(target || '').replace(/\b(ji|ko|ka|ki|ke|uncle|aunty|bhaiya|bhai|didi|sahab|saab)\b/gi, '').replace(/\s+/g, ' ').trim() || target;
  const list = await device.findContacts(query);
  if (!list.length) return null;
  if (list.length === 1) return savePersonFacts({ name: list[0].name, phone: list[0].phone, relation: brain.relationOf(target) });
  const options = list.slice(0, 4);
  convo.pending = { kind: 'which', options: options.map((c) => ({ type: 'contact', ref: c, subject: c.name, text: c.name, then })) };
  await say(t('r_which', { options: options.map((c) => c.name).join(' / ') }), {
    choices: options.map((c) => ({ label: c.name + ' · ' + c.phone.replace(/(\d{5})(\d{5})/, '$1 $2'), onClick: () => { convo.pending = null; savePersonFacts({ name: c.name, phone: c.phone }); then(c); } })),
    listen: true,
  });
  return 'asked';
}

// Saving a person updates the one already known by a similar name ("Sharma uncle" is "Sharma ji"), so a corrected
// number or UPI ID replaces the old one instead of creating a second person.
function savePersonFacts(a) {
  // Only the same person is updated: "Shreya Gupta" from the contacts never overwrites "Shreya Sharma"'s number.
  const existing = a.name ? brain.findPeople(a.name, state.people).map((r) => r.person)
    .find((p) => brain.samePerson(a.name, p.name) && !(a.phone && p.phone && a.phone !== p.phone && p.name.trim().split(/\s+/).length > 1 && a.name.trim().split(/\s+/).length > 1)) : null;
  return upsertPerson({ ...a, name: existing ? existing.name : a.name });
}

async function doCall(target, spoken, chosen = null) {
  if (!target && !chosen) { convo.pending = { kind: 'need', field: 'person', action: { type: 'call' } }; return say(t('r_need_person'), { listen: true }); }
  const person = chosen || await choosePerson(target, (p) => p.phone, (p) => doCall(p.name, null, p));
  if (person === 'asked') return;
  const name = displayName(person ? person.name : target);
  if (!person || !person.phone) {
    convo.pending = { kind: 'need', field: 'phone', action: { type: 'call', name, relation: brain.relationOf(target) } };
    return say(t('r_need_phone', { name }), { listen: true, choices: numberChoices(name, brain.relationOf(target), 'call') });
  }
  convo.pending = { kind: 'confirm', action: { type: 'call', href: telLink(person.phone), phone: person.phone } };
  return say(spoken || t('r_call_confirm', { name }), {
    note: person.phone.replace(/(\d{5})(\d{5})/, '$1 $2'),
    choices: [
      { label: t('call_now_btn'), href: telLink(person.phone), style: 'go', onClick: () => { convo.pending = null; } },
      { label: t('cancel'), onClick: cancelPending },
    ],
    listen: true,
  });
}

async function doWhatsApp(target, message, spoken, chosen = null) {
  if (!target && !chosen) { convo.pending = { kind: 'need', field: 'person', action: { type: 'whatsapp', message } }; return say(t('r_need_person'), { listen: true }); }
  const person = chosen || await choosePerson(target, (p) => p.phone, (p) => doWhatsApp(p.name, message, null, p));
  if (person === 'asked') return;
  const name = displayName(person ? person.name : target);
  if (!message) { convo.pending = { kind: 'need', field: 'message', action: { type: 'whatsapp', target } }; return say(t('r_wa_need_msg', { name }), { listen: true }); }
  // Without a saved number WhatsApp opens with the text ready and lets them pick the chat.
  const href = whatsappLink(person && person.phone, message);
  convo.pending = { kind: 'confirm', action: { type: 'whatsapp', href } };
  return say(spoken || t('r_wa_confirm', { name, msg: message }), {
    choices: [
      { label: t('open_wa_btn'), href, style: 'go', onClick: () => { convo.pending = null; } },
      { label: t('cancel'), onClick: cancelPending },
    ],
    listen: true,
  });
}

function owedTo(target) {
  const keys = brain.keywords(target);
  return state.memories
    .filter((m) => m.kind === 'money' && m.direction === 'owe' && m.amount && m.person)
    .filter((m) => brain.keywords(m.person).some((k) => keys.includes(k)))
    .sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
}

// Paying a person by their mobile number: every UPI app has "pay to mobile number". Medha copies the number,
// opens the app, and says what to press. The person still checks the name and enters their PIN.
const UPI_APPS = [{ app: 'Google Pay', key: 'gpay' }, { app: 'PhonePe', key: 'phonepe' }, { app: 'Paytm', key: 'paytm' }];
async function payByNumber(name, phone, amount) {
  const copy = async () => { try { await navigator.clipboard.writeText(phone); return true; } catch { return false; } };
  const copied = await copy();
  const open = async (a) => {
    await copy();
    const r = await device.openApp(a.app);
    if (!r.opened && r.href) openLink(r.href);
  };
  // Still listening for "galat hai": a wrong number is fixed here, not by starting again.
  convo.pending = { kind: 'review', payee: { name, amount }, field: 'phone' };
  return say(t(copied ? 'r_pay_by_number' : 'r_pay_by_number_shown', { name, amount }), {
    note: phone.replace(/(\d{5})(\d{5})/, '$1 $2') + ' · ₹' + amount,
    choices: [
      ...UPI_APPS.map((a) => ({ label: t('open_btn', { app: a.app }), primary: a.key === (state.settings.upiApp || 'gpay'), onClick: () => { state.settings.upiApp = a.key; save(); open(a); } })),
      { label: t('upi_direct_btn'), onClick: () => { convo.pending = null; askUpiForDirect({ name, amount }); } },
      { label: t('wrong_number_btn'), onClick: () => { convo.pending = null; fixPayee({ name, amount }, 'phone'); } },
    ],
  });
}

// What a person said or typed as the payee: a mobile number or a UPI ID.
function parsePayee(text) {
  const s = String(text || '').trim();
  if (/^[a-z0-9._-]{2,}@[a-z]{2,}$/i.test(s)) return { upi: s.toLowerCase() };
  const upi = brain.parseUpi(s.toLowerCase());
  if (upi) return { upi };
  const phone = brain.parsePhone(s);
  return phone ? { phone } : null;
}

const DIRECT = /(direct|seedha|sidha|yahin se|yahi se|yahan se|from here|isi app|is app se|app se hi|ithunach|ithun)/i;
function askUpiForDirect(a) {
  convo.pending = { kind: 'need', field: 'payee', action: { type: 'upi', target: a.name, name: a.name, amount: a.amount } };
  return say(t('r_pay_direct', { name: a.name }), {
    choices: [
      { input: 'text', placeholder: t('upi_id_ph'), onSubmit: (v) => { const x = parsePayee(v); if (x) { convo.pending = null; usePayee(a, x); } } },
      { label: t('scan_qr_btn'), onClick: () => takePhoto({ qr: { name: a.name, amount: a.amount } }) },
    ],
    listen: true,
  });
}

const WRONG = /(galat|wrong|incorrect|sahi nahi|theek nahi|badal|badlo|change|गलत|बदल|सही नहीं|चुकीचा|ভুল|தவறு)/i;

// Asking who to pay. A mobile number comes first: it is what people know, and ten digits are heard far more
// reliably than a UPI ID. A UPI ID or a shop's QR still work.
function askPayee(a, again = false) {
  convo.pending = { kind: 'need', field: 'payee', action: { type: 'upi', target: a.name, name: a.name, amount: a.amount } };
  const given = (v) => { convo.pending = null; usePayee(a, v); };
  const choices = [
    { input: 'tel', placeholder: t('mobile_ph'), onSubmit: (v) => { const x = parsePayee(v); if (x) given(x); } },
  ];
  if (contactPickerSupported) {
    choices.push({
      label: t('pick_contact_btn'), onClick: async () => {
        try { const [c] = await pickContacts(); if (c && c.phone) given({ phone: brain.parsePhone(c.phone) || c.phone }); } catch { /* cancelled */ }
      },
    });
  }
  choices.push({ input: 'text', placeholder: t('upi_id_ph'), onSubmit: (v) => { const x = parsePayee(v); if (x) given(x); } });
  choices.push({ label: t('scan_qr_btn'), onClick: () => takePhoto({ qr: { name: a.name, amount: a.amount } }) });
  return say(t(again ? 'r_payee_again' : 'r_need_payee', { name: a.name }), { choices, listen: true });
}

// Heard, not typed: read it back before it is saved, digit by digit, because one wrong digit pays someone else.
function checkPayee(a, v) {
  const shown = v.phone ? v.phone.replace(/(\d{5})(\d{5})/, '$1 $2') : v.upi;
  const spoken = v.phone ? v.phone.split('').join(' ') : v.upi.replace('@', ' at the rate ').replace(/\./g, ' dot ');
  convo.pending = { kind: 'confirm', action: { type: 'run', run: () => usePayee(a, v), onNo: () => askPayee(a, true), payee: a } };
  return say(t('r_check_value', { value: shown }), {
    speech: t('r_check_value', { value: spoken }),
    note: a.name + (a.amount ? ' · ₹' + a.amount : ''),
    choices: [
      { label: t('yes_right_btn'), primary: true, onClick: () => { convo.pending = null; usePayee(a, v); } },
      { label: t('wrong_btn'), onClick: () => { convo.pending = null; askPayee(a, true); } },
    ],
    listen: true,
  });
}

// Save the confirmed number or UPI ID (replacing a wrong one) and carry on with the payment.
// Whichever was given last is how this person is paid from now on.
function usePayee(a, v) {
  const p = savePersonFacts({ name: a.name, ...v });
  p.payBy = v.upi ? 'upi' : 'phone';
  save();
  renderYaadein();
  return doPay(p.name, a.amount, null, 'unknown_ok');
}

// "Galat hai": forget the wrong number or UPI ID for this person and ask for the right one.
function fixPayee(a, field) {
  const p = brain.findPerson(a.name, state.people);
  if (p) { if (field === 'phone') p.phone = null; else p.upi = null; p.payBy = null; save(); renderYaadein(); }
  return askPayee({ name: p ? p.name : a.name, amount: a.amount }, true);
}

// Scanning the payee's UPI QR once is the easy way; typing a UPI ID stays as a backup.
function qrChoices({ name, amount }) {
  return [
    { label: t('scan_qr_btn'), style: 'go', onClick: () => takePhoto({ qr: { name, amount } }) },
    { input: 'text', placeholder: t('upi_id_ph'), onSubmit: (v) => handleText(v.includes('@') ? v : v + ' upi') },
  ];
}

async function doPay(target, amount, spoken, stage = 'start', chosen = null) {
  if (!target && !chosen) { convo.pending = { kind: 'need', field: 'person', action: { type: 'upi', amount } }; return say(t('r_need_person'), { listen: true }); }
  // Money never goes to a guess: two people with this name ask which one.
  const person = chosen || await choosePerson(target, (p) => p.upi || p.phone, (p) => doPay(p.name, amount, null, stage, p));
  if (person === 'asked') return;
  if (chosen) target = chosen.name;
  const owed = owedTo(target);
  const name = person ? person.name : owed ? owed.person : displayName(target);
  const value = amount || (owed && owed.amount);
  if (!value) { convo.pending = { kind: 'need', field: 'amount', action: { type: 'upi', target } }; return say(t('r_need_amount'), { listen: true }); }
  // Most people pay each other by mobile number: copy the number and open their UPI app.
  // A UPI ID is used when that is how this person was last given.
  if (person && person.phone && !(person.payBy === 'upi' && person.upi)) return payByNumber(name, person.phone, value);
  if (!person || !person.upi) return askPayee({ name, amount: value });
  const known = Boolean(owed) || state.people.some((p) => p.id === person.id && p.createdAt < Date.now() - 60_000);
  const next = (s) => () => doPay(target, value, null, s, person);
  // Scam check: a payee the elder never mentioned before gets a caution first.
  if (stage === 'start' && !known) {
    convo.pending = { kind: 'confirm', action: { type: 'pay_stage', run: next('unknown_ok') } };
    return say(t('r_upi_unknown', { name }), { choices: yesNo(confirmPending, cancelPending), listen: true });
  }
  if ((stage === 'start' || stage === 'unknown_ok') && value > 2000) {
    convo.pending = { kind: 'confirm', action: { type: 'pay_stage', run: next('big_ok') } };
    return say(t('r_upi_big', { amount: value }), { choices: yesNo(confirmPending, cancelPending), listen: true });
  }
  const href = upiLink({ vpa: person.upi, name, amount: value, note: 'Medha' });
  convo.pending = { kind: 'confirm', action: { type: 'upi', href, payee: { name, amount: value }, field: 'upi' } };
  return say(spoken && stage === 'start' ? spoken : t('r_upi_confirm', { name, amount: value }), {
    note: (isPhone ? '' : t('r_open_upi_desktop') + ' ') + person.upi,
    choices: [
      { label: t('open_upi_btn') + ' · ₹' + value, href, style: 'go', onClick: () => { convo.pending = null; } },
      { label: t('wrong_upi_btn'), onClick: () => { convo.pending = null; fixPayee({ name, amount: value }, 'upi'); } },
      { label: t('cancel'), onClick: cancelPending },
    ],
    listen: true,
  });
}

function savePerson({ name, phone, upi, relation }) {
  const p = savePersonFacts({ name: name || relation, relation, phone, upi });
  if (upi || phone) { p.payBy = upi ? 'upi' : 'phone'; save(); }
  renderYaadein();
  if (phone) return say(t('r_person_saved', { name: displayName(p.name), phone: phone.replace(/(\d{5})(\d{5})/, '$1 $2') }));
  return say(t('r_upi_saved', { name: p.name }), { note: upi });
}

// After a spoken "haan" we try to open the app. Browsers usually allow opening the dialler or a UPI app
// only from a real tap, so if nothing opened, the big button stays on screen and pulses.
function openOrAskTap(href) {
  try { openLink(href); } catch { /* blocked without a tap */ }
  setTimeout(() => {
    if (document.visibilityState === 'visible' && screenNow() === 'talk') {
      const btn = $('choices').querySelector('a.btn');
      if (btn) { btn.focus(); btn.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.05)' }, { transform: 'scale(1)' }], { duration: 600, iterations: 3 }); }
    }
  }, 1200);
}

// ---------- The phone itself: torch, alarm, timer, apps, music, maps, SMS, battery, SOS ----------

// A link shown as one big button (the web needs a tap to leave the app); the Android app opens it directly.
async function openOrButton(href, line, buttonLabel) {
  if (await device.openUrl(href)) return say(line);
  return say(line, { choices: [{ label: buttonLabel, href, style: 'go' }, { label: t('back'), onClick: goHome }] });
}

async function doDevice(a, spoken) {
  switch (a.type) {
    case 'torch': {
      const ok = await device.torch(a.on !== false);
      if (!ok) return say(t('r_torch_fail'));
      return say(spoken || t(a.on === false ? 'r_torch_off' : 'r_torch_on'), {
        choices: a.on === false ? [] : [{ label: t('torch_off_btn'), primary: true, onClick: () => doDevice({ type: 'torch', on: false }) }],
      });
    }
    case 'alarm': {
      const [hour, minute] = String(a.time || '').split(':').map(Number);
      if (!Number.isFinite(hour)) { convo.pending = { kind: 'need', field: 'when', action: { type: 'event', title: a.label || t('alarm_word') } }; return say(t('r_need_when'), { listen: true }); }
      const at = new Date();
      if (a.date) { const [y, mo, d] = a.date.split('-').map(Number); at.setFullYear(y, mo - 1, d); }
      at.setHours(hour, minute || 0, 0, 0);
      if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
      const when = formatWhen(at);
      // Same-day or next-day alarms go to the phone's Clock app when Medha runs as the Android app.
      // (The Clock app rings at the next such time, so "kal subah 6" said tonight is the same alarm.)
      if (at.getTime() - Date.now() <= 24 * 3600_000 && await device.setAlarm({ hour, minute: minute || 0, label: a.label })) return say(spoken || t('r_alarm_clock', { when }));
      const e = addEventSynced({ title: a.label || t('alarm_word'), at: at.getTime(), remindAt: at.getTime() });
      convo.pending = { kind: 'undo_event', id: e.id };
      renderHome();
      return say(spoken || t('r_alarm_set', { when }), { note: t('undo_hint'), choices: undoChoices(), listen: true });
    }
    case 'timer': {
      const minutes = Math.max(1, Math.min(600, Number(a.minutes) || 0));
      if (!a.minutes) { convo.pending = null; return say(t('r_timer_need')); }
      if (await device.setTimer({ seconds: Math.round(minutes * 60), label: a.label })) return say(spoken || t('r_timer_set', { n: minutes }));
      const at = Date.now() + minutes * 60000;
      addEvent({ title: a.label || t('timer_word'), at, remindAt: at });
      renderHome();
      return say(spoken || t('r_timer_set', { n: minutes }));
    }
    case 'open_app': {
      const r = await device.openApp(a.app);
      if (r.opened) return say(t('r_app_opened', { app: r.label }));
      if (!r.href) return say(t('r_app_unknown', { app: r.label }));
      return openOrButton(r.href, spoken || t('r_app_open', { app: r.label }), t('open_btn', { app: r.label }));
    }
    case 'play':
      return openOrButton(device.youtubeLink(a.query), spoken || t('r_play', { q: a.query || 'bhajan' }), t('open_btn', { app: 'YouTube' }));
    case 'maps':
      return openOrButton(device.mapsLink(a.query || '', a.directions), spoken || t('r_maps', { q: a.query || '' }), t('open_btn', { app: 'Maps' }));
    case 'sms': {
      const person = brain.findPerson(a.person || '', state.people);
      const href = device.smsLink(person && person.phone, a.message);
      return say(spoken || t('r_sms_confirm', { name: displayName(person ? person.name : a.person || ''), msg: a.message || '' }), {
        choices: [{ label: t('send_sms_btn'), href, style: 'go' }, { label: t('cancel'), onClick: cancelPending }],
      });
    }
    case 'battery': {
      const b = await device.battery();
      if (!b) return say(t('r_battery_unknown'));
      return say(t(b.charging ? 'r_battery_charging' : b.level <= 20 ? 'r_battery_low' : 'r_battery', { n: b.level }));
    }
    case 'share_location':
    case 'sos': return doSOS(a.type === 'sos', a.person);
    default: return say(spoken || t('r_not_understood'));
  }
}

// ---------- SOS list: the people Medha calls at once in an emergency ----------

const sosPeople = () => state.people.filter((p) => p.sos && p.phone);

function setSos(person, on) {
  person.sos = on;
  if (on) person.sosAt = Date.now();
  save();
  renderAll();
}

async function sosEdit(cmd) {
  if (cmd.op === 'list') {
    const list = sosPeople();
    return say(list.length ? t('r_sos_list', { names: list.map((p) => displayName(p.name)).join(', ') }) : t('r_sos_list_empty'));
  }
  if (!cmd.target) { convo.pending = null; return say(t('r_need_person'), { listen: true }); }
  if (cmd.op === 'remove') {
    const ranked = brain.findPeople(cmd.target, sosPeople());
    if (!ranked.length) return say(t('r_sos_not_listed', { name: displayName(cmd.target) }));
    const p = ranked[0].person;
    setSos(p, false);
    return say(t('r_sos_removed', { name: displayName(p.name) }));
  }
  // Adding: the same "which Shreya?" step as a call, and the phone's contacts when the person is not saved yet.
  const person = await choosePerson(cmd.target, (p) => p.phone, (p) => { setSos(p, true); say(t('r_sos_added', { name: displayName(p.name) })); });
  if (person === 'asked') return;
  if (!person || !person.phone) return say(t('r_sos_need_number', { name: displayName(cmd.target) }), { choices: numberChoices(displayName(cmd.target), brain.relationOf(cmd.target), 'call') });
  setSos(person, true);
  return say(t('r_sos_added', { name: displayName(person.name) }));
}

// "Emergency, Shreya ko call karo": the Shreya on the SOS list is called at once: no confirmation, no
// "which Shreya?". "Emergency" / "bachao" alone calls the first person on the list. In the Android app the call
// starts by itself; on the web the phone needs one tap on the green button. Then the screen offers the others on
// the list, sending the location, and 112.
async function emergencyCall(target) {
  const list = sosPeople().sort((a, b) => (a.sosAt || 0) - (b.sosAt || 0));
  let person = null;
  if (target) {
    const ranked = brain.findPeople(target, list);
    if (ranked.length) person = ranked[0].person;   // equal matches: the one added to the list first
    if (!person) {
      // Not on the list: one clear match among saved people is still called at once; otherwise the usual call.
      const all = brain.findPeople(target, state.people.filter((p) => p.phone));
      if (all.length === 1 || (all.length > 1 && all[0].score > all[1].score)) person = all[0].person;
      else return doCall(target, null);
    }
  } else {
    person = list[0] || null;
  }
  if (!person) return doSOS(true);
  const name = displayName(person.name);
  const others = list.filter((p) => p.id !== person.id).slice(0, 3);
  const choices = [
    { label: t('call_now_btn') + ': ' + name, href: telLink(person.phone), style: 'go' },
    ...others.map((p) => ({ label: t('call_now_btn') + ': ' + displayName(p.name), href: telLink(p.phone) })),
    { label: t('sos_share_location_btn'), onClick: () => doSOS(true, person.name) },
    { label: t('call_112_btn'), href: 'tel:112' },
  ];
  const direct = await device.directCall(person.phone);
  if (!direct) return say(t('r_sos_call_tap', { name }), { choices });
  return say(t('r_sos_calling', { name }), { choices });
}

// SOS: tell family where the elder is, with one tap, and offer the emergency number. Never sends anything by itself.
async function doSOS(urgent, who) {
  const isFamily = (p) => /beti|beta|bete|bahu|pati|patni|daughter|son|wife|husband/i.test(p.relation || p.name);
  // Only an emergency picks family by itself. Sharing where they are goes to the person named, or asks who:
  // it never goes to whoever happened to come up earlier in the conversation.
  const family = who ? brain.findPerson(who, state.people)
    : urgent ? (sosPeople()[0] || state.people.find((p) => p.phone && isFamily(p)) || state.people.find((p) => p.phone)) : null;
  await say(t(urgent ? 'r_sos_finding' : 'r_location_finding'));
  const loc = await device.location();
  const place = loc ? device.placeLink(loc) : '';
  const msg = t(urgent ? 'sos_message' : 'location_message', { name: state.name || '' }) + (place ? ' ' + place : '');
  const choices = [];
  if (!urgent && !family) {
    if (!loc) return say(t('r_location_fail'));
    const known = [...state.people.filter((p) => p.phone && isFamily(p)), ...state.people.filter((p) => p.phone && !isFamily(p))].slice(0, 3);
    for (const p of known) choices.push({ label: t('open_wa_btn') + ': ' + displayName(p.name), href: whatsappLink(p.phone, msg), style: choices.length ? null : 'go' });
    choices.push({ label: t('pick_in_whatsapp_btn'), href: whatsappLink(null, msg), style: known.length ? null : 'go' });
    return say(t('r_location_who'), { choices });
  }
  if (family && family.phone) choices.push({ label: t('open_wa_btn') + ': ' + displayName(family.name), href: whatsappLink(family.phone, msg), style: 'go' });
  else choices.push({ label: t('open_wa_btn'), href: whatsappLink(null, msg), style: 'go' });
  if (urgent && family && family.phone) choices.push({ label: t('call_now_btn') + ': ' + displayName(family.name), href: telLink(family.phone) });
  if (urgent) choices.push({ label: t('call_112_btn'), href: 'tel:112' });
  const line = loc ? t(urgent ? 'r_sos_ready' : 'r_location_ready', { name: family ? displayName(family.name) : t('family_word') }) : t('r_location_fail');
  return say(line, { choices });
}

// ---------- Pending answers ----------

function cancelPending() {
  convo.pending = null;
  return say(t('r_cancelled'));
}

async function confirmPending() {
  const p = convo.pending;
  if (!p || p.kind !== 'confirm') return;
  const a = p.action;
  convo.pending = null;
  if (a.type === 'reset') { resetAll(); renderAll(); return say(t('r_reset_done')); }
  if (a.type === 'delete') {
    if (a.what === 'memory') removeMemory(a.id);
    else if (a.what === 'event') removeEvent(a.id);
    renderAll();
    return say(t('r_deleted'));
  }
  if (a.type === 'pay_stage' || a.type === 'run') return a.run();
  if (a.type === 'call' && a.phone && await device.directCall(a.phone)) return say(t('r_calling'));
  if (a.href) {
    const keep = convo.lastChoices;
    openOrAskTap(a.href);
    return say(t('r_opening'), { choices: keep });
  }
}

async function handlePending(text, intent) {
  const p = convo.pending;
  switch (p.kind) {
    case 'undo': {
      if (intent === 'no') {
        const rest = text.replace(/^\s*(nahi|nahin|no|galat|नहीं|नही|नाही|না|இல்லை)[\s,.]*/i, '').trim();
        if (rest.split(/\s+/).length >= 2) {
          const m = updateMemory(p.id, { text: (p.subject + ' ' + rest).trim() });
          convo.pending = { kind: 'undo', id: p.id, subject: p.subject };
          renderHome();
          await say(t('r_updated', { text: m ? m.text : rest }), { choices: undoChoices(), listen: true });
          return true;
        }
        removeMemory(p.id);
        convo.pending = null;
        renderHome();
        await say(t('r_undone'));
        return true;
      }
      convo.pending = null;
      if (intent === 'yes') { goHome(); return true; }
      return false;
    }
    case 'undo_event': {
      convo.pending = null;
      if (intent === 'no') { removeEvent(p.id); renderHome(); await say(t('r_undone')); return true; }
      if (intent === 'yes') { goHome(); return true; }
      return false;
    }
    case 'review':
    case 'confirm': {
      const pay = p.kind === 'review' ? p.payee : p.action && p.action.payee;
      if (pay) {
        // During a payment: a new number or UPI ID said straight away replaces the one shown;
        // "galat hai" forgets the wrong one and asks again.
        const v = parsePayee(text);
        if (v) { convo.pending = null; await checkPayee({ name: pay.name, amount: pay.amount }, v); return true; }
        if (DIRECT.test(text)) { convo.pending = null; await askUpiForDirect(pay); return true; }
        const onNo = p.action && p.action.onNo;
        if (WRONG.test(text) || (intent === 'no' && onNo)) {
          convo.pending = null;
          if (onNo) await onNo();
          else await fixPayee(pay, p.kind === 'review' ? p.field : p.action.field);
          return true;
        }
      }
      if (p.kind === 'review') {
        if (intent === 'no') { await cancelPending(); return true; }
        if (intent === 'yes') { convo.pending = null; setTalk('reply'); return true; }
        convo.pending = null;
        return false;
      }
      if (intent === 'yes') { await confirmPending(); return true; }
      if (intent === 'no') { await cancelPending(); return true; }
      convo.pending = null;
      return false;
    }
    case 'private_save':
    case 'private_reveal': {
      if (intent === 'no') { await cancelPending(); return true; }
      convo.pending = null;
      return false;
    }
    case 'which': {
      const pick = /\b(pehli|pehla|first|1|पहली|पहला)\b/i.test(text) ? 0 : /\b(doosri|dusri|second|2|दूसरी)\b/i.test(text) ? 1
        : brain.rankMatches(text, p.options).map((r) => p.options.indexOf(r.item))[0];
      convo.pending = null;
      if (pick == null || pick < 0) return false;
      await answerItem(p.options[pick]);
      return true;
    }
    case 'need': return handleNeed(p, text);
    case 'meds': {
      // A long sentence that answers nothing is a new request, not an answer: leave the medicine questions.
      if (intent !== 'yes' && intent !== 'no' && text.split(/\s+/).length > 3) {
        const med = p.drafts[p.index];
        const answered = p.field === 'name' ? false : applyCorrection(med, text).changed;
        const other = brain.classify(text).intent;
        if (!answered && other !== 'medicine') { convo.pending = null; return false; }
      }
      await handleMedsAnswer(text, intent);
      return true;
    }
    default: convo.pending = null; return false;
  }
}

async function handleNeed(p, text) {
  const a = p.action || {};
  const words = text.split(/\s+/).length;
  if (p.field === 'when') {
    const w = brain.parseWhen(text);
    if (w.date) { convo.pending = null; await createEvent(a.title, w.date); return true; }
  }
  if (p.field === 'phone') {
    const phone = brain.parsePhone(text);
    if (phone) {
      convo.pending = null;
      upsertPerson({ name: a.name, relation: a.relation, phone });
      renderYaadein();
      await say(t('r_person_saved', { name: displayName(a.name), phone: phone.replace(/(\d{5})(\d{5})/, '$1 $2') }));
      if (a.type === 'call') await doCall(a.name);
      return true;
    }
  }
  if (p.field === 'upi' || p.field === 'payee') {
    const v = parsePayee(text);
    if (v) { convo.pending = null; await checkPayee({ name: a.name, amount: a.amount }, v); return true; }
  }
  if (p.field === 'amount') {
    const amount = brain.parseAmount(text);
    if (amount) { convo.pending = null; await doPay(a.target, amount); return true; }
  }
  if (p.field === 'person') {
    const target = brain.extractTarget(text + ' ko') || text;
    convo.pending = null;
    if (a.type === 'call') await doCall(target);
    else if (a.type === 'whatsapp') await doWhatsApp(target, a.message);
    else await doPay(target, a.amount);
    return true;
  }
  if (p.field === 'message') {
    convo.pending = null;
    await doWhatsApp(a.target, text);
    return true;
  }
  // Not an answer: a long sentence is probably a new request.
  if (words > 4) { convo.pending = null; return false; }
  if (p.field === 'payee') { await askPayee({ name: a.name, amount: a.amount }, true); return true; }
  const ask = { when: 'r_need_when', phone: 'r_need_phone', upi: 'r_need_upi', amount: 'r_need_amount' }[p.field] || 'r_not_understood';
  await say(t(ask, { name: a.name || '' }), { listen: true });
  return true;
}

// ---------- Medicines: ask what is missing, read each one back ----------

async function startMeds(drafts) {
  convo.pending = { kind: 'meds', drafts, index: 0, field: null };
  await say(drafts.length === 1 ? t('r_med_heard_one') : t('r_meds_heard', { n: drafts.length }));
  return advanceMeds();
}

// Times of day: several can be picked. Speaking "subah aur raat" does the same.
function timeChoices(med) {
  const toggles = ['morning', 'afternoon', 'evening', 'night'].map((s) => ({ label: t('slot_' + s), slot: s, pressed: med.slots.includes(s) }));
  return [
    { toggles },
    {
      label: t('done'), primary: true, onClick: () => {
        const picked = toggles.filter((x) => x.pressed).map((x) => x.slot);
        if (!picked.length) return;
        med.slots = picked;
        advanceMeds();
      },
    },
  ];
}

// Any number of days, by voice ("12 din", "dedh mahina") or typed; a few common ones as buttons.
function durationChoices(med) {
  const set = (days) => { med.duration = days ? { days, ongoing: false } : { days: null, ongoing: true }; advanceMeds(); };
  return [
    { number: true, placeholder: t('dur_number_ph'), onSubmit: (n) => set(n) },
    { label: t('dur_months', { n: 1 }), onClick: () => set(30) },
    { label: t('dur_ongoing'), onClick: () => set(null) },
  ];
}

// "BP ki do goliyan": two tablets at once, or one tablet twice a day? Only the elder knows, so ask once.
function needsSplit(med) {
  return !med.slots.length && !med.clock.length && med.dose && med.dose.amount >= 2 && med.dose.amount <= 4 && !med.splitAsked
    && !/\b(baar|times|twice|thrice)\b/.test(normalise(med.source || ''));
}

function applySplit(med, together) {
  med.splitAsked = true;
  if (together) return;
  const n = med.dose.amount;
  med.slots = n === 2 ? ['morning', 'night'] : n === 3 ? ['morning', 'afternoon', 'night'] : ['morning', 'afternoon', 'evening', 'night'];
  med.dose = { amount: 1, unit: med.dose.unit };
}

function splitChoices(med) {
  const n = med.dose.amount;
  return [
    { label: t('split_times', { n }), primary: true, onClick: () => { applySplit(med, false); advanceMeds(); } },
    { label: t('split_together'), onClick: () => { applySplit(med, true); advanceMeds(); } },
  ];
}

const confirmMedChoices = () => [
  { label: t('yes'), primary: true, onClick: () => handleMedsAnswer('haan', 'yes') },
  { label: t('change'), onClick: () => say(t('med_change_what'), { listen: true }) },
];

async function advanceMeds() {
  const p = convo.pending;
  if (!p || p.kind !== 'meds') return;
  while (p.index < p.drafts.length) {
    const med = p.drafts[p.index];
    let field = missingField(med);
    if (field === 'time' && needsSplit(med)) field = 'split';
    if (field) {
      p.field = field;
      const choices = field === 'name' ? [{ label: t('photo_add'), primary: true, onClick: () => takePhoto({ draft: true }) }]
        : field === 'split' ? splitChoices(med) : field === 'time' ? timeChoices(med) : durationChoices(med);
      const question = field === 'split' ? t('q_split', { n: med.dose.amount }) : questionFor(field, med);
      return say(question, { choices, listen: true });
    }
    p.field = null;
    return say(readBack(med, p.index), { choices: confirmMedChoices(), listen: true });
  }
  return saveMeds();
}

async function handleMedsAnswer(text, intent) {
  const p = convo.pending;
  const med = p.drafts[p.index];
  if (p.field === 'name') {
    const name = nameFromAnswer(text);
    if (!name) return say(t('q_name_again'), { listen: true });
    const updated = applyCorrection(med, text).med;
    p.drafts[p.index] = { ...updated, name, needsName: false };
    return advanceMeds();
  }
  if (p.field === 'split') {
    const n = normalise(text);
    if (/\b(saath|sath|together|ek baar|ek hi|ekdam)\b/.test(n) || /(एक साथ|एकदम|একসাথে|ஒரே)/.test(text)) {
      applySplit(med, true);
      return advanceMeds();
    }
    // They may answer with the times themselves: "subah aur raat", "din mein do baar".
    const { med: updated, changed } = applyCorrection(med, text);
    if (changed && (updated.slots.length || updated.clock.length)) {
      p.drafts[p.index] = { ...updated, dose: { amount: 1, unit: med.dose.unit }, splitAsked: true };
      return advanceMeds();
    }
    if (/\b(baar|times|alag|twice)\b/.test(n) || /(बार|वेळा|বার|முறை)/.test(text)) { applySplit(med, false); return advanceMeds(); }
    return say(t('q_split', { n: med.dose.amount }), { choices: splitChoices(med), listen: true });
  }
  if (p.field) {
    let { med: updated, changed } = applyCorrection(med, text);
    // Any number said in any language: "12", "45 நாள்".
    if (p.field === 'duration' && (!changed || !updated.duration)) {
      const days = parseInt((text.match(/\d+/) || [])[0], 10);
      if (days > 0) { updated = { ...med, duration: { days, ongoing: false } }; changed = true; }
    }
    if (!changed || missingField(updated) === p.field) {
      return say(t(p.field === 'time' ? 'q_time_again' : 'q_duration_again'), { choices: p.field === 'time' ? timeChoices(med) : durationChoices(med), listen: true });
    }
    p.drafts[p.index] = updated;
    return advanceMeds();
  }
  if (intent === 'yes') { p.index += 1; return advanceMeds(); }
  const rest = text.replace(/^\s*(nahi|nahin|no|galat|na|नहीं|नाही|না|இல்லை)[\s,.]*/i, '');
  const { med: updated, changed } = applyCorrection(med, rest);
  if (changed) {
    p.drafts[p.index] = updated;
    return say(t('med_fixed') + readBack(updated, p.index), { choices: confirmMedChoices(), listen: true });
  }
  if (intent === 'no') return say(t('med_change_what'), { listen: true });
  return say(t('med_yes_no') + readBack(med, p.index), { choices: confirmMedChoices(), listen: true });
}

async function saveMeds() {
  const drafts = convo.pending.drafts;
  addMedicines(drafts);
  convo.pending = null;
  renderAll();
  requestNotificationsQuietly();
  const next = todayDoses().find((d) => d.status === 'pending') || tomorrowDoses()[0];
  const when = next ? t('r_next_reminder', { when: formatWhen(next.due), name: next.med.name }) : '';
  // A photo of the strip or bottle is what the reminder shows, so offer it right away (one tap opens the camera).
  const saved = state.meds.slice(-drafts.length).filter((m) => !getPhoto(m.id));
  const choices = photoChoices(saved.map((m) => m.id));
  return say((drafts.length === 1 ? t('r_med_saved_one') : t('r_meds_saved', { n: drafts.length })) + when + (choices.length ? t('r_med_photo_hint') : ''), { choices });
}

// ---------- Today ----------

function todayItems() {
  const now = new Date();
  const doses = todayDoses().map((d) => ({ at: d.due, title: d.med.name, sub: [describeDose(d.med.dose), describeFood(d.med.food)].filter(Boolean).join(', '), status: d.status, kind: 'dose', medId: d.med.id }));
  const events = upcomingEvents().filter((e) => dateKey(new Date(e.at)) === dateKey(now))
    .map((e) => ({ at: new Date(e.at), title: e.title, status: e.done ? 'taken' : '', kind: 'event' }));
  return [...doses, ...events].sort((a, b) => a.at - b.at);
}

function sayToday() {
  const left = todayItems().filter((i) => !['taken', 'skipped'].includes(i.status));
  if (!left.length) {
    const nextDose = tomorrowDoses()[0];
    const nextEvent = upcomingEvents().find((e) => e.at > Date.now());
    const first = [nextDose && { at: nextDose.due, title: nextDose.med.name }, nextEvent && { at: new Date(nextEvent.at), title: nextEvent.title }]
      .filter(Boolean).sort((a, b) => a.at - b.at)[0];
    return say(first ? t('r_today_next_tomorrow', { item: formatTimeSpoken(first.at) + ', ' + first.title }) : t('r_today_none'));
  }
  return say(t('r_today', { list: joinList(left.map((i) => formatTimeSpoken(i.at) + ' ' + i.title)) }));
}

function markNearestTaken() {
  const now = Date.now();
  const candidates = todayDoses().filter((d) => ['due', 'snoozed', 'pending', 'missed'].includes(d.status) && Math.abs(d.due - now) < 3 * 3_600_000)
    .sort((a, b) => Math.abs(a.due - now) - Math.abs(b.due - now));
  if (!candidates.length) return say(t('r_nothing_due'));
  setStatus(candidates[0].key, 'taken');
  renderHome();
  return say(t('r_taken', { name: candidates[0].med.name }));
}

// ---------- Reminders ----------

function reminderSpeech(item) {
  if (item.kind === 'event') return t('r_reminder_event', { title: item.event.title });
  const m = item.dose.med;
  const lead = m.food === 'after' && item.dose.due.getHours() < 11 ? t('r_lead_after_breakfast')
    : m.food === 'after' ? t('r_lead_after_food') : m.food === 'before' ? t('r_lead_before_food') : '';
  return t('r_reminder_med', { lead, name: m.name, dose: describeDose(m.dose) });
}

async function showReminder(item) {
  if (convo.reminder) return;
  // A conversation was going on: keep where it was, so it carries on after the reminder is answered.
  if (screenNow() === 'talk' && (convo.pending || $('threadLog').children.length || $('replyText').textContent)) {
    if (convo.turn) { convo.turn.cancel(); convo.turn = null; }
    stopSpeaking();
    convo.resume = { pending: convo.pending, reply: convo.lastReply, choices: convo.lastChoices, note: $('replyNote').textContent };
  }
  convo.reminder = item;
  const isDose = item.kind === 'dose';
  $('remWhen').textContent = (isDose ? t('rem_med') : t('rem_event')) + ' · ' + formatTimeSpoken(isDose ? item.dose.due : new Date(item.event.at));
  $('remName').textContent = isDose ? item.dose.med.name : item.event.title;
  $('remDetail').textContent = isDose ? [describeDose(item.dose.med.dose), describeFood(item.dose.med.food)].filter(Boolean).join(', ') : formatWhen(new Date(item.event.at));
  const photo = isDose ? getPhoto(item.dose.med.id) : null;
  $('remPhoto').hidden = !photo;
  $('remIcon').style.display = photo ? 'none' : '';
  $('remPhotoBox').hidden = !isDose;
  if (photo) $('remPhoto').src = photo;
  $('remPrimary').textContent = isDose ? t('taken') : t('rem_ok');
  $('remSkip').hidden = !isDose;
  $('remSay').textContent = t('or_say', { x: isDose ? t('taken') : t('ok') });
  $('reminder').hidden = false;
  $('remPrimary').focus();
  if (document.hidden) notifyLocal(isDose ? t('rem_med') : t('rem_event'), reminderSpeech(item), isDose ? item.dose.key : 'e:' + item.event.id);
  if (canVibrate()) navigator.vibrate([400, 200, 400, 200, 400]);
  await speak(reminderSpeech(item), { rate: state.settings.rate });
  // Hands-free: listen for "le li" / "baad mein" right away.
  if (convo.reminder === item && !convo.turn && handsFree()) startListening({ answer: true });
}

function closeReminder() {
  $('reminder').hidden = true;
  convo.reminder = null;
  renderAll();
}

async function handleReminderReply(intent) {
  const item = convo.reminder;
  if (!item) return;
  // A tap on the reminder ends any listening it started, so a late "haan" is not taken as a new request.
  if (convo.turn) { convo.turn.cancel(); convo.turn = null; }
  if (item.kind === 'dose') {
    const name = item.dose.med.name;
    if (intent === 'taken' || intent === 'yes') { setStatus(item.dose.key, 'taken'); closeReminder(); await say(t('r_taken', { name })); return resumeConvo(); }
    if (intent === 'snooze') { setStatus(item.dose.key, 'snoozed', { snoozeUntil: Date.now() + 15 * 60_000 }); closeReminder(); await say(t('r_snoozed')); return resumeConvo(); }
    if (intent === 'skip' || intent === 'no') {
      setStatus(item.dose.key, 'skipped');
      state.alerts.push({ at: Date.now(), text: t('alert_skipped', { name, time: item.dose.time }) });
      save();
      closeReminder();
      await say(t('r_skipped'));
      return resumeConvo();
    }
    await speak(t('or_say', { x: t('taken') + ' / ' + t('later') }), { rate: state.settings.rate });
    if (convo.reminder === item && !convo.turn && handsFree()) startListening({ answer: true });
    return;
  }
  if (intent === 'snooze') { markEvent(item.event.id, { snoozeUntil: Date.now() + 15 * 60_000 }); closeReminder(); await say(t('r_snoozed')); return resumeConvo(); }
  markEvent(item.event.id, { notified: true, done: Date.now() >= item.event.at });
  closeReminder();
  return convo.resume ? resumeConvo() : goHome();
}

// Back to the conversation the reminder interrupted: the same question, the same buttons, still waiting for its answer.
async function resumeConvo() {
  const r = convo.resume;
  convo.resume = null;
  if (!r || !r.reply) return;
  convo.pending = r.pending;
  return say(t('r_resume') + ' ' + r.reply, { choices: r.choices || [], note: r.note, listen: Boolean(r.pending) });
}

// ---------- Wake word ----------
// Runs only while it is turned on, the app is on screen, and Medha is neither listening, speaking nor showing a reminder.
let wakeQuietUntil = 0;
function wakeShould() {
  return Boolean(state.setup && state.settings.wakeWord && wakeSupported && document.visibilityState === 'visible'
    && !convo.turn && !convo.busy && !convo.reminder && !convo.speaking && !convo.fpBusy
    && screenNow() !== 'onboarding' && Date.now() > wakeQuietUntil);
}
function wakeTick() {
  if (wakeShould()) {
    if (!wakeRunning()) startWake({ lang: langInfo().speech, onWake: woke, onError: wakeFailed });
  } else if (wakeRunning()) stopWake();
  const pill = $('wakePill');
  if (pill) pill.hidden = !(state.settings.wakeWord && wakeRunning());
}
function woke(rest) {
  wakeQuietUntil = Date.now() + 1500;
  chime();
  if (canVibrate()) navigator.vibrate(15);
  // "Medha, torch jalao": the command came with the name, so do it straight away.
  if (rest && rest.split(/\s+/).length >= 2) return handleText(rest, { fromVoice: true });
  return startListening();
}
function wakeFailed() {
  state.settings.wakeWord = false;
  save();
  if (screenNow() === 'settings') renderSettings();
  say(t('r_mic_denied'));
}

function tick() {
  if (sweepMissed((d) => t('alert_missed', { name: d.med.name, time: d.time }))) renderAll();
  if (convo.reminder || convo.turn || convo.busy || !state.setup) return;
  // Mid-conversation (a question waiting, or talking in the last minute and a half): the reminder waits its turn,
  // for at most five minutes, instead of cutting in.
  const idle = Date.now() - (convo.lastActive || 0);
  if (screenNow() === 'talk' && (convo.pending || idle < 90_000) && idle < 5 * 60_000) return;
  const dose = todayDoses().find((d) => d.status === 'due');
  if (dose) return showReminder({ kind: 'dose', dose });
  const event = dueEvents()[0];
  if (event) return showReminder({ kind: 'event', event });
}

// ---------- Push schedule and family sync ----------

function scheduleItems() {
  const items = [];
  const now = Date.now();
  for (const d of [...todayDoses(), ...tomorrowDoses()]) {
    if (['taken', 'skipped', 'missed'].includes(d.status) || d.due.getTime() < now - 60_000) continue;
    items.push({ id: d.key + '@' + dateKey(d.due), at: d.due.getTime(), title: t('rem_med') + ': ' + d.med.name, body: reminderSpeech({ kind: 'dose', dose: d }) });
  }
  for (const e of upcomingEvents()) {
    if (e.notified || e.remindAt < now - 60_000 || e.remindAt > now + 3 * 86_400_000) continue;
    items.push({ id: 'e:' + e.id, at: e.snoozeUntil || e.remindAt, title: t('rem_event'), body: e.title });
  }
  return items.slice(0, 60);
}

let syncTimer = null;
function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    const today = dateKey();
    const payload = {
      name: state.name,
      appLang: getLang(),
      meds: state.meds.map((m) => ({
        id: m.id, name: m.name, times: doseTimes(m), dose: describeDose(m.dose), food: describeFood(m.food),
        active: isActive(m), daysLeft: daysLeft(m), startDate: m.startDate, createdAt: m.createdAt,
      })),
      log: { [today]: state.log[today] || {} },
      alerts: state.alerts.filter((a) => dateKey(new Date(a.at)) === today),
      events: upcomingEvents().slice(0, 20).map((e) => ({ title: e.title, at: e.at })),
      tz: new Date().getTimezoneOffset(),   // the server works out "30 minutes late" in the elder's own time
    };
    try { await fetch('/api/family/' + state.familyCode, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); } catch { /* offline */ }
    if (device.nativeReminders) {
      // Said aloud by the phone's voice: Hindi script for Hindi and Hinglish, which that voice reads far better.
      const lang = ['hi', 'hinglish'].includes(getLang()) ? 'hi-IN' : langInfo().speech;
      device.scheduleNative(scheduleItems().map((it) => ({ ...it, speech: speechFor(it.body) || it.body, lang })));
    }
    else if (notificationPermission() === 'granted' && config.push) syncSchedule(state.deviceId, scheduleItems());
  }, 900);
}

async function requestNotificationsQuietly() {
  if (notificationsSupported() && notificationPermission() === 'default') {
    await enablePush(state.deviceId);
    renderSettings();
  }
}

// ---------- Photos ----------

let photoTarget = null;
function takePhoto(target) { photoTarget = target; $('photoInput').click(); }

// One button per medicine still without a photo, so after each photo the next one is a tap away.
function photoChoices(batch) {
  const left = batch.map((id) => state.meds.find((m) => m.id === id)).filter((m) => m && !getPhoto(m.id));
  if (!left.length) return [];
  return [
    ...left.map((m, i) => ({ label: t('photo_of_btn', { name: m.name }), primary: i === 0, onClick: () => takePhoto({ id: m.id, batch }) })),
    { label: t('photo_later_btn'), onClick: goHome },
  ];
}

$('photoInput').addEventListener('change', async () => {
  const file = $('photoInput').files && $('photoInput').files[0];
  $('photoInput').value = '';
  if (!file || !photoTarget) return;
  // A UPI QR photo: read the payee from it and carry on with the payment.
  if (photoTarget.qr) {
    const q = photoTarget.qr;
    photoTarget = null;
    let r = null;
    try { r = await readUpiQr(file); } catch { r = null; }
    if (!r) return say(t('r_qr_none'), { choices: qrChoices(q) });
    if (r.error) return say(t('r_qr_not_upi'), { choices: qrChoices(q) });
    const name = q.name || r.name || t('payee_word');
    const qp = savePersonFacts({ name, upi: r.vpa });
    qp.payBy = 'upi';
    save();
    convo.pending = null;
    return doPay(name, q.amount, null, 'unknown_ok');
  }
  let dataUrl;
  try { dataUrl = await shrinkImage(file); } catch { return say(t('r_not_understood')); }
  const p = convo.pending;
  if (photoTarget.draft && p && p.kind === 'meds' && p.field === 'name') {
    const med = p.drafts[p.index];
    const name = t('photo_med_name', { n: state.meds.length + p.index + 1 });
    med.name = name;
    med.needsName = false;
    setPhoto(med.id, dataUrl);
    await say(t('r_photo_named', { name }));
    return advanceMeds();
  }
  if (photoTarget.id) {
    const { id, batch } = photoTarget;
    photoTarget = null;
    setPhoto(id, dataUrl);
    renderAll();
    const next = photoChoices(batch || []);
    if (next.length) {
      const left = (batch || []).map((x) => state.meds.find((m) => m.id === x)).filter((m) => m && !getPhoto(m.id));
      return say(t('r_photo_next', { name: left[0].name }), { choices: next });
    }
    return say(t('r_photo_saved'));
  }
  photoTarget = null;
});

// ---------- Home extras: summary line, week strip, tiles, suggestions ----------

const CHECK_SVG = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const CAL_SVG = '<svg class="icon lg" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';

const clock = (d) => String(d.getHours()) + ':' + String(d.getMinutes()).padStart(2, '0');

// How a day went: every logged dose taken is "done", some taken is "part". Days without medicines count as done
// when something was told to Medha that day.
function dayState(d) {
  const key = dateKey(d);
  const log = Object.values(state.log[key] || {});
  const taken = log.filter((e) => e.status === 'taken').length;
  if (log.length) return taken === log.length ? 'done' : taken ? 'part' : '';
  if (!state.meds.length && state.memories.some((m) => dateKey(new Date(m.createdAt)) === key)) return 'done';
  return '';
}

function renderWeek() {
  const strip = $('weekStrip');
  strip.innerHTML = '';
  const today = new Date();
  const monday = new Date(today);
  monday.setHours(12, 0, 0, 0);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const names = weekdayInitials();
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const isToday = dateKey(d) === dateKey(today);
    const past = d < today && !isToday;
    const st = past || isToday ? dayState(d) : '';
    strip.appendChild(el('li', { class: [st, isToday ? 'today' : ''].filter(Boolean).join(' ') }, [
      el('span', { text: names[i] }),
      el('span', { class: 'dot', html: st === 'done' ? CHECK_SVG : st === 'part' ? CHECK_SVG : '' }),
    ]));
  }
}

function weekdayInitials() {
  const monday = new Date(2024, 0, 1);
  const fmt = new Intl.DateTimeFormat(langInfo().locale, { weekday: 'short' });
  return Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setDate(1 + i); return fmt.format(d).replace(/\.$/, '').slice(0, 3); });
}

// Today as a schedule: time, a thumbnail (the medicine's photo when there is one), what, and its status.
function renderTiles(items) {
  const box = $('todayTiles');
  box.innerHTML = '';
  for (const i of items.slice(0, 8)) {
    const done = ['taken', 'skipped'].includes(i.status);
    const photo = i.medId ? getPhoto(i.medId) : null;
    const thumb = photo
      ? el('span', { class: 'thumb' }, [el('img', { src: photo, alt: '' })])
      : el('span', { class: 'thumb ' + (i.kind === 'dose' ? 'med' : 'event'), html: i.kind === 'dose' ? ICONS.pill : CAL_SVG });
    box.appendChild(el('li', {}, [el('button', { type: 'button', class: 'sched' + (done ? ' done' : ''), onclick: () => openCalendar(i.at) }, [
      el('span', { class: 'sched-time', text: clock(i.at) }),
      thumb,
      el('span', { class: 'sched-main' }, [el('span', { class: 'sched-title', text: i.title }), i.sub ? el('span', { class: 'sched-sub', text: i.sub }) : null]),
      STATUS_KEY[i.status] ? el('span', { class: 'row-status ' + i.status, text: t(STATUS_KEY[i.status]) }) : null,
    ])]));
  }
}

function homeSummary(items) {
  const left = items.filter((i) => !['taken', 'skipped'].includes(i.status) && i.at.getTime() > Date.now() - 30 * 60_000);
  if (!items.length) return t('home_summary_empty');
  if (!left.length) return t('home_summary_done');
  return t('home_summary', { n: left.length, time: formatTimeSpoken(left[0].at), what: left[0].title });
}

// Things to say, as plain rows: tapping one runs it exactly as if it was spoken.
function renderChips() {
  const box = $('suggestChips');
  box.innerHTML = '';
  const place = state.memories.find((m) => !m.private && m.kind === 'place');
  const lines = [t('ex_4'), place ? t('chip_where', { x: place.subject }) : t('ex_1'), t('ex_2'), t('chip_music')];
  for (const line of lines) {
    box.appendChild(el('li', {}, [el('button', { type: 'button', class: 'say-item', onclick: () => handleText(line) }, [
      el('span', { class: 'say-icon', html: '<svg class="icon sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg>' }),
      el('span', { class: 'say-quote', text: line }),
      el('span', { class: 'say-go', html: '<svg class="icon sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>' }),
    ])]));
  }
}

// New events also go to the phone calendar when that setting is on (Android app).
function addEventSynced(x) { const e = addEvent(x); syncEventToCalendar(e); return e; }

// ---------- Tabs ----------

function goTab(name) {
  if (name === 'home') { goHome(); return; }
  if (name === 'calendar') { openCalendar(); return; }
  yaadeinTab = name === 'meds' ? 'meds' : 'memories';
  document.body.dataset.yaadeinTab = yaadeinTab;
  renderYaadein();
  showScreen('yaadein');
}

// ---------- Calendar ----------

const cal = { month: null, selected: null };

function openCalendar(day) {
  const d = day ? new Date(day) : new Date();
  cal.month = new Date(d.getFullYear(), d.getMonth(), 1);
  cal.selected = dateKey(d);
  renderCalendar();
  showScreen('calendar');
}

function itemsOn(d) {
  const key = dateKey(d);
  const doses = (state.meds.length ? dosesOn(new Date(key + 'T12:00:00')) : []).map((x) => ({
    kind: 'med', at: x.due, title: x.med.name, sub: describeDose(x.med.dose), status: key < dateKey() && x.status === 'pending' ? '' : x.status,
  }));
  const events = state.events.filter((e) => dateKey(new Date(e.at)) === key).map((e) => ({ kind: 'ev', at: new Date(e.at), title: e.title, event: e }));
  const told = state.memories.filter((m) => dateKey(new Date(m.createdAt)) === key).map((m) => ({
    kind: 'mem', at: new Date(m.createdAt), title: m.private ? m.subject : m.text, sub: t('told_word'), locked: m.private,
  }));
  return { doses, events, told };
}

function renderCalendar() {
  const m = cal.month;
  $('calTitle').textContent = new Intl.DateTimeFormat(langInfo().locale + '-u-nu-latn', { month: 'long', year: 'numeric' }).format(m);
  const grid = $('calGrid');
  grid.innerHTML = '';
  for (const n of weekdayInitials()) grid.appendChild(el('div', { class: 'cal-dow', text: n }));
  const first = new Date(m);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  const today = dateKey();
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    if (i >= 35 && d.getMonth() !== m.getMonth()) break;
    const key = dateKey(d);
    const { doses, events, told } = itemsOn(d);
    const dots = [];
    if (doses.length) dots.push(el('i'));
    if (events.length) dots.push(el('i', { class: 'ev' }));
    if (told.length) dots.push(el('i', { class: 'mem' }));
    const cls = ['cal-day', d.getMonth() !== m.getMonth() ? 'out' : '', key === today ? 'today' : ''].filter(Boolean).join(' ');
    grid.appendChild(el('button', {
      type: 'button', class: cls, role: 'gridcell', 'aria-selected': String(key === cal.selected),
      onclick: () => { cal.selected = key; renderCalendar(); },
    }, [el('span', { text: String(d.getDate()) }), el('span', { class: 'cal-dots' }, dots)]));
  }
  renderCalendarDay();
}

function renderCalendarDay() {
  const d = new Date(cal.selected + 'T12:00:00');
  $('calDayTitle').textContent = formatDateLong(d);
  const list = $('calDayList');
  list.innerHTML = '';
  const { doses, events, told } = itemsOn(d);
  const all = [...events, ...doses, ...told].sort((a, b) => a.at - b.at);
  if (!all.length) list.appendChild(el('li', { class: 'row-empty', text: t('cal_empty') }));
  for (const i of all) {
    const action = i.kind === 'ev' && i.at.getTime() > Date.now() ? calendarButton(i.event) : null;
    list.appendChild(el('li', { class: 'row' }, [
      el('span', { class: 'row-kind ' + i.kind }),
      el('span', { class: 'row-time', text: i.kind === 'mem' ? '' : clock(i.at) }),
      el('div', { class: 'row-main' }, [
        el('div', { class: 'row-title' }, [i.title, i.locked ? el('span', { class: 'lock-mark', html: ICONS.lock }) : null]),
        i.sub ? el('div', { class: 'row-sub', text: i.sub }) : null,
        action,
      ]),
      STATUS_KEY[i.status] ? el('span', { class: 'row-status ' + i.status, text: t(STATUS_KEY[i.status]) }) : null,
    ]));
  }
  $('calSyncNote').textContent = device.isNativeApp
    ? (state.settings.phoneCalendar ? t('cal_sync_on') : t('cal_sync_off'))
    : t('cal_sync_web');
}

// One event into Google Calendar: the phone's calendar in the Android app, a pre-filled Google Calendar page on the web.
function calendarButton(e) {
  if (e.calendarId) return el('span', { class: 'row-status taken', text: t('in_calendar') });
  if (device.isNativeApp) {
    return el('button', { type: 'button', class: 'btn cal-add', text: t('add_to_calendar'), onclick: async () => {
      const r = await device.addToPhoneCalendar({ title: e.title, start: e.at, end: e.at + 30 * 60_000, notes: 'Medha' });
      if (r && r.id) { e.calendarId = r.id; save(); renderCalendarDay(); say(t('r_cal_added')); } else say(t('r_cal_failed'));
    } });
  }
  return el('a', { class: 'btn cal-add', href: device.googleCalendarLink({ title: e.title, start: e.at, notes: 'Medha' }), target: '_blank', rel: 'noopener', text: t('add_to_calendar') });
}

// Android app with phone-calendar sync on: every new event also goes into the phone's (Google) calendar.
async function syncEventToCalendar(e) {
  if (!device.isNativeApp || !state.settings.phoneCalendar || !e || e.calendarId) return;
  const r = await device.addToPhoneCalendar({ title: e.title, start: e.at, end: e.at + 30 * 60_000, notes: 'Medha' });
  if (r && r.id) { e.calendarId = r.id; save(); }
}

// ---------- Rendering ----------

const STATUS_KEY = { taken: 'status_taken', due: 'status_due', missed: 'status_missed', skipped: 'status_skipped', snoozed: 'status_snoozed' };

function homeHint() {
  if (todayDoses().some((d) => d.status === 'due')) return t('hint_taken');
  const places = state.memories.filter((m) => !m.private && m.kind === 'place');
  const owe = state.memories.find((m) => m.kind === 'money' && m.direction === 'owe' && m.person);
  const minute = new Date().getMinutes();
  if (owe && minute % 3 === 0) return t('hint_pay', { x: owe.person });
  if (places.length && minute % 2 === 0) return t('hint_ask', { x: places[minute % places.length].subject.toLowerCase() });
  return t('speak_try', { x: t(['ex_1', 'ex_2', 'ex_3', 'ex_4'][minute % 4]) });
}

function renderHome() {
  const now = new Date();
  $('homeDate').textContent = formatDateLong(now);
  $('homeGreet').textContent = state.name ? t('greet_named', { name: state.name }) : t('greet');
  let items = todayItems();
  let label = t('today');
  if (!items.some((i) => !['taken', 'skipped'].includes(i.status)) && (state.meds.length || state.events.length) && now.getHours() >= 18) {
    const tomorrow = tomorrowDoses().map((d) => ({ at: d.due, title: d.med.name, sub: describeFood(d.med.food), status: '', kind: 'dose', medId: d.med.id }));
    const ev = upcomingEvents().filter((e) => dateKey(new Date(e.at)) === dateKey(new Date(now.getTime() + 86_400_000))).map((e) => ({ at: new Date(e.at), title: e.title, status: '', kind: 'event' }));
    if (tomorrow.length || ev.length) { items = [...tomorrow, ...ev].sort((a, b) => a.at - b.at); label = t('tomorrow'); }
  }
  $('todayLabel').textContent = label;
  $('homeSummary').textContent = homeSummary(items);
  renderWeek();
  renderTiles(items);
  renderChips();
  const list = $('todayList');
  list.innerHTML = '';
  if (!items.length) list.appendChild(el('li', { class: 'row-empty', text: t('today_empty') }));
  // Nothing saved at all (a first visit, or someone trying the live link): one tap fills a sample day.
  if (!state.meds.length && !state.events.length && !state.memories.length) {
    list.appendChild(el('li', { class: 'sample-row' }, [el('button', { class: 'btn outline', type: 'button', onclick: loadSample, text: t('sample_btn') })]));
  }
  $('homeHint').textContent = homeHint();

  // One quiet card at most: a failed unlock to report, else the evening check-in.
  const card = $('noticeCard');
  const fail = state.lockLog[state.lockLog.length - 1];
  const savedToday = state.memories.some((m) => dateKey(new Date(m.createdAt)) === dateKey());
  if (fail && !fail.seen) {
    card.hidden = false;
    card.textContent = t('lock_notice', { when: formatToldOn(fail.at) });
    card.onclick = () => { fail.seen = true; save(); renderHome(); };
  } else if (now.getHours() >= 19 && now.getHours() < 23 && !savedToday && state.lastCheckin !== dateKey()) {
    card.hidden = false;
    card.textContent = t('checkin_card');
    card.onclick = () => { state.lastCheckin = dateKey(); save(); card.hidden = true; startListening(); };
  } else card.hidden = true;
}

// A believable day to explore: two medicines, three things remembered, a visit today and a doctor's appointment.
// No phone numbers, so nothing can be sent to a real person by mistake.
function loadSample() {
  const en = getLang() === 'en';
  const at = (dayOff, h, m = 0) => { const d = new Date(); d.setDate(d.getDate() + dayOff); d.setHours(h, m, 0, 0); return d.getTime(); };
  const soon = new Date(Date.now() + 2 * 3_600_000);
  const visit = soon.getHours() >= 8 && soon.getHours() <= 21 && soon.getDate() === new Date().getDate() ? at(0, soon.getHours()) : at(1, 11);
  addMedicines([
    { name: en ? 'BP tablet' : 'BP wali goli', dose: { amount: 1, unit: 'goli' }, slots: ['morning', 'night'], food: 'after', duration: { days: null, ongoing: true } },
    { name: en ? 'Sugar tablet' : 'Sugar ki goli', dose: { amount: 1, unit: 'goli' }, slots: ['afternoon'], food: 'before', duration: { days: 30, ongoing: false } },
  ]);
  addMemory({ text: en ? 'My glasses are next to the TV' : 'Chashma TV ke paas rakha hai', subject: en ? 'Glasses' : 'Chashma', kind: 'place' });
  addMemory({ text: en ? 'I owe the milkman 600 rupees' : 'Doodhwale ko 600 rupaye dene hain', subject: en ? 'Milkman' : 'Doodhwala', kind: 'money', person: en ? 'Milkman' : 'Doodhwala', amount: 600, direction: 'owe' });
  addMemory({ text: en ? 'The electricity bill is in the blue cupboard' : 'Bijli ka bill neeli almirah mein hai', subject: en ? 'Electricity bill' : 'Bijli ka bill', kind: 'place' });
  addEvent({ title: en ? 'Electrician is coming' : 'Electrician aayega', at: visit, remindAt: visit - 30 * 60_000 });
  addEvent({ title: en ? 'Eye doctor appointment' : 'Aankh ke doctor ke paas jaana', at: at(2, 10), remindAt: at(2, 9) });
  renderAll();
  scheduleSync();
}

let yaadeinTab = 'memories';
const expandedGroups = new Set();

// One memory as a row: money as a balance, moved things with where they were before, private ones by subject only.
function memoryRow(m) {
  let titleText = m.private ? m.subject : m.text;
  if (!m.private && m.kind === 'money' && m.person && m.amount) {
    titleText = t(m.direction === 'owed' ? 'money_owed' : 'money_owe', { name: m.person, amount: m.amount });
  }
  const title = el('div', { class: 'row-title' }, [displayName(titleText)]);
  if (m.private) title.appendChild(el('span', { class: 'lock-mark', html: ICONS.lock, 'aria-label': t('private') }));
  const before = !m.private && m.history && m.history.length ? t('earlier', { text: m.history[m.history.length - 1].text }) : null;
  const sub = [m.private ? t('private') : null, formatToldOn(m.updatedAt), before].filter(Boolean).join(' · ');
  const open = () => (m.private ? revealPrivate(m) : answerMemory(m));
  return el('li', { class: 'row' }, [
    el('div', { class: 'row-main', role: 'button', tabindex: '0', onclick: open }, [title, el('div', { class: 'row-sub', text: sub })]),
    el('button', { type: 'button', class: 'row-btn', 'aria-label': t('speak'), html: ICONS.speaker, onclick: open }),
    confirmButton(t('delete'), () => { removeMemory(m.id); renderAll(); }),
  ]);
}

function renderYaadein() {
  for (const b of document.querySelectorAll('#segments button')) b.setAttribute('aria-selected', String(b.dataset.tab === yaadeinTab));
  const list = $('yaadeinList');
  list.innerHTML = '';
  $('importContacts').hidden = !(yaadeinTab === 'people' && (contactPickerSupported || device.isNativeApp));
  const empty = (key) => list.appendChild(el('li', { class: 'row-empty', text: t(key) }));

  if (yaadeinTab === 'memories') {
    if (!state.memories.length) return empty('empty_memories');
    const query = $('searchInput').value.trim();
    // Searching: best matches first, across years of memories, with synonyms ("key" finds "chaabi").
    if (query) {
      const ranked = brain.rankMatches(query, state.memories.map((m) => ({ ...m, text: m.private ? '' : m.text })));
      const lower = query.toLowerCase();
      const ids = new Set(ranked.map((r) => r.item.id));
      for (const m of state.memories) if (!ids.has(m.id) && !m.private && m.text.toLowerCase().includes(lower)) ranked.push({ item: m });
      if (!ranked.length) return empty('no_results');
      for (const r of ranked.slice(0, 30)) list.appendChild(memoryRow(getMemory(r.item.id)));
      return;
    }
    // Browsing: grouped, newest first, a few per group with "show more".
    const groups = [
      ['grp_places', (m) => !m.private && m.kind === 'place'],
      ['grp_money', (m) => !m.private && m.kind === 'money'],
      ['grp_private', (m) => m.private],
      ['grp_notes', (m) => !m.private && m.kind !== 'place' && m.kind !== 'money'],
    ];
    for (const [key, test] of groups) {
      const items = state.memories.filter(test).sort((a, b) => b.updatedAt - a.updatedAt);
      if (!items.length) continue;
      list.appendChild(el('li', { class: 'group-head', text: t(key) + ' · ' + items.length }));
      const open = expandedGroups.has(key);
      for (const m of open ? items : items.slice(0, 4)) list.appendChild(memoryRow(m));
      if (!open && items.length > 4) {
        list.appendChild(el('li', { class: 'more' }, [el('button', { type: 'button', text: t('show_more', { n: items.length - 4 }), onclick: () => { expandedGroups.add(key); renderYaadein(); } })]));
      }
    }
  } else if (yaadeinTab === 'meds') {
    if (!state.meds.length) return empty('empty_meds');
    for (const m of state.meds) {
      const photo = getPhoto(m.id);
      const left = daysLeft(m);
      list.appendChild(el('li', { class: 'row' }, [
        photo ? el('img', { class: 'row-photo', src: photo, alt: m.name }) : el('div', { class: 'row-photo', html: ICONS.pill }),
        el('div', { class: 'row-main' }, [
          el('div', { class: 'row-title', text: m.name }),
          el('div', { class: 'row-sub', text: [describeDose(m.dose), describeTimes(m), describeFood(m.food)].filter(Boolean).join(', ') }),
          el('div', { class: 'row-sub', text: left == null ? describeDuration(m.duration) : left === 0 ? t('course_done') : t('days_left', { n: left }) }),
        ]),
        el('button', { type: 'button', class: 'row-btn', 'aria-label': photo ? t('photo_change') : t('photo_add'), html: ICONS.camera, onclick: () => takePhoto({ id: m.id }) }),
        confirmButton(t('delete'), () => { removeMedicine(m.id); renderAll(); }),
      ]));
    }
  } else if (yaadeinTab === 'events') {
    const items = upcomingEvents();
    if (!items.length) return empty('empty_events');
    for (const e of items) {
      list.appendChild(el('li', { class: 'row' }, [
        el('div', { class: 'row-main' }, [el('div', { class: 'row-title', text: e.title }), el('div', { class: 'row-sub', text: formatWhen(new Date(e.at)) })]),
        confirmButton(t('delete'), () => { removeEvent(e.id); renderAll(); }),
      ]));
    }
  } else if (yaadeinTab === 'notes') {
    if (!state.notes.length) return empty('empty_notes');
    for (const n of state.notes) {
      const s = notes.totals(n);
      const what = n.kind === 'hisaab' ? t('note_rows', { n: n.rows.length }) + ' · ' + t('note_gave') + ' ' + notes.rupees(s.gave) + ' · ' + t('note_got') + ' ' + notes.rupees(s.got) : t('note_count', { n: n.points.length });
      list.appendChild(el('li', { class: 'row' }, [
        el('div', { class: 'row-main', role: 'button', tabindex: '0', onclick: () => showNote(n) }, [
          el('div', { class: 'row-title', text: n.title || t('note_default_title') }),
          el('div', { class: 'row-sub', text: formatToldOn(n.createdAt) + ' · ' + what }),
        ]),
        el('button', { type: 'button', class: 'row-btn', 'aria-label': t('note_pdf_btn'), html: ICONS.share, onclick: () => sendNotePdf(n, null) }),
        confirmButton(t('delete'), () => { removeNote(n.id); renderAll(); }),
      ]));
    }
  } else {
    if (!state.people.length) return empty('empty_people');
    const ordered = [...state.people.filter((p) => p.sos), ...state.people.filter((p) => !p.sos)];
    for (const p of ordered) {
      list.appendChild(el('li', { class: 'row' + (p.sos ? ' sos-person' : '') }, [
        el('div', { class: 'row-main' }, [
          el('div', { class: 'row-title', text: p.name }),
          el('div', { class: 'row-sub', text: [p.relation && p.relation !== p.name.toLowerCase() ? p.relation : null, p.phone, p.upi].filter(Boolean).join(' · ') }),
        ]),
        p.phone ? el('button', { type: 'button', class: 'sos-toggle' + (p.sos ? ' on' : ''), 'aria-pressed': String(Boolean(p.sos)), 'aria-label': p.sos ? t('sos_on_label') : t('sos_add_label'), title: p.sos ? t('sos_on_label') : t('sos_add_label'), text: t('sos_btn'), onclick: () => setSos(p, !p.sos) }) : null,
        p.phone ? el('a', { class: 'row-btn', href: telLink(p.phone), 'aria-label': t('call_btn'), html: ICONS.phone }) : null,
        confirmButton(t('delete'), () => { removePerson(p.id); renderAll(); }),
      ]));
    }
  }
}

async function renderSettings() {
  const link = (window.MEDHA_API || location.origin) + '/family.html?code=' + state.familyCode;
  $('familyCode').textContent = state.familyCode;
  $('familyLink').href = link;
  $('nameInput').value = state.name;
  $('rateInput').value = state.settings.rate;
  $('largeInput').checked = state.settings.large;
  $('handsFreeInput').checked = state.settings.handsFree !== false;
  $('lockAllInput').checked = Boolean(state.settings.lockAll);
  $('guardAskInput').checked = state.settings.guardAsk !== false;
  $('wakeWordRow').hidden = !wakeSupported;
  $('wakeWordInput').checked = Boolean(state.settings.wakeWord);
  $('phoneCalInput').checked = Boolean(state.settings.phoneCalendar);
  $('phoneCalRow').hidden = !device.isNativeApp;
  document.body.classList.toggle('large', state.settings.large);
  renderLangButtons($('setLangs'), (code) => { changeLang(code); });

  const supported = await lockSupported();
  $('lockStatus').textContent = state.lock ? (state.lock.prf ? t('lock_on_enc') : t('lock_on')) : supported ? '' : t('lock_unsupported');
  $('lockBtn').hidden = Boolean(state.lock) || !supported;

  const perm = notificationPermission();
  $('notifStatus').textContent = perm === 'granted' ? t('notif_on') : perm === 'denied' ? t('notif_blocked') : '';
  $('notifBtn').hidden = perm === 'granted' || perm === 'denied' || perm === 'unsupported';

  $('installCard').hidden = isInstalled() && !canInstall();
  $('installBtn').hidden = !canInstall();
  $('installDesc').textContent = isInstalled() ? t('installed') : isIOS ? t('install_ios') : t('install_desc');
  renderEngines();
}

function renderEngines() {
  const list = $('engineList');
  if (!list) return;
  list.innerHTML = '';
  const rows = [
    [useCloud(), useCloud() ? config.messages.stt : (config.stt ? 'Speech service failed this session. Using the browser speech recognition.' : config.messages.stt || 'Speech-to-text key not set. Using the browser speech recognition.')],
    [config.llm, config.messages.llm || 'LLM key not set. Using the built-in engine.'],
    [config.tts, config.messages.tts || 'Sarvam key not set. Using the phone voice.'],
    [config.push, config.messages.push || 'Push reminders unavailable.'],
    [browserSpeechSupported || micSupported, browserSpeechSupported ? 'Browser speech recognition available' : 'Browser speech recognition not available here'],
    [speechOutputSupported, speechOutputSupported ? 'Phone voice available' : 'Phone voice not available'],
    ...timings.slice(-5).reverse().map((x) => [true, 'Reply: ' + (x.stt != null ? 'hearing ' + secs(x.stt) + ' · ' : '') + 'thinking ' + secs(x.think) + ' (' + (x.model || '?') + ') · voice ' + secs(x.voice) + ' · total ' + secs(x.total) + ' [' + x.engine + ']']),
  ];
  for (const [on, text] of rows) list.appendChild(el('li', { class: on ? 'on' : '', text }));
}

function renderLangButtons(container, onPick) {
  container.innerHTML = '';
  for (const l of LANGS) {
    container.appendChild(el('button', {
      type: 'button', lang: l.code === 'hinglish' ? 'hi-Latn' : l.code, 'aria-pressed': String(getLang() === l.code),
      text: l.name, onclick: () => onPick(l.code),
    }));
  }
}

function renderAll() {
  renderHome();
  renderYaadein();
  if (screenNow() === 'settings') renderSettings();
}

// Replies follow the language the person is speaking, not only the one picked in settings.
// Evidence: the script (Devanagari, Bengali, Tamil), the language the speech service reports, and everyday words
// when Marathi or Hindi arrives in Roman letters (Android's recognizer often writes "mala mazha ... ahe").
const MR_WORDS = /\b(mala|mazha|majha|maza|mazi|majhi|ahe|aahe|aahes|ahes|tumhala|tula|kalata|kalta|karun|dya|dyaa|kay|kasa|kashi|kuthe|aaspascha|tyacha|tyachi|sanga|sangaa|pahije|hota|hoti|zala|zhala|jhala|nako|bagha|ghya)\b/g;
const HI_WORDS = /\b(hai|hain|kya|mujhe|mera|meri|karo|kijiye|batao|chahiye|kahan|nahi|haan|aap|kaise|wala|wali|ko|ki|ka)\b/g;
const EN_WORDS = /\b(the|is|are|my|me|please|what|where|when|how|to|for|and|you|can|this|that|of|with|near|open)\b/g;
function spokenLang(text, sttLang) {
  const s = String(text || '');
  if (/[ঀ-৿]/.test(s)) return 'bn';
  if (/[஀-௿]/.test(s)) return 'ta';
  if (/[ऀ-ॿ]/.test(s)) return /(आहे|मला|माझ|तुम्हाला|द्या|करा|कळत|पाहिजे|आहेत|काय)/.test(s) ? 'mr' : 'hi';
  const code = String(sttLang || '').slice(0, 2).toLowerCase();
  if (['mr', 'bn', 'ta'].includes(code)) return code;
  const low = s.toLowerCase();
  const mr = (low.match(MR_WORDS) || []).length;
  const hi = (low.match(HI_WORDS) || []).length;
  const en = (low.match(EN_WORDS) || []).length;
  if (mr >= 2 && mr > hi) return 'mr';
  if (hi >= 2 && hi > mr) return 'hinglish';
  if (en >= 3 && !mr && !hi) return 'en';
  return null;
}
function followLanguage(text, sttLang) {
  if (String(text).trim().split(/\s+/).length < 3) return;
  const heard = spokenLang(text, sttLang);
  const now = state.appLang;
  if (!heard || heard === now) return;
  const hindiFamily = (c) => c === 'hi' || c === 'hinglish';
  if (hindiFamily(heard) && hindiFamily(now)) return;   // Hindi and Hinglish are the same speaker; keep their choice
  if (heard === 'en' && now === 'hinglish') return;     // Hinglish speakers use English sentences all the time
  changeLang(heard);
}

function changeLang(code) {
  if ($('langChip')) { const info = LANGS.find((l) => l.code === code); $('langChip').textContent = info ? info.name : ''; }
  state.appLang = code;
  setLang(code);
  setSpeechAppLang(code);
  save();
  applyI18n();
  renderAll();
  renderSettings();
}

// ---------- Typing ----------

function openTyping() {
  $('typeSheet').hidden = false;
  setTimeout(() => $('typeInput').focus(), 50);
}

// ---------- Onboarding ----------

function startOnboarding() {
  showScreen('onboarding');
  const steps = ['ob-lang', 'ob-name', 'ob-perm'];
  const go = (id) => { for (const s of steps) $(s).hidden = s !== id; };
  go('ob-lang');
  renderLangButtons($('obLangs'), (code) => { changeLang(code); go('ob-name'); setTimeout(() => $('obName').focus(), 50); });
  const toPerm = () => { go('ob-perm'); };
  $('obNameNext').onclick = () => { state.name = $('obName').value.trim().slice(0, 40); save(); toPerm(); };
  $('obNameSkip').onclick = toPerm;
  $('obName').onkeydown = (e) => { if (e.key === 'Enter') $('obNameNext').click(); };
  $('obStart').onclick = async () => {
    // Ask for the microphone now, after explaining it, so the first real question is not interrupted.
    // A prompt that is ignored, or shown only as Chrome's quiet bell, never answers: wait a few seconds at most, then
    // open the app anyway; the prompt stays up and its answer still counts when it comes.
    const atMost = (promise, ms) => Promise.race([promise, new Promise((r) => setTimeout(r, ms))]);
    if (micSupported) {
      const mic = navigator.mediaDevices.getUserMedia({ audio: true })
        .then((s) => s.getTracks().forEach((tr) => tr.stop()))
        .catch(() => { /* explained later if needed */ });
      await atMost(mic, 6000);
    }
    if (notificationsSupported()) await atMost(enablePush(state.deviceId).catch(() => {}), 6000);
    state.setup = true;
    save();
    goHome();
    speak(t('r_help'), { rate: state.settings.rate });
  };
}

// ---------- Wiring ----------

function wire() {
  for (const id of ['micHome', 'micTalk', 'micYaadein']) $(id).addEventListener('click', () => startListening());
  $('micReminder').addEventListener('click', () => startListening());
  $('stopBtn').addEventListener('click', () => { if (convo.turn) convo.turn.stop(); });
  $('talkBack').addEventListener('click', () => { convo.pending = null; goHome(); });
  $('typeBtnHome').addEventListener('click', openTyping);
  $('typeSheet').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('typeInput').value.trim();
    if (!text) return;
    $('typeInput').value = '';
    $('typeSheet').hidden = true;
    handleText(text);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('typeSheet').hidden = true; });

  $('openSettings').addEventListener('click', () => { showScreen('settings'); renderSettings(); });
  // The language chip on the talk screen: if Medha switched language by mistake, one tap leads to the picker.
  $('langChip').addEventListener('click', () => { goHome(); showScreen('settings'); renderSettings(); });
  $('settingsBack').addEventListener('click', goHome);
  for (const tab of document.querySelectorAll('.tab[data-go]')) tab.addEventListener('click', () => goTab(tab.dataset.go));
  $('openCalendarLink').addEventListener('click', () => openCalendar());
  $('calPrev').addEventListener('click', () => { cal.month = new Date(cal.month.getFullYear(), cal.month.getMonth() - 1, 1); renderCalendar(); });
  $('calNext').addEventListener('click', () => { cal.month = new Date(cal.month.getFullYear(), cal.month.getMonth() + 1, 1); renderCalendar(); });
  $('yaadeinBack').addEventListener('click', goHome);
  for (const b of document.querySelectorAll('#segments button')) b.addEventListener('click', () => { yaadeinTab = b.dataset.tab; document.body.dataset.yaadeinTab = yaadeinTab; renderYaadein(); showScreen('yaadein'); });
  $('importContacts').addEventListener('click', async () => {
    // Android app: every contact with a number (asks for permission once). Browser: the contact picker.
    let list = [];
    try {
      list = device.isNativeApp ? ((await device.nativeCall('allContacts')).contacts || []) : await pickContacts();
    } catch { return say(t('r_contacts_denied')); }
    for (const c of list) upsertPerson({ name: c.name, phone: c.phone, relation: brain.relationOf(c.name) });
    renderYaadein();
    if (list.length) say(t('r_contacts_added', { n: list.length }));
  });

  $('remPrimary').addEventListener('click', () => handleReminderReply(convo.reminder && convo.reminder.kind === 'dose' ? 'taken' : 'yes'));
  $('remLater').addEventListener('click', () => handleReminderReply('snooze'));
  $('remSkip').addEventListener('click', () => handleReminderReply('skip'));

  $('copyLink').addEventListener('click', async () => {
    const link = (window.MEDHA_API || location.origin) + '/family.html?code=' + state.familyCode;
    try { await navigator.clipboard.writeText(link); $('copyLink').textContent = t('copied'); } catch { prompt('', link); }
    setTimeout(() => { $('copyLink').textContent = t('copy_link'); }, 2000);
  });
  $('nameInput').addEventListener('change', (e) => { state.name = e.target.value.trim().slice(0, 40); save(); renderHome(); });
  $('rateInput').addEventListener('change', (e) => { state.settings.rate = Number(e.target.value); save(); speak(t('ok'), { rate: state.settings.rate }); });
  $('largeInput').addEventListener('change', (e) => { state.settings.large = e.target.checked; save(); document.body.classList.toggle('large', state.settings.large); });
  $('handsFreeInput').addEventListener('change', (e) => { state.settings.handsFree = e.target.checked; convo.autoMisses = 0; save(); });
  $('lockAllInput').addEventListener('change', (e) => { state.settings.lockAll = e.target.checked; save(); });
  $('guardAskInput').addEventListener('change', (e) => { state.settings.guardAsk = e.target.checked; save(); });
  $('wakeWordInput').addEventListener('change', (e) => { state.settings.wakeWord = e.target.checked; save(); wakeTick(); });
  $('phoneCalInput').addEventListener('change', async (e) => {
    state.settings.phoneCalendar = e.target.checked;
    save();
    if (e.target.checked) for (const ev of upcomingEvents()) await syncEventToCalendar(ev);
  });
  $('searchInput').addEventListener('input', () => renderYaadein());
  $('searchMic').addEventListener('click', () => startListening({ capture: (text) => { $('searchInput').value = text; renderYaadein(); } }));
  $('lockBtn').addEventListener('click', async () => {
    try { state.lock = await setupLock(state.name); save(); speak(t('r_lock_ready')); } catch { /* cancelled */ }
    renderSettings();
  });
  $('notifBtn').addEventListener('click', async () => { await enablePush(state.deviceId); renderSettings(); scheduleSync(); });
  $('installBtn').addEventListener('click', async () => { await promptInstall(); renderSettings(); });
  onInstallChange(() => { if (screenNow() === 'settings') renderSettings(); });
  $('demoReminder').addEventListener('click', () => {
    const dose = todayDoses().find((d) => ['due', 'pending', 'snoozed'].includes(d.status)) || todayDoses()[0] || tomorrowDoses()[0];
    if (dose) return showReminder({ kind: 'dose', dose });
    const event = upcomingEvents()[0];
    if (event) return showReminder({ kind: 'event', event });
    goHome();
    say(t('empty_meds'));
  });
  let eraseArmed = false;
  $('eraseBtn').addEventListener('click', () => {
    if (!eraseArmed) { eraseArmed = true; $('eraseBtn').textContent = t('erase_confirm'); setTimeout(() => { eraseArmed = false; $('eraseBtn').textContent = t('erase_btn'); }, 4000); return; }
    eraseArmed = false;
    resetAll();
    applyI18n();
    renderAll();
    goHome();
    say(t('r_reset_done'));
  });

  onChange(scheduleSync);
  window.addEventListener('online', () => { $('banner').hidden = true; scheduleSync(); });
  window.addEventListener('offline', () => { $('banner').hidden = false; $('banner').textContent = t('offline'); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { renderAll(); tick(); } });
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'remind') tick(); });
}

async function init() {
  // Older versions kept a private memory's text next to its encrypted copy: drop the readable one.
  if (state.memories.some((m) => m.private && m.enc && m.text)) {
    for (const m of state.memories) if (m.private && m.enc) m.text = '';
    save();
  }
  setLang(state.appLang || (navigator.language && navigator.language.startsWith('en') ? 'hinglish' : 'hi'));
  applyI18n();
  wire();
  registerServiceWorker();
  try {
    const res = await fetch('/api/config');
    if (res.ok) config = await res.json();
  } catch { /* offline: built-in engine and phone voice still work */ }
  setCloudVoice(config.tts);
  setSpeechAppLang(getLang());
  warmUp();
  prefetchVoice([t('ok'), t('r_cancelled'), t('r_heard_nothing'), t('r_private_ask'), t('r_med_heard_one')], state.settings.rate);
  pruneEvents();
  if (!state.setup) startOnboarding();
  else { renderAll(); showScreen('home'); }
  if (!navigator.onLine) { $('banner').hidden = false; $('banner').textContent = t('offline'); }
  scheduleSync();
  refreshPush(state.deviceId);
  tick();
  setInterval(tick, 15_000);
  setInterval(wakeTick, 1500);
  document.addEventListener('visibilitychange', wakeTick);
  setInterval(() => { if (screenNow() === 'home') renderHome(); }, 60_000);
}

init();
