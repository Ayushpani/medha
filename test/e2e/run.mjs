import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'shots');
const BASE = process.env.BASE || 'http://localhost:3000';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--no-first-run', ...(process.env.CI ? ['--no-sandbox'] : [])],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
// Speech output resolves immediately in the test.
await page.evaluateOnNewDocument(() => {
  if (window.speechSynthesis) {
    window.speechSynthesis.speak = (u) => setTimeout(() => u.onend && u.onend(), 30);
  }
});

const shot = async (name) => { await sleep(250); await page.screenshot({ path: path.join(OUT, name + '.png') }); };
const text = (sel) => page.$eval(sel, (n) => n.textContent.trim()).catch(() => '');
const visible = (sel) => page.$eval(sel, (n) => !n.hidden && n.offsetParent !== null).catch(() => false);
async function type(sentence) {
  if (!(await visible('#typeSheet'))) {
    const onHome = await visible('#typeBtnHome');
    if (onHome) await page.click('#typeBtnHome');
    else await page.evaluate(() => { document.getElementById('typeSheet').hidden = false; });
  }
  await page.type('#typeInput', sentence);
  await page.keyboard.press('Enter');
  await sleep(700);
  const reply = await text('#replyText');
  const choices = await page.$$eval('#choices .btn', (b) => b.map((x) => x.textContent.trim()));
  console.log('> ' + sentence + '\n  < ' + reply + (choices.length ? '  [' + choices.join(' | ') + ']' : ''));
  return reply;
}
async function choose(label) {
  const btns = await page.$$('#choices .btn');
  for (const b of btns) {
    const t = await b.evaluate((n) => n.textContent.trim());
    if (t.startsWith(label)) { await b.click(); await sleep(600); console.log('  * clicked ' + t + ' -> ' + (await text('#replyText'))); return; }
  }
  console.log('  ! no choice ' + label);
}

await page.goto(BASE, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });
await shot('01-onboarding-language');
const langBtns = await page.$$('#obLangs button');
await langBtns[1].click(); // Hinglish
await sleep(200);
await page.type('#obName', 'Kamla ji');
await shot('02-onboarding-name');
await page.click('#obNameNext');
await shot('03-onboarding-permissions');
await page.click('#obStart');
await sleep(800);
await shot('04-home-empty');

await type('Chashma TV ke paas hai');
await shot('05-saved-memory');
await choose('Theek hai');
await type('Locker ki chaabi almirah mein rakhi hai');
await shot('06-private-save');
await choose('Theek hai');
await type('chashma kahan hai?');
await shot('07-recall');
await type('BP wali goli roz subah nashte ke baad, aur sugar wali raat ko khane se pehle, ek mahine tak');
await shot('08-med-readback');
await choose('Haan');
await choose('Haan');
await shot('09-meds-saved');
await type('ye do shaam');
await shot('10-med-missing-name');
await type('calcium');
await shot('11-med-duration-buttons');
await choose('10 din');
await choose('Haan');
await type('Sharma ji ke 500 dene hain');
await choose('Theek hai');
await type('Sharma ji ki UPI ID sharma@okaxis hai');
await type('Sharma ji ko paise bhej do');
await shot('12-upi-confirm');
await choose('Rehne do');
await type('beti ka number 98765 43210 hai');
await type('beti ko phone lagao');
await shot('13-call-confirm');
await choose('Rehne do');
await type('beti ko bata do ki main pahunch gayi');
await shot('14-whatsapp');
await choose('Rehne do');
await type('kal subah 7 baje uthana');
await shot('15-event');
await choose('Theek hai');
await type('Beta bol raha tha electrician guruvaar ko aayega');
await choose('Theek hai');
await type('mera ATM pin 4321 hai');
await shot('16-secret-refused');
await type('aaj kya hai');
await type('electrician kab aayega');
await type('chashma wali baat mita do');
await choose('Haan');
await type('Bijli ka bill neeli almirah mein hai');
await type('nahi, drawer mein');
await shot('17-correction');
await choose('Theek hai');

if (await visible('#talkBack')) await page.click('#talkBack');
await sleep(400);
await shot('18-home-filled');
await page.click('#openYaadein');
await sleep(300);
await shot('19-yaadein-memories');
for (const [tab, name] of [['meds', '20-yaadein-meds'], ['events', '21-yaadein-events'], ['people', '22-yaadein-people']]) {
  await page.click('#segments button[data-tab="' + tab + '"]');
  await shot(name);
}
await page.click('#yaadeinBack');
await page.click('#openSettings');
await sleep(500);
await shot('23-settings');
await page.click('#demoReminder');
await sleep(500);
await shot('24-reminder');
await page.click('#remPrimary');
await sleep(500);
console.log('after reminder: ' + (await text('#replyText')));

// Switch app language to Tamil and look at home.
if (await visible('#talkBack')) await page.click('#talkBack');
await page.click('#openSettings');
await sleep(300);
const setLangs = await page.$$('#setLangs button');
await setLangs[5].click();
await sleep(300);
await page.click('#settingsBack');
await sleep(300);
await shot('25-home-tamil');
await type('chaabi kahan hai');
await shot('26-private-recall-tamil');

const code = await page.evaluate(() => JSON.parse(localStorage.getItem('medha-v1')).familyCode);
await sleep(1500);
const fam = await browser.newPage();
await fam.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
await fam.goto(BASE + '/family.html?code=' + code, { waitUntil: 'networkidle0' });
await sleep(500);
await fam.screenshot({ path: path.join(OUT, '27-family.png') });

console.log('\nCONSOLE ERRORS:', errors.length ? errors : 'none');
await browser.close();
