import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import webpush from 'web-push';
import { initFamilyAlerts, addFamilySubscriber, checkAll } from '../server/family-alerts.js';

test('a family phone gets "alerts on", then one alert per missed dose, in the elder\'s language', async () => {
  const sent = [];
  webpush.sendNotification = async (sub, payload) => { sent.push({ endpoint: sub.endpoint, ...JSON.parse(payload) }); };
  const ist = (h, m) => Date.UTC(2026, 10, 29, h, m) - 330 * 60_000;
  const family = { name: 'Kamla ji', appLang: 'hinglish', tz: -330, log: {}, meds: [{ id: 'm1', name: 'BP wali goli', active: true, times: ['08:00'], createdAt: ist(7, 0) - 86_400_000 }] };
  await initFamilyAlerts(await mkdtemp(path.join(os.tmpdir(), 'medha-')), { entry: (code) => (code === 'ABC123' ? family : null), pushReady: () => true });

  assert.equal(await addFamilySubscriber('ABC123', { endpoint: 'https://push.example/one', keys: {} }), true);
  assert.equal(await addFamilySubscriber('ABC123', { endpoint: 'http://insecure.example', keys: {} }), false);
  assert.match(sent[0].body, /Alert chalu hain\. Kamla ji/);

  await checkAll(ist(8, 20));
  assert.equal(sent.length, 1, 'nothing before 30 minutes');
  await checkAll(ist(8, 31));
  assert.equal(sent.length, 2);
  assert.equal(sent[1].body, 'Kamla ji ne 8 am ki BP wali goli abhi tak li nahi hai.');
  assert.equal(sent[1].url, '/family.html?code=ABC123');
  await checkAll(ist(8, 40));
  assert.equal(sent.length, 2, 'told once');
});
