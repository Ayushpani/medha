// Starts the real server with no keys and checks its HTTP behaviour: status, family sharing, input validation,
// which origins may call it, rate limits and the family-alerts endpoint.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}`;
let server;

before(async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'medha-test-'));
  server = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, NO_DOTENV: '1', PORT: String(PORT), DATA_DIR: dataDir, SARVAM_API_KEY: '', GROQ_API_KEY: '', OPENROUTER_API_KEY: '', LLM_API_KEY: '', WISPR_API_KEY: '', RENDER_EXTERNAL_URL: '' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(BASE + '/api/health')).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
after(() => server && server.kill());

const json = (method, url, body, headers = {}) => fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });

test('health and config work with no keys at all', async () => {
  const h = await (await fetch(BASE + '/api/health')).json();
  assert.equal(h.ok, true);
  const c = await (await fetch(BASE + '/api/config')).json();
  assert.equal(c.llm, false);
  assert.equal(c.stt, false);
});

test('the app and the family page are served', async () => {
  assert.match(await (await fetch(BASE + '/')).text(), /<title>Medha<\/title>/);
  assert.equal((await fetch(BASE + '/family.html')).status, 200);
  assert.match(await (await fetch(BASE + '/some/deep/link')).text(), /<title>Medha<\/title>/, 'unknown pages fall back to the app');
});

test('the AI endpoint says it is not configured instead of failing', async () => {
  const r = await json('POST', '/api/agent', { text: 'chashma kahan hai', context: {} });
  assert.ok([400, 501, 503].includes(r.status), 'got ' + r.status);
});

test('family sharing: bad codes and bodies are refused; a good one is read back', async () => {
  assert.equal((await json('PUT', '/api/family/abc', { meds: [] })).status, 400);
  assert.equal((await json('PUT', '/api/family/ABC123', { meds: 'all' })).status, 400);
  assert.equal((await fetch(BASE + '/api/family/ZZZ999')).status, 404);
  const body = { name: 'Kamla ji', appLang: 'hinglish', tz: -330, meds: [{ id: 'm1', name: 'BP wali goli', times: ['08:00'], active: true }], log: {}, alerts: [], events: [] };
  assert.equal((await json('PUT', '/api/family/ABC123', body)).status, 200);
  const got = await (await fetch(BASE + '/api/family/abc123')).json();
  assert.equal(got.name, 'Kamla ji');
  assert.equal(got.tz, -330);
  assert.equal(got.meds[0].name, 'BP wali goli');
  assert.equal(got.memories, undefined, 'memories are never shared with family');
});

test('family alerts: an insecure or missing subscription is refused', async () => {
  const r = await json('POST', '/api/family/ABC123/alerts', { subscription: { endpoint: 'http://evil.example' } });
  assert.ok([400, 503].includes(r.status));
  assert.equal((await json('POST', '/api/family/bad/alerts', {})).status, 400);
});

test('only the app itself may call the API from another origin (the Android app)', async () => {
  const app = await fetch(BASE + '/api/health', { headers: { Origin: 'https://localhost' } });
  assert.equal(app.headers.get('access-control-allow-origin'), 'https://localhost');
  const evil = await fetch(BASE + '/api/health', { headers: { Origin: 'https://evil.example' } });
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
  const pre = await fetch(BASE + '/api/agent', { method: 'OPTIONS', headers: { Origin: 'capacitor://localhost', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(pre.status, 204);
});

test('unknown API routes are a clean 404', async () => {
  const r = await fetch(BASE + '/api/nothing-here');
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: 'not_found' });
});

test('rate limits stop a flood', async () => {
  let limited = false;
  for (let i = 0; i < 70 && !limited; i++) {
    const r = await json('PUT', '/api/family/RATE01', { meds: [] });
    if (r.status === 429) limited = true;
  }
  assert.ok(limited, 'expected 429 within 70 requests (limit is 60 a minute)');
});

test('family codes cannot be guessed quickly: all codes share one budget per address', async () => {
  let limited = false;
  for (let i = 0; i < 70 && !limited; i++) {
    const r = await fetch(BASE + '/api/family/G' + String(i).padStart(5, '0'));
    if (r.status === 429) limited = true;
  }
  assert.ok(limited, 'expected 429 within 70 different codes (limit is 60 a minute)');
});
