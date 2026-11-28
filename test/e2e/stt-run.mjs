// Speech-to-text chain test: fake microphone -> server -> Sarvam stand-in; then Sarvam "out of credits" -> Groq stand-in.
// Start mock-stt.mjs and the server first (see test/e2e/README.md).
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE || 'http://localhost:3004';
const MOCK = 'http://localhost:4030';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 2.5 s of sound, then silence, as the fake microphone.
const rate = 48000;
const total = Math.round(rate * 6.5);
const wav = Buffer.alloc(44 + total * 2);
wav.write('RIFF', 0); wav.writeUInt32LE(36 + total * 2, 4); wav.write('WAVE', 8); wav.write('fmt ', 12);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24);
wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(total * 2, 40);
for (let i = 0; i < total; i++) wav.writeInt16LE(Math.round((i < rate * 2.5 ? (Math.random() * 2 - 1) * 0.35 : 0) * 32767), 44 + i * 2);
const wavPath = path.join(HERE, 'speech.wav');
writeFileSync(wavPath, wav);

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + wavPath],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, isMobile: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.evaluateOnNewDocument(() => {
  if (window.speechSynthesis) window.speechSynthesis.speak = (u) => setTimeout(() => u.onend && u.onend(), 30);
  if (!localStorage.getItem('yaad-saarthi-v2')) {
    localStorage.setItem('yaad-saarthi-v2', JSON.stringify({ v: 2, setup: true, name: 'Kamla ji', appLang: 'hinglish', deviceId: 'stttest1234567890', familyCode: 'STTT22', settings: { rate: 1, handsFree: false }, memories: [], people: [{ id: 'p1', name: 'Sharma ji', relation: null, phone: null, upi: null, createdAt: 1 }], events: [], meds: [], log: {}, alerts: [], lock: null, lockLog: [], history: [] }));
  }
});
await page.goto(BASE, { waitUntil: 'networkidle0' });
console.log('config:', await page.evaluate(() => fetch('/api/config').then((r) => r.json()).then((c) => c.messages.stt)));

async function turn(text) {
  await fetch(MOCK + '/__say?text=' + encodeURIComponent(text));
  await page.click((await page.$eval('#screen-home', (n) => !n.hidden)) ? '#micHome' : '#micTalk');
  await sleep(5500);
  console.log('> ' + text + '\n  < ' + (await page.$eval('#replyText', (n) => n.textContent)));
}

await turn('Doodhwale ke 1680 dene hain');
console.log('--- Sarvam out of credits: Groq must take over ---');
await fetch(MOCK + '/__sarvam?fail=402');
await page.click('#talkBack');
await turn('Doodhwale ko kitne dene hain');
await page.click('#talkBack');
await page.click('#openSettings');
await sleep(400);
console.log('timings:', await page.$$eval('#engineList li', (l) => l.map((x) => x.textContent).filter((x) => /^(Reply|Speech)/.test(x))));
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
