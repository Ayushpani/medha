// Notes by voice: starting, ending and sharing a note, the phone's own hisaab parsing, and the PDF file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteStart, noteEnd, noteUndo, noteDiscard, noteShare, noteShow, hisaabRow, localNote, totals, noteText, pdfFromPages } from '../public/js/notes.js';
import { cleanNote } from '../server/notes.js';

test('starting a note in several languages', () => {
  for (const s of ['note le lo', 'Note likh lo', 'take a note', 'नोट लिख लो', 'ek note banao', 'नोंद घ्या', 'list bana do']) {
    assert.ok(noteStart(s), s);
  }
  assert.equal(noteStart('hisaab likho').kind, 'hisaab');
  assert.equal(noteStart('हिसाब लिखो').kind, 'hisaab');
  assert.equal(noteStart('sabzi ki list bana lo').kind, 'points');
  assert.equal(noteStart('note karo ki kal doodh lana hai').first, 'kal doodh lana hai');
});

test('other sentences are not a new note', () => {
  for (const s of ['Ankita ko note bhej do', 'mera note dikhao', 'chashma TV ke paas hai', 'Ramesh ko 500 rupaye bhej do', 'torch jalao']) {
    assert.equal(noteStart(s), null, s);
  }
});

test('ending, undoing and discarding while dictating', () => {
  for (const s of ['bas', 'ho gaya', 'done', 'बस', 'हो गया', 'bas itna hi', 'note save karo', 'झालं']) assert.ok(noteEnd(s), s);
  for (const s of ['bas stand ke paas 200 diye', 'aaj Ramesh ko 500 diye', 'doodh lana hai']) assert.ok(!noteEnd(s), s);
  assert.ok(noteUndo('pichla hata do'));
  assert.ok(noteUndo('last wala galat hai hatao'));
  assert.ok(!noteUndo('Ramesh ko 500 diye'));
  assert.ok(noteDiscard('note cancel karo'));
  assert.ok(!noteDiscard('doodh lana hai'));
});

test('sharing a note finds the person', () => {
  assert.equal(noteShare('Ankita ko hisaab bhej do').target, 'Ankita');
  assert.equal(noteShare('hisaab Ankita ko bhej do').target, 'Ankita');
  assert.equal(noteShare('send the note to Ankita').target, 'Ankita');
  assert.equal(noteShare('isko beti ko bhej do', { noteOnScreen: true }).target, 'beti');
  assert.equal(noteShare('isko beti ko bhej do'), null);               // no note on screen and no "note" word
  assert.equal(noteShare('Ramesh ko hisaab ke 500 rupaye bhej do'), null); // a payment, not a note
  assert.ok(noteShare('note ki PDF Ankita ko bhejo').pdf);
  assert.ok(noteShow('mera note padh ke sunao'));
  assert.ok(noteShow('hisaab dikhao'));
});

test('hisaab lines without the AI', () => {
  assert.deepEqual(hisaabRow('Ramesh ko 500 diye'), { person: 'Ramesh', item: '', gave: 500, got: 0 });
  assert.equal(hisaabRow('maine Suresh se 200 liye').got, 200);
  assert.equal(hisaabRow('Ramesh ne 300 diye').got, 300);     // Ramesh gave, so the user got it
  assert.equal(hisaabRow('Ramesh ne 300 liye').gave, 300);
  assert.equal(hisaabRow('doodh lana hai'), null);
  const n = localNote(['Ramesh ko 500 diye', 'Ramesh se 200 liye', 'Suresh ko 1000 diye'], 'auto');
  assert.equal(n.kind, 'hisaab');
  const s = totals(n);
  assert.equal(s.gave, 1500);
  assert.equal(s.got, 200);
  assert.deepEqual(s.people.find((p) => p.person === 'Ramesh'), { person: 'Ramesh', net: 300 });
  assert.equal(localNote(['doodh lana hai', 'bijli ka bill bharna hai'], 'auto').kind, 'points');
});

test('the WhatsApp text has every entry and the balance', () => {
  const L = { title: 'Hisaab', date: () => '29 Nov', gave: 'Diye', got: 'Liye', theyOwe: (n, a) => n + ' se ' + a + ' lene hain', youOwe: (n, a) => n + ' ko ' + a + ' dene hain', footer: 'Medha' };
  const txt = noteText({ kind: 'hisaab', title: 'Ramesh ka hisaab', createdAt: 0, points: [], rows: [{ person: 'Ramesh', item: 'cement', gave: 500, got: 0 }, { person: 'Ramesh', item: '', gave: 0, got: 200 }] }, L);
  assert.match(txt, /\*Ramesh ka hisaab\*/);
  assert.match(txt, /Ramesh · cement: Diye ₹500/);
  assert.match(txt, /Ramesh se ₹300 lene hain/);
});

test('the PDF is a valid file with one image per page', async () => {
  // A 1x1 white JPEG stands in for each drawn page.
  const jpeg = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
  const page = { width: 1240, height: 1754, toDataURL: () => 'data:image/jpeg;base64,' + jpeg };
  const blob = pdfFromPages([page, page]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const text = new TextDecoder('latin1').decode(bytes);
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.match(text, /\/Count 2/);
  assert.equal((text.match(/\/Subtype \/Image/g) || []).length, 2);
  // The cross-reference table must point at each object exactly.
  const xrefAt = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.ok(text.slice(xrefAt).startsWith('xref'));
  const offsets = text.slice(xrefAt).split('\n').slice(3).filter((l) => / n $/.test(l)).map((l) => Number(l.slice(0, 10)));
  offsets.forEach((o, i) => assert.ok(text.slice(o).startsWith((i + 1) + ' 0 obj'), 'object ' + (i + 1)));
});

test('the server keeps only the note shape', () => {
  const n = cleanNote({ kind: 'hisaab', title: 'x'.repeat(200), rows: [{ person: 'Ramesh', gave: '₹1,500', got: -3 }, 'bad', {}], points: 'nope' }, 'auto');
  assert.equal(n.kind, 'hisaab');
  assert.equal(n.title.length, 60);
  assert.deepEqual(n.rows, [{ person: 'Ramesh', item: '', gave: 1500, got: 0 }]);
  assert.deepEqual(n.points, []);
  assert.equal(cleanNote({ kind: 'hisaab', rows: [] }, 'auto').kind, 'points');
  assert.equal(cleanNote({ kind: 'hisaab', points: ['a'], rows: [{ person: 'R', gave: 5 }] }, 'points').kind, 'points');
});
