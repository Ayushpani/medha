import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMedicines, missingField, applyCorrection, detectIntent, readBack, doseTimes, normalise, nameFromAnswer,
} from '../public/js/parser.js';

test('two medicines in one Hinglish sentence', () => {
  const meds = parseMedicines('BP wali goli roz subah nashte ke baad, aur sugar wali raat ko khane se pehle, ek mahine tak');
  assert.equal(meds.length, 2);
  assert.equal(meds[0].name, 'BP wali goli');
  assert.deepEqual(meds[0].slots, ['morning']);
  assert.equal(meds[0].food, 'after');
  assert.equal(meds[1].name, 'Sugar wali dawai');
  assert.deepEqual(meds[1].slots, ['night']);
  assert.equal(meds[1].food, 'before');
  assert.equal(meds[1].duration.days, 30);
});

test('times joined by aur stay with the same medicine', () => {
  const meds = parseMedicines('Calcium ki goli subah aur raat, das din');
  assert.equal(meds.length, 1);
  assert.deepEqual(meds[0].slots, ['morning', 'night']);
  assert.equal(meds[0].duration.days, 10);
});

test('frequency words become slots', () => {
  const [m] = parseMedicines('paracetamol din mein teen baar khane ke baad paanch din');
  assert.deepEqual(m.slots, ['morning', 'afternoon', 'night']);
  assert.equal(m.duration.days, 5);
});

test('clock times do not double count the period word', () => {
  const [m] = parseMedicines('thyroid ki goli subah 7 baje khali pet hamesha');
  assert.deepEqual(m.clock, ['07:00']);
  assert.deepEqual(m.slots, []);
  assert.equal(m.food, 'before');
  assert.equal(m.duration.ongoing, true);
  const [n] = parseMedicines('neend wali goli raat 10 baje');
  assert.deepEqual(doseTimes(n), ['22:00']);
});

test('pointing without a name asks instead of guessing', () => {
  const meds = parseMedicines('ye do subah, ye do shaam, ek hafte tak');
  assert.equal(meds.length, 2);
  assert.equal(meds[0].needsName, true);
  assert.equal(meds[0].dose.amount, 2);
  assert.equal(missingField(meds[0]), 'name');
  assert.deepEqual(meds[1].slots, ['evening']);
});

test('Devanagari input', () => {
  const meds = parseMedicines('बीपी वाली गोली रोज़ सुबह नाश्ते के बाद');
  assert.equal(meds.length, 1);
  assert.equal(meds[0].name, 'BP wali goli');
  assert.deepEqual(meds[0].slots, ['morning']);
  assert.equal(meds[0].food, 'after');
});

test('missing time and duration are reported in order', () => {
  const [m] = parseMedicines('vitamin D ki goli');
  assert.equal(missingField(m), 'time');
  const { med } = applyCorrection(m, 'subah');
  assert.equal(missingField(med), 'duration');
  const second = applyCorrection(med, 'teen mahine');
  assert.equal(second.med.duration.days, 90);
  assert.equal(missingField(second.med), null);
});

test('spoken correction changes only what was said', () => {
  const [m] = parseMedicines('sugar wali goli subah khane se pehle ek mahine');
  const { med, changed } = applyCorrection(m, 'nahi, raat ko');
  assert.equal(changed, true);
  assert.deepEqual(med.slots, ['night']);
  assert.equal(med.food, 'before');
  assert.equal(med.duration.days, 30);
});

test('intents', () => {
  assert.equal(detectIntent('haan sahi hai'), 'yes');
  assert.equal(detectIntent('हाँ'), 'yes');
  assert.equal(detectIntent('nahi raat ko'), 'no');
  assert.equal(detectIntent('le li'), 'taken');
  assert.equal(detectIntent('baad mein'), 'snooze');
  assert.equal(detectIntent('aaj kaunsi dawai baaki hai'), 'today');
  assert.equal(detectIntent('ruko'), 'stop');
  assert.equal(detectIntent('phir se bolo'), 'repeat');
  assert.equal(detectIntent('rehne do'), 'cancel');
  assert.equal(detectIntent('BP wali goli khane ke baad'), 'other');
});

test('read back is natural Hinglish', () => {
  const [m] = parseMedicines('BP wali goli ek goli roz subah nashte ke baad 30 din');
  assert.equal(readBack(m, 0), 'Pehli dawai: BP wali goli, ek goli, subah, khane ke baad, ek mahine tak. Sahi hai?');
});

test('name answers', () => {
  assert.equal(nameFromAnswer('laal wali goli'), 'Laal wali goli');
  assert.equal(nameFromAnswer('calcium'), 'Calcium');
  assert.equal(nameFromAnswer('sugar'), 'Sugar wali dawai');
});

test('normalise handles spelling variants', () => {
  assert.equal(normalise('Subha khaana khane ke bad'), 'subah khane khane ke baad');
});
