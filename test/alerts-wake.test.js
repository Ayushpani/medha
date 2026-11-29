import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueAlerts, localClock } from '../server/family-alerts.js';
import { splitWake } from '../public/js/wake.js';

// 29 Nov 2026, times in India (UTC+5:30, getTimezoneOffset() = -330).
const ist = (h, m) => Date.UTC(2026, 10, 29, h, m) - 330 * 60_000;
const entry = (log = {}) => ({
  name: 'Kamla ji', appLang: 'hinglish', tz: -330,
  meds: [{ id: 'm1', name: 'BP wali goli', active: true, times: ['08:00', '21:00'], createdAt: ist(7, 0) - 86_400_000 }],
  log: { '2026-11-29': log },
});

test('the elder\'s own clock comes from the time-zone offset', () => {
  assert.deepEqual(localClock(ist(8, 45), -330), { key: '2026-11-29', minutes: 8 * 60 + 45 });
});

test('no alert before the 30 minutes are up', () => {
  assert.equal(dueAlerts(entry(), ist(8, 29)).length, 0);
});

test('a dose not taken 30 minutes after its time is an alert', () => {
  const a = dueAlerts(entry(), ist(8, 30));
  assert.equal(a.length, 1);
  assert.equal(a[0].kind, 'missed');
  assert.equal(a[0].time, '08:00');
});

test('taken means no alert; skipped is told at once', () => {
  assert.equal(dueAlerts(entry({ 'm1|08:00': { status: 'taken' } }), ist(9, 0)).length, 0);
  const s = dueAlerts(entry({ 'm1|21:00': { status: 'skipped' } }), ist(20, 0));
  assert.equal(s.length, 1);
  assert.equal(s[0].kind, 'skipped');
});

test('each dose is told once, and not hours later', () => {
  const first = dueAlerts(entry(), ist(8, 40));
  assert.equal(dueAlerts(entry(), ist(8, 41), new Set(first.map((a) => a.id))).length, 0);
  assert.equal(dueAlerts(entry(), ist(11, 30)).length, 0);
});

test('a medicine added after today\'s dose time is not counted for that dose', () => {
  const e = entry();
  e.meds[0].createdAt = ist(10, 0);
  e.meds[0].startDate = '2026-11-29';
  assert.equal(dueAlerts(e, ist(10, 30)).length, 0);
});

test('the wake word, with and without a command after it', () => {
  assert.deepEqual(splitWake('Medha'), { rest: '' });
  assert.deepEqual(splitWake('Medha, torch jalao'), { rest: 'torch jalao' });
  assert.deepEqual(splitWake('मेधा आज क्या है'), { rest: 'आज क्या है' });
  assert.deepEqual(splitWake('ok Medha ji chashma kahan hai'), { rest: 'chashma kahan hai' });
  assert.deepEqual(splitWake('media torch jalao'), { rest: 'torch jalao' });
  assert.equal(splitWake('social media par kya chal raha hai'), null);
  assert.equal(splitWake('aaj mausam kaisa hai'), null);
});
