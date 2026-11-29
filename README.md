# Medha

**A voice assistant for Indian phones that remembers what you tell it, reminds you on time, and runs the phone for you, in your own language.**
Built first for older people, for whom the smartphone is hardest; it works for anyone.

*Medha* (Sanskrit, मेधा) is the mind's power to hold and recall what it has learned.

Scaler x Wispr Flow hackathon *India Runs on Voice* · Theme: **Everyday access for all**

| | |
|---|---|
| **Live web app** | https://medha-o2lh.onrender.com (works in Chrome on any phone or computer) |
| **Android app** | [Download Medha.apk](https://github.com/Ayushpani/medha/releases/latest/download/Medha.apk) (built by CI on every push) |
| **Run it yourself** | `docker compose up` (no keys needed) |
| **Engineering notes** | [docs/ENGINEERING.md](docs/ENGINEERING.md): architecture, decisions, measured accuracy and speed |

---

## At a glance

| | |
|---|---|
| **Problem** | India has about 149 million people over 60 (UNFPA India Ageing Report 2023). Most own a smartphone and use very little of it: every task needs an interface they do not know. |
| **Solution** | One voice conversation that remembers (where things are kept, money, what people said), reminds (medicines with photos, visits, bills) and acts (torch, alarms, calls, WhatsApp, UPI, Maps, YouTube, any app). |
| **Languages** | Hindi, Hinglish, English, Marathi, Bengali, Tamil, for both the screen and speech; replies follow the language being spoken. |
| **Platforms** | Web app (PWA) and a native Android app from the same code, with a native plugin for what a web page cannot do. |
| **Works offline** | An on-phone engine understands common requests in about 0.3 ms with no internet and no keys. Cloud speech, AI and voice improve it when available. |
| **Measured** | On-phone engine **94%** correct on a held-out set of 50 new sentences; live AI reply **0.98 s** median; **53** automated tests plus browser end-to-end tests on every push. |

## What makes Medha different

1. **It does things on the phone, not just talk.** Alarms in the Clock app, direct calls, opening any installed app by name, the torch, contacts, the phone's calendar (which syncs to Google Calendar), and reminders that **speak aloud on a locked phone**.
2. **It remembers everyday life, not only medicines.** "Locker ki chaabi almirah mein hai", "doodhwale ko 600 dene hain", "beta bol raha tha electrician guruvaar ko aayega". Then "chaabi kahan hai?" is answered with when it was told.
3. **It never acts on a mishearing.** A number or UPI ID heard by speech recognition is read back digit by digit before it is saved; "galat hai" replaces it inside the same conversation instead of starting over. Money always leaves through the person's own UPI app and PIN.
4. **It keeps family in the loop without watching.** A family page shows medicines and plans (never memories) and sends a **push alert when a dose is skipped or 30 minutes late**, checked by the server even if the elder's phone is off.
5. **It is honest about its limits and measures itself.** Every cloud piece has an on-phone fallback, accuracy is measured on sentences the rules were never tuned on, and the limits are written down (see [Limitations](#limitations)).

## What is built

Every line below is implemented and can be checked in the named file.

**Remember**
- [x] Save and recall in natural speech, with synonyms and transliteration ("chaabi", "chabhi", "key", "चाबी"); newer facts replace older ones and keep history — `public/js/brain.js`, `public/js/app.js`
- [x] Money owed and lent, counted across memories ("is mahine doodhwala kitne din nahi aaya?") — `public/js/brain.js`, `server/agent.js`
- [x] Private memories behind the phone's fingerprint, encrypted with AES-GCM using a key from the passkey (WebAuthn PRF); one check opens a 15-minute session — `public/js/lock.js`
- [x] PINs, OTPs, passwords and CVVs refused on the phone, never stored or sent — `public/js/brain.js` (`isSecret`)

**Remind**
- [x] Medicines understood as people say them (brand, condition, colour, "do goliyan", "subah aur raat", "dedh mahina"), read back one by one, with a photo of each strip — `public/js/parser.js`, `public/js/app.js`
- [x] Visits, bills and tasks with a day and time — `public/js/brain.js` (`parseWhen`)
- [x] Android: reminders spoken aloud twice on the alarm stream, shown over the lock screen, re-scheduled after a restart — `android/.../Reminders.java`, `SpeakService.java`, `BootReceiver.java`
- [x] Web: push reminders with the app closed — `server/push.js`, `public/sw.js`
- [x] Calendar screen; events added to the phone's calendar (Android) or Google Calendar (web) — `public/js/app.js`, `MedhaDevicePlugin.java`
- [x] A reminder that falls due mid-conversation waits; after it, the conversation resumes where it was — `public/js/app.js` (`resumeConvo`)

**Run the phone**
- [x] Torch, battery, alarms, timers, open any app by name, YouTube, Maps for "the nearest chemist", SMS, SOS with location — `public/js/device.js`, `MedhaDevicePlugin.java`
- [x] Calls: from saved people or the phone's contacts, with a spoken yes — `public/js/app.js` (`doCall`, `contactFor`)
- [x] WhatsApp messages prepared with the text filled in — `public/js/actions.js`
- [x] UPI: pay by mobile number (copied, UPI app opened), by UPI ID (app opens with payee and amount filled), or by scanning a shop's QR; scam caution for new payees and a second yes above 2,000 rupees — `public/js/app.js` (`doPay`), `public/js/qr.js`
- [x] Import people from the phone's contacts — `MedhaDevicePlugin.java` (`allContacts`)
- [x] Notes by voice: "note le lo" or "hisaab likho", speak line by line, "bas" to finish. Saved as points or as a hisaab table (who, for what, gave, got, who owes whom), read aloud, and shared on WhatsApp as a message or a PDF. In the Android app the PDF opens straight in that person's WhatsApp chat — `public/js/notes.js`, `server/notes.js`, `MedhaDevicePlugin.java` (`shareFile`)

**Talk**
- [x] Hands-free: after each question Medha listens for the answer by itself — `public/js/app.js` (`say`)
- [x] Wake word: "Medha" starts listening and "Medha, torch jalao" runs at once, while the app is open on screen — `public/js/wake.js`
- [x] The conversation stays on screen as a thread until the task is done — `public/js/app.js` (`archiveTurn`)
- [x] Replies follow the language being spoken, including Marathi written in Roman letters by Android's recogniser — `public/js/app.js` (`spokenLang`)
- [x] Six interface languages — `public/js/lang/`

**Family**
- [x] Read-only family page with medicines, today's doses and plans — `public/family.html`, `public/js/family.js`
- [x] Push alerts to family phones for skipped or late doses, in the elder's language — `server/family-alerts.js`

## Try it in two minutes

Open the [live app](https://medha-o2lh.onrender.com) in Chrome, pick a language and tap **Shuru karein**. Tap **Try with sample data** for a ready-made day, or start empty. Tap the mic and speak, or tap **Likh kar batayein** to type: typing runs the same conversation.

| Say or type | What happens |
|---|---|
| `Chashma TV ke paas hai`, then `chashma kahan hai?` | Saved, then recalled with when it was told |
| `Locker ki chaabi almirah mein rakhi hai`, then `chaabi kahan hai?` | Saved as private; the question asks for the fingerprint first |
| `BP ki ek goli subah 8 baje khane ke baad, roz` | Read back for a yes, then offers a photo of the strip |
| `Kal subah 10 baje doctor ke paas jaana hai` | A reminder tomorrow, shown on the calendar |
| `Torch jalao` · `sabse paas wala chemist batao` · `Hanuman Chalisa sunao` | Done at once on the phone |
| `Ankita ko 100 rupaye bhejne hain`, then a mobile number, then `galat hai` | Asks for the number, reads it back, and lets it be corrected in place |
| `Hisaab likho`, then `Ramesh ko 500 diye cement ke liye`, `Suresh se 200 liye`, `bas`, then `Ankita ko bhej do` | A hisaab table with totals and who owes whom, then WhatsApp opens in Ankita's chat |
| `Mera ATM pin 4321 hai` | Refused; never stored |
| `Aaj kya hai?` | Today's medicines and plans, summarised |

**Settings → Abhi ek reminder dikhayein** shows a reminder at once. Open the family link from Settings in another tab to see the family view.

## Measured results

All numbers come from scripts in this repository ([details](docs/ENGINEERING.md)).

**Accuracy of the on-phone engine** (`npm run eval`). The development set was used to improve the rules; the held-out set was written afterwards and never used to change them.

| Set | Sentences | Correct | Hinglish | Hindi | English | Marathi | Bengali | Tamil |
|---|---|---|---|---|---|---|---|---|
| **Held-out** | 50 | **94.0%** | 96% | 100% | 90% | 75% | 100% | 100% |
| Development | 83 | 100% | 100% | 100% | 100% | 100% | 100% | 100% |

**Speed on the live server** (`node scripts/bench.mjs`, free Render instance in Singapore, measured from India, 20 AI requests at about 27 a minute):

| Step | Median | Slowest 10% |
|---|---|---|
| Phone controls (on-phone engine) | 0.3 ms | — |
| Understanding (AI) | 0.98 s | 4.6 s, while waiting out a free-tier rate limit |
| Voice (Sarvam) | 0.23 s | 2.3 s |
| Speech to text, 19.5 s of audio | 1.0 s | 1.1 s |

The same benchmark found 9 of 15 AI requests failing under the free Groq limits before the fallback was made rate-limit aware; after the fix, 20 of 20 succeeded ([commit](https://github.com/Ayushpani/medha/commit/5981b88)).

**Tests** (`npm test`, `npm run coverage`, `npm run e2e`): 61 unit and server tests; line coverage 94% for the on-phone engine, 97% for the medicine parser and the family alerts, 84% for the AI client; browser end-to-end tests of the whole app with no keys. All run in CI on every push.

## Quick start

**Web app, one command, no keys**

```bash
docker compose up --build
```

Open http://localhost:3000 in Chrome. Everything works with no keys, using the on-phone engine, the browser's speech recognition and the phone's voice. Without Docker (Node 20+): `npm install && npm start`.

**Android app.** Install [Medha.apk](https://github.com/Ayushpani/medha/releases/latest/download/Medha.apk) and allow installing from this source when asked. It talks to the live server.

**Keys (optional).** Copy `.env.example` to `.env` and add any of the keys in [Configuration](#configuration).

## How it works

```
 Phone: web app or Android app (same code)                      Server: Node 20, Express
 ┌──────────────────────────────────────────────────┐           ┌─────────────────────────────────────────────┐
 │ hear     cloud speech to text, or phone's own     │   HTTPS   │ /api/transcribe  Sarvam saaras:v4 → Groq     │
 │          wake word "Medha"                        │ ────────► │ /api/agent       Groq (3 models) → Sarvam    │
 │ decide   on-phone engine first (0.3 ms):          │           │                  rate-limit aware fallback   │
 │          secrets refused, phone controls run now  │           │                  every action validated      │
 │          AI only when it adds something           │           │ /api/tts         Sarvam bulbul:v3            │
 │ act      MedhaDevice native plugin (Android)      │           │ /api/family/*    family page, missed-dose    │
 │ store    everything stays on the phone            │           │                  alerts (checked every min)  │
 │ speak    Sarvam voice, or the phone's own voice   │           │ /api/push/*      web push reminders          │
 └──────────────────────────────────────────────────┘           └─────────────────────────────────────────────┘
```

A turn: the person speaks → text and language come back → the on-phone engine handles secrets and phone controls at once → otherwise the sentence and only the relevant memories go to the AI, which returns a reply and structured actions → the server validates every action against a fixed schema, the phone checks it again and asks for a yes where it matters → the reply is spoken, and if it was a question, Medha listens for the answer.

| Step | First choice | Fallback | With no keys |
|---|---|---|---|
| Speech to text | Sarvam `saaras:v4` (Indian languages, the person's own names as key terms) | Groq `whisper-large-v3-turbo` | the phone's or browser's recogniser |
| Understanding | Groq `qwen/qwen3.8-27b`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b` | Sarvam `sarvam-105b`, OpenRouter, any OpenAI-compatible API | on-phone engine |
| Voice | Sarvam `bulbul:v3` | — | the phone's own voice |

## Privacy and safety

| Concern | How it is handled |
|---|---|
| Where data lives | Memories, people, medicines and photos are stored on the phone. The server has no memory store. |
| What the AI sees | Only the memories relevant to the question; for people, only whether a number or UPI ID exists, never the number itself. Private memories are never sent. |
| The AI's output | Treated as untrusted: unknown actions dropped, at most six, memories changed only by ids the phone sent, payments only with a well-formed UPI ID or number — `server/agent.js` (`sanitizePlan`), tested in `test/agent-sanitize.test.js` |
| Private memories | AES-GCM, key from the fingerprint check (WebAuthn PRF). Questions about the person's life wait for the fingerprint if a lock is set; a failed check is reported to the owner later. |
| Secrets | PINs, OTPs, passwords and CVVs are detected on the phone and refused. |
| Irreversible actions | Calls, messages and payments are prepared and need a spoken or tapped yes. Payments finish in the person's UPI app with their PIN. Sharing location asks who to send it to. |
| Doing only what was asked | Every AI action must come from the current sentence, never from earlier turns. |
| Family view | Medicines, today's doses, plans and alerts. Never memories or contacts. |
| API keys | On the server only, never in the browser or the APK. |
| Abuse | Per-IP rate limits on every API route; only the app's own origins may call the API. |

## The Android app

The web app is wrapped with [Capacitor](https://capacitorjs.com) and extended with a native plugin, [`MedhaDevicePlugin.java`](android/app/src/main/java/in/medha/app/MedhaDevicePlugin.java), for what a web page cannot do.

| Capability | Implementation |
|---|---|
| Reminders spoken on a locked phone | `AlarmManager.setAlarmClock` → `ReminderReceiver` → foreground `SpeakService` speaks twice on the alarm stream with a full-screen notification; `BootReceiver` restores them after a restart |
| Alarms and timers | `AlarmClock.ACTION_SET_ALARM` / `ACTION_SET_TIMER` in the Clock app |
| Direct calls | `ACTION_CALL` after a spoken yes |
| Contacts | Search by the name said; import everyone (`READ_CONTACTS`) |
| Calendar | `CalendarContract` insert into the phone's calendar, which syncs to Google Calendar |
| Open any app | Matches the spoken name against installed launcher apps |
| Speech without a server | The phone's own `SpeechRecognizer` and text-to-speech |
| Wake word | The phone's recogniser in a loop while the app is open, with its beep muted and sounds always restored |
| Torch, battery | `CameraManager`, `BatteryManager` |

The APK is built by [`.github/workflows/apk.yml`](.github/workflows/apk.yml) on every push and attached to a GitHub Release for `v*` tags. The server address comes from the repository variable `MEDHA_API_URL`.

## Web and Android compared

| | Web app | Android app |
|---|---|---|
| Memory, medicines with photos, calendar, family page | Yes | Yes |
| Reminders with the app closed | Web push | Spoken aloud, even on a locked phone |
| Alarms and timers | Medha's own reminder | The phone's Clock app |
| Calls | The dialler opens with the number | Direct call after a spoken yes |
| Open apps | Known apps through links | Any installed app, by name |
| Contacts | Contact picker where Chrome supports it | Search by name and import all |
| Speech recognition | Cloud, or Chrome's own | Cloud, or the phone's own |
| Wake word | Chrome's recogniser | The phone's recogniser, beep muted |

## Configuration

All keys are optional. Put them in `.env` (git-ignored) or the host's secret settings, never in the repository. **Settings → Technical details** shows what is connected.

| Variable | Adds | Without it |
|---|---|---|
| `SARVAM_API_KEY` | Speech to text, Indian-language voices, the Sarvam AI fallback (several keys may be comma-separated) | Browser or phone speech and voice |
| `GROQ_API_KEY`, `GROQ_MODELS` | The AI on Groq, and Groq Whisper speech to text | The next provider, or the on-phone engine |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODELS` | OpenRouter models in the fallback chain | The next provider |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Any OpenAI-compatible API, tried last | The on-phone engine |
| `WISPR_API_KEY` | Wispr Flow streaming speech to text (needs partner API access) | Not used |
| `PORT`, `DATA_DIR` | Server port and data folder | `3000`, `./data` |

## Testing

```bash
npm test             # 61 unit and server tests
npm run coverage     # the same, with line coverage
npm run eval         # accuracy of the on-phone engine, development and held-out sets
npm run e2e          # the whole app in headless Chrome, no keys (server running on :3000)
node scripts/bench.mjs [url]   # speed against a running server
```

| Test | What it proves |
|---|---|
| `test/brain.test.js`, `test/parser.test.js` | Intents, Hinglish and Devanagari, numbers said as words, phone numbers and UPI IDs from speech, dates and times, people matching, privacy and secrets |
| `test/server.test.js` | The real server with no keys: health, family sharing and validation, memories never shared, allowed origins, rate limits, alerts |
| `test/agent-sanitize.test.js` | The AI's plan as untrusted input |
| `test/notes.test.js` | Starting, ending and sharing a note in several languages, hisaab parsing without the AI, totals, and a valid PDF file |
| `test/llm-fallback.test.js` | The fallback chain under free-tier rate limits |
| `test/alerts-wake.test.js`, `test/family-alerts-send.test.js` | Missed-dose timing in the elder's time zone, one alert per dose, the wake word |
| `test/e2e/run.mjs`, `voice-run.mjs` | The whole app, typed and hands-free by voice, including the fingerprint lock with a virtual sensor |
| `test/e2e/stt-run.mjs`, `agent-run.mjs`, `stream-run.mjs` | Speech, AI and Wispr streaming against stand-in services |

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs tests with coverage, the accuracy floors, the browser tests and `docker compose up` with no keys on every push.

## Limitations

- **The wake word works only while Medha is open on screen.** Always-on listening needs a phone's dedicated low-power chip, which apps cannot use, and Android blocks background microphone use. While waiting for "Medha" in the Android app, system and media sounds are muted; they come back as soon as the app is left or Medha speaks.
- **Payments finish in the UPI app.** No app can move money without the person's PIN. A UPI ID or QR fills in the payee and amount; with only a mobile number, Medha copies it and opens the UPI app.
- **Opening another app from the web needs a tap.** Browsers do not let a spoken yes alone open the dialler, a UPI app or YouTube, so the web app shows one large button. The Android app opens them directly.
- **Free hosting.** Render's free storage is wiped on redeploy; family sharing and alert subscriptions recover at the next sync, and memories are unaffected because they live on the phone. Under sustained heavy use, the slowest AI replies take a few seconds while a free-tier limit is waited out.
- **The on-phone engine is strongest in Hindi and Hinglish.** Marathi, Bengali and Tamil are covered for common commands; the AI handles the rest.
- **Data lives on one phone.** Clearing the browser or uninstalling the app removes memories.
- **Medical scope.** Medha repeats instructions and reminds on time. It never gives medical advice and never suggests or changes a dose.

## Roadmap (not built yet)

- Encrypted backup and restore across phones
- Tablet stock tracking and refill reminders
- More languages: Telugu, Kannada, Gujarati, Malayalam, Punjabi
- WhatsApp or SMS alerts to family as well as push
- A home-screen widget and a lock-screen shortcut for one-tap talking

## Project structure

```
server.js                   HTTP server, routes, rate limits, allowed origins, keep-awake on Render
server/
  agent.js                  AI instructions and validation of every action (sanitizePlan)
  llm.js                    Provider and model fallback, rate-limit aware
  stt.js, tts.js            Speech to text chain; Sarvam voices
  sarvam.js                 Sarvam key rotation and transliteration
  push.js                   Web push reminders (self-generated VAPID keys)
  family-alerts.js          Missed-dose alerts for family phones
public/
  index.html, styles.css    The interface
  family.html               Family page
  js/app.js                 The conversation: questions, read-backs, corrections, reminders, screens
  js/brain.js               On-phone engine: intents, phone commands, dates, numbers, people, privacy, recall
  js/parser.js              Medicine instructions
  js/device.js              Phone controls: native plugin bridge and web fallbacks
  js/voice.js, js/wake.js   Listening, speaking, wake word
  js/lock.js                Fingerprint lock and encryption
  js/qr.js                  UPI QR reading
  js/store.js               On-phone storage
  js/lang/                  Six interface languages
android/                    Capacitor project and the MedhaDevice plugin (reminders, calls, contacts, calendar)
test/                       Unit, server and end-to-end tests; test/eval/ labelled sentences
scripts/                    Accuracy evaluation, benchmark, translation merge
docs/                       Engineering notes, measured results
```

## How it was built

Built during the hackathon, 27 to 30 November 2026, by Ayush Pani with an AI coding assistant (Claude Code). Speech recognition, AI and voice by Sarvam AI and Groq. Third-party code: [jsQR](https://github.com/cozmo/jsQR) (Apache-2.0) for reading QR codes, [Capacitor](https://capacitorjs.com) (MIT), [web-push](https://github.com/web-push-libs/web-push) (MPL-2.0), [Express](https://expressjs.com) (MIT). Fonts: Mukta and Noto Sans (SIL Open Font License).

## License

[MIT](LICENSE)
