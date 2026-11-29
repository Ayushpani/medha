# Medha: engineering notes

How Medha is built, why it is built that way, and how each claim can be checked. Every number below comes from a
script in this repository; run it yourself to get your own.

## 1. Architecture in one picture

```
 Phone (web app or Android app, same code)                        Server (Node 20, Express; Render or docker compose)
 ┌───────────────────────────────────────────────────────┐        ┌───────────────────────────────────────────────┐
 │ Voice in   cloud STT ──or── phone's own recogniser     │  HTTPS │ /api/transcribe  Sarvam saaras:v4 → Groq Whisper│
 │            wake word "Medha" (wake.js)                 │ ─────► │ /api/agent       Groq (3 models) → Sarvam-105b  │
 │ Understand on-phone engine (brain.js, ~0.3 ms)         │        │                  rate-limit aware fallback      │
 │            → AI only when it adds something            │        │                  plan sanitiser (untrusted AI)  │
 │ Act        phone controls via MedhaDevice plugin       │        │ /api/tts         Sarvam bulbul:v3               │
 │            (torch, alarms, calls, apps, contacts,      │        │ /api/family/*    family view + missed-dose      │
 │             calendar, spoken locked-screen reminders)  │        │                  alerts (web push, every min)   │
 │ Remember   everything stays on the phone (localStorage)│        │ /api/push/*      reminder push for the web app  │
 │            private memories AES-GCM, key from passkey  │        └───────────────────────────────────────────────┘
 │ Voice out  Sarvam voice ──or── phone's own voice       │
 └───────────────────────────────────────────────────────┘
```

Every cloud piece has an on-phone fallback, so Medha keeps working with no keys, no internet, or a provider down:

| Step | First choice | Fallback | With nothing configured |
|---|---|---|---|
| Speech to text | Sarvam `saaras:v4` | Groq Whisper | the phone's own recogniser |
| Understanding | Groq (`qwen3.8-27b`, `gpt-oss-120b`, `gpt-oss-20b`) | Sarvam `sarvam-105b` | on-phone engine (`public/js/brain.js`) |
| Voice | Sarvam `bulbul:v3` | — | the phone's own voice (Android TTS / browser) |
| Reminders | spoken alarm on Android, even locked (`SpeakService.java`) | web push | in-app reminder while open |

## 2. Design decisions

**On-phone engine first, AI second.** Phone controls ("torch jalao", "sabse paas chemist") are answered on the phone
in under a millisecond, so they never wait for the network. Secrets (PIN, OTP, CVV) are refused on the phone and never
sent anywhere. The AI is used for what rules cannot do well: free-form questions across many memories, clean titles,
and languages the rules cover thinly.

**The AI is untrusted input.** Its JSON plan passes through `sanitizePlan` (`server/agent.js`): unknown action types are
dropped, at most six actions, a memory can only be changed by an id the phone sent, payments carry only a well-formed UPI
ID or 10-digit number, text is length-bounded. Tested in `test/agent-sanitize.test.js`.

**Nothing irreversible happens without the person.** Calls, messages and payments are prepared, then confirmed by voice
or tap; money always leaves through the person's own UPI app and PIN. A UPI ID or number heard by speech recognition is
read back digit by digit before it is saved, and "galat hai" replaces it instead of cancelling.

**Do only what was asked.** The agent prompt requires every action to come from the current sentence, never from earlier
turns; sharing location asks who to send it to; a stray "haan" with no question open is ignored.

**Privacy by where the data lives.** Memories, people and photos stay in the phone's storage. The AI sees only the
memories relevant to the question and, for people, only whether a number or UPI ID exists (`hasPhone`, `hasUpi`), never
the number. Private memories are encrypted with AES-GCM and the fingerprint is asked every time one is read
(`public/js/lock.js`). Android's WebView has no WebAuthn, so in the APK the memory key is wrapped by an Android Keystore
key that opens only after a strong biometric (`BiometricPrompt`, `MedhaDevicePlugin.lockSetup`/`lockOpen`); on the web
it comes from the passkey (WebAuthn PRF). No readable copy is stored: a secret is found by hashes of its keywords
(`brain.tagWords`), and a secret said or read out is replaced in the short history the AI sees. The family page receives
medicines, today's doses and plans, never memories.

**Emergencies skip the questions.** "Emergency, Shreya ko call karo" or "bachao" is checked before anything else, even
during a note or an open question (`brain.sosCommand`). The person on the elder's SOS list is called at once in the
Android app; with nobody on the list and two equal matches, Medha asks which instead of guessing (`app.emergencyCall`).

**The phone has the last word on actions.** Only the phone can search contacts, show "which Shreya?" and set a real
Clock alarm, so when the AI answers a call, message, payment, medicine, alarm or timer with words only, the phone carries
the command out itself (`app.aiMissed`), and the name used is the one actually said, never a fuller name the AI took
from earlier turns.

**Free tiers, used carefully.** Groq's free tier allows about 8,000 tokens a minute per model and one request is about
3,000. `server/llm.js` reads the provider's own retry hint, waits out short limits, and waits for the first free model
rather than failing (section 4). The Render free server keeps itself awake by calling its own public address every
10 minutes (`server.js`), because GitHub's scheduled workflows are best-effort.

**Notes: dictate first, tidy once.** While a note is dictated, every sentence is stored as a raw line on the phone and
nothing is spoken back, so the person can keep talking. On "bas", one AI call (`server/notes.js`) turns the lines into
points or a hisaab table; `cleanNote` keeps only that shape and rejects negative or non-numeric amounts. If the AI is
off or slow, `localNote` in `public/js/notes.js` builds the same table on the phone ("Ramesh ne 300 diye" flips the
direction because of "ne"). The PDF is drawn on a canvas, so Devanagari, Bengali and Tamil shape with the phone's own
fonts, and written as JPEG pages into a minimal PDF with a correct cross-reference table (tested byte by byte in
`test/notes.test.js`). In the Android app, `shareFile` hands the file to WhatsApp through a `FileProvider` with the
contact's chat preselected, and falls back to the share sheet.

## 3. Accuracy of the on-phone engine

`npm run eval` scores `classify()` on labelled sentences (`test/eval/`). The development set was used to improve the
rules; the **held-out set was written afterwards and is never used to change them**, so it is the honest number.

| Set | Sentences | Correct | Hinglish | Hindi | English | Marathi | Bengali | Tamil |
|---|---|---|---|---|---|---|---|---|
| Held-out | 50 | **94.0%** | 96% | 100% | 90% | 75% | 100% | 100% |
| Development | 83 | 100% | 100% | 100% | 100% | 100% | 100% | 100% |

About 0.3 ms per sentence. Misses are listed by the script and in `docs/eval-results.json`; with the AI reachable they
are understood by the AI instead. CI fails if accuracy drops below `test/eval/floor.json`.

## 4. Speed, measured on the live server

`node scripts/bench.mjs` against https://medha-o2lh.onrender.com (free Render instance, Singapore), from India,
29 Nov 2026, 20 AI requests at about 27 a minute (heavier than one person speaking):

| Step | Median | Slowest 10% |
|---|---|---|
| Network round trip | 78 ms | 249 ms |
| On-phone engine | 0.3 ms | — |
| Understanding (AI) | 983 ms | 4.6 s (when waiting out a rate limit) |
| Voice (Sarvam TTS) | 228 ms | 2.3 s |
| Speech to text, 19.5 s of audio | 1.0 s | 1.1 s |

Before the rate-limit fix the same benchmark had 9 of 15 AI requests failing; after it, 20 of 20 succeeded.
Raw numbers: `docs/benchmarks.json`.

## 5. Tests

| What | How | Count |
|---|---|---|
| Unit and server tests | `npm test` (Node's built-in runner) | 69 |
| Coverage | `npm run coverage` | `brain.js` 94% lines, `parser.js` 97%, `family-alerts.js` 97%, `llm.js` 84% |
| Engine accuracy | `npm run eval -- --strict` | 133 labelled sentences, 6 languages |
| Browser end to end, no keys | `npm run e2e` (headless Chrome) | onboarding, memories, medicines, payments, calls, WhatsApp, reminders, fingerprint lock, voice flow |
| Android app paths, no device | `node test/e2e/android-run.mjs` (stand-in native bridge, 304 contacts, two people named Shreya) | calls, WhatsApp, payments and "which Shreya?", contact search, native fingerprint lock, SOS list and emergency calls, torch, alarm, timer, medicine, hisaab PDF to WhatsApp |
| Other e2e with stand-ins | `test/e2e/` (Wispr streaming, STT chain, AI fallback) | see `test/e2e/README.md` |

What the server tests cover (`test/server.test.js`): health and config with no keys, the app and family page served,
family sharing validation, that memories are never shared, family alert subscriptions refused when insecure, which
origins get CORS headers (browsers only; not authentication), a clean 404, and rate limiting, including one shared budget per address for all family codes so codes cannot be guessed quickly. The AI fallback under rate limits is tested with a stand-in
provider (`test/llm-fallback.test.js`).

CI (`.github/workflows/ci.yml`) runs on every push: tests with coverage, the accuracy floors, the browser end-to-end
tests, and `docker compose up` with no keys. A second workflow builds the Android APK.

## 6. Limits, stated plainly

- **Wake word works only while Medha is open on screen.** Always-on listening needs the phone's dedicated low-power chip,
  which apps cannot use, and Android blocks background microphone use. While waiting for "Medha" in the Android app,
  system and media sounds are muted (restored as soon as the app is left or Medha speaks).
- **UPI payments finish in the person's UPI app with their PIN.** No app can move money without it.
- **Free Render storage is wiped on redeploy.** Family sharing and alert subscriptions are re-sent by the phones, so they
  recover after the next sync; memories are unaffected because they live on the phone.
- **Free AI tiers have limits.** Under sustained heavy use the slowest replies take a few seconds while a limit is
  waited out; with every provider down, the on-phone engine answers.
- **On-phone engine is strongest in Hindi and Hinglish.** Marathi, Bengali and Tamil are covered for common commands;
  the AI handles the rest.
- **Data lives on one phone.** Clearing the browser or uninstalling loses memories. Encrypted backup is future work.
