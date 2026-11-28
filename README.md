# Medha

Medha is a voice assistant for Indian phones. You tell it things in your own language, and it remembers them, reminds you at the right time, and runs the phone for you: alarms, torch, apps, music, maps, calls, WhatsApp and UPI payments. It is built first for older people, for whom the smartphone is the hardest, and it works for anyone.

*Medha* (Sanskrit, मेधा) means the power to hold things in memory.

Built for the Scaler x Wispr Flow hackathon *India Runs on Voice*, theme **Everyday access for all**.

**Live:** https://medha-o2lh.onrender.com (free hosting; the first request after a long idle period can take up to a minute).

---

## Contents

1. [The problem](#the-problem)
2. [What Medha does](#what-medha-does)
3. [Quick start](#quick-start)
4. [A five-minute walkthrough](#a-five-minute-walkthrough)
5. [Design decisions](#design-decisions)
6. [Privacy and security](#privacy-and-security)
7. [Architecture](#architecture)
8. [Speech, language model and voice](#speech-language-model-and-voice)
9. [The Android app](#the-android-app)
10. [Web and Android compared](#web-and-android-compared)
11. [Configuration](#configuration)
12. [Testing](#testing)
13. [Deployment](#deployment)
14. [Limitations](#limitations)
15. [Project structure](#project-structure)
16. [License](#license)

---

## The problem

India has about 149 million people over 60. Most of them own a smartphone and use very little of it. In a HelpAge India study, 66% of older people found digital tools too confusing and 51% avoided them for fear of pressing the wrong thing. The everyday cost is concrete:

- Where the locker key, the passport or the electricity bill was kept is forgotten, and the whole house searches.
- Medicines are missed or doubled, because the schedule lives in someone's head.
- Turning on the torch at night, setting an alarm, playing a bhajan or calling a son means asking someone else.
- Paying the milkman over UPI means finding the app, the contact and the amount, under pressure.

Each of these needs an interface the person does not know. Medha removes the interface. The only skill it needs is one everyone has: talking.

## What Medha does

Medha is one conversation, not a set of features. The same voice handles three kinds of request.

| | The person says | Medha does |
|---|---|---|
| **Remember** | "Chashma TV ke paas hai" *(the glasses are near the TV)* | Saves it and reads it back. Days later, "chashma kahan hai?" gets "Aapne aaj bataya tha: chashma TV ke paas hai". |
| | "Locker ki chaabi almirah mein hai" | Saves it locked behind the phone's fingerprint, because it opens something valuable. |
| | "Is mahine doodhwala kitne din nahi aaya?" | Counts across separate memories: "3 din: 4, 11 aur 19 ko". |
| **Remind** | "BP wali goli roz subah nashte ke baad, ek mahine tak" | Reads the medicine back for a yes, asks only for what is missing, takes a photo of the strip, and reminds every morning with that photo on screen. |
| | "Electrician guruvaar ko 11 baje aayega" | A reminder on Thursday before 11. |
| **Run the phone** | "Torch jalao" | Turns on the torch instantly, without waiting for the network. |
| | "Kal subah 5:30 baje uthana hai" | Sets an alarm in the phone's Clock app (Android app) or rings itself (web). |
| | "Hanuman Chalisa sunao" | Opens it on YouTube. |
| | "Sabse paas wala chemist" | Opens directions in Maps. |
| | "Sharma ji ko paise bhej do" | Knows Sharma ji is owed 500 rupees and has a UPI ID, so the UPI app opens with both filled in. The person enters the PIN. |
| | "Main gir gayi hoon" *(I have fallen)* | Finds the location and prepares a WhatsApp message and a call to family, with a 112 button. |

Memory is what makes the phone actions work. "Sharma ji", "beti", "BP wali goli" and "doodhwala" resolve to the right number, UPI ID, medicine or record because Medha has been told about them before.

## Quick start

### Web app, one command, no keys

```bash
docker compose up --build
```

Open `http://localhost:3000` in Chrome. Everything in the walkthrough below works with no API keys, using the built-in on-device engine and the browser's own speech recognition and voice. Keys add better speech, Indian-language voices and the language model; see [Configuration](#configuration).

Without Docker (Node 20 or later):

```bash
npm install
npm start
```

### Android app

Every push to `main` builds an installable APK with GitHub Actions (workflow **Android APK**). Download `Medha.apk` from the run's artifacts, or from a GitHub Release for tagged versions, and install it on an Android phone (allow installing from this source when asked). See [The Android app](#the-android-app).

## A five-minute walkthrough

1. Choose the app's language, enter a name, and tap **Shuru karein**.
2. Tap the large button and speak, or tap **Likh kar batayein** to type. Typing runs exactly the same conversation.
3. Try these, in order. Each is shown in Hinglish with its meaning.

| Say or type | What to look for |
|---|---|
| `Chashma TV ke paas hai`, then `chashma kahan hai?` | Saved, read back, and recalled with when it was told. |
| `Chashma ab bedroom mein hai` | The new place replaces the old one, which is kept as history. |
| `Locker ki chaabi almirah mein rakhi hai`, then `chaabi kahan hai?` | Saved locked. The question asks for the fingerprint first, then answers. |
| `BP ki do goliyan leni hai` | Medha asks whether that is two together or two times a day, then the times and the number of days, all by voice. After saving it offers to take the strip's photo. |
| `Beta bol raha tha electrician guruvaar ko aayega` | A reminder on Thursday. |
| `Torch jalao`, `battery kitni hai`, `10 minute ka timer lagao` | Phone controls, answered at once. |
| `Subah 6 baje ka alarm lagao` | An alarm (Clock app on Android, Medha's own reminder on the web). |
| `Sharma ji ke 500 dene hain`, `Sharma ji ki UPI ID sharma@okaxis hai`, `Sharma ji ko paise bhej do` | The UPI app opens with payee and amount filled in. |
| `Beti ka number 9876543210 hai`, `beti ko phone lagao` | The number is stored from speech, including numbers said as words ("nau aath saat..."). The call asks for a yes first. |
| `Mera ATM pin 4321 hai` | Refused. Never stored, never sent anywhere. |
| `Aaj kya hai?` | Today's medicines, visits and tasks, summarised. |

4. **Settings → Abhi ek reminder dikhayein** shows a full-screen reminder without waiting.
5. Open the family link from Settings in another tab. It shows medicine status, upcoming visits and alerts, never memories.

## Design decisions

**One button, then a conversation.** A single tap starts listening and it stops by itself when the person stops speaking. After every question Medha asks ("Sahi hai?", "Kitne din?"), it listens for the answer without another tap. Buttons appear under each question only as a backup. Two silent answers in a row end the listening, so it never keeps a microphone open to an empty room.

**Never guess.** Every save is read back with "Theek hai / Nahi, badalna hai". "Nahi, drawer mein" corrects only the place. A medicine without a name, time or duration gets exactly one question. When two saved people match a name equally, Medha asks which one instead of calling the wrong person.

**The person makes the final press.** Calls, messages and payments are prepared, never sent. A payment to someone never mentioned before gets a spoken caution, and amounts above 2,000 rupees need a second yes.

**The app's language and the spoken language are separate.** The screen can be in हिन्दी, Hinglish, English, मराठी, বাংলা or தமிழ். What the person speaks is detected on every sentence, in any of these or a mix.

**Fast where speed matters.** Torch, battery, SOS and location sharing are recognised on the phone and executed immediately. Requests that need understanding (times, names, summaries) go to the language model, with the on-device engine as the fallback.

**Memory that scales.** Questions are matched with synonyms and transliteration ("chaabi", "chabhi", "key", "चाबी" are the same thing), only the relevant memories are sent to the model, and newer facts win over older ones. The memories screen opens with search and groups, not a long list.

**Medicines are first-class.** Instructions are understood the way people say them: brand names, condition names ("thyroid wali"), colours ("laal wali goli"), "do goliyan", "subah aur raat", "dedh mahina". Each medicine can carry a photo of its strip or bottle, which is what the reminder shows. Medha repeats instructions; it never suggests or changes a dose.

## Privacy and security

| Concern | How it is handled |
|---|---|
| Where data lives | Memories, people, medicines and events are stored on the phone. The server keeps no memory store. |
| Sensitive memories | Decided in three layers. (1) On the phone, by category: anything that opens something (keys, lockers), holds value (cash, jewellery) or proves identity (documents, cards, bank details). (2) When a language model is configured, it can also mark a memory private. (3) The person decides: "yeh raaz hai" or "isko raaz bana do" locks anything, and Settings can lock every memory. |
| Unlocking | The phone's own fingerprint or face check (WebAuthn platform authenticator). One check opens a session of 15 minutes; questions and locked memories are then answered without asking again. The session ends after 15 idle minutes or 5 minutes away from the app. |
| Someone else holding the phone | With a lock set, questions about the person's life ("kal ka plan kya hai?") wait for the fingerprint. A failed check answers "Mujhe yaad nahi" and is recorded, and the owner is told later that someone asked. Saving and phone controls never ask. |
| Encryption | Locked memories are encrypted with AES-GCM using a key derived from the fingerprint check (WebAuthn PRF) where the device supports it. |
| What reaches AI services | Memories caught by the on-device rules never leave the phone, and questions about them are answered on the phone. For other questions, only the memories relevant to that question are sent, and the model returns structured actions that the phone validates before doing anything. |
| Secrets | PINs, OTPs, passwords and CVVs are detected on the phone and refused. They are never stored or sent. |
| API keys | Keys stay on the server and never reach the browser or the APK. |
| Family view | Shares medicine status, upcoming events and missed-dose alerts. Never memories or contacts. |
| Abuse | Per-IP rate limits on every API route. |

## Architecture

```
                         ┌────────────────────────── Phone (web app or Android app) ──────────────────────────┐
   speech ──> mic ──>    │  on-device engine (brain.js)                                                       │
                         │    secret? refuse.   private? save / answer locally behind the fingerprint.        │
                         │    torch, battery, SOS, location? do it now.                                       │
                         │                                                                                    │
                         │  store (memories, people, medicines + photos, events)   device layer (device.js)  │
                         └──────────────┬───────────────────────────────────────────────────┬─────────────────┘
                                        │ audio / text + relevant context                    │ native plugin
                                        v                                                    v
   ┌──────────────────────────── Medha server (Node, Express) ───────────────┐   ┌──── Android (Capacitor) ────┐
   │ /api/transcribe   Sarvam saaras:v4  ->  Groq Whisper                    │   │ Clock-app alarms and timers │
   │ /api/agent        Groq models  ->  OpenRouter  ->  Sarvam LLM  ->  any  │   │ direct calls                │
   │                   returns { reply, speak, actions[] }, strictly checked │   │ open any app by name        │
   │ /api/tts          Sarvam Bulbul v3 (Hindi words sent in Devanagari)     │   │ torch, battery              │
   │ /api/push/*       Web Push with self-generated VAPID keys               │   │ local notifications         │
   │ /api/family/:code family view data                                      │   └─────────────────────────────┘
   └─────────────────────────────────────────────────────────────────────────┘
```

A typical turn:

1. The person speaks. The audio goes to `/api/transcribe`, which returns text and the detected language (the browser's recognition is the fallback).
2. The on-device engine checks the sentence first: secrets are refused, private memories are handled locally, instant phone controls run immediately.
3. Otherwise the sentence, the relevant memories and today's schedule go to `/api/agent`. The model returns a reply, a spoken version of the reply, and a list of actions such as `save_memory`, `add_event`, `add_medicines`, `alarm`, `play`, `call` or `upi`.
4. The server validates every action against a fixed schema. The phone validates it again, reads it back, and waits for a yes where needed.
5. The reply is spoken with an Indian-language voice. If the reply is a question, Medha listens for the answer by itself.

## Speech, language model and voice

Every external service has a fallback, and the switch is invisible to the person.

| Stage | Primary | Fallbacks |
|---|---|---|
| Speech to text | Sarvam `saaras:v4`: built for Indian languages and accents, detects the language, and receives the person's own names (contacts, medicines, places) as key terms | Groq `whisper-large-v3-turbo`, then the browser's speech recognition |
| Understanding | Groq (`qwen/qwen3.8-27b`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b`) | OpenRouter models, Sarvam `sarvam-105b`, any OpenAI-compatible API, then the on-device engine |
| Voice | Sarvam `bulbul:v3`; Hindi words written in Roman letters are converted to Devanagari first, as Sarvam recommends | The phone's own voice |

Failure handling:

- A model that rate-limits is skipped for a minute, a failing one for ten, and the last model that worked is tried first. Each call has a 4.5 second limit and the whole turn an 8 second budget.
- Several Sarvam keys can be given, comma-separated. A key that runs out of credit is rested for 30 minutes and the next one is used.
- Without internet, saved memories, reminders, medicines and instant phone controls keep working.

Measured with real keys during development: speech to text 0.3 to 0.7 s, language model 0.4 to 1.1 s, voice 0.8 to 1.6 s.

## The Android app

The web app is wrapped as a native Android app with [Capacitor](https://capacitorjs.com). The same interface runs in both. The Android build adds a native plugin, `MedhaDevice` ([`android/app/src/main/java/in/medha/app/MedhaDevicePlugin.java`](android/app/src/main/java/in/medha/app/MedhaDevicePlugin.java)), for what a web page is not allowed to do:

| Capability | Implementation |
|---|---|
| Real alarms and timers | `AlarmClock.ACTION_SET_ALARM` and `ACTION_SET_TIMER`, set without opening the Clock app |
| Direct calls | `ACTION_CALL` after the person's spoken yes; falls back to the dialler without the permission |
| Open any installed app by name | Matches the spoken name against installed launcher apps ("YouTube kholo", "PhonePe kholo") |
| Torch | `CameraManager.setTorchMode` |
| Battery | `BatteryManager` |
| Reminders with the app closed | Capacitor Local Notifications, scheduled from the same reminder list as the web app |

**Building.** The workflow [`.github/workflows/apk.yml`](.github/workflows/apk.yml) installs Node and Java 21, runs `npx cap sync android` and `./gradlew assembleDebug`, uploads `Medha.apk`, and attaches it to a GitHub Release when a `v*` tag is pushed. To build locally, install Android Studio and run `npx cap sync android` and then build the `android` project.

**Server address.** The APK contains the interface but not the server. Set the repository variable `MEDHA_API_URL` to the hosted server (for example `https://medha.example.com`) and the build writes it into [`public/js/config.js`](public/js/config.js). The server accepts requests from the app's origin. Without a server address the app still runs: memory, medicines, reminders and phone controls work, and speech and the language model wait for a connection.

## Web and Android compared

| | Web app (any phone, `docker compose up`) | Android app |
|---|---|---|
| Memory, medicines with photos, reminders inside the app | Yes | Yes |
| Reminders with the app closed | Web Push from the server | Local notifications on the phone |
| Torch | Through the camera, where the browser supports it | Native |
| Alarm and timer | Medha's own reminder | The phone's Clock app |
| Calls | Dialler opens with the number; one tap | Direct call after a spoken yes |
| Open apps | Known apps through links | Any installed app, by name |
| YouTube, Maps, WhatsApp, SMS, UPI | Opens the app with everything filled in | Same |
| SOS with location | Yes | Yes |
| Install | Add to home screen (PWA) | APK |

## Configuration

All keys are optional. Copy `.env.example` to `.env`, add what you have, and restart. **Settings → Technical details** shows which services are connected.

| Variable | Adds | Without it |
|---|---|---|
| `SARVAM_API_KEY` | Speech to text (`saaras:v4`), Indian-language voices (`bulbul:v3`), and the Sarvam model as a language-model fallback. Accepts several keys, comma-separated. | Browser speech recognition and the phone's voice |
| `GROQ_API_KEY` | The language model on Groq, and Groq Whisper as backup speech to text | The next provider, or the on-device engine |
| `GROQ_MODELS` | Groq models to try, in order | The defaults above |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODELS` | Any OpenRouter models, tried in order | The next provider |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Any other OpenAI-compatible API, tried last | The on-device engine |
| `WISPR_API_KEY` | Wispr Flow streaming speech to text, for partner API access | Not used |
| `SARVAM_LLM=0` | Turns off the Sarvam language-model fallback | |
| `PORT` | Server port | `3000` |

Keys belong in `.env` (ignored by git) or in the hosting provider's secret settings, never in the repository.

## Testing

```bash
npm test
```

Unit tests cover the on-device engine and the medicine parser: intents, Hinglish and Devanagari, numbers said as words, phone numbers and UPI IDs from speech, dates and times ("parson shaam saade 5"), people matching, private and secret detection, and recall ranking.

End-to-end tests drive the real app in headless Chrome. They need Chrome and `npm install`. Details are in [`test/e2e/README.md`](test/e2e/README.md).

| Test | What it proves |
|---|---|
| `run.mjs` | The full keyless flow by typing: onboarding, memories, private memories, medicines, money, UPI, calls, WhatsApp, events, refusing a PIN, corrections, reminders, language switch, family view |
| `voice-run.mjs` | Hands-free by voice, with no buttons pressed: private memory with a virtual fingerprint sensor, medicine questions, phone controls, a memory from 200 days ago among 200, newer facts replacing older ones, search |
| `stt-run.mjs` | The speech-to-text chain against stand-ins for Sarvam and Groq, including fallback when Sarvam credit runs out |
| `agent-run.mjs` | The language-model path with a stand-in whose first model is always rate-limited |
| `stream-run.mjs` | Wispr streaming against a stand-in that checks the documented protocol |

Continuous integration ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs the unit tests and starts the app with `docker compose` and no keys on every push.

## Deployment

Any host that builds the Dockerfile and serves HTTPS works. The microphone requires HTTPS.

- **Hugging Face Spaces (Docker SDK).** Create a Space, push this repository, and set `app_port: 3000` in the Space's README header. Add keys as Space secrets.
- **Render (free web service).** Connect the repository and choose Docker. Free services sleep when idle, so the first request after a pause is slow.

After deploying, set `MEDHA_API_URL` in the repository's Actions variables so the next APK build uses the hosted server. Check each provider's current free-tier terms before relying on them.

## Limitations

- **Wake word and background listening.** A web page cannot listen while closed or with the screen off. A wake word ("Medha, ...") needs a native background service and is the next step for the Android app.
- **Opening another app from the web needs a tap.** Browsers do not allow a spoken yes alone to open the dialler, a UPI app or YouTube, so the web app shows one large button. The Android app opens them directly.
- **The camera needs a tap.** Taking a medicine photo opens the camera with one tap; no platform allows opening it by voice alone.
- **UPI payments to individuals.** The UPI link standard was written for merchants, and some UPI apps refuse a pre-filled payment to a person. Test with the apps you demo.
- **Android speech inside the app** depends on the server, because Android's WebView has no built-in speech recognition.
- **Server data on free hosts.** Push subscriptions and family-view data on the server reset when a free host restarts. Everything on the phone is unaffected.
- **Medical scope.** Medha repeats instructions it is given and reminds on time. It never gives medical advice and never suggests or changes a dose. It is designed for normal ageing and everyday forgetfulness, not advanced dementia.

## Project structure

```
server.js                 HTTP server, API routes, rate limits, CORS for the Android app
server/
  agent.js                Language-model instructions and strict validation of every action
  llm.js                  Provider and model fallback chain with cooldowns
  stt.js                  Speech-to-text chain (Sarvam, Groq, Wispr)
  tts.js                  Sarvam voices, Devanagari conversion, cache
  sarvam.js               Sarvam key rotation and transliteration
  push.js                 Web Push with self-generated VAPID keys
  env.js                  .env loading
public/
  index.html, styles.css  The interface
  js/app.js               The conversation: questions, read-backs, corrections, reminders, screens
  js/brain.js             On-device engine: intents, phone commands, dates, numbers, people, privacy, recall
  js/parser.js            Medicine instructions: names, doses, times, food, durations, corrections
  js/device.js            Phone controls, native plugin bridge and web fallbacks
  js/voice.js             Listening and speaking
  js/lock.js              Fingerprint lock (WebAuthn) and encryption (PRF, AES-GCM)
  js/store.js             On-phone storage
  js/i18n.js, js/lang/*   Six interface languages
  js/config.js            Server address for the Android app
  sw.js                   Install, offline use, push notifications
android/                  Capacitor Android project and the MedhaDevice native plugin
test/                     Unit and end-to-end tests
.github/workflows/        CI and the APK build
```

## How it was built

Written during the hackathon, 27 to 30 November 2026, with an AI coding assistant.

## License

MIT
