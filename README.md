<div align="center">

# Medha · मेधा

### Talk to your phone in your own language. It remembers, it reminds, and it does the task.

**A voice-first assistant for Indian phones, built first for India's 60+ population (149 million people in 2022, projected to reach 347 million by 2050) and usable by anyone the smartphone leaves behind.**

[**Live web app**](https://medha-o2lh.onrender.com) · [**Android APK**](https://github.com/Ayushpani/medha/releases/latest/download/Medha.apk) · [**Demo video**](https://youtu.be/c2zG1jIVkLU) · [**Pitch deck**](docs/Medha-pitch-deck.pdf) · [**Engineering notes**](docs/ENGINEERING.md) · `docker compose up` (no keys)

Scaler x Wispr Flow hackathon *India Runs on Voice* · Track: **Everyday access for all** · Team **Misal**: Ayush Panigrahi and Shreya Naik

<img src="docs/medha-turn.svg" alt="Animated diagram of one Medha conversation turn: speak, hear, decide, check, act, reply" width="100%">

</div>

*Medha* (Sanskrit, मेधा) is the mind's power to hold and recall what it has learned.

---

## Contents

1. [The problem, in numbers](#1-the-problem-in-numbers)
2. [Who Medha is for](#2-who-medha-is-for)
3. [The idea](#3-the-idea)
4. [See it](#4-see-it)
5. [What is built](#5-what-is-built)
6. [What makes Medha different](#6-what-makes-medha-different)
7. [Architecture](#7-architecture)
8. [Safety and privacy](#8-safety-and-privacy)
9. [Measured results](#9-measured-results)
10. [Try it in two minutes](#10-try-it-in-two-minutes)
11. [Quick start and configuration](#11-quick-start-and-configuration)
12. [The Android app](#12-the-android-app)
13. [Testing](#13-testing)
14. [Limitations](#14-limitations)
15. [Impact and path to scale](#15-impact-and-path-to-scale)
16. [Project structure](#16-project-structure)
17. [Sources](#17-sources)

## At a glance

| | |
|---|---|
| **Problem** | India is ageing fast: 149 million people over 60 in 2022, a projected 347 million by 2050. 85.5% of households own a smartphone, yet every task on it (a reminder, a payment, a note) needs typing, menus and often English. In a study of rural elderly people with both hypertension and diabetes, 55.6% did not take their medicines as prescribed. |
| **Solution** | One spoken conversation that **remembers** (where things are kept, money owed, what people said), **reminds** (medicines with photos, visits, bills), **acts** (alarms, calls, WhatsApp, UPI, Maps, YouTube, notes and hisaab as PDF, any app by name) and **protects** (one word in an emergency calls the family on the SOS list at once; secrets open only with the fingerprint). |
| **Who** | Older people first; also anyone more fluent in speaking than in typing or English. A family page, missed-dose alerts and SOS calls bring in the children who live away. |
| **Languages** | Hindi, Hinglish, English, Marathi, Bengali, Tamil, for both the screen and speech. Replies follow the language being spoken. These cover the mother tongue of about 64% of Indians (Census 2011). |
| **Platforms** | Web app (installable PWA) and a native Android app from the same code, with a native plugin for what a web page cannot do. |
| **Local-first** | The on-phone command engine handles supported requests in about 0.3 ms with no internet and no API keys. When cloud speech to text is unavailable, Medha uses the phone's own recogniser; whether that works with no network depends on the device and its installed language packs. |
| **Proof** | On-phone engine **94%** correct on 50 held-out sentences in six languages; live AI reply **0.98 s** median; **69** automated tests plus browser end-to-end tests on every push; live on the web and as an APK; a [2-minute demo](https://youtu.be/c2zG1jIVkLU) recorded on a real Android phone. |
| **Built by voice** | The team spoke its prompts to the AI coding tools with Wispr Flow instead of typing them. The product works the same way: an elder speaks, and Medha does the task. |

---

## 1. The problem, in numbers

Every figure below has a source in [Sources](#17-sources).

| Fact | Number | Source |
|---|---|---|
| Indians aged 60 and over, 2022 | **149 million** (10.5% of the population) | UNFPA and IIPS, India Ageing Report 2023 |
| Projected for 2050 | **347 million** (20.8%); the 80+ group grows by 279% | India Ageing Report 2023 |
| When the elderly outnumber children aged 0 to 14 | **2046** | India Ageing Report 2023 |
| Households with at least one smartphone, 2025 | **85.5%** | MoSPI, Comprehensive Modular Survey: Telecom 2025 |
| People aged 15+ who used the internet in the last three months | **70%** overall; women **63.1%**, men **76.7%** | CMS: Telecom 2025 |
| Indians who speak English as a first, second or third language | about **10.6%**; Hindi is the mother tongue of **43.6%** | Census of India 2011 |
| Rural elderly with hypertension and diabetes who do not take medicines as prescribed | **55.6%** | Jeyalakshmi et al., *Patient Preference and Adherence*, 2023 |
| Average medication adherence among 2,840 Indian patients with non-communicable diseases (all ages) | **51%** | WHO SAGE-2 secondary analysis |
| Adults over 60 living alone | **5.7%**; women **9.0%**, men **2.6%** | LASI Wave 1 (2017–18) |

**What this means.** In most households the phone is already there. For many people the gap is not access to a device, it is access to what the device can do. A smartphone asks for typing, English menus, small buttons, and memory of where each feature lives. People who speak comfortably but read slowly, or read only their own script, are shut out of reminders, payments, notes and calendars that everyone else uses daily.

Three costs follow:

1. **Health.** Missed and doubled doses. In the Udupi study above, more than half of rural elderly people with both hypertension and type 2 diabetes were not adherent, and memory, vision and education were all significantly associated with non-adherence. Those are exactly the barriers a spoken, photo-backed reminder removes.
2. **Independence.** Small daily things (where the locker key is, how much the milkman is owed, when the electrician comes) are kept in memory, and slip. Each slip means calling a son or daughter.
3. **Worry for the family.** Children living in another city cannot see whether a parent took the evening tablet, so they call to ask, every day.

## 2. Who Medha is for

### The opportunity, in published figures

| Group | Published figure | What it tells us |
|---|---|---|
| Indians aged 60+ in 2022 | **149 million** | A large existing population that needs support every day |
| Indians aged 60+ projected for 2050 | **347 million** | The need more than doubles within a generation |
| Households with at least one smartphone, 2025 | **85.5%** | The device is already present in most homes |
| People aged 15+ who used the internet in the last three months, 2025 | **70%** (women 63.1%) | Access does not mean use; the gap is widest for women |
| Mother tongue Hindi, Bengali, Marathi or Tamil, the Indian languages Medha speaks | **about 64%** of Indians | Sum of the Census 2011 shares (43.6% + 8.0% + 6.9% + 5.7%); Hinglish and English widen the reach |

Medha does not claim an addressable-market number: household smartphone ownership and individual age counts have different denominators, and multiplying them would overstate the reach.

### Primary, secondary and wider users

The three people below are illustrative, built from the data above; they are not real users.

| | Who | What they need | What Medha does |
|---|---|---|---|
| **Primary** | **Kamla ji, 68**, Pune. Speaks Marathi and Hindi, reads slowly. Takes a BP and a sugar tablet. Her son works in Bengaluru. | Take the right tablet at the right time; remember where things are; pay the milkman; call her son without searching contacts. | Spoken reminders even on a locked phone, with a photo of the strip; "chaabi kahan hai?"; UPI by mobile number with a read-back; "Rohit ko phone lagao"; and in an emergency, "Emergency, Rohit ko call karo" calls him at once. |
| **Secondary** | **Rohit, 38**, her son, in another city. | Know that his mother is fine without calling every day. | A family page with her medicines and today's doses, a push alert when a dose is skipped or 30 minutes late, and a direct call from her phone when she says "emergency". He never sees her private memories. |
| **Wider** | **Ramesh, 45**, a contractor. Fluent in Hinglish, slow at typing, keeps money accounts with many people. | Keep a hisaab while talking to people, and send it. | "Hisaab likho", one line per entry, "bas": a table with totals and who owes whom, sent as a PDF on WhatsApp. |
| **Wider** | Anyone who prefers speaking: people with low vision, low literacy, tremor or arthritis, or who read only their own script. | Use the phone without menus. | The same conversation; every button is also a sentence. |

**Why older people first.** They have the largest gap between what the phone can do and what they can make it do, the highest stakes (medicines), and the group grows fastest: 134% by 2050 against 18% for the population overall (India Ageing Report 2023). A design that works for them works for everyone else.

## 3. The idea

**One conversation instead of many apps.** The person speaks the way they would speak to a family member. Medha:

- **Remembers** what it is told and answers later, with when it was told.
- **Reminds** at the right time, by voice, and asks if it was done.
- **Does** the task on the phone, and asks for a yes before anything that cannot be undone.
- **Checks** what it heard. Numbers and names are read back; "galat hai" corrects them in the same conversation.
- **Protects**: one word in an emergency calls the family on the SOS list at once; secrets open only with the fingerprint.
- **Keeps the family in the loop** without giving them access to private life.

```mermaid
flowchart LR
    A["Bolna<br/>(speak)"] --> B["Yaad rakhna<br/>(remember)"]
    A --> C["Yaad dilana<br/>(remind)"]
    A --> D["Kaam karna<br/>(act on the phone)"]
    B --> E["Poochne par batana<br/>(recall)"]
    C --> F["Family alert<br/>if a dose is missed"]
    D --> G["Read back, then a yes<br/>before calls and money"]
    A --> H["Emergency<br/>calls the SOS list at once"]
```

## 4. See it

Real screens from the live app (Hinglish, sample data).

| Today at a glance | Asking where something is | A medicine read back | Hisaab by voice | Sharing it | The family page |
|:---:|:---:|:---:|:---:|:---:|:---:|
| <img src="docs/screens/home.png" width="150" alt="Home screen with today's medicines and a visit"> | <img src="docs/screens/recall.png" width="150" alt="'chashma kahan rakha hai?' answered: Chashma TV ke paas hai"> | <img src="docs/screens/medicine.png" width="150" alt="Thyronorm read back for a yes"> | <img src="docs/screens/hisaab.png" width="150" alt="A hisaab table with totals and balances"> | <img src="docs/screens/share.png" width="150" alt="Sending the hisaab to Ankita on WhatsApp"> | <img src="docs/screens/family.png" width="150" alt="The family page with medicines and plans"> |

**Demo video (2:07):** [https://youtu.be/c2zG1jIVkLU](https://youtu.be/c2zG1jIVkLU). Every app scene is a real screen recording of the Android app, with personal details blurred; the scenes marked "Illustrative · AI-generated" were made with Google Gemini. Chapters: 0:00 the problem · 0:15 running the phone (YouTube, Maps, torch) · 0:33 SOS · 0:49 secrets behind the fingerprint · 1:07 medicines · 1:35 WhatsApp, "which Shreya?" · 1:56 just talk.

**Pitch deck:** [docs/Medha-pitch-deck.pdf](docs/Medha-pitch-deck.pdf). It uses the same figures, sources and limits as this README.

## 5. What is built

Every line below is implemented and can be checked in the named file.

**Remember**
- [x] Save and recall in natural speech, with synonyms and transliteration ("chaabi", "chabhi", "key", "चाबी"); newer facts replace older ones and keep history — `public/js/brain.js`, `public/js/app.js`
- [x] Money owed and lent, counted across memories ("is mahine doodhwala kitne din nahi aaya?") — `public/js/brain.js`, `server/agent.js`
- [x] Private memories behind the fingerprint, every time they are read: encrypted with AES-GCM; on Android the key opens only after a strong biometric check (Android Keystore + `BiometricPrompt`), on the web it comes from the passkey (WebAuthn PRF). No readable copy is kept; a secret is found by hashed keywords, and a secret said or read out is kept out of the history the AI sees — `public/js/lock.js`, `MedhaDevicePlugin.java` (`lockSetup`, `lockOpen`), `public/js/brain.js` (`tagWords`)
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
- [x] SOS list: mark close family ("Shreya ko SOS mein daalo", or the SOS button on a person). "Emergency, Shreya ko call karo" or "bachao" calls the person on the list at once in the Android app, with no confirmation, then offers the location and 112 — `public/js/app.js` (`emergencyCall`), `public/js/brain.js` (`sosCommand`)
- [x] Calls: from saved people or the phone's contacts, with a spoken yes — `public/js/app.js` (`doCall`, `contactFor`)
- [x] "Which Shreya?": when several people share a name, calls, WhatsApp, payments and note sharing show them as buttons and accept a spoken answer ("Sharma wali"); money never goes to a guess, and importing one contact never overwrites another's number — `public/js/app.js` (`choosePerson`), `public/js/brain.js` (`samePerson`)
- [x] WhatsApp messages prepared with the text filled in — `public/js/actions.js`
- [x] When the AI answers a call, message, payment, medicine, alarm or timer with words only, the phone carries the command out itself — `public/js/app.js` (`aiMissed`)
- [x] UPI: pay by mobile number (copied, UPI app opened), by UPI ID (app opens with payee and amount filled), or by scanning a shop's QR; scam caution for new payees and a second yes above 2,000 rupees — `public/js/app.js` (`doPay`), `public/js/qr.js`
- [x] Import people from the phone's contacts — `MedhaDevicePlugin.java` (`allContacts`)

**Notes and hisaab**
- [x] "Note le lo" or "hisaab likho", speak line by line, "pichla hata do" to remove a line, "bas" to finish — `public/js/notes.js`
- [x] Tidied by one AI call into points, or a hisaab table (who, for what, gave, got) with totals and who owes whom; the phone has its own parser when the AI is off — `server/notes.js`, `public/js/notes.js` (`localNote`)
- [x] Saved under Yaadein → Notes, read aloud on request ("hisaab padh ke sunao")
- [x] A PDF drawn on the phone (every Indian script shapes correctly), with no PDF library — `public/js/notes.js` (`drawPages`, `pdfFromPages`)
- [x] "Ankita ko bhej do": on Android, WhatsApp opens in Ankita's chat with the PDF attached; on the web, as a formatted message or through the share sheet — `MedhaDevicePlugin.java` (`shareFile`)

**Talk**
- [x] Hands-free: after each question Medha listens for the answer by itself — `public/js/app.js` (`say`)
- [x] Wake word: "Medha" starts listening and "Medha, torch jalao" runs at once, while the app is open on screen — `public/js/wake.js`
- [x] The conversation stays on screen as a thread until the task is done — `public/js/app.js` (`archiveTurn`)
- [x] Replies follow the language being spoken, including Marathi written in Roman letters by Android's recogniser — `public/js/app.js` (`spokenLang`)
- [x] Six interface languages — `public/js/lang/`

**Family**
- [x] Read-only family page with medicines, today's doses and plans — `public/family.html`, `public/js/family.js`
- [x] Push alerts to family phones for skipped or late doses, in the elder's language and time zone, checked by the server even when the elder's phone is off — `server/family-alerts.js`

## 6. What makes Medha different

1. **It does things on the phone, not just talk.** Alarms in the Clock app, direct calls, any installed app by name, contacts, the phone's calendar, notes as PDF to a WhatsApp chat, and reminders that **speak aloud on a locked phone**.
2. **It remembers everyday life, not only medicines.** "Locker ki chaabi almirah mein hai", "doodhwale ko 600 dene hain", "beta bol raha tha electrician guruvaar ko aayega". Then "chaabi kahan hai?" is answered with when it was told.
3. **It never acts on a mishearing.** A number or UPI ID heard by speech recognition is read back digit by digit before it is used; "galat hai" replaces it in the same conversation. Money always leaves through the person's own UPI app and PIN.
4. **It calls for help at once.** "Emergency, Shreya ko call karo" or just "bachao" calls the person on the SOS list straight away in the Android app, with no confirmation and no "which Shreya?", then offers the location and 112.
5. **It keeps family in the loop without watching.** The family page shows medicines and plans, never memories, and sends a **push alert when a dose is skipped or 30 minutes late**.
6. **It is local-first.** The on-phone engine handles supported requests in 0.3 ms with no network call, and every cloud step has a fallback, so a failed provider never ends the conversation.
7. **It measures itself.** Accuracy is measured on sentences the rules were never tuned on; speed is measured on the live server; the limits are written down.

**Design choices compared with common patterns**

| Common pattern in phone apps | Medha's choice | Why |
|---|---|---|
| A form per task (reminder app, payment app, notes app) | One conversation for all tasks | No menus to learn |
| English-first interface | Six Indian languages; replies follow the spoken language | About 89% of Indians do not report English as any of their languages (Census 2011) |
| One command, one answer | Multi-turn: asks for what is missing, keeps the thread until the task is done | Real requests are incomplete ("Ankita ko paise bhejne hain") |
| Acts on what it heard | Reads back numbers and names; asks for a yes before calls and money | Speech recognition makes mistakes; money cannot be recalled |
| Needs the internet | On-phone engine first, cloud when it helps | Patchy networks; privacy |
| Family monitoring sees everything | Family sees medicines and plans only | Dignity and privacy of the elder |
| An emergency means unlocking, finding the contact, tapping call | One word calls the SOS list at once | Seconds matter, and hands may not |

## 7. Architecture

### System

```mermaid
flowchart TB
    subgraph Phone["Phone: web app (PWA) or Android app, same code"]
        UI["Talk screen<br/>thread, choices, mic"]
        WAKE["Wake word<br/>wake.js"]
        VOICE["Listen and speak<br/>voice.js"]
        ENGINE["On-phone engine<br/>brain.js, parser.js<br/>0.3 ms, no network call"]
        CONVO["Conversation<br/>app.js: questions, read-backs,<br/>corrections, reminders"]
        NOTES["Notes and hisaab<br/>notes.js: PDF on canvas"]
        STORE[("On-phone storage<br/>memories, people, medicines,<br/>notes, photos")]
        LOCK["Fingerprint lock<br/>AES-GCM; Android Keystore +<br/>biometric, web passkey (PRF)"]
        DEVICE["Phone controls<br/>device.js"]
        NATIVE["MedhaDevice plugin (Android)<br/>alarms, calls, contacts, calendar,<br/>spoken reminders, share PDF"]
    end
    subgraph Server["Server: Node 20 + Express"]
        STT["/api/transcribe<br/>Sarvam saaras:v4 → Groq Whisper"]
        AGENT["/api/agent<br/>AI plan + sanitizePlan"]
        NOTEAPI["/api/note<br/>points or hisaab table"]
        TTS["/api/tts<br/>Sarvam bulbul:v3"]
        LLM["llm.js<br/>Groq: 3 models → Sarvam-105b<br/>→ OpenRouter → any OpenAI API<br/>rate-limit aware"]
        FAM["/api/family<br/>family page data"]
        ALERTS["family-alerts.js<br/>missed-dose check every minute"]
        PUSH["/api/push<br/>web push, VAPID"]
    end
    FAMILY["Family member's phone"]

    UI --> VOICE --> STT
    WAKE --> VOICE
    UI --> CONVO --> ENGINE
    CONVO -->|"only when the AI adds something"| AGENT --> LLM
    NOTES --> NOTEAPI --> LLM
    CONVO --> TTS
    CONVO --> STORE
    STORE --- LOCK
    CONVO --> DEVICE --> NATIVE
    CONVO -->|"medicines, doses, plans only"| FAM
    FAM --> ALERTS --> PUSH --> FAMILY
```

### One turn, step by step

```mermaid
sequenceDiagram
    autonumber
    actor P as Person
    participant A as Medha app (phone)
    participant E as On-phone engine
    participant S as Server
    participant AI as AI (Groq → Sarvam)
    P->>A: "Ankita ko 100 rupaye bhejne hain"
    A->>S: audio
    S-->>A: text + language (Sarvam saaras:v4)
    A->>E: classify
    E-->>A: secret? phone control? confident?
    alt confident on the phone
        A->>A: act at once (0.3 ms)
    else needs understanding
        A->>S: sentence + only the relevant memories
        S->>AI: instructions + context
        AI-->>S: reply + actions (JSON)
        S->>S: sanitizePlan: fixed schema, at most 6 actions
        S-->>A: validated plan
    end
    A->>P: "Ankita ka mobile number boliye"
    P->>A: "98765 43210"
    A->>P: "9 8 7 6 5, 4 3 2 1 0. Sahi hai?"
    P->>A: "haan"
    A->>A: open the UPI app, number copied
    Note over P,A: Money leaves only through the person's UPI app and PIN
```

### How each request is routed

```mermaid
flowchart TD
    T["Sentence heard"] --> S0{"Emergency?"}
    S0 -->|yes| R0["Call the SOS list at once<br/>then location and 112"]
    S0 -->|no| S1{"PIN, OTP, password?"}
    S1 -->|yes| R1["Refuse on the phone<br/>never stored or sent"]
    S1 -->|no| S2{"Dictating a note?"}
    S2 -->|yes| R2["Add a line / undo / finish"]
    S2 -->|no| S3{"Answer to a pending question?"}
    S3 -->|yes| R3["Fill the missing value<br/>read back, correct in place"]
    S3 -->|no| S4{"Phone control or private memory?"}
    S4 -->|yes| R4["On-phone engine acts at once<br/>private memories stay on the phone"]
    S4 -->|no| S5{"Online and AI configured?"}
    S5 -->|no| R5["On-phone engine answers"]
    S5 -->|yes| R6["AI plan, validated twice<br/>then a yes for calls and money"]
```

### Fallbacks at every step

| Step | First choice | Fallback | With no API keys |
|---|---|---|---|
| Speech to text | Sarvam `saaras:v4` (Indian languages; the person's own names sent as key terms) | Groq `whisper-large-v3-turbo` | The phone's or browser's recogniser (with no network only where the device has offline language packs) |
| Understanding | Groq `qwen/qwen3.8-27b`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b` | Sarvam `sarvam-105b`, OpenRouter, any OpenAI-compatible API | On-phone engine |
| Voice | Sarvam `bulbul:v3` | Falls back to the phone's own voice | The phone's own voice |
| Notes | AI tidies into points or a table | Falls back to the on-phone parser | On-phone hisaab parser |
| Reminders | Android alarm + spoken service | Web push | Medha's own timer while open |

The AI fallback reads each provider's own retry hint, waits up to 2 seconds on the same model, and when every model is cooling down, waits for the soonest one instead of failing (`server/llm.js`).

### Key decisions

| Decision | Alternative considered | Why this one |
|---|---|---|
| On-phone engine before the AI | Send everything to the AI | Speed (0.3 ms vs about 1 s), no network call, private memories and secrets never leave the phone, free |
| The AI returns actions in a fixed schema, validated on the server and again on the phone | Let the AI call tools freely | The AI's output is untrusted input; nothing it says can send money or messages by itself |
| Memories stored on the phone | A cloud database | Privacy by default; no account needed; the server has nothing to leak |
| PDF drawn on a canvas and written as JPEG pages | A PDF library with embedded fonts | Devanagari, Bengali and Tamil shape correctly with the phone's own fonts; no dependency |
| One codebase for web and Android, plus a native plugin | Two apps | One conversation engine; native only where a web page cannot reach |
| Free-tier providers with a rate-limit aware chain | One paid provider | Runs at zero cost; a benchmark proved the chain under load |
| The fingerprint lock is native in the Android app (Keystore + biometric) | WebAuthn everywhere | Android's WebView has no WebAuthn; the native key opens only after a strong biometric |
| SOS calls skip the confirmation | A yes before every call | In an emergency the person may not be able to answer; only people the elder put on the list are called this way |

More detail: [docs/ENGINEERING.md](docs/ENGINEERING.md).

## 8. Safety and privacy

| Concern | How it is handled |
|---|---|
| Where data lives | Memories, people, medicines, notes and photos are stored on the phone. The server has no memory store. |
| What the AI sees | Only the memories relevant to the current sentence and the people named in it; for people, only whether a number or UPI ID exists, never the number. Private memories are never sent, and a secret said or read out is replaced in the short conversation history. |
| The AI's output | Treated as untrusted: unknown actions dropped, at most six, memories changed only by ids the phone sent, payments only with a well-formed UPI ID or number — `server/agent.js` (`sanitizePlan`), tested in `test/agent-sanitize.test.js` |
| Private memories | AES-GCM. The fingerprint is asked every time a secret is read. Android: the key is held in the Keystore and opens only after a strong biometric; web: the passkey's PRF. No readable copy is stored. A failed check is reported to the owner later. |
| Emergency calls | Only people the elder put on the SOS list are called without a confirmation; with two equal matches and none on the list, Medha asks which, never guesses. |
| Secrets | PINs, OTPs, passwords and CVVs are detected on the phone and refused. |
| Irreversible actions | Calls, messages and payments are prepared and need a spoken or tapped yes. Payments finish in the person's UPI app with their PIN. Sharing location asks who to send it to. WhatsApp always needs the person's own tap on send. |
| Mishearing | Numbers, UPI IDs and medicines are read back before they are used; "galat hai" corrects them in place. |
| Doing only what was asked | Every AI action must come from the current sentence, never from earlier turns. |
| Family view | Medicines, today's doses, plans and alerts. Never memories, notes or contacts. |
| Medical scope | Medha repeats instructions and reminds. It never gives medical advice or changes a dose. |
| API keys | On the server only, never in the browser or the APK. |
| API access | Per-IP rate limits on every API route; the family routes share one budget per address, so family codes cannot be guessed quickly. Cross-origin browser access is allowed only for the app's own pages (CORS): this stops other websites, not scripts, and is not authentication. Provider keys stay on the server. |
| Family page access | Reached with a random 6-character code (about 1 billion combinations). It carries only medicines, today's doses and plans, so a leaked code exposes no memories, notes or contacts. |

## 9. Measured results

All numbers come from scripts in this repository and can be re-run.

**Accuracy of the on-phone engine** (`npm run eval`). The development set was used to improve the rules; the held-out set was written afterwards and never used to change them. CI fails if accuracy drops below 97% (development) or 90% (held-out).

| Set | Sentences | Correct | Hinglish | Hindi | English | Marathi | Bengali | Tamil |
|---|---|---|---|---|---|---|---|---|
| **Held-out** | 50 | **94.0%** | 96% | 100% | 90% | 75% | 100% | 100% |
| Development | 83 | 100% | 100% | 100% | 100% | 100% | 100% | 100% |

**Speed on the live server** (`node scripts/bench.mjs`; free Render instance in Singapore, measured from India, 20 AI requests at about 27 a minute):

| Step | Median | Slowest 10% |
|---|---|---|
| Phone controls (on-phone engine) | 0.3 ms | — |
| Network round trip | 78 ms | 249 ms |
| Understanding (AI) | 0.98 s | 4.6 s, while waiting out a free-tier rate limit |
| Voice (Sarvam) | 0.23 s | 2.3 s |
| Speech to text, 19.5 s of audio | 1.0 s | 1.1 s |

**Reliability under load.** The same benchmark found 9 of 15 AI requests failing under the free Groq limits. The fallback was rebuilt to respect each provider's retry hint; afterwards 20 of 20 succeeded ([commit](https://github.com/Ayushpani/medha/commit/5981b88)).

**Tests.** 69 unit and server tests; line coverage 94% for the on-phone engine, 97% for the medicine parser and the family alerts, 84% for the AI client; browser end-to-end tests of the whole app with no keys; an Android-app end-to-end run with a stand-in native bridge (304 contacts, two people named Shreya: 37 checks, passed three runs in a row against the live AI); a docker build. All run in CI on every push. Raw results: [`docs/eval-results.json`](docs/eval-results.json), [`docs/benchmarks.json`](docs/benchmarks.json).

## 10. Try it in two minutes

Open the [live app](https://medha-o2lh.onrender.com) in Chrome, pick a language and tap **Shuru karein**. Tap **Try with sample data** for a ready-made day, or start empty. Tap the mic and speak, or tap **Likh kar batayein** to type: typing runs the same conversation.

| Say or type | What happens |
|---|---|
| `Chashma TV ke paas hai`, then `chashma kahan hai?` | Saved, then recalled with when it was told |
| `Locker ki chaabi almirah mein rakhi hai`, then `chaabi kahan hai?` | Saved as private; the question asks for the fingerprint first, every time |
| `Shreya ko SOS mein daalo`, then `emergency, Shreya ko call karo` | Added to the SOS list; then called at once (Android), with send-location and 112 buttons |
| `Shreya ko call karo` with two people named Shreya | "Kaun si?" with both as buttons; answer by voice or tap |
| `BP ki ek goli subah 8 baje khane ke baad, roz` | Read back for a yes, then offers a photo of the strip |
| `Kal subah 10 baje doctor ke paas jaana hai` | A reminder tomorrow, shown on the calendar |
| `Torch jalao` · `sabse paas wala chemist batao` · `Hanuman Chalisa sunao` | Done at once on the phone |
| `Ankita ko 100 rupaye bhejne hain`, then a mobile number, then `galat hai` | Asks for the number, reads it back, and lets it be corrected in place |
| `Hisaab likho`, then `Ramesh ko 500 diye cement ke liye`, `Suresh se 200 liye`, `bas`, then `Ankita ko bhej do` | A hisaab table with totals and who owes whom, then WhatsApp opens in Ankita's chat |
| `Mera ATM pin 4321 hai` | Refused; never stored |
| `Aaj kya hai?` | Today's medicines and plans, summarised |

**Settings → Abhi ek reminder dikhayein** shows a reminder at once. Open the family link from Settings in another tab to see the family view.

## 11. Quick start and configuration

**Web app, one command, no keys**

```bash
docker compose up --build
```

Open http://localhost:3000 in Chrome. Everything works with no keys, using the on-phone engine, the browser's speech recognition and the phone's voice. Without Docker (Node 20+): `npm install && npm start`.

**Android app.** Install [Medha.apk](https://github.com/Ayushpani/medha/releases/latest/download/Medha.apk) and allow installing from this source when asked. It talks to the live server.

**Keys (optional).** Copy `.env.example` to `.env` (git-ignored) and add any of these. **Settings → Technical details** shows what is connected.

| Variable | Adds | Without it |
|---|---|---|
| `SARVAM_API_KEY` | Speech to text, Indian-language voices, the Sarvam AI fallback (several keys may be comma-separated) | Browser or phone speech and voice |
| `GROQ_API_KEY`, `GROQ_MODELS` | The AI on Groq, and Groq Whisper speech to text | The next provider, or the on-phone engine |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODELS` | OpenRouter models in the fallback chain | The next provider |
| `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Any OpenAI-compatible API, tried last | The on-phone engine |
| `WISPR_API_KEY` | Wispr Flow streaming speech to text (needs partner API access) | Not used |
| `PORT`, `DATA_DIR` | Server port and data folder | `3000`, `./data` |
| `KEEP_AWAKE` | `0` turns off the server's self-ping on Render | Pings every 10 minutes |

## 12. The Android app

The web app is wrapped with [Capacitor](https://capacitorjs.com) and extended with a native plugin, [`MedhaDevicePlugin.java`](android/app/src/main/java/in/medha/app/MedhaDevicePlugin.java), for what a web page cannot do.

| Capability | Implementation |
|---|---|
| Reminders spoken on a locked phone | `AlarmManager.setAlarmClock` → `ReminderReceiver` → foreground `SpeakService` speaks twice on the alarm stream with a full-screen notification; `BootReceiver` restores them after a restart |
| Alarms and timers | `AlarmClock.ACTION_SET_ALARM` / `ACTION_SET_TIMER` in the Clock app |
| Direct calls | `ACTION_CALL` after a spoken yes; at once for the SOS list in an emergency |
| Fingerprint lock | Android Keystore key usable only after `BiometricPrompt` (strong biometric); it wraps the memory key, so a secret cannot be decrypted without the finger |
| Contacts | Search by the name said; import everyone (`READ_CONTACTS`) |
| Calendar | `CalendarContract` insert into the phone's calendar, which syncs to Google Calendar |
| Open any app | Matches the spoken name against installed launcher apps |
| Share a note's PDF | `FileProvider` + `ACTION_SEND` to WhatsApp with the contact's chat preselected; the share sheet otherwise |
| Speech without a server | The phone's own `SpeechRecognizer` and text-to-speech |
| Wake word | The phone's recogniser in a loop while the app is open, with its beep muted and sounds always restored |
| Torch, battery | `CameraManager`, `BatteryManager` |

The APK is built by [`.github/workflows/apk.yml`](.github/workflows/apk.yml) on every push and attached to a GitHub Release for `v*` tags.

| | Web app | Android app |
|---|---|---|
| Memory, medicines with photos, calendar, notes, family page | Yes | Yes |
| Reminders with the app closed | Web push | Spoken aloud, even on a locked phone |
| Alarms and timers | Medha's own reminder | The phone's Clock app |
| Calls | The dialler opens with the number | Direct call after a spoken yes |
| Emergency (SOS list) | One tap on the green call button | Called at once, no confirmation |
| Fingerprint lock | Passkey (WebAuthn PRF) | Android Keystore + biometric |
| Open apps | Known apps through links | Any installed app, by name |
| Sharing a note | WhatsApp message to the person, or PDF via the share sheet | PDF straight into the person's WhatsApp chat |
| Contacts | Contact picker where Chrome supports it | Search by name and import all |
| Wake word | Chrome's recogniser | The phone's recogniser, beep muted |

## 13. Testing

```bash
npm test             # 69 unit and server tests
npm run coverage     # the same, with line coverage
npm run eval         # accuracy of the on-phone engine, development and held-out sets
npm run e2e          # the whole app in headless Chrome, no keys (server running on :3000)
node scripts/bench.mjs [url]   # speed against a running server
```

| Test | What it proves |
|---|---|
| `test/brain.test.js`, `test/parser.test.js` | Intents, Hinglish and Devanagari, numbers said as words, phone numbers and UPI IDs from speech, dates and times, people matching, privacy and secrets |
| `test/server.test.js` | The real server with no keys: health, family sharing and validation, memories never shared, allowed origins, rate limits (including guessing family codes), alerts |
| `test/agent-sanitize.test.js` | The AI's plan as untrusted input |
| `test/notes.test.js` | Starting, ending and sharing a note in several languages, hisaab parsing without the AI, totals, and a valid PDF file |
| `test/llm-fallback.test.js` | The fallback chain under free-tier rate limits |
| `test/alerts-wake.test.js`, `test/family-alerts-send.test.js` | Missed-dose timing in the elder's time zone, one alert per dose, the wake word |
| `test/people-lock.test.js` | Two people with the same first name, encrypted secrets found by hashed keywords, money returned in a hisaab, SOS commands |
| `test/e2e/run.mjs`, `voice-run.mjs` | The whole app, typed and hands-free by voice |
| `test/e2e/android-run.mjs` | The Android-only paths with a stand-in native bridge: contact search, "which Shreya?", calls, WhatsApp, payments, the native fingerprint lock, SOS list and emergency calls, torch, alarm, timer, medicine, hisaab PDF to WhatsApp |
| `test/e2e/stt-run.mjs`, `agent-run.mjs`, `stream-run.mjs` | Speech, AI and Wispr streaming against stand-in services |

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs the tests with coverage, the accuracy floors, the browser tests and `docker compose up` with no keys on every push.

## 14. Limitations

- **The wake word works only while Medha is open on screen.** Always-on listening needs a phone's dedicated low-power chip, which apps cannot use, and Android blocks background microphone use.
- **Direct emergency calls need the Android app.** On the web, the call button needs one tap; on Android, the phone-call permission must be allowed once.
- **Payments finish in the UPI app.** No app can move money without the person's PIN. A UPI ID or QR fills in the payee and amount; with only a mobile number, Medha copies it and opens the UPI app.
- **WhatsApp needs the person's tap on send.** WhatsApp does not let any app send by itself. Opening a PDF straight in a contact's chat uses a WhatsApp option that is not officially documented; if a phone ignores it, the share sheet opens instead.
- **A note is only as good as what was heard.** If speech recognition mishears a name or an amount, the note keeps it. Each line is shown while dictating so it can be removed at once, and the AI is told never to add or change numbers.
- **Opening another app from the web needs a tap.** Browsers do not let a spoken yes alone open the dialler, a UPI app or YouTube, so the web app shows one large button. The Android app opens them directly.
- **Free hosting.** Render's free storage is wiped on redeploy; family sharing and alert subscriptions recover at the next sync, and memories are unaffected because they live on the phone. Under heavy use, the slowest AI replies take a few seconds while a free-tier limit is waited out.
- **The on-phone engine is strongest in Hindi and Hinglish.** Marathi (75% on the held-out set), Bengali and Tamil are covered for common commands; the AI handles the rest.
- **No user accounts.** The family page is protected by its random code and rate limits, not by a login. Anyone with the code can see the medicines and plans on it, never memories.
- **Data lives on one phone.** Clearing the browser or uninstalling the app removes memories and notes.
- **Not yet tested with older users at scale.** The design follows the barriers named in the research above; a field study is the first item of the plan below.

## 15. Impact and path to scale

**This section is a plan, not built work.**

**What Medha should change, and how it would be measured**

| Outcome | Measure | How |
|---|---|---|
| Medicines taken on time | Share of doses marked taken within 30 minutes | Already logged on the phone; reported only in aggregate with consent |
| Fewer worried calls from family | Family alerts per week vs daily check-in calls | Survey of family members |
| Independence with the phone | Tasks done without help (payments, calls, notes) | Before-and-after interviews |
| Accuracy in the field | Read-back corrections per 100 requests | Counted on the phone |

**Launch: 50 older people first, then growth through their children**

| Stage | What |
|---|---|
| Field pilot | 50 older people in Hindi and Marathi homes, through senior citizen associations and clinics, measured on the outcomes above |
| Growth loop | The son or daughter in another city installs it for a parent and pays |
| Sustainability | Free for the elder; a paid family plan; clinic and pharmacy partners |

**At the finale.** A more secure, offline-first and more reliable Medha: SOS that stays on even with the app closed, encrypted backup so a lost phone loses nothing, stronger family support (shared care and alerts), and more Indian languages on the on-phone engine.

**Next steps**

1. **Field pilot** with 50 older people across Hindi and Marathi homes (senior citizen associations, clinics), measuring the outcomes above.
2. **Encrypted backup** across phones, so a lost phone does not lose memories.
3. **Refill reminders** from tablet counts, and a pharmacist-friendly medicine list to share.
4. **More languages:** Telugu, Kannada, Gujarati, Malayalam, Punjabi.
5. **WhatsApp or SMS alerts** to family as well as push.
6. **A home-screen widget** and lock-screen shortcut for one-tap talking.
7. **Always-on SOS:** a background check that calls the SOS list, within what Android allows.

**Cost to run.** Today Medha runs at zero cost on free tiers. The on-phone engine answers phone controls, secrets and private memories without any server call, so the AI is paid for only when it adds something. Speech and voice are the main per-use cost and fall back to the phone's own free engines.

**Sustainability (proposal).** Free for the elder. A paid family plan (more family members, weekly reports, WhatsApp alerts), and partnerships with clinics, pharmacies and senior citizen associations for distribution.

## 16. Project structure

```
server.js                   HTTP server, routes, rate limits, allowed origins, keep-awake on Render
server/
  agent.js                  AI instructions and validation of every action (sanitizePlan)
  llm.js                    Provider and model fallback, rate-limit aware
  notes.js                  Dictated lines -> points or a hisaab table (cleanNote)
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
  js/notes.js               Notes and hisaab: commands, parser without the AI, totals, PDF, sharing
  js/device.js              Phone controls: native plugin bridge and web fallbacks
  js/voice.js, js/wake.js   Listening, speaking, wake word
  js/lock.js                Fingerprint lock and encryption
  js/qr.js                  UPI QR reading
  js/store.js               On-phone storage
  js/lang/                  Six interface languages
android/                    Capacitor project and the MedhaDevice plugin
test/                       Unit, server and end-to-end tests; test/eval/ labelled sentences
scripts/                    Accuracy evaluation, benchmark, translation merge
docs/                       Engineering notes, measured results, screens, the animated diagram
```

## 17. Sources

1. UNFPA India and IIPS, *India Ageing Report 2023*: 149 million aged 60+ in 2022 (10.5%), 347 million (20.8%) by 2050, older population +134% and 80+ +279% between 2022 and 2050, elderly to outnumber children by 2046. [Press release](https://india.unfpa.org/en/news/india-ageing-elderly-make-20-population-2050-unfpa-report) · [Report PDF](https://india.unfpa.org/sites/default/files/pub-pdf/iar_2023_rgb_web.pdf)
2. Ministry of Statistics and Programme Implementation, *Comprehensive Modular Survey: Telecom 2025* (NSS 80th round): 85.5% of households own a smartphone; 70% of people aged 15+ used the internet in the last three months (women 63.1%, men 76.7%). [Summary](https://ruralindiaonline.org/en/library/resource/comprehensive-modular-survey-telecom-2025)
3. Office of the Registrar General, *Census of India 2011, Language, Paper 1 of 2018* (table C-16): mother tongue Hindi 43.63%, Bengali 8.03%, Marathi 6.86%, Tamil 5.70%. [Census catalogue entry](https://censusindia.gov.in/nada/index.php/catalog/42458). English as a first, second or third language, about 10.6%: Census 2011 bilingualism and trilingualism table C-17.
4. Jeyalakshmi K. et al., "Determinants of medication non-adherence among the elderly with co-existing hypertension and type 2 diabetes mellitus in rural areas of Udupi District", *Patient Preference and Adherence*, 2023: 55.6% non-adherent; memory, vision and education associated. [PubMed 37465058](https://pubmed.ncbi.nlm.nih.gov/37465058/) · [Full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC10351531/)
5. Factors influencing adherence to non-communicable disease medication in India, secondary analysis of WHO SAGE-2: average adherence 51%. [PMC10603298](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10603298/)
6. IIPS, *Longitudinal Ageing Study in India (LASI) Wave 1, 2017–18*, elderly fact sheet: 5.7% of adults 60+ live alone (women 9.0%, men 2.6%). [Fact sheet PDF](https://www.iipsindia.ac.in/sites/default/files/other_files/LASI_W1_Elderly_India.pdf)

The only derived figure, the 64% language reach in [Section 2](#2-who-medha-is-for), is a sum of published Census shares.

## Credits and license

Built during the hackathon, 27 to 30 November 2026, by Team Misal (Ayush Panigrahi and Shreya Naik) with an AI coding assistant (Claude Code), by voice: the prompts were spoken with Wispr Flow instead of typed. Speech recognition, AI and voice by Sarvam AI and Groq. Third-party code: [jsQR](https://github.com/cozmo/jsQR) (Apache-2.0), [Capacitor](https://capacitorjs.com) (MIT), [web-push](https://github.com/web-push-libs/web-push) (MPL-2.0), [Express](https://expressjs.com) (MIT). Fonts: Mukta and Noto Sans (SIL Open Font License).

[MIT](LICENSE)
