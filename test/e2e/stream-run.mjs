// Streaming test: a fake microphone (2.5 s of sound, then silence) and the Wispr stand-in.
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE || 'http://localhost:3003';
const MOCK = 'http://localhost:4020';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 2.5 s of noise loud enough to count as speech, then 4 s of silence, 48 kHz mono 16-bit.
const rate = 48000;
const total = Math.round(rate * 6.5);
const pcm = Buffer.alloc(44 + total * 2);
pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + total * 2, 4); pcm.write('WAVE', 8); pcm.write('fmt ', 12);
pcm.writeUInt32LE(16, 16); pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(1, 22); pcm.writeUInt32LE(rate, 24);
pcm.writeUInt32LE(rate * 2, 28); pcm.writeUInt16LE(2, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(total * 2, 40);
for (let i = 0; i < total; i++) {
  const v = i < rate * 2.5 ? (Math.random() * 2 - 1) * 0.35 : 0;
  pcm.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
}
const wavPath = path.join(HERE, 'speech.wav');
writeFileSync(wavPath, pcm);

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
    localStorage.setItem('yaad-saarthi-v2', JSON.stringify({ v: 2, setup: true, name: 'Kamla ji', appLang: 'hinglish', deviceId: 'streamtest123456789', familyCode: 'STRM22', settings: { rate: 1 }, memories: [], people: [], events: [], meds: [], log: {}, alerts: [], lock: null, lockLog: [], history: [] }));
  }
});
await page.goto(BASE, { waitUntil: 'networkidle0' });
console.log('engine chip/config:', await page.evaluate(() => fetch('/api/config').then((r) => r.json()).then((c) => c.messages.wispr)));

async function turn(text) {
  await fetch(MOCK + '/__say?text=' + encodeURIComponent(text));
  await page.click((await page.$eval('#screen-home', (n) => !n.hidden)) ? '#micHome' : '#micTalk');
  await sleep(6000);
  console.log('> ' + text + '\n  < ' + (await page.$eval('#replyText', (n) => n.textContent)));
}

await turn('chashma TV ke paas hai');
await page.click('#talkBack');
await turn('chashma kahan hai');
console.log('--- streaming refused: same audio must go over REST ---');
await fetch(MOCK + '/__break?on=1');
await page.click('#talkBack');
await turn('kal subah 7 baje uthana');
await page.click('#talkBack');
await page.click('#openSettings');
await sleep(400);
console.log('timings:', await page.$$eval('#engineList li', (l) => l.map((x) => x.textContent).filter((x) => x.startsWith('Reply') || x.startsWith('Wispr'))));
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
