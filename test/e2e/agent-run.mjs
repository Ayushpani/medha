import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE || 'http://localhost:3002';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new' });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, isMobile: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.evaluateOnNewDocument(() => {
  localStorage.setItem('yaad-saarthi-v2', JSON.stringify({ v: 2, setup: true, name: 'Kamla ji', appLang: 'hinglish', deviceId: 'testdevice12345678', familyCode: 'TEST22', settings: { rate: 1, large: false }, memories: [], people: [], events: [], meds: [], log: {}, alerts: [], lock: null, lockLog: [], history: [] }));
  if (window.speechSynthesis) window.speechSynthesis.speak = (u) => setTimeout(() => u.onend && u.onend(), 20);
});
await page.goto(BASE, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.setItem('x', '1'));

async function type(s) {
  await page.evaluate(() => { document.getElementById('typeSheet').hidden = false; });
  await page.type('#typeInput', s);
  await page.keyboard.press('Enter');
  await sleep(1200);
  const reply = await page.$eval('#replyText', (n) => n.textContent);
  const choices = await page.$$eval('#choices .btn', (b) => b.map((x) => x.textContent.trim()));
  console.log('> ' + s + '\n  < ' + reply + (choices.length ? '  [' + choices.join(' | ') + ']' : ''));
}
await type('Mera chashma TV ke paas rakha hai');
await type('Electrician agle hafte aayega');
await type('Sharma ji ko paise bhej do');
await type('BP ki goli subah aur ek goli raat ko');
await type('Locker ki chaabi almirah mein hai');
const st = await page.evaluate(() => JSON.parse(localStorage.getItem('yaad-saarthi-v2')));
console.log('memories:', st.memories.map((m) => m.text || m.subject), 'events:', st.events.map((e) => e.title + ' @ ' + new Date(e.at).toString().slice(0, 21)));
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
