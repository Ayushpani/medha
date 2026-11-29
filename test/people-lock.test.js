// People with the same first name, encrypted secrets found by hashed keywords, and money returned in a hisaab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPeople, samePerson, tagWords, rankMatches, classify } from '../public/js/brain.js';
import { localNote, totals } from '../public/js/notes.js';

const people = [
  { name: 'Shreya Sharma', phone: '9811111111' },
  { name: 'Shreya Gupta', phone: '9822222222' },
  { name: 'Ramesh Kumar', phone: '9833333333' },
];

test('"Shreya" matches both Shreyas equally, so the app asks which', () => {
  const r = findPeople('Shreya', people);
  assert.equal(r.length, 2);
  assert.equal(r[0].score, r[1].score);
});

test('a full name picks one person', () => {
  const r = findPeople('Shreya Sharma', people);
  assert.equal(r[0].person.name, 'Shreya Sharma');
  assert.ok(r[0].score > r[1].score);
});

test('two full names sharing a first name are different people; short and honorific forms are the same', () => {
  assert.equal(samePerson('Shreya Gupta', 'Shreya Sharma'), false);
  assert.equal(samePerson('Shreya', 'Shreya Gupta'), true);
  assert.equal(samePerson('Sharma ji', 'Sharma uncle'), true);
});

test('call, WhatsApp and pay sentences carry the name and the message', () => {
  assert.deepEqual(classify('Shreya ko call karo'), { intent: 'call', target: 'Shreya' });
  const wa = classify('Shreya ko WhatsApp pe bolo main 5 baje aaungi');
  assert.equal(wa.intent, 'whatsapp');
  assert.equal(wa.target, 'Shreya');
  assert.equal(wa.message, 'main 5 baje aaungi');
  const pay = classify('Shreya ko 100 rupaye bhejo');
  assert.equal(pay.intent, 'pay');
  assert.equal(pay.amount, 100);
});

test('an encrypted secret is found by its hashed keywords, in other spellings, without readable words', () => {
  const text = 'Ek bahut hi badi secret hai ki meri jo almari ki chabi hai vo maine ghar ke bahar wale paudhe ke neeche rakhi hai';
  const secret = { id: 's1', subject: 'Ek bahut hi', text: '', tags: tagWords(text), private: true };
  assert.ok(!JSON.stringify(secret.tags).includes('paudhe'));
  const hit = rankMatches('Mere almari mein chaabi kahan rakhi hai?', [secret, { id: 'm2', subject: 'chashma', text: 'Chashma TV ke paas hai' }]);
  assert.equal(hit[0].item.id, 's1');
  assert.ok(hit[0].score >= 2);
});

test('hisaab: money returned to you is money you got', () => {
  const note = localNote(['Ramesh ko 500 diye', 'Ramesh ne 100 lautaye', 'maine Suresh ko 200 lautaye', 'Suresh se 300 liye', 'Suresh ne 50 wapas kiye'], 'hisaab');
  const t = totals(note);
  assert.equal(t.people.find((p) => p.person === 'Ramesh').net, 400);
  assert.equal(t.people.find((p) => p.person === 'Suresh').net, -150);
});

test('SOS: emergency calls, list changes and plain calls are told apart', async () => {
  const { sosCommand } = await import('../public/js/brain.js');
  assert.deepEqual(sosCommand('its emergency call shreya'), { op: 'call', target: 'shreya' });
  assert.deepEqual(sosCommand('Emergency hai, Shreya ko call karo'), { op: 'call', target: 'Shreya' });
  assert.deepEqual(sosCommand('bachao'), { op: 'call', target: null });
  assert.deepEqual(sosCommand('Shreya Gupta ko SOS list mein add karo'), { op: 'add', target: 'Shreya Gupta' });
  assert.deepEqual(sosCommand('beti ko emergency contact banao'), { op: 'add', target: 'beti' });
  assert.deepEqual(sosCommand('Shreya ko SOS se hatao'), { op: 'remove', target: 'Shreya' });
  assert.deepEqual(sosCommand('SOS list batao'), { op: 'list' });
  assert.equal(sosCommand('Shreya ko call karo'), null);
  assert.equal(sosCommand('madad chahiye'), null);
  assert.equal(sosCommand('torch jalao'), null);
});
