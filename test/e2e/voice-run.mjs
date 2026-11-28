// Hands-free test: every answer is "spoken" through a fake speech recognizer; no buttons are pressed
// except the big mic to start a request. Uses Chrome's virtual fingerprint authenticator.
import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE || 'http://localhost:3000';
const OUT = path.join(HERE, 'shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

// A virtual phone fingerprint sensor that always recognises the owner.
const cdp = await page.createCDPSession();
await cdp.send('WebAuthn.enable');
const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
  options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
});

await page.evaluateOnNewDocument(() => {
  window.__speech = [];   // short turns
  window.__doctor = [];   // long dictation, one piece per restart
  window.__log = [];
  class FakeSR {
    start() {
      const queue = this.continuous ? window.__doctor : window.__speech;
      const said = queue.shift();
      setTimeout(() => {
        if (said) {
          window.__log.push((this.continuous ? 'doctor: ' : 'said: ') + said);
          const result = [{ transcript: said, confidence: 0.92 }];
          result.isFinal = true;
          this.onresult && this.onresult({ resultIndex: 0, results: [result] });
          this.onend && this.onend();
        } else if (!this.continuous) {
          this.onend && this.onend();          // silence ends a short turn
        } else {
          this._waiting = true;                // silence during dictation: wait to be stopped
        }
      }, 250);
    }
    stop() { if (this._waiting) { this._waiting = false; this.onend && this.onend(); } }
    abort() { this._waiting = false; }
  }
  window.SpeechRecognition = FakeSR;
  window.webkitSpeechRecognition = FakeSR;
  if (window.speechSynthesis) window.speechSynthesis.speak = (u) => setTimeout(() => u.onend && u.onend(), 30);

  // 200 memories spread over the last year, including one from 200 days ago that must still be found.
  if (!localStorage.getItem('yaad-saarthi-v2')) {
    const day = 86_400_000;
    const now = Date.now();
    const things = ['chhata', 'tiffin', 'radio', 'torch', 'kainchi', 'sui dhaaga', 'diary', 'pen', 'chappal', 'shawl'];
    const places = ['almirah ke upar', 'rasoi mein', 'mez par', 'bistar ke neeche', 'balcony mein'];
    const memories = [];
    for (let i = 0; i < 200; i++) {
      const at = now - (i + 2) * day * 1.7;
      const thing = things[i % things.length] + ' ' + (i + 1);
      memories.push({ id: 'old' + i, text: thing + ' ' + places[i % places.length] + ' hai', subject: thing, kind: 'place', private: false, createdAt: at, updatedAt: at });
    }
    const old = now - 200 * day;
    memories.push({ id: 'passport', text: 'Passport purani file mein neeche wale drawer mein hai', subject: 'Passport', kind: 'place', private: false, createdAt: old, updatedAt: old });
    localStorage.setItem('yaad-saarthi-v2', JSON.stringify({ v: 2, setup: true, name: 'Kamla ji', appLang: 'hinglish', deviceId: 'voicetest1234567890', familyCode: 'VOICE2', settings: { rate: 1, large: false }, memories, people: [], events: [], meds: [], log: {}, alerts: [], lock: null, lockLog: [], history: [] }));
  }
});

await page.goto(BASE, { waitUntil: 'networkidle0' });
const shot = (name) => page.screenshot({ path: path.join(OUT, name + '.png') });
const reply = () => page.$eval('#replyText', (n) => n.textContent);
const logs = () => page.evaluate(() => window.__log.splice(0));
const choices = () => page.$$eval('#choices .btn, #choices .toggle', (b) => b.map((x) => x.textContent.trim()));

// Speak a request by tapping the mic once; queued answers are spoken whenever the app listens by itself.
async function ask(sentence, answers = [], waitMs = 2500) {
  await page.evaluate((s, a) => { window.__speech.push(s, ...a); }, sentence, answers);
  if (await page.$eval('#screen-home', (n) => !n.hidden)) await page.click('#micHome');
  else await page.click('#micTalk');
  await sleep(waitMs);
  const heard = await logs();
  console.log('> ' + heard.join(' | ') + '\n  < ' + (await reply()) + '   [' + (await choices()).join(' | ') + ']');
}

console.log('--- private memory, saved and asked by voice, fingerprint opens by itself ---');
await ask('almirah me chaabi rakhi hai', [], 3500);
await shot('v01-private-saved');
await ask('chaabhi kaha rakhi h', [], 3500);
await shot('v02-private-recall');

console.log('--- medicine: "do goliyan" is ambiguous, answers by voice ---');
await ask('BP ki do goliyan leni hai', ['din mein do baar', '12 din', 'haan'], 6000);
await shot('v03-med-saved');
const med = await page.evaluate(() => JSON.parse(localStorage.getItem('yaad-saarthi-v2')).meds.map((m) => ({ name: m.name, dose: m.dose, slots: m.slots, duration: m.duration })));
console.log('  saved medicine:', JSON.stringify(med));

console.log('--- several times of day by voice, any number of days ---');
await ask('vitamin ki goli', ['subah aur raat', '45 din', 'haan'], 6000);

console.log('--- doctor dictates without interruption ---');
await page.evaluate(() => { window.__doctor.push('BP wali goli subah nashte ke baad ek mahine', 'aur ye do raat ko khane ke baad', 'calcium shaam ko das din tak'); });
await page.evaluate(() => { window.__speech.push('haan', 'sugar wali', 'haan', 'haan'); });
await page.click('#talkBack');
await sleep(300);
await page.click('#doctorBtn');
await sleep(2500);
await shot('v04-doctor-listening');
console.log('  live list while the doctor talks:', await page.$$eval('#liveMeds li', (l) => l.map((x) => x.textContent)));
await sleep(13000);
console.log('> ' + (await logs()).join(' | ') + '\n  < ' + (await reply()));
await shot('v05-doctor-done');

console.log('--- memory from 200 days ago among 200 others ---');
await ask('passport kahan hai', [], 2500);
await shot('v06-old-recall');

console.log('--- newest wins ---');
await ask('chashma TV ke paas hai', [], 2500);
await ask('chashma ab bedroom mein hai', [], 2500);
await shot('v07-moved');

console.log('--- search instead of scrolling ---');
await page.click('#talkBack');
await sleep(300);
await page.click('#openYaadein');
await sleep(300);
await shot('v08-yaadein-groups');
await page.type('#searchInput', 'passport');
await sleep(300);
await shot('v09-search');
console.log('  search results:', await page.$$eval('#yaadeinList .row-title', (l) => l.map((x) => x.textContent)));

console.log('\nfingerprint credentials created:', (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length);
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
