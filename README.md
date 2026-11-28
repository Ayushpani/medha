# Yaad Saarthi

**A voice companion for older Indians that remembers what they tell it, reminds them at the right time, and prepares calls, payments and messages using what it already knows.**

India has 149 million people over 60. Most own a smartphone and use almost none of it: in a HelpAge India study, 66% found digital tools too confusing and 51% avoided them for fear of pressing the wrong thing. They depend on their children for remembering medicines, finding the locker key, or paying the milkman. Yaad Saarthi needs one skill they already have: talking.

| Layer | They say | What happens |
|---|---|---|
| **Yaad rakho** (remember) | "Chashma TV ke paas hai" | Saved and read back at once. Later: "Chashma kahan hai?" gets "Aapne aaj bataya tha: Chashma TV ke paas hai". |
| **Yaad dilao** (remind) | "BP wali goli roz subah nashte ke baad, ek mahine tak" | Each medicine read back for a "haan", then spoken reminders with the strip photo. "Electrician guruvaar ko aayega" becomes a reminder on Thursday. |
| **Kar do** (do) | "Sharma ji ko paise bhej do" | It already knows Sharma ji is owed ₹500, so the UPI app opens with payee and amount filled in. The elder enters the PIN. |

Theme: **Everyday access for all**. Built for the Scaler x Wispr Flow hackathon, India Runs on Voice.

## Start it (one command, no keys)

```bash
docker compose up --build
```

Open **http://localhost:3000** in Chrome. The app starts, and every feature below works with no API keys, using the built-in engine and the browser's own speech.

Without Docker: `npm install && npm start` (Node 20+). Tests: `npm test`.

### Try it in two minutes

1. Pick a language for the app, type a name, tap **Shuru karein**.
2. Tap the red button and speak, or tap **Likh kar batayein** and type. Typing runs the exact same conversation.
3. Say or type, in order:
   - `Chashma TV ke paas hai` then `chashma kahan hai?`
   - `Locker ki chaabi almirah mein rakhi hai` (private: locked behind the phone's fingerprint)
   - `BP wali goli roz subah nashte ke baad, aur sugar wali raat ko khane se pehle, ek mahine tak` then `haan`, `haan`
   - `ye do shaam` (no medicine name: it asks instead of guessing) then `calcium`
   - `Beta bol raha tha electrician guruvaar ko aayega`
   - `Sharma ji ke 500 dene hain`, `Sharma ji ki UPI ID sharma@okaxis hai`, `Sharma ji ko paise bhej do`
   - `beti ka number 9876543210 hai`, `beti ko phone lagao`, `beti ko bata do ki main pahunch gayi`
   - `mera ATM pin 4321 hai` (refused, never stored or sent)
   - `aaj kya hai?`
4. Settings (family icon, top right) → **Abhi ek reminder dikhayein** shows a reminder without waiting.
5. Open the family link from Settings in another tab: doses, upcoming visits and alerts, never memories.

## What makes it work for elders

- **One button, then talk.** Tap once; it stops by itself when you stop speaking. No holding, no menus, no typing.
- **Hands-free conversation.** After every question it asks ("Sahi hai?", "Kab kab leni hai?", "Kitne din?"), it listens for the answer by itself. Buttons are only a backup. Two silent answers in a row and it stops listening on its own, so it never keeps listening to an empty room.
- **The doctor can dictate without being interrupted.** "Doctor ki baat sunwaiye" listens for up to 4 minutes, shows the medicines understood so far while the doctor talks, and finishes after 10 seconds of silence. With a speech-to-text key, each pause-separated piece is transcribed in the background while the doctor keeps talking. Questions about gaps come only at the end.
- **Medicine questions that match how people talk.** "BP ki do goliyan" gets "2 together, or 2 times a day?". Several times of day can be given at once ("subah aur raat"). Any number of days works ("12 din", "dedh mahina", "45").
- **Asking works years later.** Questions are matched with synonyms ("key", "chaabi", "kunji" are the same thing), only the relevant memories are sent to the AI, and "newest wins": "chashma ab bedroom mein hai" replaces the old place and keeps it as history. The Yaadein screen opens with a search box (typed or spoken) and groups (where things are, money, locked, other), not one long list.
- **The app's language is the elder's choice** (हिन्दी, Hinglish, English, मराठी, বাংলা, தமிழ்). What they *speak* is detected separately, in any language or mix.
- **It never guesses.** Every save is read back with "Theek hai / Nahi, badalna hai". "Nahi, drawer mein" corrects only the place. A medicine without a name, time or duration gets one question, with big buttons for the answer.
- **The elder decides.** Calls, WhatsApp and UPI open in their own apps with everything filled in; the elder presses call, send or enters the PIN.
- **Scam check.** A payment to someone never mentioned before gets a spoken caution. Amounts above ₹2,000 need a second "haan".
- **Private things stay private, decided in layers.** (1) On the phone, by category: anything that opens something (keys, lockers), holds value (cash, jewellery) or proves identity (documents, cards, bank). (2) When an LLM is set, it also flags sensitive things the rules missed. (3) The elder decides: "yeh raaz hai" or "isko raaz bana do" locks anything, and Settings can lock every memory. Locked memories need the phone's fingerprint or face check (WebAuthn), which opens by itself after the app asks. They are encrypted with a key from that check where the browser supports it (PRF). Those caught by the phone's rules never reach any AI service, and asking about them is answered on the phone. A failed check answers "Mujhe yaad nahi" and the elder is told later that someone asked.
- **Secrets are refused.** PINs, OTPs and passwords are detected on the phone and never stored or sent.
- **Reminders that arrive.** Web Push from the server (it makes its own keys), so medicine and event reminders arrive with the app closed. A missed dose becomes an alert on the family page after 30 minutes.
- **Installable.** Works as an app from the home screen and opens offline.

## Keys (all optional)

| Variable | What it adds | Without it |
|---|---|---|
| `SARVAM_API_KEY` | Speech to text with Sarvam `saaras:v4` (built for Indian languages and accents, detects the language itself, the elder's own names sent as keyterms) **and** natural Indian-language voices for replies (Bulbul v3). ₹100 free credits on signup. | The browser's speech recognition and the phone's own voice. |
| `GROQ_API_KEY` | The thinking agent on Groq (fastest), and Groq Whisper as backup speech to text. Free tier. | Next provider, or the built-in engine. |
| `WISPR_API_KEY` | Wispr Flow speech to text with streaming, for teams with partner API access (the public Wispr API is closed). | Not used. |
| `OPENROUTER_API_KEY` + `OPENROUTER_MODELS` | The agent on any OpenRouter models, tried one after another. | Next provider, or the built-in engine. |
| `LLM_API_KEY` (+ `LLM_BASE_URL`, `LLM_MODEL`) | Any other OpenAI-compatible API, tried last. | The built-in engine. |

Copy `.env.example` to `.env`, fill in what you have, and run `docker compose up --build` again. **Settings → Technical details** shows which services are connected and says "key not set" for the rest.

### If a service gets costly or stops working

Each service has a free fallback, and the app switches without the elder noticing:

- **LLM:** models are tried in order. A model that rate-limits is skipped for a minute, a dead model for ten, and the last one that worked is tried first. If all fail, the built-in engine answers on the phone.
- **Speech to text:** Sarvam first; on errors, rate limits or used-up credits, Groq Whisper; if both fail, the app says so once and uses the browser's recognition for the rest of the session.
- **Sarvam:** after three failures the phone's voice takes over.
- **No internet:** saved memories, reminders and the medicine list keep working; new speech needs the network.

## How it works

```
tap ──> Sarvam saaras:v4 -> Groq Whisper (or browser recognition) ──> text + detected language
     ──> on the phone: secret? refuse.  private? save/answer locally behind the fingerprint.
     ──> thinking agent (Groq -> OpenRouter models -> any OpenAI-compatible), or the built-in engine
           returns { reply, actions: save_memory | add_event | add_medicines | call | whatsapp | upi | ... }
     ──> the phone checks every action, reads it back, waits for "haan"
     ──> memories, people, events, medicines stored on the phone
     ──> reminders: in-app + Web Push from the server ──> "le li" ──> family page
```

| File | Purpose |
|---|---|
| `server.js` | Static app, `/api/transcribe` (speech-to-text chain; keys never reach the browser), `/api/agent`, `/api/tts`, `/api/push/*`, `/api/family/:code`, per-IP rate limits. |
| `server/llm.js` | The provider and model fallback chain with cooldowns. |
| `server/agent.js` | The agent's instructions and strict validation of every action it returns. |
| `server/push.js` | Web Push with self-generated VAPID keys; sends each phone's reminders on time. |
| `server/tts.js` | Sarvam voices with a small cache. |
| `public/js/app.js` | The conversation: pending questions, read-backs, corrections, Kar do, reminders, screens. |
| `public/js/brain.js` | The built-in engine: intents, Hinglish and Devanagari, amounts in words, dates ("parson shaam saade 5"), people, private and secret detection, recall ranking. |
| `public/js/parser.js` | Medicine instructions: names, doses, times, food, durations, corrections. |
| `public/js/lock.js` | Fingerprint or face lock (WebAuthn) and encryption (PRF + AES-GCM). |
| `public/js/i18n.js`, `public/js/lang/*` | The six app languages, dates and spoken read-backs. |
| `public/sw.js` | Install, offline and push notifications. |

## Live link (free hosting)

Any host that builds the Dockerfile and gives HTTPS works (the microphone needs HTTPS). Two free options:

- **Hugging Face Spaces (Docker):** create a Space with the Docker SDK, push this repo, and add `app_port: 3000` to the Space's README header. Keys go in the Space's secrets. Free Spaces sleep after a long idle period.
- **Render (free web service):** connect the GitHub repo, choose Docker. Free services sleep when idle, so push reminders are delayed until it wakes; reminders inside the open app still work.

Check each host's current free-tier terms before relying on it.

## Limits of this prototype

- **Opening the dialler or a UPI app needs a tap.** Browsers block opening other apps from a spoken "haan" alone, so the app shows one big button to press.
- **Payments to individuals.** The UPI link standard was written for merchants; some UPI apps may refuse a pre-filled payment to a person. Test on the phones you demo with.
- **Fingerprint only, no PIN fallback** needs the native app: on the web, the phone may offer its screen PIN after a failed fingerprint.
- **Earpiece playback** for private answers is not possible from a web page.
- **Alarms through silent mode** need the native app (Android exact alarms, iOS AlarmKit). Web Push notifications follow the phone's sound settings.
- The app repeats what the doctor said. It never suggests or changes a dose. It is built for normal ageing and early forgetfulness, not advanced dementia.

## How it was built

Written during the hackathon (27 to 30 Nov 2026) with an AI coding assistant.

## License

MIT
