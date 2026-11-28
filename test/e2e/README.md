# End-to-end tests

These drive the real app in headless Chrome. They need Chrome installed and `npm install` (for `puppeteer-core` and `ws`).
Set `CHROME_PATH` if Chrome is not at the default Windows location.

| Test | What it proves | How to run |
|---|---|---|
| `run.mjs` | The whole keyless flow by typing: onboarding, memories, private memory, medicines with a missing name, money, UPI, call, WhatsApp, events, refusing a PIN, today, delete, correction, reminder, language switch, family page. | `npm start`, then `node test/e2e/run.mjs` |
| `voice-run.mjs` | Hands-free by voice (a fake speech recognizer speaks every answer; no answer buttons are pressed): private memory with the virtual fingerprint sensor, "do goliyan" asked as together-or-twice, several times of day, any number of days, the doctor dictating three medicines without interruption, a memory from 200 days ago among 200, newest wins, search. | `npm start`, then `node test/e2e/voice-run.mjs` |
| `stream-run.mjs` | Wispr streaming against a stand-in that checks the documented protocol: client token, start message, equal 1-second int16 PCM packets in order, commit count, and fallback to the REST upload when streaming is refused. | `node test/e2e/mock-wispr.mjs`, then start the server with `PORT=3003 WISPR_API_KEY=test-key WISPR_BASE_URL=http://localhost:4020/api/v1/dash WISPR_API_URL=http://localhost:4020/api/v1/dash/api`, then `node test/e2e/stream-run.mjs` |
| `stt-run.mjs` | Speech to text through the server chain with stand-ins for Sarvam and Groq: the multipart fields sent (model `saaras:v4`, automatic language, Roman script for Hinglish, the elder's own names as keyterms), and Groq taking over when Sarvam reports used-up credits (402). | `node test/e2e/mock-stt.mjs`, then start the server with `PORT=3004 SARVAM_API_KEY=sarvam-test GROQ_API_KEY=groq-test SARVAM_STT_URL=http://localhost:4030/sarvam GROQ_STT_URL=http://localhost:4030/groq`, then `node test/e2e/stt-run.mjs` |
| `agent-run.mjs` | The thinking agent path with a stand-in LLM whose first model is always rate-limited: fallback to the next model, saved memory, event, UPI check, medicines, and a private sentence handled on the phone without reaching the agent. | `node test/e2e/mock-llm.mjs`, then start the server with `PORT=3002 LLM_API_KEY=test LLM_BASE_URL=http://localhost:4010/v1 LLM_MODEL=busy-model,good-model`, then `node test/e2e/agent-run.mjs` |

Screenshots land in `test/e2e/shots/` (ignored by git).
