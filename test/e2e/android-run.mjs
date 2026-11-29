// End to end as the Android app: the page runs with a stand-in for the native bridge (window.Capacitor), so every
// path that only exists in the APK runs for real: the phone's contacts (several people with the same first name,
// hundreds imported), calls, WhatsApp, UPI, the native fingerprint lock, torch and alarms.
// Uses whatever server BASE points at (with AI keys the agent answers, without them the phone's engine does).
// Run: node test/e2e/android-run.mjs   (server on :3000)
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE || 'http://localhost:3000';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-first-run', ...(process.env.CI ? ['--no-sandbox'] : [])],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
const errors = [];
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));

// The phone's contact book: two Shreyas, one Ramesh, one Priya, and 300 others.
const CONTACTS = [
  { name: 'Shreya Sharma', phone: '9811111111' },
  { name: 'Shreya Gupta', phone: '9822222222' },
  { name: 'Ramesh Kumar', phone: '9833333333' },
  { name: 'Priya Verma', phone: '9844444444' },
  ...Array.from({ length: 300 }, (_, i) => ({ name: 'Contact ' + String.fromCharCode(65 + (i % 26)) + i, phone: String(9700000000 + i) })),
];

await page.evaluateOnNewDocument((contacts) => {
  window.__native = [];
  window.__finger = true;
  const b64 = (u8) => btoa(String.fromCharCode(...u8));
  let lockKey = null;
  const handlers = {
    lockAvailable: () => ({ available: true }),
    lockSetup: () => { lockKey = b64(crypto.getRandomValues(new Uint8Array(32))); return { key: lockKey, wrapped: 'w', iv: 'i' }; },
    lockOpen: () => { if (!window.__finger || !lockKey) throw new Error('lock_cancelled'); return { key: lockKey }; },
    findContacts: ({ name }) => {
      const q = String(name || '').toLowerCase().split(/\s+/).filter(Boolean);
      return { contacts: contacts.filter((c) => q.every((w) => c.name.toLowerCase().split(/\s+/).some((x) => x.startsWith(w)))).slice(0, 8) };
    },
    allContacts: () => ({ contacts }),
    speak: () => new Promise((r) => setTimeout(() => r({}), 20)),
    listen: () => { throw new Error('no_mic_in_test'); },
  };
  window.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    nativeCallback: () => 'cb',
    nativePromise: async (plugin, method, opts) => {
      window.__native.push({ method, opts });
      const h = handlers[method];
      return h ? h(opts || {}) : {};
    },
  };
}, CONTACTS);

const txt = (s) => page.$eval(s, (n) => n.textContent.trim()).catch(() => '');
const store = () => page.evaluate(() => JSON.parse(localStorage.getItem('medha-v1')));
const natives = () => page.evaluate(() => window.__native.splice(0));
let failures = 0;
const check = (ok, what) => { console.log((ok ? '  PASS ' : '  FAIL ') + what); if (!ok) failures++; };

async function choices() {
  return page.$$eval('#choices .btn', (b) => b.map((x) => ({ label: x.textContent.trim(), href: x.getAttribute('href') || '' })));
}
async function type(s) {
  const before = await txt('#replyText');
  await page.evaluate(() => { document.getElementById('typeSheet').hidden = false; });
  await page.$eval('#typeInput', (n) => { n.value = ''; });
  await page.type('#typeInput', s);
  await page.keyboard.press('Enter');
  for (let i = 0; i < 60; i++) {
    await sleep(250);
    const now = await txt('#replyText');
    if (now && now !== before) break;
  }
  await sleep(600);
  const r = await txt('#replyText');
  const c = await choices();
  console.log('> ' + s + '\n  < ' + r + (c.length ? '  [' + c.map((x) => x.label + (x.href ? ' ->' + x.href.slice(0, 40) : '')).join(' | ') + ']' : ''));
  return { reply: r, choices: c };
}
async function tap(re) {
  const btns = await page.$$('#choices .btn');
  for (const b of btns) {
    const label = await b.evaluate((n) => n.textContent.trim());
    if (re.test(label)) {
      await page.evaluate((n) => { n.removeAttribute('target'); n.addEventListener('click', (e) => e.preventDefault(), { once: true }); }, b);
      await b.click(); await sleep(1500);
      console.log('  * tapped ' + label + ' -> ' + (await txt('#replyText')));
      return true;
    }
  }
  console.log('  ! no button ' + re); return false;
}

await page.goto(BASE, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await (await page.$$('#obLangs button'))[1].click(); await sleep(200);
await page.type('#obName', 'Kamla ji'); await page.click('#obNameNext'); await page.click('#obStart'); await sleep(800);

console.log('\n=== A. Not imported: names are found in the phone\'s contacts ===');
let r = await type('Priya ko call karo');
check(/priya/i.test(r.reply) && r.choices.some((c) => c.href.endsWith('9844444444')), 'one Priya in contacts -> call ready with her number');
await tap(/rehne|cancel/i);
r = await type('Shreya ko call karo');
check(r.choices.some((c) => /Shreya Sharma/.test(c.label)) && r.choices.some((c) => /Shreya Gupta/.test(c.label)), 'two Shreyas -> asks which, both listed');
await tap(/Shreya Gupta/);
r = { reply: await txt('#replyText'), choices: await choices() };
check(r.choices.some((c) => c.href.endsWith('9822222222')), 'picked Shreya Gupta -> her number, not Sharma\'s');
await tap(/rehne|cancel/i);

console.log('\n=== B. All 304 contacts imported into Medha ===');
await page.evaluate(() => { document.querySelector('[data-tab="people"]') && document.querySelector('[data-tab="people"]').click(); });
await page.evaluate(() => document.getElementById('importContacts').click());
await sleep(1500);
let s = await store();
check(s.people.length >= 304, 'imported ' + s.people.length + ' people');
const sharma = () => store().then((x) => x.people.find((p) => p.name === 'Shreya Sharma'));
check((await sharma()).phone === '9811111111', 'Shreya Sharma keeps her own number after import');
await page.evaluate(() => { const b = document.querySelector('[data-screen="home"], #homeBtn, .back'); b && b.click(); });

r = await type('Shreya ko call karo');
check(r.choices.some((c) => /Shreya Sharma/.test(c.label)) && r.choices.some((c) => /Shreya Gupta/.test(c.label)), 'call Shreya -> asks which of the two');
r = await type('Sharma wali');
check(r.choices.some((c) => c.href.endsWith('9811111111')), 'answered "Sharma wali" by voice -> Shreya Sharma\'s number');
await tap(/rehne|cancel/i);

r = await type('Ramesh ko phone lagao');
check(r.choices.some((c) => c.href.endsWith('9833333333')), 'Ramesh (one match among 304) -> call ready');
await tap(/rehne|cancel/i);

r = await type('Shreya ko WhatsApp pe bolo main 5 baje aaungi');
if (r.choices.some((c) => /Shreya Gupta/.test(c.label))) { await tap(/Shreya Gupta/); r = { reply: await txt('#replyText'), choices: await choices() }; }
check(r.choices.some((c) => /9822222222/.test(c.href) && /wa\.me|whatsapp/.test(c.href)), 'WhatsApp to Shreya Gupta with her number and the message');
await tap(/rehne|cancel/i);

r = await type('Shreya Sharma ko call karo');
check(r.choices.some((c) => c.href.endsWith('9811111111')), 'full name -> no question, right number');
await tap(/rehne|cancel/i);

r = await type('Ramesh ko 50 rupaye bhejo');
check(/ramesh/i.test(r.reply) && !/nahi hai|access/i.test(r.reply), 'pay Ramesh -> payment flow starts');
await tap(/rehne|cancel/i);
r = await type('Shreya ko 100 rupaye bhejo');
check(r.choices.some((c) => /Shreya Sharma/.test(c.label)) && r.choices.some((c) => /Shreya Gupta/.test(c.label)), 'money to "Shreya" -> asks which, never guesses');
await tap(/rehne|cancel/i);

s = await store();
check(s.people.find((p) => p.name === 'Shreya Sharma').phone === '9811111111' && s.people.find((p) => p.name === 'Shreya Gupta').phone === '9822222222', 'no number was overwritten');

console.log('\n=== C. Fingerprint lock (native) ===');
await type('Locker ki chaabi almirah ke upar wale khane mein hai, yeh raaz hai');
await tap(/fingerprint|khol|unlock/i);
s = await store();
const secret = s.memories.find((m) => m.private);
check(secret && secret.enc && secret.text === '' && !/khane/.test(JSON.stringify(s)), 'secret saved encrypted, no readable copy');
r = await type('locker ki chaabi kahan hai');
check(!/khane/.test(r.reply), 'asked -> fingerprint first, not the answer');
await tap(/fingerprint|khol|unlock/i);
check(/khane/.test(await txt('#replyText')), 'right finger -> answered');
r = await type('locker ki chaabi kahan hai');
check(!/khane/.test(r.reply), 'asked again at once -> fingerprint again');
await page.evaluate(() => { window.__finger = false; });
await tap(/fingerprint|khol|unlock/i);
check(!/khane/.test(await txt('#replyText')), 'wrong finger -> not told');
await page.evaluate(() => { window.__finger = true; });

console.log('\n=== D. Phone controls ===');
await natives();
await type('torch jalao');
let n = await natives();
check(n.some((x) => x.method === 'torch'), 'torch -> native torch');
await type('subah 6 baje ka alarm lagao');
if ((await choices()).length) await tap(/haan|theek|laga/i);
n = await natives();
check(n.some((x) => x.method === 'setAlarm'), 'alarm -> Clock app alarm');

console.log('\n=== E. Memory, medicine ===');
await type('Chashma TV ke paas rakha hai');
await tap(/theek/i);
r = await type('mera chashma kahan hai');
check(/TV/i.test(r.reply), 'memory recalled');

await natives();
await type('10 minute ka timer lagao');
check((await natives()).some((x) => x.method === 'setTimer'), 'timer -> Clock app timer');

r = await type('BP ki goli roz subah 8 baje');
for (let i = 0; i < 20 && !(await choices()).some((c) => /haan/i.test(c.label)); i++) await sleep(250);
for (let i = 0; i < 3 && (await choices()).some((c) => /haan|theek|sahi/i.test(c.label)); i++) await tap(/haan|theek|sahi/i);
s = await store();
check(s.meds.length >= 1, 'medicine saved: ' + s.meds.map((m) => m.name).join(', '));

console.log('\n=== F. Hisaab note, shared to "Shreya" ===');
await type('hisaab likho');
await type('Ramesh ko 500 diye');
await type('Ramesh ne 100 lautaye');
r = await type('bas');
check(/400/.test(await page.$eval('body', (b) => b.innerText)), 'hisaab table with Ramesh net 400');
s = await store();
check(s.notes && s.notes.length === 1, 'note stored');
r = await type('Shreya ko WhatsApp pe bhejo');
if (r.choices.some((c) => /Shreya Gupta/.test(c.label))) await tap(/Shreya Gupta/);
await natives();
const sendBtn = (await choices()).find((c) => /pdf|bhej/i.test(c.label));
if (sendBtn) await tap(new RegExp(sendBtn.label.slice(0, 8).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
n = await natives();
const share = n.find((x) => x.method === 'shareFile');
check(share && share.opts && /9822222222/.test(JSON.stringify(share.opts)), 'PDF handed to WhatsApp for Shreya Gupta');

console.log('\n=== G. SOS list and emergency calls ===');
const calls = async () => (await natives()).filter((x) => x.method === 'call').map((x) => x.opts.number);
r = await type('Shreya Gupta ko SOS mein daalo');
s = await store();
check(s.people.find((p) => p.name === 'Shreya Gupta').sos === true && !s.people.find((p) => p.name === 'Shreya Sharma').sos, 'voice: Shreya Gupta added to SOS (not Sharma)');
r = await type('SOS list batao');
check(/Shreya Gupta/.test(r.reply), 'voice: SOS list read out');
await natives();
r = await type('its emergency call shreya');
let c = await calls();
check(c.length === 1 && c[0].endsWith('9822222222'), 'English "its emergency call shreya" -> direct call to the SOS Shreya, no question');
r = await type('Emergency hai, Shreya ko call karo');
c = await calls();
check(c.length === 1 && c[0].endsWith('9822222222'), 'Hinglish emergency -> same direct call');
r = await type('bachao');
c = await calls();
check(c.length === 1 && c[0].endsWith('9822222222'), '"bachao" alone -> first person on the SOS list');
check(r.choices.some((x) => /112/.test(x.label)) && r.choices.some((x) => /jagah|location/i.test(x.label)), 'after the call: 112 and send-location buttons');
r = await type('emergency, Ramesh ko phone lagao');
c = await calls();
check(c.length === 1 && c[0].endsWith('9833333333'), 'emergency + one clear person not on the list -> still called at once');
await type('hisaab likho');
await type('Suresh ko 200 diye');
r = await type('emergency Shreya ko call karo');
c = await calls();
check(c.length === 1 && c[0].endsWith('9822222222'), 'emergency while dictating a note -> called at once');
r = await type('Shreya Gupta ko SOS se hatao');
s = await store();
check(!s.people.find((p) => p.name === 'Shreya Gupta').sos, 'voice: removed from SOS');
r = await type('emergency call shreya');
c = await calls();
check(c.length === 0 && r.choices.some((x) => /Shreya Sharma/.test(x.label)) && r.choices.some((x) => /Shreya Gupta/.test(x.label)), 'no Shreya on the list, two in people -> asks which, does not guess');
await tap(/rehne|cancel/i);
// The SOS button in the People list.
await page.evaluate(() => { const b = document.querySelector('[data-tab="people"]'); b && b.click(); });
await sleep(400);
const toggled = await page.evaluate(() => {
  const row = [...document.querySelectorAll('#yaadeinList .row')].find((r) => /Ramesh Kumar/.test(r.textContent));
  const b = row && row.querySelector('.sos-toggle');
  if (!b) return false;
  b.click();
  return true;
});
s = await store();
check(toggled && s.people.find((p) => p.name === 'Ramesh Kumar').sos === true, 'People tab: SOS button adds Ramesh');
await sleep(300);
await page.screenshot({ path: new URL('./shots/android-sos-people.png', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1') });

console.log('\n' + (failures ? failures + ' FAILED' : 'ALL PASSED') + ' | page errors: ' + (errors.length ? errors.join(' | ') : 'none'));
await browser.close();
process.exit(failures || errors.length ? 1 : 0);
