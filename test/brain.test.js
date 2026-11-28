import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classify, parseAmount, parseWhen, parsePhone, parseUpi, extractSubject, parseMoney, rankMatches,
  isSecret, isPrivateText, extractTarget, extractMessage, findPerson,
} from '../public/js/brain.js';

// Friday 27 November 2026, 10:00 local time.
const now = new Date(2026, 10, 27, 10, 0, 0);

test('where things are kept become memories, with a short subject', () => {
  const r = classify('Chashma TV ke paas hai', { now });
  assert.equal(r.intent, 'save');
  assert.equal(r.subject, 'Chashma');
  assert.equal(r.kind, 'place');
  assert.equal(r.private, false);
  assert.equal(extractSubject('Bijli ka bill neeli almirah mein hai'), 'Bijli ka bill');
});

test('lockers, cash and jewellery are private', () => {
  const r = classify('Locker ki chaabi almirah mein rakhi hai', { now });
  assert.equal(r.intent, 'save');
  assert.equal(r.private, true);
  assert.equal(isPrivateText('gehne tijori mein hain'), true);
  assert.equal(isPrivateText('chashma TV ke paas hai'), false);
});

test('PINs and OTPs are refused', () => {
  assert.equal(classify('mera ATM pin 4321 hai', { now }).intent, 'secret');
  assert.equal(isSecret('OTP 552211 hai'), true);
  assert.equal(isSecret('pin code wala parcel aaya'), false);
});

test('money owed is remembered with person and amount', () => {
  assert.deepEqual(parseMoney('Sharma ji ke 500 dene hain'), { amount: 500, direction: 'owe', person: 'Sharma ji' });
  assert.equal(parseMoney('Gupta ji se do hazaar lene hain').direction, 'owed');
});

test('amounts in digits and in words; "bhej do" is not two rupees', () => {
  assert.equal(parseAmount('₹1,500 bhej do'), 1500);
  assert.equal(parseAmount('do hazaar paanch sau'), 2500);
  assert.equal(parseAmount('dedh sau'), 150);
  assert.equal(parseAmount('saade teen sau'), 350);
  assert.equal(parseAmount('Sharma ji ko paise bhej do'), null);
});

test('payments, calls and WhatsApp messages', () => {
  assert.deepEqual(classify('Sharma ji ko paanch sau rupaye bhej do', { now }), { intent: 'pay', target: 'Sharma ji', amount: 500 });
  assert.deepEqual(classify('beti ko phone lagao', { now }), { intent: 'call', target: 'beti' });
  const wa = classify('beti ko bata do ki main pahunch gayi', { now });
  assert.equal(wa.intent, 'whatsapp');
  assert.equal(wa.message, 'main pahunch gayi');
  assert.equal(extractMessage('beti ko main pahunch gayi bata do'), 'main pahunch gayi');
  assert.equal(extractTarget('call beti'), 'beti');
});

test('saving a phone number or UPI ID for a person', () => {
  const r = classify('beti ka number 98765 43210 hai', { now });
  assert.equal(r.intent, 'save_person');
  assert.equal(r.phone, '9876543210');
  assert.equal(r.relation, 'beti');
  assert.equal(parsePhone('+91 98765-43210'), '9876543210');
  assert.equal(parseUpi('sharma at the rate okaxis'), 'sharma@okaxis');
});

test('finding the right person', () => {
  const people = [{ name: 'Beti', relation: 'beti' }, { name: 'Sharma ji', relation: null }];
  assert.equal(findPerson('meri beti', people).name, 'Beti');
  assert.equal(findPerson('Sharma ji', people).name, 'Sharma ji');
  assert.equal(findPerson('Gupta ji', people), null);
});

test('dates and times: kal, parson, weekdays, saade, minutes', () => {
  assert.equal(parseWhen('kal subah 7 baje uthana', now).date.toString(), new Date(2026, 10, 28, 7, 0).toString());
  assert.equal(parseWhen('parson shaam saade 5 baje', now).date.toString(), new Date(2026, 10, 29, 17, 30).toString());
  assert.equal(parseWhen('guruvaar ko aayega', now).date.toString(), new Date(2026, 11, 3, 9, 0).toString());
  assert.equal(parseWhen('5 december ko', now).date.getDate(), 5);
  assert.equal(parseWhen('10 minute baad', now).date.getTime(), now.getTime() + 10 * 60_000);
  assert.equal(parseWhen('raat 9 baje', now).date.getHours(), 21);
});

test('reported speech about the future is an event, about the past is a memory', () => {
  assert.equal(classify('Beta bol raha tha electrician guruvaar ko aayega', { now }).intent, 'event');
  assert.equal(classify('kal chaabi almirah mein rakh di thi', { now }).intent, 'save');
});

test('medicine instructions go to the medicine flow, pointing without a name too', () => {
  assert.equal(classify('BP wali goli roz subah nashte ke baad', { now }).intent, 'medicine');
  const r = classify('ye do shaam', { now });
  assert.equal(r.intent, 'medicine');
  assert.equal(r.drafts[0].needsName, true);
});

test('questions are matched against what was told', () => {
  assert.equal(classify('chaabi kahan rakhi thi?', { now }).intent, 'question');
  const items = [
    { id: 1, subject: 'Locker ki chaabi', text: 'Locker ki chaabi almirah mein rakhi hai', createdAt: 1 },
    { id: 2, subject: 'Chashma', text: 'Chashma TV ke paas hai', createdAt: 2 },
  ];
  assert.equal(rankMatches('chabi kahan hai', items)[0].item.id, 1);
  assert.equal(rankMatches('chashma kidhar hai', items)[0].item.id, 2);
  assert.equal(rankMatches('passport kahan hai', items).length, 0);
});

test('Hindi in Devanagari', () => {
  assert.equal(classify('चाबी अलमारी में रखी है', { now }).intent, 'save');
  assert.equal(classify('चाबी कहाँ है', { now }).intent, 'question');
  assert.deepEqual(classify('शर्मा जी को पाँच सौ रुपये भेज दो', { now }), { intent: 'pay', target: 'शर्मा जी', amount: 500 });
});
